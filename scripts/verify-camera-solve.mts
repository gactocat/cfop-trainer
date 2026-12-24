// Run with Node 24:
//   CFOP_VIDEO_MODELS=<hand-over folder>/models npm run build:ios:web
//   node --import ./scripts/register-src-alias.mjs scripts/verify-camera-solve.mts <hand-over folder> <video> [--plain] [--mirrored] [--cut] [--slow] [--small-80] [--small-65] [--small-50] [--small-40] [--shots <dir>]
//
// A solve in front of the camera (docs/camera-solve.md), the whole screen in
// Chrome with a video for its camera: the reference's own (SDR, upright), its
// first frame held for a while before it and its last one after it. The
// screen must say it is ready, start and stop by itself, and keep a solve
// that is the reference's (golden/solve-auto.json). `--mirrored` plays it
// turned round, `--cut` ends it in the middle of the solve and taps, and
// `--slow` lets the reader through 10 frames a second, so the others are
// left for after the stop. `--small-<n>` shrinks it to n % of the picture, its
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
  console.error('usage: verify-camera-solve.mts <hand-over folder> <video> [--plain] [--mirrored] [--cut] [--slow] [--small-80] [--small-65] [--small-50] [--small-40] [--shots <dir>]');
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
/** The video in the middle of a picture as large, its edges drawn out. */
function smaller(part: number): string {
  const width = Math.round(135 * part) * 4, height = Math.round(240 * part) * 4, left = (540 - width) / 2, top = (960 - height) / 2;
  return `scale=${width}:${height},pad=540:960:${left}:${top},fillborders=${left}:${left}:${top}:${top}:smear,`;
}
const CASES = {
  plain: { filter: '', cut: false, slow: 0 },
  mirrored: { filter: 'hflip,', cut: false, slow: 0 },
  cut: { filter: '', cut: true, slow: 0 },
  slow: { filter: '', cut: false, slow: 100 },
  'small-80': { filter: smaller(0.8), cut: false, slow: 0 },
  'small-65': { filter: smaller(0.65), cut: false, slow: 0 },
  'small-50': { filter: smaller(0.5), cut: false, slow: 0 },
  'small-40': { filter: smaller(0.4), cut: false, slow: 0 },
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
  const { filter, cut, slow } = CASES[name];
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
    await page.addInitScript(() => localStorage.setItem('cfop:theme', 'light'));
    const shot = async (what: string) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}-${what}.png`), fullPage: true }); };
    await page.goto(`${BASE}/camera-solve/?scramble=${encodeURIComponent(golden.scramble)}`);
    const said = (words: string | RegExp, timeout: number) => page.getByText(words).first().waitFor({ timeout });
    await said('準備ができました', 20_000);
    const readyAt = Date.now();
    await shot('ready');
    await said('そろうと止まります', 20_000);
    const startedAt = Date.now();
    say(`ready, then started ${((startedAt - readyAt) / 1000).toFixed(1)} s later`);
    await page.waitForTimeout(3000);
    await shot('running');
    if (cut) {
      await page.waitForTimeout((CUT + 2) * 1000 - 3000);
      assert.ok(await page.getByText('そろうと止まります').isVisible(), 'the clock still runs');
      await page.mouse.click(200, 700);
      await said('ソルブを読めませんでした', 60_000);
      await said('そろったキューブが', 1000);
    } else {
      await said(/残りのコマを読んでいます|手順を探しています/, 60_000);
      const stoppedAt = Date.now();
      await shot('settling');
      await said('この読み取りは合っていますか', 90_000);
      say(`stopped by itself after ${((stoppedAt - startedAt) / 1000).toFixed(1)} s, the result ${((Date.now() - stoppedAt) / 1000).toFixed(1)} s later`);
    }
    await page.waitForTimeout(500);
    await shot('result');
    const table = await page.locator('[data-ui="CameraMeasures"] dl > div').evaluateAll((rows) => rows.map((row) => [row.children[0].textContent!, row.children[1].textContent!] as const));
    say(table.map(([key, value]) => `${key} ${value}`).join(' | '));
    const cell = (key: string) => table.find(([k]) => k === key)![1];
    assert.equal(cell('左右反転'), name === 'mirrored' ? 'あり (直した)' : 'なし');
    if (!cut) {
      assert.equal(cell('スクランブル'), '画面と同じ');
      if (slow) assert.ok(parseInt(cell('後で読んだコマ')) > 0, 'frames were left for after the stop');
      await page.getByRole('button', { name: '合っている' }).click();
      await said('記録に追加しました', 5000);
      const kept = await page.evaluate(() => new Promise<SolveRecord[]>((resolve, reject) => {
        const opening = indexedDB.open('cfop-solves');
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const all = opening.result.transaction('solves').objectStore('solves').getAll();
          all.onsuccess = () => resolve(all.result);
        };
      }));
      assert.equal(kept.length, 1);
      const [record] = kept;
      assert.deepEqual([record.event, record.readFrom, typeof record.videoFit], ['cfop-video', 'camera', 'number']);
      assert.equal(record.scramble, golden.scramble);
      const off = record.turns!.map(({ t }, i) => Math.abs(t - (wanted.turns![i]?.t ?? NaN)));
      const holds = (r: SolveRecord) => r.holds!.map(({ holding }) => `${holding.top}-${holding.front}`).join(' ');
      say(`${record.ms} ms (the reference ${wanted.ms}), ${record.turns!.length} turns (${wanted.turns!.length}), the same order: ${merged(record.turns!) === merged(wanted.turns!)}; the same holds: ${holds(record) === holds(wanted)}; times off by ${off.sort((a, b) => a - b)[off.length >> 1]} ms, ${off[off.length - 1]} at most`);
      assert.equal(merged(record.turns!), merged(wanted.turns!));
      assert.ok(Math.abs(record.ms - wanted.ms) < 250);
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
