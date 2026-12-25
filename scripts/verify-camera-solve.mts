// Run with Node 24:
//   CFOP_VIDEO_MODELS=<hand-over folder>/models npm run build:ios:web
//   node --import ./scripts/register-src-alias.mjs scripts/verify-camera-solve.mts <hand-over folder> <video> [--plain] [--mirrored] [--cut] [--slow] [--unready] [--many] [--small-80] [--small-65] [--small-50] [--small-40] [--shots <dir>]
//
// A solve in front of the camera (docs/camera-solve.md), the whole screen in
// Chrome with a video for its camera: the reference's own (SDR, upright), its
// first frame held for a while before it and its last one after it. The
// screen must say that the scramble is there; then the check presses, holds
// and lets go while the cube still lies there, and presses again after the
// last turn, as a hand does. Nothing else may start or stop the clock, the
// time is from the letting go to the press, a Full Solve with that time is in
// the records at once, and the turns that come to the same one are the
// reference's (golden/solve-auto.json). `--mirrored` plays it turned round, `--cut` ends
// it in the middle of the solve (then it must say that the cube was not
// solved, and the time stays alone), `--unready` starts before the
// scramble was read, by Space and with the inspection (on by default), and
// `--slow` lets the reader through 10 frames a second, so the others are
// left for after the stop. `--many` plays the solve twice as fast and takes 30
// frames a second, then also measures the search with many more states. `--small-<n>` shrinks it to n % of the picture, its
// edges drawn out, as a wider view shows it. With none named, all of them, two
// at a time; for the times a frame takes, run --plain alone. Needs ffmpeg. The video and what is read
// from it are private: nothing of it is written but screenshots, where asked.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import { chromium } from 'playwright';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { filmedRecord, type FilmedSolve } from '@/lib/solve/video-solve';

const args = process.argv.slice(2);
const shotsAt = args.indexOf('--shots');
const SHOTS = shotsAt >= 0 ? args[shotsAt + 1] : undefined;
const [folder, video] = args.filter((arg, i) => !arg.startsWith('--') && args[i - 1] !== '--shots');
if (!folder || !video) {
  console.error('usage: verify-camera-solve.mts <hand-over folder> <video> [--plain] [--mirrored] [--cut] [--slow] [--unready] [--many] [--small-80] [--small-65] [--small-50] [--small-40] [--shots <dir>]');
  process.exit(1);
}
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

/** The app's web files as the app gets them. */
async function serve(root: string): Promise<string> {
  const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain', '.wasm': 'application/wasm' };
  const server = createServer((request, response) => {
    const path = join(root, normalize(decodeURIComponent(new URL(request.url!, 'http://app').pathname)));
    try {
      const file = statSync(path).isDirectory() ? join(path, 'index.html') : path;
      response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
    } catch { response.writeHead(404).end(); }
  });
  server.unref();
  await new Promise<void>((done) => server.listen(0, done));
  return `http://localhost:${(server.address() as { port: number }).port}`;
}
const BASE = await serve('out');

const golden = JSON.parse(readFileSync(join(resolve(folder), 'golden', 'solve-auto.json'), 'utf8')) as Pick<FilmedSolve, 'scramble' | 'turns' | 'holds'>;
const wanted = filmedRecord({ ...golden, scrambleHolding: { top: 'white', front: 'green' } })!.record;

/** Seconds the first and the last frame are held. */
const STILL = 9;
const AFTER = 25;
/** Where `--cut` ends the video: in the middle of the solve. */
const CUT = 20;
/** Until its last turn is made. */
const LONG = 47.5;
/** Full Solve's settings (lib/practice-settings-store.ts). */
const SETTINGS = 'pll-app:practice-settings:v1';
/** How the camera takes it (lib/camera/camera-settings-store.ts). */
const CAMERA = 'cfop:camera-solve:v1';
/** The video in the middle of a picture as large, its edges drawn out. */
function smaller(part: number): string {
  const width = Math.round(135 * part) * 4, height = Math.round(240 * part) * 4, left = (540 - width) / 2, top = (960 - height) / 2;
  return `scale=${width}:${height},pad=540:960:${left}:${top},fillborders=${left}:${left}:${top}:${top}:smear,`;
}
const CASES = {
  plain: { filter: '', cut: false, slow: 0, fast: 1 },
  mirrored: { filter: 'hflip,', cut: false, slow: 0, fast: 1 },
  cut: { filter: '', cut: true, slow: 0, fast: 1 },
  slow: { filter: '', cut: false, slow: 100, fast: 1 },
  unready: { filter: '', cut: false, slow: 0, fast: 1 },
  many: { filter: 'setpts=PTS/2,', cut: false, slow: 0, fast: 2 },
  'small-80': { filter: smaller(0.8), cut: false, slow: 0, fast: 1 },
  'small-65': { filter: smaller(0.65), cut: false, slow: 0, fast: 1 },
  'small-50': { filter: smaller(0.5), cut: false, slow: 0, fast: 1 },
  'small-40': { filter: smaller(0.4), cut: false, slow: 0, fast: 1 },
};
type Case = keyof typeof CASES;

const AXIS = { U: 0, D: 0, R: 1, L: 1, F: 2, B: 2 };
/** The turns with those between two of another axis as one, since opposite faces turned together have no order: R R is R2. */
function merged(turns: NonNullable<SolveRecord['turns']>): string {
  const runs: { axis: number; faces: Record<string, number> }[] = [];
  for (const { face, amount } of turns) {
    if (runs[runs.length - 1]?.axis !== AXIS[face]) runs.push({ axis: AXIS[face], faces: {} });
    const { faces } = runs[runs.length - 1];
    faces[face] = ((faces[face] ?? 0) + amount) % 4;
  }
  return runs.map(({ faces }) => Object.entries(faces).filter(([, amount]) => amount).sort().map((turn) => turn.join('')).join('+')).filter(Boolean).join(' ');
}

async function run(name: Case, temporary: string) {
  const { filter, cut, slow, fast } = CASES[name];
  const file = join(temporary, `${name}.mjpeg`);
  execFileSync('ffmpeg', ['-v', 'error', ...(cut ? ['-t', String(CUT)] : []), '-i', video, '-an', '-vf', `${filter}scale=540:-2,fps=30,tpad=start_mode=clone:start_duration=${STILL}:stop_mode=clone:stop_duration=${AFTER}`, '-q:v', '2', file]);
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${file}`] });
  const say = (line: string) => console.log(`${name.padEnd(9)} ${line}`);
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ja-JP', serviceWorkers: 'block' });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (/could not|failed/i.test(message.text()) && !/404/.test(message.text())) errors.push(message.text()); });
    // The reader's answer to a frame comes this long after the last one's: Chrome cannot slow a worker down itself.
    if (slow) await page.addInitScript((ms) => {
      const listen = Worker.prototype.addEventListener as (type: string, listener: (event: MessageEvent) => void) => void;
      let free = 0;
      Worker.prototype.addEventListener = function patched(this: Worker, type: string, listener: (event: MessageEvent) => void) {
        listen.call(this, type, type !== 'message' ? listener : (event) => {
          if (event.data?.type !== 'look') return listener(event);
          free = Math.max(performance.now(), free) + ms;
          setTimeout(() => listener(event), free - performance.now());
        });
      } as never;
    }, slow);
    if (name !== 'unready') await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ solves: { cfop: { inspection: false } } })), SETTINGS);
    if (fast > 1) await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ perSecond: 30, measureWide: true })), CAMERA);
    const shot = async (what: string) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}-${what}.png`), fullPage: true }); };
    await page.goto(`${BASE}/camera-solve/?scramble=${encodeURIComponent(golden.scramble)}`);
    const said = (words: string | RegExp, timeout: number) => page.getByText(words).first().waitFor({ timeout }).catch(async (error) => {
      throw new Error(`${name}: not "${words}" in ${timeout / 1000} s, but "${(await page.locator('[data-ui="CameraSolve.turns"], [role="status"]').allInnerTexts()).join(' | ').replaceAll('\n', ' ')}"; ${errors.join('; ')}`, { cause: error });
    });
    const scramble = page.locator('[data-ui="ScrambleHead"]'), cube = page.locator('[data-ui="CameraSolve.cube"]');
    // The video begins as the camera is opened.
    await cube.waitFor({ timeout: 20_000 });
    await page.waitForFunction(() => document.querySelector<HTMLVideoElement>('[data-ui="CameraSolve.picture"] video')?.readyState === 4, null, { timeout: 20_000 });
    const opened = performance.now() - 1000 * await page.evaluate(() => document.querySelector<HTMLVideoElement>('[data-ui="CameraSolve.picture"] video')!.currentTime), at = async (seconds: number) => page.waitForTimeout(Math.max(0, opened + seconds * 1000 - performance.now()));
    if (name === 'unready') {
      await page.getByText('カメラを準備しています').waitFor({ state: 'detached', timeout: 20_000 });
      await page.keyboard.press('Space');
      await page.waitForTimeout(200);
      assert.equal(await scramble.count(), 0, 'the inspection');
      await shot('inspection');
      await page.keyboard.press('Escape');
      await scramble.waitFor({ timeout: 1000 });
      await page.keyboard.press('Space');
      await page.keyboard.down('Space');
      await page.waitForTimeout(400);
      await page.keyboard.up('Space');
    } else {
      await said('スクランブルを確かめました。', 20_000);
      say(`the scramble read ${((performance.now() - opened) / 1000).toFixed(1)} s after the picture came`);
      await shot('ready');
      // Not until it is held, and not on a control.
      const { x, y, width, height } = (await cube.boundingBox())!;
      await page.mouse.move(x + width / 2, y + height / 2);
      await page.mouse.down();
      await page.waitForTimeout(100);
      await page.mouse.up();
      await scramble.waitFor({ timeout: 1000 });
      await at(STILL - 1.5);
      assert.ok(await scramble.isVisible(), 'nothing but a hand starts it');
      await page.mouse.down();
      await page.waitForTimeout(450);
      await shot('held');
      await page.mouse.up();
    }
    const startedAt = performance.now();
    await page.waitForTimeout(3000);
    await shot('running');
    await at(STILL + (cut ? CUT + 1 : LONG / fast + 1));
    assert.equal(await page.getByText(/残りのコマを読んでいます|手順を探しています/).count(), 0, 'nothing but a hand stops it');
    if (name === 'unready') await page.keyboard.press('Space');
    else await page.mouse.down();
    const stoppedAt = performance.now(), byHand = Math.round(stoppedAt - startedAt);
    if (name !== 'unready') await page.mouse.up();
    // In the records before anything is read.
    const inRecords = () => page.evaluate(() => new Promise<SolveRecord[]>((resolve, reject) => {
      const opening = indexedDB.open('cfop-solves');
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const all = opening.result.transaction('solves').objectStore('solves').getAll();
        all.onsuccess = () => { opening.result.close(); resolve(all.result); };
      };
    }));
    let first = await inRecords();
    while (!first.length && performance.now() - stoppedAt < 1000) first = await inRecords();
    const keptAfter = performance.now() - stoppedAt, [atStop] = first;
    assert.deepEqual([first.length, atStop.event, atStop.timer, atStop.readFrom, atStop.turns, atStop.videoFit], [1, 'cfop', 'hand', 'camera', undefined, undefined], 'a Full Solve, by its time alone');
    say(`in the records ${keptAfter.toFixed(0)} ms after the press`);
    await said(/残りのコマを読んでいます|手順を探しています/, 5000);
    await shot('settling');
    if (cut) {
      await said('止めたとき、キューブはそろっていませんでした。', 60_000);
      assert.equal(await page.getByRole('button', { name: '合っている' }).count(), 0);
    } else await said('読み取った手順は合っていますか', 90_000);
    say(`the result ${((performance.now() - stoppedAt) / 1000).toFixed(1)} s after the press`);
    await page.waitForTimeout(500);
    await shot('result');
    const table = await page.locator('[data-ui="CameraMeasures"] dl > div').evaluateAll((rows) => rows.map((row) => [row.children[0].textContent!, row.children[1].textContent!] as const));
    say(table.map(([key, value]) => `${key} ${value}`).join(' | '));
    const cell = (key: string) => table.find(([k]) => k === key)![1];
    assert.equal(cell('左右反転'), name === 'mirrored' ? 'あり (直した)' : name === 'unready' ? '確かめられず' : 'なし');
    if (!cut) {
      assert.equal(cell('スクランブル'), '画面と同じ');
      if (slow) assert.ok(parseInt(cell('後で読んだコマ')) > 0, 'frames were left for after the stop');
      if (fast > 1) {
        const [held, lost] = cell('30 にして増えた / 失ったコマ').split(' / ').map(Number);
        say(`${held} frames more, ${lost} lost`);
        assert.ok(held > lost * 4, 'most of the frames between were held and read');
        await said('候補 8,000', 120_000);
        await page.getByText('測っています').waitFor({ state: 'detached', timeout: 120_000 });
        say((await page.locator('[data-ui="CameraMeasures"] dl > div', { hasText: '候補' }).allInnerTexts()).join(' | ').replaceAll('\n', ' '));
        await shot('measured');
      }
      await page.getByRole('button', { name: '合っている' }).click();
      await said('手順も記録に残しました。', 5000);
    }
    {
      const kept = await inRecords();
      assert.equal(kept.length, 1);
      const [record] = kept;
      assert.deepEqual([record.id, record.ms, record.recordedAt, record.event, record.timer, record.readFrom, record.videoFit, record.penalty], [atStop.id, atStop.ms, atStop.recordedAt, 'cfop', 'hand', 'camera', undefined, atStop.penalty], 'the same solve, its time to the millisecond');
      assert.equal(record.scramble, golden.scramble);
      say(`${record.ms} ms, the hand's ${byHand}${record.inspectionMs ? `, inspected for ${Math.round(record.inspectionMs)}` : ''}`);
      assert.ok(Math.abs(record.ms - byHand) < 150, "the hand's time");
      assert.equal(record.inspectionMs !== undefined, name === 'unready');
      if (cut) assert.deepEqual(record, atStop, 'the time alone, and no DNF');
      else {
        assert.equal(record.turns!.at(-1)!.t, record.ms, 'the last turn lasts until the press');
        const early = record.turns![0].t - wanted.turns![0].t;
        const off = record.turns!.map(({ t }, i) => Math.abs(t - early - (wanted.turns![i]?.t ?? NaN)));
      const holds = (r: SolveRecord) => r.holds!.map(({ holding }) => `${holding.top}-${holding.front}`).join(' ');
      say(`${record.turns!.length} turns (${wanted.turns!.length}), the same order: ${merged(record.turns!) === merged(wanted.turns!)}; the same holds: ${holds(record) === holds(wanted)}; times off by ${off.sort((a, b) => a - b)[off.length >> 1]} ms, ${off[off.length - 1]} at most`);
      assert.equal(merged(record.turns!), merged(wanted.turns!));
      }
    }
    assert.deepEqual(errors, []);
    await context.close();
  } finally {
    await browser.close();
    rmSync(file, { force: true });
  }
}

const named = (Object.keys(CASES) as Case[]).filter((name) => args.includes(`--${name}`));
const names = named.length ? named : Object.keys(CASES) as Case[];
const temporary = mkdtempSync(join(tmpdir(), 'cfop-camera-'));
try {
  for (let i = 0; i < names.length; i += 2) await Promise.all(names.slice(i, i + 2).map((name) => run(name, temporary)));
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
console.log('verify-camera-solve: ok');
process.exit(0);
