// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-video-reader.mts <folder> [--steps | --chain | --live | --live-behind | --live-mirrored | --missed | --small[=<part>:<short side>]]
//
// The video reader (src/lib/video-reader) against the reference it was
// ported from. The folder is Cube Researcher's hand-over, which holds a
// private video's frames, the networks and what the reference gave at each
// step; none of it may ever be in this repository, so CI does not run this.
// Each step is given the reference's own input and must give its output;
// then the whole chain runs on the frames and must give the reference's
// solve (see MOST_OFF_MS for how near in time).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { applyFaceTurns, SOLVED, stateEquals } from '@/lib/smart-cube/cube-state';
import { FRAMES_PER_SECOND } from '@/lib/video-frames/frame-source';
import { colourFit, DOUBTFUL_FIT } from '@/lib/video-reader/colour-fit';
import { CELL_FACELET, COMPOSE, FACELETS, INVERSE, isFar, ROTATION, SOLVED_FACELETS, STANDINGS, TURN_FROM, TURNS, turnFacelets } from '@/lib/video-reader/cube-tables';
import { dropUnseenTurns, statesOf, turnsOf } from '@/lib/video-reader/drop-turns';
import { cameraOf, createPoseTracker } from '@/lib/video-reader/face-pose';
import { facesIn, searchBoxes, searchScore, type FoundFace } from '@/lib/video-reader/find-faces';
import { crossMade, holdPath, solverView } from '@/lib/video-reader/how-held';
import { angleBetween, multiply3, transpose3, type Mat3 } from '@/lib/video-reader/linear';
import { FACE_SIDE, FIND_SIDE, openNetworks, type Networks } from '@/lib/video-reader/networks';
import { cutBox, cutMapped, fourPointMap, type Picture } from '@/lib/video-reader/picture';
import { logLikelihoods, soften } from '@/lib/video-reader/read-colours';
import { createReader, cubeStateOf, endsSolved, type ReadSolve } from '@/lib/video-reader/reader';
import { searchTurns, timeTurns } from '@/lib/video-reader/search-turns';
import { KEPT_STATES } from '@/lib/video-reader/state-beam';
import { createLiveReader, flipPicture } from '@/lib/video-reader/live-reader';
import { createCubeTracker, createStopWatch, MOVED, SOLVED_FRAMES, SOLVED_MARGIN } from '@/lib/video-reader/track-cube';
import { writeSolve } from '@/lib/video-reader/write-solve';

const args = process.argv.slice(2);
const folder = args.find((arg) => !arg.startsWith('--'));
if (!folder) {
  console.error('usage: verify-video-reader.mts <hand-over folder> [--steps | --chain | --live | --live-behind | --live-mirrored | --missed | --small[=<part>:<short side>]]');
  process.exit(1);
}
const at = (...names: string[]) => join(resolve(folder), ...names);
const json = <T,>(...names: string[]) => JSON.parse(readFileSync(at(...names), 'utf8')) as T;

// --- What the reference gave

const TYPES = { int8: Int8Array, uint8: Uint8Array, float32: Float32Array, float64: Float64Array };
const manifest = json<{ name: string; file: string; dtype: keyof typeof TYPES; shape: number[] }[]>('golden', 'manifest.json');
function golden<T extends keyof typeof TYPES>(name: string, dtype: T): InstanceType<(typeof TYPES)[T]> {
  const entry = manifest.find((m) => m.name === name)!;
  assert.equal(entry.dtype, dtype, `${name} is ${entry.dtype}`);
  const file = readFileSync(at('golden', entry.file));
  return new TYPES[dtype](file.buffer.slice(file.byteOffset, file.byteOffset + file.length)) as InstanceType<(typeof TYPES)[T]>;
}
type Solve = { scramble: string; turns: { face: string; amount: number; t: number }[]; holds: { t: number; holding: { top: string; front: string } }[]; notation: string };
const wanted = json<Solve>('golden', 'solve-auto.json');
const times = json<{ file: string; time: number }[]>('frames', 'times.json');
const T = times.length;
/** The reference timed its solve by counting frames, not by their own times. */
const evenly = times.map((_, i) => i / FRAMES_PER_SECOND);

async function picture(...names: string[]): Promise<Picture> {
  const { data, info } = await sharp(at(...names)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

const off = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  assert.equal(a.length, b.length);
  let most = 0;
  for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(a[i] - b[i]));
  return most;
};
const differing = (a: ArrayLike<number>, b: ArrayLike<number>) => Array.from(a).filter((v, i) => v !== b[i]).length;
const say = (name: string, line: string) => console.log(`${name.padEnd(9)} ${line}`);
const small = (value: number) => value.toExponential(1);
const timed = <R,>(work: () => R): [R, string] => {
  const since = performance.now();
  const result = work();
  return [result, `${Math.round(performance.now() - since)} ms`];
};

async function networks(): Promise<Networks> {
  const wasm = createRequire(import.meta.url).resolve('onnxruntime-web/ort-wasm-simd-threaded.wasm');
  return openNetworks({ find: readFileSync(at('models', 'quad.onnx')), colours: readFileSync(at('models', 'cell.onnx')), wasm: readFileSync(wasm) });
}

// --- Each step on the reference's input

async function steps(nets: Networks) {
  const tables = json<{ MOVE: number[][]; CELL: number[][]; MUL: number[][]; FAR: number[][] }>('golden', 'tables.json');
  assert.deepEqual([...TURN_FROM], tables.MOVE.flat());
  assert.deepEqual([...CELL_FACELET], tables.CELL.flat());
  assert.deepEqual([...COMPOSE], tables.MUL.flat());
  assert.deepEqual(Array.from({ length: STANDINGS ** 2 }, (_, i) => Number(isFar(Math.floor(i / STANDINGS), i % STANDINGS))), tables.FAR.flat());
  say('tables', `${TURNS} turns, ${STANDINGS} standings: the same`);

  const sample = json<{ frames: number[]; search_frame0: { boxes: number[][]; scores: number[]; best: number }; peaks: { score: number; corners: number[][] }[][] }>('golden', 'sample.json');
  const pictures = await Promise.all(sample.frames.map((frame) => picture('golden', 'frames_png', `${String(frame).padStart(5, '0')}.png`)));
  const box = golden('box', 'float64'), findIn = golden('quad_in', 'float32'), findOut = golden('quad_out', 'float32');
  const square = 3 * FIND_SIDE ** 2;
  let cut = 0, net = 0, corner = 0, score = 0;
  for (const [i, frame] of sample.frames.entries()) {
    const input = new Float32Array(square), want = findIn.subarray(i * square, (i + 1) * square);
    cutBox(pictures[i], { x: box[frame * 3], y: box[frame * 3 + 1], side: box[frame * 3 + 2] }, FIND_SIDE, 'rgb', input);
    cut = Math.max(cut, off(input, want));
    const out = findOut.subarray(i * findOut.length / pictures.length, (i + 1) * findOut.length / pictures.length);
    net = Math.max(net, off(await nets.find(want.slice()), out));
    const faces = facesIn(out, 0.25);
    assert.equal(faces.length, sample.peaks[i].length, `faces in frame ${frame}`);
    faces.forEach((face, j) => {
      corner = Math.max(corner, off(face.corners, sample.peaks[i][j].corners.flat()));
      score = Math.max(score, Math.abs(face.score - sample.peaks[i][j].score));
    });
  }
  say('1 faces', `${pictures.length} frames: squares within ${small(cut)}, network ${small(net)}, corners ${small(corner)} px, scores ${small(score)}`);
  assert.ok(cut < 1e-4 && net < 1e-4 && corner < 1e-3 && score < 1e-4);

  const first = await picture('golden', 'frames_png', '00000.png');
  const boxes = searchBoxes(first.width, first.height);
  assert.ok(off(boxes.flatMap(({ x, y, side }) => [x, y, side]), sample.search_frame0.boxes.flat()) < 1e-6);
  const scores: number[] = [];
  for (const place of boxes) {
    const input = new Float32Array(square);
    cutBox(first, place, FIND_SIDE, 'rgb', input);
    scores.push(searchScore(facesIn(await nets.find(input), 0.35)));
  }
  say('1 search', `${boxes.length} squares: scores within ${small(off(scores, sample.search_frame0.scores))}, the same one best`);
  assert.ok(off(scores, sample.search_frame0.scores) < 1e-4);
  assert.equal(scores.indexOf(Math.max(...scores)), sample.search_frame0.best);

  const det = golden('det', 'float32'), facing = golden('R', 'int8'), corners = golden('Q', 'float32'), pose = golden('P', 'float64');
  const tracker = createPoseTracker(cameraOf(first.width, first.height));
  let worst = 0, wrong = 0, moved = 0;
  const [, poseTime] = timed(() => {
    for (let frame = 0; frame < T; frame++) {
      const found: FoundFace[] = Array.from({ length: 4 }, (_, i) => det.subarray((frame * 4 + i) * 17, (frame * 4 + i + 1) * 17))
        .map((d) => ({ score: d[0], corners: Float64Array.of(d[5], d[6], d[8], d[9], d[11], d[12], d[14], d[15]) }));
      const cube = tracker.next(found);
      for (let place = 0; place < 3; place++) {
        const face = cube.faces[place];
        if ((face?.facing ?? -1) !== facing[frame * 3 + place]) wrong++;
        else if (face) moved = Math.max(moved, off(face.corners, corners.subarray((frame * 3 + place) * 8, (frame * 3 + place + 1) * 8)));
      }
      assert.equal(cube.pose === null, Number.isNaN(pose[frame * 9]), `pose of frame ${frame}`);
      if (cube.pose) worst = Math.max(worst, angleBetween(cube.pose, Array.from(pose.subarray(frame * 9, frame * 9 + 9))));
    }
  });
  say('2 pose', `${T} frames in ${poseTime}: ${wrong} faces pointing another way, poses within ${small(worst)} degrees`);
  assert.ok(wrong === 0 && worst < 0.01 && moved < 1e-3);

  const faceIn = golden('cell_in', 'float32'), faceOut = golden('cell_out', 'float32'), logs = golden('lp', 'float32'), softened = golden('L', 'float32');
  const face = 3 * FACE_SIDE ** 2;
  let faces = 0;
  cut = 0; net = 0; score = 0;
  for (const [i, frame] of sample.frames.entries()) {
    for (let place = 0; place < 3; place++) {
      if (facing[frame * 3 + place] < 0) continue;
      const input = new Float32Array(face), want = faceIn.subarray((i * 3 + place) * face, (i * 3 + place + 1) * face), out = faceOut.subarray((i * 3 + place) * 54, (i * 3 + place + 1) * 54);
      cutMapped(pictures[i], fourPointMap([6, 6, 54, 6, 54, 54, 6, 54], corners.subarray((frame * 3 + place) * 8, (frame * 3 + place + 1) * 8))!, FACE_SIDE, 'bgr', input);
      cut = Math.max(cut, off(input, want));
      net = Math.max(net, off(await nets.colours(want.slice(), 1), out));
      const read = Array.from({ length: 9 }, (_, cell) => logLikelihoods(out.subarray(cell * 6, cell * 6 + 6))).flat();
      score = Math.max(score, off(read, logs.subarray(frame * 162 + place * 54, frame * 162 + (place + 1) * 54)));
      faces++;
    }
  }
  say('3 colours', `${faces} faces: squares within ${small(cut)}, network ${small(net)}, logs ${small(score)}, softened ${small(off(soften(logs).filter((_, i) => logs[i] !== 0), softened.filter((_, i) => logs[i] !== 0)))}`);
  assert.ok(cut < 1e-4 && net < 1e-4 && score < 1e-3);

  const move = golden('move', 'int8'), orient = golden('orient', 'uint8'), state = golden('state', 'uint8');
  const answers = json<{ score: number; start: number[]; before: [number, string][]; after: [number, string][] }>('golden', 'turns.json');
  // The reference kept 4,000 states. The app keeps fewer and then times the
  // turns found, which has to come to the same on every frame.
  for (const [name, search] of [
    ['4000 states', () => searchTurns(facing, softened, 4000)],
    [`${KEPT_STATES} states, then timed`, () => timeTurns(facing, softened, searchTurns(facing, softened))],
  ] as const) {
    const [found, time] = timed(search);
    say('4 search', `${name}, ${time}: score ${found.score.toFixed(2)} (${answers.score.toFixed(2)}), turns differ on ${differing(found.turns, move)} frames, standings on ${differing(found.standings, orient)}, start on ${differing(found.start, answers.start)} facelets`);
    assert.ok(Math.abs(found.score - answers.score) < 0.01);
    assert.equal(differing(found.turns, move) + differing(found.standings, orient) + differing(found.start, answers.start), 0);
  }

  // The live tracker, frame by frame beside the reference's own code, from the
  // right scramble and from one with a turn too many.
  type Reference = (facing: Int8Array, softened: Float32Array) => { best: Uint8Array; margin: number; moved: number };
  const { tracker: reference } = await import(pathToFileURL(at('js', 'track.mjs')).href) as { tracker: (start: Uint8Array, tables: object) => Reference };
  const solvedOn = move.findLastIndex((turn) => turn >= 0) + 1;
  for (const [name, from] of [['right scramble', Uint8Array.from(answers.start)], ['one turn off', turnFacelets(Uint8Array.from(answers.start), 3)]] as const) {
    const theirs = reference(from, tables), ours = createCubeTracker(from);
    let score = 0, others = 0, started = -1, stopped = -1, run = 0;
    const took: number[] = [];
    for (let frame = 0; frame < T; frame++) {
      const input = [facing.subarray(frame * 3, frame * 3 + 3), softened.subarray(frame * 162, frame * 162 + 162)] as const;
      const want = theirs(...input), since = performance.now(), cube = ours.next(...input);
      took.push(performance.now() - since);
      if (differing(cube.best, want.best)) others++;
      score = Math.max(score, Math.abs(cube.margin - want.margin), Math.abs(cube.moved - want.moved));
      if (started < 0 && cube.moved > MOVED) started = frame;
      run = cube.margin > SOLVED_MARGIN ? run + 1 : 0;
      if (stopped < 0 && run >= SOLVED_FRAMES) stopped = frame;
    }
    took.sort((a, b) => a - b);
    say('4 track', `${name}: states differ on ${others} frames, scores within ${small(score)}; first turn seen on frame ${started}, solved on ${solvedOn}, stop on ${stopped}; ${took[T >> 1].toFixed(1)} ms a frame (95 %: ${took[Math.floor(T * 0.95)].toFixed(1)})`);
    assert.ok(others === 0 && score < 1e-3 && stopped >= solvedOn && stopped - solvedOn <= 4);
  }

  const states = statesOf(Uint8Array.from(answers.start), move);
  assert.equal(differing(states.flatMap((s) => [...s]), state), 0);
  const evidence = { facing, logs, standings: orient, states };
  const written = (list: [number, string][]) => list.map(([frame, name]) => ({ frame, turn: 'URFDLB'.indexOf(name[0]) * 3 + ['', '2', "'"].indexOf(name.slice(1)) }));
  assert.deepEqual(turnsOf(move), written(answers.before));
  const kept = dropUnseenTurns(turnsOf(move), evidence);
  assert.deepEqual(kept, written(answers.after));
  say('5 drop', `${answers.before.length} turns to ${kept.length}: the same`);

  const held = json<{ solver_to_camera: number[][]; cross_face: string; cross_end_frame: number; path: number[] }>('golden', 'holds.json');
  const cubePoses: (Mat3 | null)[] = Array.from({ length: T }, (_, frame) => (Number.isNaN(pose[frame * 9]) ? null : multiply3(Array.from(pose.subarray(frame * 9, frame * 9 + 9)), transpose3(ROTATION[orient[frame]]))));
  const G = golden('G', 'float64');
  cubePoses.forEach((p, frame) => { if (p) assert.ok(off(p, G.subarray(frame * 9, frame * 9 + 9)) < 1e-6); });
  const [view, viewTime] = timed(() => solverView(cubePoses));
  const cross = crossMade(states[0], kept);
  assert.deepEqual(['URFDLB'[cross.face], kept[cross.turns].frame], [held.cross_face, held.cross_end_frame]);
  const path = holdPath(cubePoses, view, kept[cross.turns].frame, cross.face);
  // The reference's holds are numbered by the rotation the other way.
  say('6 holds', `in ${viewTime}: the solver's view within ${small(angleBetween(view, held.solver_to_camera.flat()))} degrees, holds differ on ${differing(path, held.path.map((k) => INVERSE[k]))} frames`);
  // One of its frames fits two holds equally, and the reference takes the other.
  assert.ok(angleBetween(view, held.solver_to_camera.flat()) < 0.1);
  assert.equal(differing(path, held.path.map((k) => INVERSE[k])), 0);

  const solve = writeSolve(kept, path, evenly);
  assert.deepEqual(solve.turns.map(({ face, amount, t }) => ({ face, amount, t })), wanted.turns);
  assert.deepEqual(solve.holds, wanted.holds);
  assert.equal(solve.notation, wanted.notation);
  say('7 written', `${solve.turns.length} turns, ${solve.holds.length} holds, notation: all the same as solve-auto.json, to the millisecond`);

  const fit = colourFit(evidence)!;
  // The reference's own way of putting it, on its own arrays.
  const means = states.map((s, frame) => {
    const cells = Array.from({ length: 27 }, (_, i) => i).filter((i) => facing[frame * 3 + Math.floor(i / 9)] >= 0)
      .map((i) => Math.max(Math.log(0.01), logs[frame * 162 + i * 6 + s[tables.CELL[tables.MUL[orient[frame]][facing[frame * 3 + Math.floor(i / 9)]]][i % 9]]]));
    return cells.reduce((a, b) => a + b, 0) / cells.length;
  }).filter((mean) => !Number.isNaN(mean));
  const want = means.reduce((a, b) => a + b, 0) / means.length;
  say('8 fit', `${fit.toFixed(4)} (${want.toFixed(4)})`);
  assert.ok(Math.abs(fit - want) < 1e-9 && fit > DOUBTFUL_FIT);
  // Solved at the end; cut off in the middle, not.
  assert.ok(endsSolved(facing, logs));
  for (const part of [0.3, 0.5, 0.7, 0.9]) assert.ok(!endsSolved(facing.slice(0, Math.round(T * part) * 3), logs), `solved at ${part}`);
}

/** Turns one after the other of one face as one, so R R is R2. */
function merged(turns: Solve['turns']): string {
  const out: { face: string; amount: number }[] = [];
  for (const { face, amount } of turns) {
    const last = out[out.length - 1];
    if (last?.face === face) last.amount = (last.amount + amount) % 4;
    else out.push({ face, amount });
  }
  return out.map(({ face, amount }) => `${face}${amount}`).join(' ');
}

/**
 * The most a turn may be off in time over the whole chain (ms). The square
 * each frame is looked at in comes from the frame before, so a difference of
 * 1e-5 in the network's output (another build of it) grows to a pixel within
 * a second or two. The reference itself, with a third of that added as noise,
 * moves turns by up to three or four frames and reads R R as R2; its moves
 * and holds stay.
 */
const MOST_OFF_MS = 250;
/** A small cube's turns are seen a little less exactly. */
const SMALL_OFF_MS = 300;
/** Opposite faces turned at once have no order: R L R L is R2 L2. */
const AXIS = { U: 0, D: 0, R: 1, L: 1, F: 2, B: 2 };
function together(turns: readonly { face: string; amount: number }[]): string {
  const runs: { axis: number; faces: Record<string, number> }[] = [];
  for (const { face, amount } of turns) {
    if (runs.at(-1)?.axis !== AXIS[face as keyof typeof AXIS]) runs.push({ axis: AXIS[face as keyof typeof AXIS], faces: {} });
    const { faces } = runs.at(-1)!;
    faces[face] = ((faces[face] ?? 0) + amount) % 4;
  }
  return runs.map(({ faces }) => Object.entries(faces).filter(([, amount]) => amount).sort().map((turn) => turn.join('')).join('+')).filter(Boolean).join(' ');
}
function sameMoves(solve: Pick<ReadSolve, 'turns' | 'holds'>, small = false) {
  const inOrder = small ? together : merged;
  assert.equal(inOrder([...solve.turns]), inOrder([...wanted.turns]), 'the same turns in the same order');
  assert.deepEqual(solve.holds.map(({ holding }) => holding), wanted.holds.map(({ holding }) => holding), 'the same holds in the same order');
  const offs = [...'URFDLB'].flatMap((face) => {
    const [a, b] = [solve.turns, wanted.turns].map((turns) => (turns as Solve['turns']).filter((turn) => turn.face === face));
    assert.equal(a.length, b.length);
    return a.map(({ t }, i) => Math.abs(t - b[i].t));
  }).concat(solve.holds.map(({ t }, i) => Math.abs(t - wanted.holds[i].t))).sort((a, b) => a - b);
  say('chain', `${solve.turns.length} turns and ${solve.holds.length} holds, the same as solve-auto.json; ${offs.filter((v) => v <= 1).length} of ${offs.length} times the same, the largest difference ${offs[offs.length - 1]} ms`);
  assert.ok(offs[offs.length - 1] <= (small ? SMALL_OFF_MS : MOST_OFF_MS));
}

// --- The whole chain on the frames

async function chain(nets: Networks) {
  let reader: ReturnType<typeof createReader> | null = null;
  let decoding = 0;
  for (const [i, { file }] of times.entries()) {
    const since = performance.now();
    const frame = await picture('frames', file);
    decoding += performance.now() - since;
    reader ??= createReader(nets, frame);
    await reader.add(frame, evenly[i]);
  }
  const solve = reader!.finish();
  const total = Object.values(solve.ms).reduce((a, b) => a + b, 0);
  say('chain', `${solve.frames} frames, ${solve.seen} with the cube, fit ${solve.fit.toFixed(4)}, scramble ${solve.scramble}`);
  say('time', `${(total / 1000).toFixed(1)} s: ${Object.entries(solve.ms).map(([name, ms]) => `${name} ${Math.round(ms)}`).join(', ')} ms (reading the JPEGs, not counted: ${Math.round(decoding)})`);
  say('memory', `${Math.round(process.resourceUsage().maxRSS / 1024)} MB at most, all of Node`);
  const start = cubeStateOf(Uint8Array.from(json<{ start: number[] }>('golden', 'turns.json').start))!;
  assert.ok(stateEquals(applyFaceTurns(SOLVED, solve.scramble), start), 'the scramble gives the first state');
  assert.ok(stateEquals(solve.turns.reduce((state, { face, amount }) => applyFaceTurns(state, face + (amount === 3 ? "'" : '')), start), SOLVED), 'the turns solve it');
  console.log(`          ${solve.notation}`);
  sameMoves(solve);
}

// --- The live reader on the frames as a camera would give them

/** The first frame is given this many times first, as a cube held still in front of the camera. */
const STILL = 40;
/**
 * `behind`: every fourth frame is left out, as on a phone that cannot keep
 * up, and read after the stop. `mirrored`: every picture is turned round.
 */
async function live(nets: Networks, { behind = false, mirrored = false, small }: { behind?: boolean; mirrored?: boolean; small?: Small } = {}) {
  const start = Uint8Array.from(json<{ start: number[] }>('golden', 'turns.json').start);
  let reader: ReturnType<typeof createLiveReader> | null = null;
  const name = small ? `${Math.round(small.part * 100)}% ${small.short}` : behind ? 'behind' : mirrored ? 'mirrored' : 'live';
  const given = [...Array<number>(small ? 2 * STILL : STILL).fill(0), ...times.keys()];
  const at = async (index: number) => {
    const frame = await (small ? smallPicture(times[given[index]].file, small) : picture('frames', times[given[index]].file));
    if (mirrored) flipPicture(frame);
    return [frame, index, 1000 + index / FRAMES_PER_SECOND] as const;
  };
  const left: number[] = [];
  const phases: string[] = [];
  const ms: number[] = [], sizes: number[] = [];
  let last = 'waiting', first = 0;
  const inVideo = (index: number) => index - (given.length - times.length);
  for (let index = 0; index < given.length; index++) {
    const [frame, , time] = await at(index);
    reader ??= createLiveReader(nets, frame, start);
    if (behind && index % 4 === 3) {
      left.push(index);
      continue;
    }
    const look = await reader.look(frame, index, time);
    if (look.phase !== last) phases.push(`${look.phase} on ${inVideo(index)}`);
    last = look.phase;
    first = look.first;
    if (look.phase === 'running') {
      ms.push(Object.values(look.ms).reduce((a, b) => a + b, 0));
      if (look.size !== null) sizes.push(look.size);
    }
    assert.ok(look.mirrored === null || look.mirrored === mirrored);
    if (last === 'stopped') {
      for (const missing of left.filter((i) => i >= first && i < index)) await reader.fill(...await at(missing));
      break;
    }
  }
  say(name, `${phases.join(', ')} (frames of the video; first turn on 12, solved on 709)`);
  assert.equal(phases.length, 3);
  const solve = reader!.finish();
  say(name, `${solve.frames} frames, fit ${solve.fit.toFixed(4)}, search ${Math.round(solve.ms.search)} ms${solve.searches > 1 ? ' (searched twice)' : ''}`);
  const within = (values: number[], part: number) => values.sort((a, b) => a - b)[Math.floor(values.length * part)];
  say(name, `a frame ${within(ms, 0.5).toFixed(1)} ms, 95 % within ${within(ms, 0.95).toFixed(1)}; the cube ${Math.round(within(sizes, 0.5))} px wide`);
  assert.equal(differing(solve.start, start), 0, 'the scramble');
  const from = (inVideo(first) / FRAMES_PER_SECOND) * 1000;
  sameMoves({ turns: solve.turns.map((turn) => ({ ...turn, t: turn.t + from })), holds: solve.holds.map((hold, i) => ({ ...hold, t: i ? hold.t + from : 0 })) }, !!small);
}

/** The video as `part` of a larger picture, as a wider view shows it: its edges drawn out to fill the rest, 3:4 above 540 px. */
interface Small { part: number; short: number }
/** What docs/camera-solve.md says is still read. */
const SMALL: Small[] = [...[0.8, 0.65, 0.5, 0.4].map((part) => ({ part, short: 540 })), ...[0.4, 0.3, 0.2].map((part) => ({ part, short: 1080 }))];
async function smallPicture(file: string, { part, short }: Small): Promise<Picture> {
  const width = Math.round((short * part) / 2) * 2, height = Math.round((width * 16) / 18) * 2;
  const [left, top] = [short - width, Math.round(short * (short > 540 ? 4 / 3 : 16 / 9)) - height].map((room) => Math.floor(room / 2));
  // Not shrunk while the JPEG is read, which shifts its colours.
  const { data, info } = await sharp(at('frames', file)).resize(width, height, { fit: 'fill', fastShrinkOnLoad: false })
    .extend({ left, right: left, top, bottom: top, extendWith: 'copy' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

/** The clock when a slow phone reads only some of the frames, left out at random: it always stops, never early, the last frame held for 15 s more. */
async function missed() {
  const facing = golden('R', 'int8'), softened = golden('L', 'float32');
  const start = Uint8Array.from(json<{ start: number[] }>('golden', 'turns.json').start);
  const solvedOn = golden('move', 'int8').findLastIndex((turn) => turn >= 0) + 1;
  for (const part of [0.33, 0.5, 0.67]) {
    const late: number[] = [];
    for (let seed = 1; seed <= 6; seed++) {
      let random = seed * 7919;
      const tracker = createCubeTracker(start), stopWatch = createStopWatch();
      let last = -1, running = false, stopped: number | null = null;
      for (let index = 0; index < T + 15 * FRAMES_PER_SECOND && stopped === null; index++) {
        random = (random * 1103515245 + 12345) & 0x7fffffff;
        if (random / 0x7fffffff < part) continue;
        const frame = Math.min(index, T - 1), faces = facing.subarray(frame * 3, frame * 3 + 3), colours = softened.subarray(frame * 162, frame * 162 + 162);
        const { margin, moved } = tracker.next(faces, colours, index - last - 1);
        last = index;
        running ||= moved > MOVED;
        if (running) stopped = stopWatch(margin, faces, colours, index);
      }
      assert.ok(stopped !== null && stopped >= solvedOn, `${part} of the frames left out, seed ${seed}: stop on ${stopped}, solved on ${solvedOn}`);
      late.push(stopped - solvedOn);
    }
    say('missed', `${Math.round(part * 100)} % left out: stops ${late.join(', ')} frames after the last turn`);
  }
}

assert.equal(differing(turnFacelets(turnFacelets(SOLVED_FACELETS, 0), 2), SOLVED_FACELETS), 0);
assert.equal(SOLVED_FACELETS.length, FACELETS);
const nets = await networks();
const only = args.find((arg) => arg.startsWith('--'));
const PARTS: Record<string, () => Promise<void>> = {
  '--steps': () => steps(nets),
  '--chain': () => chain(nets),
  '--live': () => live(nets),
  '--live-behind': () => live(nets, { behind: true }),
  '--live-mirrored': () => live(nets, { mirrored: true }),
  '--missed': missed,
  '--small': async () => {
    const [part, short] = only?.split('=')[1]?.split(':').map(Number) ?? [];
    for (const small of part && short ? [{ part, short }] : SMALL) await live(nets, { small });
  },
};
for (const [name, part] of Object.entries(PARTS)) if (!only || only.split('=')[0] === name) await part();
await nets.release();
console.log('verify-video-reader: ok');
