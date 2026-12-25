// Run with Node 24:
//   CFOP_VIDEO_MODELS=<hand-over folder>/models npm run build:ios:web
//   node --import ./scripts/register-src-alias.mjs scripts/verify-camera-guide.mts <hand-over folder> [--seed=<n>] [--of=<light>] [--only=again] [--dark] [--view=<device>] [--shots=<dir>]
//
// The scramble guided from whatever state the cube is in (docs/camera-solve.md),
// the whole screen in Chrome with a camera that does as the screen says. Its
// picture is the reference's own frames with every sticker painted over from
// another of the video's (shown-cube.mts): an unsolved cube is shown from one
// side after another until it is read, then turned as the scramble's panel
// says, a wrong turn and a moment out of sight among them, until the screen
// finds the scramble. The cube must then be the scramble's. From there the
// video is played as it is: started and stopped by hand, the solve must be in
// the records with the reference's turns. After it the solved cube, the one a
// scramble was left on and the one left behind with the app are gone on with at once.
//
// `--of`: `warm`, `yellow` (white near it), `red` (near orange), `dim`,
// `mirrored`. `--view`: `iphone`, `duo-closed`, `duo-open`, `ipad`. The
// pictures are private: nothing is written but screenshots, where asked.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { applyFaceTurns, SOLVED } from '@/lib/smart-cube/cube-state';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { filmedRecord, type FilmedSolve } from '@/lib/solve/video-solve';
import { FRAMES_PER_SECOND } from '@/lib/video-frames/frame-source';
import { CELLS, FACELET_FACES, SOLVED_FACELETS, turnFacelets, TURNS } from '@/lib/video-reader/cube-tables';
import { MOST_SEEN } from '@/lib/video-reader/face-pose';
import { fourPointMap } from '@/lib/video-reader/picture';
import { faceletsOf } from '@/lib/video-reader/reader';
import type * as ShownCube from './shown-cube.mts';

const args = process.argv.slice(2), option = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const folder = args.find((arg) => !arg.startsWith('--')), SHOTS = option('shots'), DARK = args.includes('--dark'), VIEW = option('view') ?? 'iphone', OF = option('of') ?? 'plain', SEED = Number(option('seed') ?? 1);
if (!folder) {
  console.error('usage: verify-camera-guide.mts <hand-over folder> [--seed=<n>] [--of=<light>] [--only=again] [--dark] [--view=<device>] [--shots=<dir>]');
  process.exit(1);
}
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const at = (...names: string[]) => join(resolve(folder), ...names);
let random = SEED * 7919;
const chance = () => (random = (random * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const pick = (n: number) => Math.floor(chance() * n);

// --- The camera's pictures

const TYPES = { int8: Int8Array, uint8: Uint8Array, float32: Float32Array };
const manifest = JSON.parse(readFileSync(at('golden', 'manifest.json'), 'utf8')) as { name: string; file: string; dtype: keyof typeof TYPES }[];
function numbers<T extends Int8Array | Uint8Array | Float32Array>(name: string): T {
  const { dtype, file } = manifest.find((entry) => entry.name === name)!, all = readFileSync(at('golden', file));
  return new TYPES[dtype](all.buffer.slice(all.byteOffset, all.byteOffset + all.length)) as T;
}
const corners = numbers<Float32Array>('Q'), states = numbers<Uint8Array>('state'), frames = states.length / 54, facing = numbers<Int8Array>('R');
const { createShownCube } = await import(new URL('./shown-cube.mts', import.meta.url).href) as typeof ShownCube;
const shown = createShownCube({ facing, logs: numbers('lp'), states, frames, second: FRAMES_PER_SECOND }, { byLight: false, long: 1.5, chance });
const files = JSON.parse(readFileSync(at('frames', 'times.json'), 'utf8')) as { file: string }[];

interface Pixels { data: Uint8ClampedArray; width: number; height: number }
const decoded = new Map<number, Promise<Pixels>>();
/** One of the video's frames; the last ones used are kept. */
function pixelsOf(frame: number): Promise<Pixels> {
  let its = decoded.get(frame);
  if (its) decoded.delete(frame);
  else its = sharp(at('frames', files[frame].file)).removeAlpha().raw().toBuffer({ resolveWithObject: true }).then(({ data, info: { width, height } }) => ({ data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), width, height }));
  decoded.set(frame, its);
  if (decoded.size > 150) decoded.delete(decoded.keys().next().value!);
  return its;
}
const SQUARE = [0, 0, 3, 0, 3, 3, 0, 3];
const cornersOf = (frame: number, place: number) => corners.subarray((frame * MOST_SEEN + place) * 8, (frame * MOST_SEEN + place + 1) * 8);
const mapped = (m: readonly number[], x: number, y: number) => { const w = m[6] * x + m[7] * y + m[8]; return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w]; };

/** `state` as the camera would see it on that frame. */
async function painted({ frame, tipped, salt }: ShownCube.View, state: Uint8Array): Promise<Pixels> {
  const { data, width, height } = await pixelsOf(frame), out = new Uint8ClampedArray(data), from = shown.sources(frame, state, tipped, salt);
  for (let place = 0; place < MOST_SEEN; place++) {
    if (!from[place * CELLS]) continue;
    const to = cornersOf(frame, place), square = fourPointMap(to, SQUARE), xs = [0, 2, 4, 6].map((i) => to[i]), ys = [1, 3, 5, 7].map((i) => to[i]);
    if (!square) continue;
    const their = await Promise.all(from.slice(place * CELLS, (place + 1) * CELLS).map(async (source) => {
      const [other, cell] = source!;
      return { same: other === frame && cell >= place * CELLS && cell < (place + 1) * CELLS && source === from[cell], cell: cell % CELLS, pixels: await pixelsOf(other), map: fourPointMap(SQUARE, cornersOf(other, Math.floor(cell / CELLS)))! };
    }));
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(height, Math.max(...ys)); y++) for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(width, Math.max(...xs)); x++) {
      const [u, v] = mapped(square, x, y);
      if (u < 0 || v < 0 || u >= 3 || v >= 3) continue;
      const { same, cell, pixels, map } = their[Math.floor(v) * 3 + Math.floor(u)];
      if (same) continue;
      const [sx, sy] = mapped(map, (cell % 3) + (u % 1), Math.floor(cell / 3) + (v % 1)), left = Math.max(0, Math.min(width - 2, Math.floor(sx))), top = Math.max(0, Math.min(height - 2, Math.floor(sy))), a = Math.min(1, Math.max(0, sx - left)), b = Math.min(1, Math.max(0, sy - top));
      for (let plane = 0; plane < 3; plane++) {
        const p = (top * width + left) * 3 + plane, d = pixels.data;
        out[(y * width + x) * 3 + plane] = (d[p] * (1 - a) + d[p + 3] * a) * (1 - b) + (d[p + width * 3] * (1 - a) + d[p + width * 3 + 3] * a) * b;
      }
    }
  }
  return { data: out, width, height };
}

const LIGHTS: Record<string, (r: number, g: number, b: number) => [number, number, number]> = {
  warm: (r, g, b) => [r * 1.12, g * 0.96, b * 0.62],
  yellow: (r, g, b) => [r * 1.05, g, b * 0.5],
  dim: (r, g, b) => [r * 0.45, g * 0.45, b * 0.45],
  /** The reds 9 degrees towards orange, as verify-read-state.mts has it. */
  red(r, g, b) {
    const most = Math.max(r, g, b), least = Math.min(r, g, b), range = most - least, hue = ((g - b) / range) * 60;
    if (r !== most || range <= 0.45 * most || hue >= 12 || hue <= -25) return [r, g, b];
    return hue + 9 >= 0 ? [r, least + (range * (hue + 9)) / 60, least] : [r, least, least - (range * (hue + 9)) / 60];
  },
};
assert.ok(OF === 'plain' || OF === 'mirrored' || LIGHTS[OF], `no such light: ${OF}`);
async function jpegOf({ data, width, height }: Pixels): Promise<string> {
  const light = LIGHTS[OF];
  let its = data;
  if (light) {
    its = new Uint8ClampedArray(data.length);
    for (let i = 0; i < data.length; i += 3) its.set(light(data[i], data[i + 1], data[i + 2]), i);
  }
  const picture = sharp(its, { raw: { width, height, channels: 3 } });
  return (await (OF === 'mirrored' ? picture.flop() : picture).jpeg({ quality: 92 }).toBuffer()).toString('base64');
}
const NOTHING: Pixels = { data: new Uint8ClampedArray(540 * 960 * 3).fill(110), width: 540, height: 960 };

// --- The page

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
const VIEWS: Record<string, { width: number; height: number }> = { iphone: { width: 390, height: 844 }, 'duo-closed': { width: 400, height: 560 }, 'duo-open': { width: 820, height: 590 }, ipad: { width: 834, height: 1194 } };
const golden = JSON.parse(readFileSync(at('golden', 'solve-auto.json'), 'utf8')) as Pick<FilmedSolve, 'scramble' | 'turns' | 'holds'>;
const wanted = filmedRecord({ ...golden, scrambleHolding: { top: 'white', front: 'green' } })!.record;
const same = (a: Uint8Array, b: Uint8Array) => a.every((colour, i) => colour === b[i]);
const target = faceletsOf(applyFaceTurns(SOLVED, golden.scramble));
const turned = (state: Uint8Array, turn: string) => turnFacelets(state, FACELET_FACES.indexOf(turn[0] as 'U') * 3 + ['', '2', "'"].indexOf(turn.slice(1)));
const undoing = (turn: string) => (turn.endsWith('2') ? turn : turn.endsWith("'") ? turn[0] : `${turn}'`);
const say = (line: string) => console.log(`${OF.padEnd(8)} ${line}`);

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: VIEWS[VIEW], deviceScaleFactor: 2, locale: 'ja-JP', serviceWorkers: 'block', colorScheme: DARK ? 'dark' : 'light' });
const page = await context.newPage(), errors: string[] = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => { if (/could not|failed/i.test(message.text()) && !/404/.test(message.text())) errors.push(message.text()); });
await page.addInitScript(() => {
  localStorage.setItem('pll-app:practice-settings:v1', JSON.stringify({ solves: { cfop: { inspection: false } } }));
  const canvas = Object.assign(document.createElement('canvas'), { width: 540, height: 960 }), picture = canvas.getContext('2d')!;
  let last: ImageBitmap | null = null;
  const draw = () => { if (last) picture.drawImage(last, 0, 0); else { picture.fillStyle = '#6e6e6e'; picture.fillRect(0, 0, 540, 960); } };
  Object.assign(window, { async cameraSees(jpeg: string) {
    last = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${jpeg}`)).blob());
    draw();
  } });
  navigator.mediaDevices.getUserMedia = async () => {
    draw();
    return canvas.captureStream(30);
  };
});

/** What the camera sees now, a frame every 1/15 s until the check ends. */
let next: () => Promise<Pixels> = async () => NOTHING, over = false;
const camera = (async () => {
  let due = performance.now();
  while (!over) {
    const jpeg = await jpegOf(await next());
    await page.waitForTimeout(Math.max(0, due - performance.now()));
    due = Math.max(due, performance.now() - 50) + 1000 / FRAMES_PER_SECOND;
    await page.evaluate((data) => (window as unknown as { cameraSees?: (jpeg: string) => Promise<void> }).cameraSees?.(data), jpeg).catch(() => {});
  }
})();

const views = shown.views();
let state: Uint8Array = SOLVED_FACELETS, pause = 0;
/** The cube as it is now, from one side after another; for `pause` frames it is out of sight. */
const showing = async (): Promise<Pixels> => {
  if (pause > 0) {
    pause--;
    return NOTHING;
  }
  const { value: view } = views.next();
  return view ? painted(view, state) : NOTHING;
};
const shot = async (what: string) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${what}-${VIEW}-${DARK ? 'dark' : 'light'}.png`) }); };
const status = () => page.locator('[data-ui="StatusLine"]').first().innerText().catch(() => '');
/** The panel's next turn, or the one to take back. */
const wants = () => page.evaluate(() => {
  const moves = document.querySelector('[data-ui="ScrambleMoves"]'), spans = [...(moves?.querySelectorAll('.absolute span') ?? [])].filter((span) => /underline/.test(span.className));
  return spans.map((span) => span.textContent!.trim()).join(' ');
});
const reading = () => page.evaluate(() => ({ on: document.querySelector('[data-ui="CameraSolve.cube"]')?.hasAttribute('data-reading') ?? true, sides: Number(document.querySelector('[data-ui="ReadCube"]')?.getAttribute('data-sides') ?? 0) }));
const until = async <T,>(what: string, ms: number, look: () => Promise<T | false | null | undefined | ''>): Promise<T> => {
  const since = performance.now();
  for (;;) {
    const found = await look();
    if (found) return found;
    assert.ok(performance.now() - since < ms, `${what}: not within ${ms / 1000} s; "${await status()}", wants "${await wants()}"`);
    await page.waitForTimeout(20);
  }
};
const seconds = (since: number) => ((performance.now() - since) / 1000).toFixed(1);
const scrambled = async () => (await page.getByText('スクランブルを確かめました。').count()) > 0;

/** Turned as the panel says, until the screen finds the scramble. */
async function goAlong(mistakes: boolean): Promise<string[]> {
  const made: string[] = [], late: number[] = [];
  let looked = '';
  for (let n = 0; !(await scrambled()); n++) {
    assert.ok(n < 60, 'it does not end');
    const turn = await until('the next turn', 20_000, async () => ((await scrambled()) ? 'none' : (await reading()).on ? '' : await wants()));
    if (turn === 'none') break;
    await page.waitForTimeout(250);
    if (await wants() !== turn) continue;
    looked = turn;
    if (n === 1) await shot('guided');
    if (mistakes && n === 4) {
      // The wrong one: the panel must ask for it back.
      const wrong = turn[0] === 'R' ? 'U' : 'R';
      state = turned(state, wrong);
      const back = await until('a wrong turn is told', 12_000, async () => { const now = await wants(); return now && now !== turn && now; });
      say(`a wrong ${wrong} for ${turn}: the panel asks for ${back}`);
      await shot('undo');
      if (back !== undoing(wrong)) continue;
      state = turned(state, back);
      await until('it is taken back', 12_000, async () => (await wants()) === turn);
      continue;
    }
    if (mistakes && n === 8) pause = 2 * FRAMES_PER_SECOND;
    for (const one of turn.split(' ')) state = turned(state, one);
    made.push(turn);
    const since = performance.now();
    await until(`${turn} is told`, 25_000, async () => (await scrambled()) || ((await wants()) !== looked && !(await reading()).on));
    late.push(performance.now() - since);
  }
  late.sort((a, b) => a - b);
  say(`${made.length} turns as the panel said: ${made.join(' ')}; told after ${(late[late.length >> 1] / 1000).toFixed(1)} s, ${(late[late.length - 1] / 1000).toFixed(1)} at most`);
  return made;
}

try {
  const base = await serve('out');
  await page.goto(`${base}/camera-solve/?scramble=${encodeURIComponent(golden.scramble)}`);
  await page.locator('[data-ui="CameraSolve.cube"]').waitFor({ timeout: 20_000 });
  await until('the camera is on', 20_000, async () => !(await page.getByText('カメラを準備しています').count()));
  await page.getByText('そろえなくても始められます。').waitFor({ timeout: 3000 });
  await shot('show');

  if (option('only') !== 'again') {
    // An unsolved cube, from one side after another.
    for (let i = 0; i < 25; i++) state = turnFacelets(state, pick(TURNS));
    const began = state;
    next = showing;
    let since = performance.now();
    await page.getByText('今の並びを読んでいます。').waitFor({ timeout: 4000 });
    say(`it says that the cube is being read after ${seconds(since)} s`);
    let most = 0;
    await until('the cube is read', 30_000, async () => {
      const { on, sides } = await reading();
      if (sides > most) {
        most = sides;
        if (sides === 2 || sides === 4) await shot(`read-${sides}`);
      }
      return !on;
    });
    say(`the cube is read after ${seconds(since)} s, ${most} sides shown as read`);
    await until('the way to the scramble', 10_000, wants);
    say(`the way to the scramble after ${seconds(since)} s`);
    const made = await goAlong(true);
    assert.ok(same(state, target), 'the cube is the scramble\'s');
    assert.ok(made.length > 5 && !same(began, target));
    await shot('ready');

    // The solve itself, as it was filmed.
    let frame = 0, playing = false;
    next = async () => { const its = await pixelsOf(frame); if (playing) frame = Math.min(frames - 1, frame + 1); return its; };
    await page.waitForTimeout(1500);
    assert.ok(await scrambled(), 'still the scramble');
    const cube = (await page.locator('[data-ui="CameraSolve.cube"]').boundingBox())!;
    await page.mouse.move(cube.x + cube.width / 2, cube.y + cube.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(450);
    await page.mouse.up();
    playing = true;
    since = performance.now();
    await until('the solve is over', 70_000, async () => frame === frames - 1);
    await page.waitForTimeout(500);
    await page.mouse.down();
    const byHand = performance.now() - since;
    await page.mouse.up();
    await page.getByText('読み取った手順は合っていますか').waitFor({ timeout: 90_000 });
    await page.getByRole('button', { name: '合っている' }).click();
    await page.getByText('手順も記録に残しました。').waitFor({ timeout: 5000 });
    const [record, ...others] = await page.evaluate(() => new Promise<SolveRecord[]>((resolve, reject) => {
      const opening = indexedDB.open('cfop-solves');
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const all = opening.result.transaction('solves').objectStore('solves').getAll();
        all.onsuccess = () => { opening.result.close(); resolve(all.result); };
      };
    }));
    assert.equal(others.length, 0);
    assert.deepEqual([record.event, record.timer, record.readFrom, record.scramble], ['cfop', 'hand', 'camera', golden.scramble]);
    assert.ok(Math.abs(record.ms - byHand) < 200, "the hand's time");
    const order = (turns: NonNullable<SolveRecord['turns']>) => turns.map(({ face, amount }) => `${face}${amount}`).join(' ');
    const ends = (turns: NonNullable<SolveRecord['turns']>) => turns.reduce((its, { face, amount }) => turned(its, `${face}${['', '', '2', "'"][amount]}`), target);
    assert.ok(same(ends(record.turns!), SOLVED_FACELETS), 'its turns solve the scramble');
    say(`in the records: ${(record.ms / 1000).toFixed(2)} s, ${record.turns!.length} turns (${wanted.turns!.length}), the same: ${order(record.turns!) === order(wanted.turns!)}`);
  }

  // On to the next: the cube is solved, and known to be.
  state = SOLVED_FACELETS;
  next = async () => pixelsOf(frames - 1);
  if (option('only') !== 'again') await page.getByRole('button', { name: /次/ }).last().click();
  let since = performance.now();
  await until('the solved cube is known again', 10_000, async () => !(await reading()).on && (await wants()));
  say(`after the solve, the cube is known ${seconds(since)} s after the scramble's screen came`);
  await page.waitForTimeout(500);
  next = showing;
  for (let n = 0; n < 4; n++) {
    const turn = await wants();
    state = turned(state, turn);
    await until(`${turn} is told`, 15_000, async () => (await wants()) !== turn && !(await reading()).on);
    await page.waitForTimeout(300);
  }
  // Behind another app for a while, the camera let go of; each time the cube is from another side.
  const known: number[] = [];
  for (let n = 0; n < (option('only') === 'again' ? 12 : 3); n++) {
    const before = await wants();
    await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForTimeout(500);
    await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
    since = performance.now();
    await until('the reader begins anew', 5000, async () => (await reading()).on || (await page.getByText('カメラを準備しています').count()) > 0);
    await until('the cube is known again', 20_000, async () => !(await reading()).on && (await wants()));
    known.push((performance.now() - since) / 1000);
    assert.equal(await wants(), before, 'the guide goes on from where it was');
  }
  known.sort((a, b) => a - b);
  say(`back in the app, the cube a scramble was left on is known after ${known.map((after) => after.toFixed(1)).join(', ')} s, and the guide goes on`);
  assert.deepEqual(errors, []);
} finally {
  over = true;
  await camera.catch(() => {});
  await browser.close();
}
console.log('verify-camera-guide: ok');
process.exit(0);
