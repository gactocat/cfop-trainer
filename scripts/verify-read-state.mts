// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-read-state.mts <folder> [--of=<light>] [--shows=<n>] [--seed=<n>] [--only=<part>]
//
// Which cube is in front of the camera, read from its sides with nothing
// known of it (src/lib/video-reader/read-state.ts), and the scramble guided
// from there. The folder is Cube Researcher's hand-over (verify-video-reader.mts):
// private, so CI does not run this, and no picture or number of it may be here.
//
// The sample solve tells the true state at every moment. `moments` begins at
// hundreds of them, turns, hands and all. `shows` takes its frames apart:
// a cube in a random state is shown from one side and then others, each cell
// one of the video's own cells of that colour where the network read it
// right, and left as it was misread where not (a fifth of them, in a fast
// solve: a finger, a turning layer), some with a turn while it is shown.
// `known` shows the cube last known, or one a turn or two from it. `guide`
// goes on from the state read along the route the app's solver gives, to the
// scramble. Whatever is told must be true, every time.
//
// `--of`: the frames first read by the networks as `mirrored`, `far100`,
// `far75` (px), `warm`, `yellow` (white near it), `red` (near orange) or
// `dim`; `cube1` to `cube5` another cube, whose red mostly reads as orange.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { applyFaceTurns, SOLVED, stateEquals, type CubeState } from '@/lib/smart-cube/cube-state';
import { toFrame } from '@/lib/smart-cube/holding';
import { needsRoute, withRoute, type CubeSolveSession } from '@/lib/smart-cube/solve-session';
import { FRAMES_PER_SECOND } from '@/lib/video-frames/frame-source';
import { followGuide, guideStates } from '@/lib/video-reader/camera-guide';
import { CELL_FACELET, CELLS, COLOURS, COMPOSE, FACELET_FACES, FACELETS, SOLVED_FACELETS, STANDINGS, turnFacelets, TURNS } from '@/lib/video-reader/cube-tables';
import { cameraOf, createPoseTracker, MOST_SEEN } from '@/lib/video-reader/face-pose';
import { createFaceFinder } from '@/lib/video-reader/find-faces';
import { createCubeFollower, type Followed } from '@/lib/video-reader/follow-cube';
import { createLikeliest } from '@/lib/video-reader/likeliest-cube';
import { flipPicture } from '@/lib/video-reader/live-reader';
import { openNetworks } from '@/lib/video-reader/networks';
import { withHalf, type AnyPicture, type Box, type Layer, type Picture } from '@/lib/video-reader/picture';
import { FRAME_COLOURS, FRAME_HUES, NO_HUE, readColours, soften } from '@/lib/video-reader/read-colours';
import { cubeStateOf, faceletsOf, scrambleTo } from '@/lib/video-reader/reader';
import { UNKNOWN } from '@/lib/video-reader/read-state';

const args = process.argv.slice(2), option = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const folder = args.find((arg) => !arg.startsWith('--'));
if (!folder) {
  console.error('usage: verify-read-state.mts <hand-over folder> [--of=<light>] [--shows=<n>] [--seed=<n>] [--only=<part>]');
  process.exit(1);
}
const at = (...names: string[]) => join(resolve(folder), ...names);
const OF = option('of') ?? 'sample', SHOWS = Number(option('shows') ?? 60), SEED = Number(option('seed') ?? 1);
const started = performance.now();
const say = (part: string, line: string) => console.log(`${`${Math.round((performance.now() - started) / 1000)} s`.padStart(5)} ${OF.padEnd(9)} ${part.padEnd(8)} ${line}`);
let random = SEED * 7919;
const chance = () => (random = (random * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const pick = (n: number) => Math.floor(chance() * n);

// --- The frames, as numbers

/** Each frame's faces, colours and hues, and the true state. */
interface Seen { facing: Int8Array; logs: Float32Array; hues: Float32Array; states: Uint8Array; frames: number; second: number }

const TYPES = { int8: Int8Array, uint8: Uint8Array, float32: Float32Array };
function numbers<T extends keyof typeof TYPES>(dtype: T, ...file: string[]): InstanceType<(typeof TYPES)[T]> {
  const all = readFileSync(at(...file));
  return new TYPES[dtype](all.buffer.slice(all.byteOffset, all.byteOffset + all.length)) as InstanceType<(typeof TYPES)[T]>;
}
const manifest = JSON.parse(readFileSync(at('golden', 'manifest.json'), 'utf8')) as { name: string; file: string; dtype: keyof typeof TYPES }[];
const golden = (name: string) => { const { dtype, file } = manifest.find((entry) => entry.name === name)!; return numbers(dtype, 'golden', file); };

async function seenAs(name: string): Promise<Seen> {
  if (name.startsWith('cube')) {
    // 30 frames a second; the app reads every other one.
    const of = ['golden-red-orange', name.slice(4)], hsv = numbers('float32', ...of, 'hsv.bin'), size = hsv.length / (FRAME_HUES * 3), frames = size >> 1;
    const everyOther = <A extends Int8Array | Uint8Array | Float32Array>(values: A): A => { const each = values.length / size; return values.filter((_, i) => Math.floor(i / each) % 2 === 0).subarray(0, frames * each) as A; };
    return {
      facing: everyOther(numbers('int8', ...of, 'R.bin')), logs: everyOther(numbers('float32', ...of, 'lp.bin')),
      hues: everyOther(Float32Array.from({ length: hsv.length / 3 }, (_, i) => (hsv[i * 3 + 1] >= 120 ? hsv[i * 3] : NO_HUE))),
      states: everyOther(numbers('uint8', ...of, 'state.bin')), frames, second: FRAMES_PER_SECOND,
    };
  }
  const states = golden('state') as Uint8Array, frames = states.length / FACELETS;
  if (name === 'sample') return { facing: golden('R') as Int8Array, logs: golden('lp') as Float32Array, hues: new Float32Array(frames * FRAME_HUES).fill(NO_HUE), states, frames, second: FRAMES_PER_SECOND };
  return { ...await throughNetworks(name), states, frames, second: FRAMES_PER_SECOND };
}

const LIGHTS: Record<string, (r: number, g: number, b: number) => [number, number, number]> = {
  warm: (r, g, b) => [r * 1.12, g * 0.96, b * 0.62],
  yellow: (r, g, b) => [r * 1.05, g, b * 0.5],
  dim: (r, g, b) => [r * 0.45, g * 0.45, b * 0.45],
  /** The reds 9 degrees towards orange. */
  red(r, g, b) {
    const most = Math.max(r, g, b), least = Math.min(r, g, b), range = most - least, hue = ((g - b) / range) * 60;
    if (r !== most || range <= 0.45 * most || hue >= 12 || hue <= -25) return [r, g, b];
    return hue + 9 >= 0 ? [r, least + (range * (hue + 9)) / 60, least] : [r, least, least - (range * (hue + 9)) / 60];
  },
};
/** The cube's longer side in the sample (px), as verify-video-reader.mts's `--far` has it. */
const CUBE = 247;

async function throughNetworks(name: string) {
  const require = createRequire(import.meta.url), px = Number(/^far(\d+)$/.exec(name)?.[1] ?? 0), light = LIGHTS[name];
  assert.ok(px || light || name === 'mirrored', `no such light: ${name}`);
  const nets = await openNetworks({ find: readFileSync(at('models', 'quad.onnx')), colours: readFileSync(at('models', 'cell.onnx')), wasm: readFileSync(require.resolve('onnxruntime-web/ort-wasm-simd-threaded.wasm')) });
  const files = JSON.parse(readFileSync(at('frames', 'times.json'), 'utf8')) as { file: string }[];
  const facing = new Int8Array(files.length * MOST_SEEN).fill(-1), logs = new Float32Array(files.length * FRAME_COLOURS), hues = new Float32Array(files.length * FRAME_HUES);
  let finder: ReturnType<typeof createFaceFinder> | null = null, tracker: ReturnType<typeof createPoseTracker> | null = null, box: Box | null = null;
  for (const [frame, { file }] of files.entries()) {
    const { data, info } = await sharp(at('frames', file)).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), { width, height } = info;
    if (light) for (let i = 0; i < data.length; i += 4) light(data[i], data[i + 1], data[i + 2]).forEach((value, plane) => { data[i + plane] = Math.min(255, value); });
    const picture: AnyPicture = px ? await fartherAway({ width, height, data }, px, box) : { width, height, data };
    if (name === 'mirrored') flipPicture(picture);
    const ready = px ? picture : withHalf(picture as Picture);
    finder ??= createFaceFinder(nets, 2, null);
    tracker ??= createPoseTracker(cameraOf(picture.width, picture.height, px ? (cameraOf(width, height).focal * px) / CUBE : undefined));
    const { faces } = tracker.next((await finder.next(ready)).faces), theirs = new Float32Array(FRAME_HUES);
    box = finder.following();
    faces.forEach((face, place) => { facing[frame * MOST_SEEN + place] = face.facing; });
    logs.set(await readColours(nets, ready, faces, theirs), frame * FRAME_COLOURS);
    hues.set(theirs, frame * FRAME_HUES);
  }
  await nets.release();
  return { facing, logs, hues };
}
/** The cube `px` long in a larger picture, which comes small, with the part round the cube as it is. */
async function fartherAway({ width, height, data }: Picture, px: number, box: Box | null): Promise<AnyPicture> {
  const [wide, tall] = [1512, 2016], w = Math.round((width * px) / CUBE / 2) * 2, h = Math.round((height * px) / CUBE / 2) * 2, left = Math.floor((wide - w) / 2), top = Math.floor((tall - h) / 2);
  const whole = sharp(await sharp(data, { raw: { width, height, channels: 4 } }).resize(w, h, { fit: 'fill' }).extend({ left, right: wide - w - left, top, bottom: tall - h - top, extendWith: 'copy' }).raw().toBuffer(), { raw: { width: wide, height: tall, channels: 4 } });
  const layers: Layer[] = [{ x: 0, y: 0, scale: 2.1, picture: { width: 720, height: 960, data: await whole.clone().resize(720, 960, { fit: 'fill' }).raw().toBuffer() } }];
  if (box) {
    const side = Math.min(wide, Math.round(Math.max(480, box.side * 2.6))), out = Math.min(side, 640), corner = (middle: number, length: number) => Math.round(Math.max(0, Math.min(length - side, middle - side / 2))), x = corner(box.x, wide), y = corner(box.y, tall);
    layers.push({ x, y, scale: side / out, picture: { width: out, height: out, data: await whole.clone().extract({ left: x, top: y, width: side, height: side }).resize(out, out, { fit: 'fill' }).raw().toBuffer() } });
  }
  return { width: wide, height: tall, layers };
}

const seen = await seenAs(OF), { facing, logs, hues, states, frames, second } = seen;
const PLACES = MOST_SEEN * CELLS, softened = soften(logs);
const stateAt = (frame: number) => states.subarray(frame * FACELETS, (frame + 1) * FACELETS);
const same = (a: Uint8Array, b: Uint8Array) => a.every((colour, i) => colour === b[i]);
const facesOn = (frame: number) => facing.subarray(frame * MOST_SEEN, (frame + 1) * MOST_SEEN).filter((face) => face >= 0).length;
const facelet = (standing: number, frame: number, cell: number) => CELL_FACELET[COMPOSE[standing * STANDINGS + facing[frame * MOST_SEEN + Math.floor(cell / CELLS)]] * CELLS + (cell % CELLS)];
/** How the cube stood on each frame, by the true state; -1 without a face. */
const stood = Int8Array.from({ length: frames }, (_, frame) => {
  let best = -1, most = -Infinity;
  if (facesOn(frame)) for (let standing = 0; standing < STANDINGS; standing++) {
    let sum = 0;
    for (let cell = 0; cell < PLACES; cell++) if (facing[frame * MOST_SEEN + Math.floor(cell / CELLS)] >= 0) sum += softened[frame * FRAME_COLOURS + cell * COLOURS + stateAt(frame)[facelet(standing, frame, cell)]];
    if (sum > most) [best, most] = [standing, sum];
  }
  return best;
});
const within = (values: number[], part: number) => { const sorted = [...values].sort((a, b) => a - b); return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))] : NaN; };
const spread = (values: number[]) => `${within(values, 0.5).toFixed(1)} s, 90 % within ${within(values, 0.9).toFixed(1)}`;

// --- Frames of a cube in any state, made of the video's own

/** The video's cells of each colour, by the frame they are on, and how many were read as another. */
const cellsOf = Array.from({ length: COLOURS }, () => new Map<number, number[]>());
let cells = 0, misread = 0;
const likeliestOn = (frame: number, cell: number) => { const own = logs.subarray(frame * FRAME_COLOURS + cell * COLOURS, frame * FRAME_COLOURS + (cell + 1) * COLOURS); return own.indexOf(Math.max(...own)); };
/** A colour taken for another by the light, not by what lies on it: then every cell of it is as good as another. */
const byLight = OF.startsWith('cube') || OF === 'red';
for (let frame = 0; frame < frames; frame++) if (stood[frame] >= 0) for (let cell = 0; cell < PLACES; cell++) {
  if (facing[frame * MOST_SEEN + Math.floor(cell / CELLS)] < 0) continue;
  const colour = stateAt(frame)[facelet(stood[frame], frame, cell)], right = likeliestOn(frame, cell) === colour;
  cells++;
  if (!right) misread++;
  if (right || byLight) cellsOf[colour].set(frame, [...(cellsOf[colour].get(frame) ?? []), cell]);
}
/** Frames looked at from one side in one show, on which the cube stood the same way, or was not seen well for a moment. */
const LONG = Math.round((OF.startsWith('cube') ? 1 : 1.5) * second);
const runs = Array.from({ length: frames - LONG }, (_, from) => from).filter((from) => facesOn(from) >= 2 && Array.from({ length: LONG }, (_, i) => from + i).every((frame, i) => (facesOn(frame) >= 2 || i % 3) && (stood[frame] === stood[from] || facesOn(frame) < 2)));

type Shown = { facing: Int8Array; logs: Float32Array; hues: Float32Array };
const NOTHING: Shown = { facing: new Int8Array(MOST_SEEN).fill(-1), logs: new Float32Array(FRAME_COLOURS), hues: new Float32Array(FRAME_HUES).fill(NO_HUE) };
/** `state` as it would be on that frame, tipped over by `tipped`. */
function shownOn(frame: number, state: Uint8Array, tipped: number, salt: number): Shown {
  const out: Shown = { facing: facing.slice(frame * MOST_SEEN, (frame + 1) * MOST_SEEN), logs: new Float32Array(FRAME_COLOURS), hues: new Float32Array(FRAME_HUES).fill(NO_HUE) };
  for (let cell = 0; cell < PLACES; cell++) {
    if (out.facing[Math.floor(cell / CELLS)] < 0) continue;
    const was = stateAt(frame)[facelet(stood[frame], frame, cell)], wanted = state[facelet(COMPOSE[tipped * STANDINGS + stood[frame]], frame, cell)];
    let from = [frame, cell];
    if (was !== wanted && (byLight || likeliestOn(frame, cell) === was)) for (let away = 0; ; away++) {
      const near = [frame + away, frame - away].find((other) => cellsOf[wanted].has(other));
      if (near === undefined) continue;
      const theirs = cellsOf[wanted].get(near)!;
      from = [near, theirs[(cell * 7 + salt) % theirs.length]];
      break;
    }
    const start = from[0] * FRAME_COLOURS + from[1] * COLOURS;
    out.logs.set(logs.subarray(start, start + COLOURS), cell * COLOURS);
    out.hues[cell] = hues[from[0] * FRAME_HUES + from[1]];
  }
  return out;
}
const sidesOf = (frame: number, tipped: number) => [0, 1, 2].filter((place) => facing[frame * MOST_SEEN + place] >= 0).map((place) => Math.floor(facelet(COMPOSE[tipped * STANDINGS + stood[frame]], frame, place * CELLS) / CELLS));
/** One side of the cube after another, in any order, each after the next out of sight for a moment. */
function* views() {
  const shown = new Set<number>();
  for (let salt = 0; ; salt++) {
    const run = runs[pick(runs.length)], news = (tipped: number) => sidesOf(run, tipped).filter((side) => !shown.has(side)).length;
    // As anyone does who is asked for the other sides.
    const ways = Array.from({ length: STANDINGS }, (_, tipped) => tipped), most = salt % 2 ? Math.max(...ways.map(news)) : 0, may = ways.filter((tipped) => news(tipped) >= most), tipped = may[pick(may.length)];
    for (let i = Math.round((0.2 + chance() * 0.4) * second); i > 0; i--) yield null;
    for (let i = 0; i < LONG; i++) {
      if (stood[run + i] < 0) {
        yield null;
        continue;
      }
      sidesOf(run + i, tipped).forEach((side) => shown.add(side));
      yield { frame: run + i, tipped, salt, sides: shown.size, i };
    }
  }
}
const anyState = (): Uint8Array => { let state: Uint8Array = SOLVED_FACELETS; for (let i = 0; i < 25; i++) state = turnFacelets(state, pick(TURNS)); return state; };
const look = (follower: ReturnType<typeof createCubeFollower>, { facing, logs, hues }: Shown) => follower.next(facing, follower.likelihoodsOf(facing, { logs, hues }), { logs, hues });

// --- The parts

/** The exact search: a cube seen clearly is itself, even with a side hidden unless another looks the same; and from misread sides none fits better than what it gives. */
function cubes() {
  const likeliest = createLikeliest(), of = (state: Uint8Array, values: Float32Array) => state.reduce((sum, colour, i) => sum + (i % CELLS === 4 ? 0 : values[i * COLOURS + colour]), 0);
  let alike = 0;
  for (let n = 0; n < 300; n++) {
    const state = anyState(), hidden = n % 3 === 1 ? pick(6) : -1, values = new Float32Array(FACELETS * COLOURS);
    for (let i = 0; i < FACELETS; i++) {
      if (Math.floor(i / CELLS) === hidden) continue;
      const told = n % 3 === 2 && i % CELLS !== 4 && chance() < 0.1 ? pick(COLOURS) : state[i];
      for (let colour = 0; colour < COLOURS; colour++) values[i * COLOURS + colour] = colour === told ? 0 : -3 - 3 * chance();
    }
    const [best, second] = likeliest(values), lead = best.score - second.score;
    assert.ok(lead >= 0 && !same(best.facelets, second.facelets));
    for (const { facelets, score } of [best, second]) {
      assert.ok(Math.abs(of(facelets, values) - score) < 1e-3, 'its score');
      // The solver takes its time.
      if (n % 30 === 0) assert.ok(stateEquals(applyFaceTurns(SOLVED, scrambleTo(facelets)), cubeStateOf(facelets)!), 'a cube that can be');
    }
    if (n % 3 === 2) assert.ok(best.score >= of(state, values) - 1e-3, 'none fits better');
    else if (lead < 1) alike++;
    else assert.ok(same(best.facelets, state), 'another cube than the one seen');
  }
  assert.ok(alike < 20);
  say('cubes', `300 cubes: each told by its sides, but ${alike} of the 100 with a side hidden, which could be another and have no lead; none fits misread sides better than the one found`);
}

interface Tally { found: number; none: number; seconds: number[]; after: number[]; sides: number[]; ms: number[] }
const tally = (): Tally => ({ found: 0, none: 0, seconds: [], after: [], sides: [], ms: [] });
const tell = (part: string, what: string, { found, none, seconds, after, sides, ms }: Tally) => say(part, `${what}: ${found} of ${found + none} told, none wrong; after ${spread(seconds)}${after.length ? `; ${spread(after)} after the last side` : ''}${sides.length ? `; ${within(sides, 0.5)} sides seen` : ''}; ${within(ms, 0.5).toFixed(1)} ms a frame, 95 % within ${within(ms, 0.95).toFixed(1)}`);

/** Shows of cubes, for ten seconds each. `turning`: how many of the views have a turn in them. `known`: turns made since the cube was last known. */
function shows(what: string, count: number, { turning = 0, known }: { turning?: number; known?: number } = {}) {
  const result = tally();
  for (let n = 0; n < count; n++) {
    let state = anyState(), was = state;
    for (let i = 0; i < (known ?? 0); i++) was = turnFacelets(was, pick(TURNS));
    const follower = createCubeFollower(known === undefined ? null : was), been = [state];
    let first: number | null = null, all: number | null = null, sides = 0, turnAt = -1, turnedAt = -Infinity, told = false, index = 0;
    for (const view of views()) {
      if (++index > 10 * second) break;
      if (view?.i === 0) turnAt = chance() < turning ? pick(LONG) : -1;
      if (view && turnAt >= 0 && view.i >= turnAt) {
        turnAt = -1;
        turnedAt = index;
        been.push(state = turnFacelets(state, pick(TURNS)));
      }
      if (view) {
        first ??= index;
        ({ sides } = view);
        if (sides === 6) all ??= index;
      }
      const since = performance.now(), cube = look(follower, view ? shownOn(view.frame, state, view.tipped, view.salt) : NOTHING);
      result.ms.push(performance.now() - since);
      if (!cube.found) continue;
      // A turn made just now may not be seen yet: the follower tells it next.
      assert.ok(same(cube.facelets!, state) || (been.length > 1 && same(cube.facelets!, been.at(-2)!) && index - turnedAt < second), `${what}, show ${n}: told a cube it is not, ${cube.facelets!.filter((colour, i) => colour !== state[i]).length} facelets off${same(cube.facelets!, was) ? ', the one last known' : ''}, after ${index} frames, ${sides} sides`);
      told = true;
      result.seconds.push((index - first!) / second);
      if (all !== null) result.after.push((index - all) / second);
      result.sides.push(sides);
      break;
    }
    if (told) result.found++;
    else result.none++;
  }
  tell('shows', what, result);
  return result;
}

/** From many moments of the solve, played on and, as a scramble, backwards; then followed for three seconds. */
function moments() {
  for (const way of [1, -1]) {
    const result = tally(), step = Math.max(1, Math.round((frames - 2 * second) / 100));
    let solved = 0, turned = 0;
    for (let start = 0; start < frames - 2 * second; start += step) {
      const follower = createCubeFollower(), on = (i: number) => (way > 0 ? start + i : frames - 1 - start - i);
      let told: number | null = null, sides = 0, turns = 0;
      for (let i = 0; i < Math.min(frames - start, (told ?? 20 * second) + 3 * second); i++) {
        const frame = on(i), since = performance.now();
        const face = facing.subarray(frame * MOST_SEEN, (frame + 1) * MOST_SEEN), colours = { logs: logs.subarray(frame * FRAME_COLOURS, (frame + 1) * FRAME_COLOURS), hues: hues.subarray(frame * FRAME_HUES, (frame + 1) * FRAME_HUES) };
        const cube: Followed = follower.next(face, follower.likelihoodsOf(face, colours), colours);
        if (told === null) result.ms.push(performance.now() - since);
        if (i && !same(stateAt(frame), stateAt(on(i - 1)))) turns++;
        if (cube.read) sides = Math.max(sides, Array.from({ length: 6 }, (_, face) => cube.read!.subarray(face * CELLS, (face + 1) * CELLS).filter((colour) => colour !== UNKNOWN).length).filter((count) => count > CELLS / 2).length);
        if (!cube.found && !cube.turns.length) continue;
        // Turns come late, and one is seen a few frames before the reference puts it.
        const near = Array.from({ length: Math.round(2 * second) + 5 }, (_, late) => i - late + 4).filter((other) => other >= 0 && start + other < frames).some((other) => same(cube.facelets!, stateAt(on(other))));
        assert.ok(near, `moment ${start}${way < 0 ? ' backwards' : ''}: on frame ${i} a cube it is not`);
        if (told !== null || !cube.found) continue;
        told = i;
        if (same(cube.facelets!, SOLVED_FACELETS)) solved++;
        turned += turns;
        result.seconds.push(i / second);
        result.sides.push(sides);
      }
      if (told === null) result.none++;
      else result.found++;
    }
    tell('moments', `${way > 0 ? 'the solve' : 'the solve backwards'}, ${solved} of them told once it was solved, ${(turned / Math.max(1, result.found)).toFixed(0)} turns made meanwhile`, result);
  }
}

/** Read, then guided along the solver's route, a turn every half second, a third of them seen from another side. */
function guide(count: number) {
  const holding = toFrame('white-green'), late: number[] = [];
  let turns = 0, lost = 0, early = 0;
  for (let n = 0; n < count; n++) {
    let state = anyState();
    const scramble = scrambleTo(anyState()), target = applyFaceTurns(SOLVED, scramble), follower = createCubeFollower();
    let session: CubeSolveSession | null = null, plan: string[] = [], made = 0, turnedAt = 0, wasLost = false;
    let cube: CubeState | null = null;
    const follow = (seen: Followed, index: number) => {
      const next = followGuide(session, seen, scramble, holding);
      if (!next || next === session) return;
      session = next;
      if (!same(faceletsOf(session.state), state) && !(cube && stateEquals(session.state, cube))) {
        // For a moment, half of the turn just made or the next one before it is: the follower's, on frames harder than a video's (verify-video-reader.mts, --guide, has none).
        const about = [plan[made - 1], plan[made]].filter(Boolean).flatMap((turn) => ['', '2', "'"].map((amount) => turnFacelets(state, FACELET_FACES.indexOf(turn[0] as 'U') * 3 + ['', '2', "'"].indexOf(amount))));
        assert.ok(about.some((near) => same(near, faceletsOf(session!.state))), `guide ${n}: at a state the cube is not in`);
        early++;
        return;
      }
      if (needsRoute(session)) {
        // From the cube back to solved, and on to the scramble.
        const back = scrambleTo(faceletsOf(session.state)).split(' ').filter(Boolean).reverse().map((turn) => (turn.endsWith('2') ? turn : turn.endsWith("'") ? turn[0] : `${turn}'`));
        plan = [...back, ...scramble.split(' ')];
        made = 0;
        session = withRoute(session, session.state, plan.join(' '));
        assert.ok(!needsRoute(session), 'the route leads to the scramble');
        turnedAt = index;
      } else if (made && stateEquals(applyFaceTurns(cube!, plan[made - 1]), session.state)) late.push((index - turnedAt) / second);
      follower.expect(guideStates(session).map(faceletsOf));
    };
    let index = 0;
    const all = views();
    let { value: view } = all.next() as { value: { frame: number; tipped: number; salt: number } | null };
    for (; index < 60 * second; index++) {
      // Once it goes along, the sides change now and then, as a hand turns the cube.
      if (!session || index % Math.round(1.5 * second) < LONG / 3 || index % 3) ({ value: view } = all.next() as { value: typeof view });
      const seen = look(follower, view ? shownOn(view.frame, state, view.tipped, view.salt) : NOTHING);
      if (seen.phase === 'lost' && !wasLost) lost++;
      wasLost = seen.phase === 'lost';
      follow(seen, index);
      const now: CubeSolveSession | null = session;
      if (!now) continue;
      const { state: guided } = now as CubeSolveSession;
      if (made >= plan.length && stateEquals(guided, target)) break;
      if (made < plan.length && index - turnedAt >= second / 2 && same(faceletsOf(guided), state)) {
        cube = guided;
        state = faceletsOf(applyFaceTurns(guided, plan[made++]));
        turnedAt = index;
        turns++;
      }
    }
    assert.ok(session && stateEquals((session as CubeSolveSession).state, target), `guide ${n}: not at the scramble after ${made} of ${plan.length} turns`);
    assert.ok(same(state, faceletsOf(target)), `guide ${n}: the route's end is the scramble`);
  }
  say('guide', `${count} unsolved cubes guided to a scramble, ${turns} turns, each told ${spread(late)}; ${early} for a moment before they were whole; lost ${lost} times and found again; every route ended at the scramble`);
}

say('frames', `${frames}, ${((100 * misread) / cells).toFixed(0)} % of the cells read as another colour; ${runs.length} views for the shows`);
const PARTS: Record<string, () => void> = {
  cubes,
  shows: () => {
    const still = shows('still', SHOWS), turned = shows('a turn in every third view', SHOWS, { turning: 0.33 });
    if (OF === 'sample') assert.ok(still.found >= SHOWS * 0.85 && turned.found >= SHOWS * 0.85 && within(still.after, 0.5) <= 1.5);
  },
  known: () => {
    const known = shows('the cube last known', SHOWS, { known: 0 });
    if (OF === 'sample') assert.ok(within(known.seconds, 0.5) <= 1);
    shows('a turn on from the one last known', SHOWS, { known: 1 });
    shows('two turns on', SHOWS, { known: 2 });
  },
  moments,
  guide: () => guide(Math.ceil(SHOWS / 6)),
};
for (const [name, part] of Object.entries(PARTS)) if (!option('only') || option('only') === name) part();
assert.equal(FACELET_FACES.length, 6);
console.log('verify-read-state: ok');
