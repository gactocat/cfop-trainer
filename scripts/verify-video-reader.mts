// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-video-reader.mts <folder> [--steps | --chain | --live | --live-behind | --live-mirrored | --many | --hand | --small[=<part>:<short side>] | --far[=<px>[:<width>x<height>]] | --guide | --guide-live[=<case>] | --red-orange]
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
import { applyFaceTurns, SOLVED, stateEquals, type CubeState } from '@/lib/smart-cube/cube-state';
import { toFrame } from '@/lib/smart-cube/holding';
import { cubeSolveView, needsRoute, withRoute, type CubeSolveSession } from '@/lib/smart-cube/solve-session';
import { FRAMES_PER_SECOND, MANY_A_SECOND } from '@/lib/video-frames/frame-source';
import { followGuide, guideStates, statesLeft } from '@/lib/video-reader/camera-guide';
import { colourFit, DOUBTFUL_FIT } from '@/lib/video-reader/colour-fit';
import { CELL_FACELET, COMPOSE, FACELET_FACES, FACELETS, INVERSE, inverseTurn, isFar, ROTATION, SOLVED_FACELETS, STANDINGS, TURN_FROM, TURNS, turnFace, turnFacelets, turnQuarters } from '@/lib/video-reader/cube-tables';
import { dropUnseenTurns, statesOf, turnsOf } from '@/lib/video-reader/drop-turns';
import { cameraOf, createPoseTracker } from '@/lib/video-reader/face-pose';
import { createCubeFollower } from '@/lib/video-reader/follow-cube';
import { facesIn, searchBoxes, searchScore, type FoundFace } from '@/lib/video-reader/find-faces';
import { crossMade, holdPath, solverView } from '@/lib/video-reader/how-held';
import { angleBetween, multiply3, transpose3, type Mat3 } from '@/lib/video-reader/linear';
import { FACE_SIDE, FIND_SIDE, openNetworks, type Networks } from '@/lib/video-reader/networks';
import { cutBox, cutMapped, fourPointMap, type Box, type Layer, type LayeredPicture, type Picture } from '@/lib/video-reader/picture';
import { FRAME_HUES, logLikelihoods, soften } from '@/lib/video-reader/read-colours';
import { solveToldAnew } from '@/lib/video-reader/red-orange';
import { createReader, cubeStateOf, endsSolved, faceletsOf, scrambleTo, solveOf, type ReadSolve } from '@/lib/video-reader/reader';
import { netTurns } from '@/lib/video-reader/search-between';
import { searchTurns, timeTurns } from '@/lib/video-reader/search-turns';
import { KEPT_STATES } from '@/lib/video-reader/state-beam';
import { ReadError } from '@/lib/video-reader/read-error';
import { createLiveReader, flipPicture, type LiveCube } from '@/lib/video-reader/live-reader';
import { paceOf, sureOfTurns } from '@/lib/video-reader/sureness';
import { createCubeTracker, MOVED } from '@/lib/video-reader/track-cube';
import { writeSolve } from '@/lib/video-reader/write-solve';

const args = process.argv.slice(2);
const folder = args.find((arg) => !arg.startsWith('--'));
if (!folder) {
  console.error('usage: verify-video-reader.mts <hand-over folder> [--steps | --chain | --live | --live-behind | --live-mirrored | --many | --hand | --small[=<part>:<short side>] | --far[=<px>[:<width>x<height>]] | --guide | --guide-live[=<case>] | --red-orange]');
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
      run = cube.margin > 2 ? run + 1 : 0;
      if (stopped < 0 && run >= 2) stopped = frame;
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
  // How sure the turns are: each limit, on either side of it.
  const clear = { lead: 15, fit: -0.75, pace: 1.25 };
  assert.deepEqual([clear, { ...clear, lead: 14.9 }, { ...clear, lead: undefined }, { ...clear, fit: -0.76 }, { ...clear, pace: 1.2 }].map(sureOfTurns), [true, false, false, false, false]);
  assert.deepEqual([paceOf(Array.from({ length: 12 }, (_, i) => ({ t: i < 11 ? i * 50 : 2000 })), 30), paceOf([{ t: 0 }], 30)], [1.5, Infinity], 'the quickest ten turns');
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
/**
 * `far`: a cube so small may be held a little differently in what is read,
 * and a rotation in a pause has no moment of its own: it is read at its
 * beginning or at its end. It has to be between the same two turns.
 */
function sameMoves(solve: Pick<ReadSolve, 'turns' | 'holds'>, small = false, far = false, slower = 1) {
  const inOrder = small ? together : merged;
  assert.equal(inOrder([...solve.turns]), inOrder([...wanted.turns]), 'the same turns in the same order');
  const same = JSON.stringify(solve.holds.map(({ holding }) => holding)) === JSON.stringify(wanted.holds.map(({ holding }) => holding));
  if (!far) assert.ok(same, 'the same holds in the same order');
  const before = (turns: readonly { t: number }[], t: number) => turns.filter((turn) => turn.t < t).length;
  const turns = [...'URFDLB'].flatMap((face) => {
    const [a, b] = [solve.turns, wanted.turns].map((turns) => (turns as Solve['turns']).filter((turn) => turn.face === face));
    assert.equal(a.length, b.length);
    return a.map(({ t }, i) => ({ what: face, t: b[i].t, off: Math.abs(t - b[i].t) }));
  });
  const holds = same ? solve.holds.map(({ t }, i) => ({ what: 'a hold', t: wanted.holds[i].t, off: Math.abs(t - wanted.holds[i].t), moved: before(solve.turns, t) - before(wanted.turns as Solve['turns'], wanted.holds[i].t) })) : [];
  const offs = [...turns, ...holds].sort((a, b) => a.off - b.off), [most, mostTurn] = [offs, turns.sort((a, b) => a.off - b.off)].map((list) => list[list.length - 1]);
  say('chain', `${solve.turns.length} turns${same ? ` and ${solve.holds.length} holds` : ''}, the same as solve-auto.json${same ? '' : `, but ${solve.holds.length} holds, not the same`}; ${offs.filter(({ off }) => off <= 1).length} of ${offs.length} times the same, the largest difference ${Math.round(most.off)} ms (${most.what} at ${Math.round(most.t)} ms), of a turn ${Math.round(mostTurn.off)} ms`);
  assert.ok((far ? mostTurn : most).off <= (small ? SMALL_OFF_MS : MOST_OFF_MS) * slower, 'the times');
  if (far) assert.deepEqual(holds.filter(({ moved }) => moved).map(({ t }) => t), [], 'each hold between the same two turns');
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
/** The hand's start and stop, on the video's frames: its first turn is on 12, and it is solved on 709. */
const RELEASED = 8, TAPPED = 716;
/**
 * `behind`: every fourth frame is left out, as on a phone that cannot keep
 * up, and read after the stop. `mirrored`: every picture is turned round.
 * `many`: the solve twice as fast at 30 frames a second, every other one read
 * after the stop, and of a larger picture only its part round the cube.
 */
async function live(nets: Networks, { behind = false, mirrored = false, many = false, small, far }: { behind?: boolean; mirrored?: boolean; many?: boolean; small?: Small; far?: Far } = {}) {
  const rate = many ? MANY_A_SECOND : FRAMES_PER_SECOND;
  const start = Uint8Array.from(json<{ start: number[] }>('golden', 'turns.json').start);
  let reader: ReturnType<typeof createLiveReader> | null = null;
  const name = far ? `${many ? 'many ' : ''}${far.px} ${far.width}` : small ? `${Math.round(small.part * 100)}% ${small.short}` : many ? 'many' : behind ? 'behind' : mirrored ? 'mirrored' : 'live';
  const given = [...Array<number>(many || (small ?? far) ? 2 * STILL : STILL).fill(0), ...times.keys()];
  /** Where the cube was looked for after each frame. */
  const told: (Box | null)[] = [];
  const at = async (index: number) => {
    const before = many ? index - (index % 2) - FAR_LATE * 2 : index - FAR_LATE;
    const frame = await (far ? farPicture(times[given[index]].file, far, told[before] ?? null, many && index % 2 === 1) : small ? smallPicture(times[given[index]].file, small) : picture('frames', times[given[index]].file));
    if (mirrored) flipPicture(frame);
    return [frame, index, 1000 + index / rate] as const;
  };
  const left: number[] = [];
  const phases: string[] = [];
  const ms: number[] = [], sizes: number[] = [];
  let last = 'waiting', seenOn: number | null = null;
  const inVideo = (index: number) => index - (given.length - times.length);
  const clock = (frame: number) => 1000 + (frame + given.length - times.length) / rate;
  for (let index = 0; inVideo(index) <= TAPPED; index++) {
    const [frame, , time] = await at(index);
    reader ??= createLiveReader(nets, { width: frame.width, height: frame.height, ...(far && { focal: (cameraOf(540, 960).focal * far.px) / REFERENCE_PX }) }, start);
    if (inVideo(index) === RELEASED + 1) reader.begin(clock(RELEASED));
    if (many ? index % 2 === 1 : behind && index % 4 === 3) {
      left.push(index);
      continue;
    }
    const look = await reader.look(frame, index, time, many ? 0 : undefined);
    told[index] = look.box;
    if (look.faces && seenOn === null) seenOn = index;
    if (look.phase !== last) phases.push(`${look.phase} on ${inVideo(index)}`);
    last = look.phase;
    if (look.phase === 'running') {
      ms.push(Object.values(look.ms).reduce((a, b) => a + b, 0));
      if (look.size !== null) sizes.push(look.size);
    }
    assert.ok(look.mirrored === null || look.mirrored === mirrored);
  }
  reader!.stop(clock(TAPPED));
  const since = performance.now();
  const later = left.filter((index) => inVideo(index) > RELEASED);
  for (const missing of later) await reader!.fill(...await at(missing));
  say(name, `${phases.join(', ')} (frames of the video; started on ${RELEASED}, stopped on ${TAPPED}); first seen after ${seenOn} frames`);
  // A cube so small may not show its scramble for certain; the start is the hand's.
  assert.equal(phases.length, far && far.px < 100 ? phases.length : 2);
  const filled = performance.now() - since, solve = reader!.finish();
  if (many) say(name, `${later.length} of the frames read after the stop, in ${(filled / 1000).toFixed(1)} s`);
  if (far) say(name, `turns ${solve.turns.length} of ${wanted.turns.length}, the scramble ${differing(solve.start, start) ? 'not ' : ''}read`);
  say(name, `${solve.frames} frames, fit ${solve.fit.toFixed(4)}, search ${Math.round(solve.ms.search)} ms${solve.searches > 1 ? ' (searched twice)' : ''}`);
  const within = (values: number[], part: number) => values.sort((a, b) => a - b)[Math.floor(values.length * part)];
  say(name, `a frame ${within(ms, 0.5).toFixed(1)} ms, 95 % within ${within(ms, 0.95).toFixed(1)}; the cube ${Math.round(within(sizes, 0.5))} px wide`);
  assert.equal(differing(solve.start, start), 0, 'the scramble');
  assert.ok(solve.clock?.byHand);
  assert.equal(Math.round(solve.clock.to - solve.clock.from), Math.round(((TAPPED - RELEASED) / rate) * 1000), "the hand's time");
  const from = (RELEASED / rate) * 1000 - solve.clock.from, slower = rate / FRAMES_PER_SECOND;
  // A cube turned over twice as fast is held a little differently in what is read.
  sameMoves({ turns: solve.turns.map((turn) => ({ ...turn, t: (turn.t + from) * slower })), holds: solve.holds.map((hold, i) => ({ ...hold, t: i ? (hold.t + from) * slower : 0 })) }, many || !!(small ?? far), many || !!far, slower);
}

/** The video as `part` of a larger picture, as a wider view shows it: its edges drawn out to fill the rest, 3:4 above 540 px. */
interface Small { part: number; short: number }
/** What docs/camera-solve.md says is still read. */
const SMALL: Small[] = [...[0.8, 0.65, 0.5, 0.4].map((part) => ({ part, short: 540 })), ...[0.4, 0.3, 0.2].map((part) => ({ part, short: 1080 }))];
interface Far { px: number; width: number; height: number }
/** The cube this many px wide, in the pictures the app's camera takes: a square one, and a 4K one upright (docs/camera-solve.md, "Farther away"). */
const FAR: Far[] = [{ px: 150, width: 1920, height: 1920 }, { px: 90, width: 1920, height: 1920 }, { px: 90, width: 2160, height: 3840 }, { px: 75, width: 1920, height: 1920 }];
/** Where the video is in it: 0 at the left or top edge, 1 at the other. */
const OFF = [Number(process.env.OX ?? 0.5), Number(process.env.OY ?? 0.5)];
/** The cube's width in the reference's frames (px, half of them). */
const REFERENCE_PX = 247;
/** As CameraFramesPlugin.swift makes them: the whole small, and a part where the cube was looked for three frames before. */
const FAR_SMALL = 720, FAR_PART = { room: 2.6, least: 480, most: 640 }, FAR_LATE = 3;
async function farPicture(file: string, { px, width, height }: Far, box: Box | null, partOnly = false): Promise<LayeredPicture> {
  const w = Math.round((540 * px) / REFERENCE_PX / 2) * 2, h = Math.round((w * 16) / 18) * 2;
  // Not in the middle, where a search begins.
  const [left, top] = [Math.floor((width - w) * OFF[0]), Math.floor((height - h) * OFF[1])];
  const whole = await sharp(at('frames', file)).resize(w, h, { fit: 'fill', fastShrinkOnLoad: false }).extend({ left, right: width - w - left, top, bottom: height - h - top, extendWith: 'copy' }).ensureAlpha().raw().toBuffer();
  const from = sharp(whole, { raw: { width, height, channels: 4 } }), layers: Layer[] = [];
  const scale = Math.min(width, height) / FAR_SMALL, small = await from.clone().resize(Math.round(width / scale), Math.round(height / scale), { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  if (!partOnly) layers.push({ x: 0, y: 0, scale: width / small.info.width, picture: { width: small.info.width, height: small.info.height, data: small.data } });
  if (box) {
    const side = Math.min(width, height, Math.round(Math.max(FAR_PART.least, box.side * FAR_PART.room))), out = Math.min(side, FAR_PART.most);
    const [x, y] = [[box.x, width], [box.y, height]].map(([middle, long]) => Math.round(Math.max(0, Math.min(long - side, middle - side / 2))));
    const { data } = await from.clone().extract({ left: x, top: y, width: side, height: side }).resize(out, out, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
    layers.push({ x, y, scale: side / out, picture: { width: out, height: out, data } });
  }
  return { width, height, layers };
}
async function smallPicture(file: string, { part, short }: Small): Promise<Picture> {
  const width = Math.round((short * part) / 2) * 2, height = Math.round((width * 16) / 18) * 2;
  const [left, top] = [short - width, Math.round(short * (short > 540 ? 4 / 3 : 16 / 9)) - height].map((room) => Math.floor(room / 2));
  // Not shrunk while the JPEG is read, which shifts its colours.
  const { data, info } = await sharp(at('frames', file)).resize(width, height, { fit: 'fill', fastShrinkOnLoad: false })
    .extend({ left, right: left, top, bottom: top, extendWith: 'copy' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

/**
 * Started and stopped by hand, on the frames as the reference read them: the
 * turns between the two known ends, whatever a hand at the phone hides, and
 * never made up where the scramble or the end is not what it should be.
 */
async function hand() {
  const facing = golden('R', 'int8'), logs = golden('lp', 'float32'), pose = golden('P', 'float64'), move = golden('move', 'int8');
  const start = Uint8Array.from(json<{ start: number[] }>('golden', 'turns.json').start);
  const poses: (Mat3 | null)[] = Array.from({ length: T }, (_, frame) => (Number.isNaN(pose[frame * 9]) ? null : Array.from(pose.subarray(frame * 9, frame * 9 + 9)) as unknown as Mat3));
  const made = [...move].flatMap((turn, frame) => (turn >= 0 ? [frame] : []));
  const right = together(wanted.turns), names = right.split(' ');
  /** The first frame held for a second before; `speed`: that many times as fast, by leaving frames out. */
  const solve = ({ from = start, released = RELEASED, tapped = TAPPED, speed = 1, covered = () => false }: { from?: Uint8Array; released?: number; tapped?: number; speed?: number; covered?: (seconds: number, left: number) => boolean }) => {
    const frames: number[] = Array<number>(15).fill(0);
    for (let at = 0; Math.round(at) <= tapped; at += speed) frames.push(Math.round(at));
    const at = (frame: number) => (15 + frame / speed) / FRAMES_PER_SECOND, seconds = frames.map((_, i) => i / FRAMES_PER_SECOND);
    const hidden = seconds.map((time) => covered(time - at(released), at(tapped) - time));
    return solveOf({
      times: seconds, facing: Int8Array.from(frames.flatMap((frame, i) => (hidden[i] ? [-1, -1, -1] : [...facing.subarray(frame * 3, frame * 3 + 3)]))),
      poses: frames.map((frame, i) => (hidden[i] ? null : poses[frame])), colours: frames.map((frame) => logs.subarray(frame * 162, frame * 162 + 162)), seen: T,
    }, { leadSeconds: 1, searchAgain: true, from, hand: { from: at(released), to: at(tapped) } });
  };
  const { notation } = json<{ notation: string }>('golden', 'solve-auto.json');
  const same = (what: string, options: Parameters<typeof solve>[0]) => {
    const [found, took] = timed(() => solve(options)), moves = together(found.turns);
    const { from, to } = found.clock!;
    say('hand', `${what}: ${moves === right ? `all ${names.length} moves${found.notation === notation ? ', slices, wide turns and rotations too' : ''}` : `other moves: ${moves}`}, ${took}`);
    assert.equal(moves, right, what);
    assert.equal(differing(found.start, start), 0);
    assert.deepEqual(found.turns.filter(({ t }) => t < from - 70 || t > to + 70).map(({ t }) => [t - from, t - to]), [], 'no turn outside of the clock, but by a frame');
  };
  same('as it is', {});
  same('stopped on the frame after the last turn', { tapped: made.at(-1)! + 1 });
  same('covered from the start to the first turn and from the last to the stop', { covered: (since, left) => (since >= 0 && since < 0.25) || (left >= 0 && left < 0.4) });
  same('covered for 1 s after the start and before the stop, turns and all', { covered: (since, left) => (since >= 0 && since < 1) || (left >= 0 && left < 1) });
  for (const speed of [1.5, 1.75]) same(`${speed} times as fast`, { speed });
  for (const turn of [0, 7, 14]) {
    const found = solve({ from: turnFacelets(start, turn) });
    say('hand', `another scramble shown (${FACELET_FACES[turnFace(turn)]}${turnQuarters(turn)} off): ${differing(found.start, start) ? 'taken for the one shown' : 'told, and read from the one that was seen'}`);
    assert.equal(differing(found.start, start), 0);
    assert.equal(together(found.turns), right);
  }
  for (const back of [1, 2, 3, 6]) {
    assert.throws(() => solve({ tapped: Math.max(made.at(-back)! - 1, made.at(-back - 1)! + 2) }), { problem: 'not-solved' }, `stopped before the last ${back}`);
    say('hand', `stopped before the last ${back} turns: told that it is not solved`);
  }
}

/**
 * Red and orange told anew, on five solves with a cube whose red mostly reads
 * as orange (numbers only, 30 frames a second): the border and the logs of
 * the reference's own, then the turns, from every other frame and from all.
 */
async function redOrange() {
  const right: Record<string, number> = {}, sure: Record<string, number> = {};
  for (const n of [1, 2, 3, 4, 5]) {
    const numbers = <T extends keyof typeof TYPES>(name: string, dtype: T) => { const file = readFileSync(at('golden-red-orange', String(n), name)); return new TYPES[dtype](file.buffer.slice(file.byteOffset, file.byteOffset + file.length)) as InstanceType<(typeof TYPES)[T]>; };
    const info = json<{ scramble: string; border: number }>('golden-red-orange', String(n), 'info.json'), facing = numbers('R.bin', 'int8'), logs = numbers('lp.bin', 'float32'), wantedLogs = numbers('lp_split.bin', 'float32'), move = numbers('move.bin', 'int8');
    const hues = numbers('hsv.bin', 'float32').filter((_, i) => i % 3 < 2).map((value, i) => (i % 2 ? value / 255 : value)), frames = facing.length / 3;
    const anew = solveToldAnew({ facing, logs, hues })!;
    // Pale cells are the network's here, the reference tells them anew too.
    let most = 0, told = 0;
    for (let i = 0; i < logs.length; i++) if (anew.logs[i] !== logs[i]) [most, told] = [Math.max(most, Math.abs(anew.logs[i] - wantedLogs[i])), told + 0.5];
    say('red', `${n}: the border at ${anew.border.toFixed(1)} (${info.border}), ${told} cells told anew, within ${small(most)} of the reference's; ${(anew.changed * 100).toFixed(0)} % of the reds and oranges change`);
    assert.ok(Math.abs(anew.border - info.border) < 0.06 && most < 1e-4 && told > 1000);
    const start = faceletsOf(applyFaceTurns(SOLVED, info.scramble));
    for (const every of [2, 1]) for (const from of [undefined, start]) for (const both of [false, true]) {
      const kept = Array.from({ length: Math.ceil(frames / every) }, (_, i) => i * every), rows = (values: Float32Array) => { const size = values.length / frames; return kept.map((frame) => values.subarray(frame * size, (frame + 1) * size)); };
      const name = `${30 / every} frames, scramble ${from ? 'known' : 'not known'}, ${both ? 'told anew too' : 'as they were'}`;
      right[name] ??= 0;
      try {
        const solve = solveOf({ times: kept.map((frame) => frame / 30), facing: Int8Array.from(kept.flatMap((frame) => [...facing.subarray(frame * 3, frame * 3 + 3)])), poses: kept.map(() => [1, 0, 0, 0, 1, 0, 0, 0, 1] as unknown as Mat3), colours: rows(logs), hues: both ? rows(hues) : undefined, seen: kept.length }, { from, searchAgain: !!from, lead: !!from && both });
        const same = netTurns(solve.turns.map(({ face, amount }) => FACELET_FACES.indexOf(face) * 3 + amount - 1)) === netTurns(move);
        const isSure = sureOfTurns(solve);
        assert.ok(same || !isSure, `${n}, ${name}: other turns, and told to be sure`);
        if (isSure) sure[name] = (sure[name] ?? 0) + 1;
        if (same) right[name]++;
        else assert.ok(solve.fit < DOUBTFUL_FIT, `${n}, ${name}: other turns, and not said to be doubtful`);
      } catch (error) {
        assert.ok(error instanceof ReadError, String(error));
      }
    }
  }
  for (const [name, count] of Object.entries(right)) say('red', `${name}: every turn right in ${count} of 5${sure[name] ? `, ${sure[name]} of them sure` : ''}`);
  assert.ok(right['30 frames, scramble known, told anew too'] === 5 && right['15 frames, scramble known, told anew too'] >= 3);
}

// --- The scramble's guide, by the video played backwards: from solved to scrambled in 93 turns

/** Its turns, and on which frame each was made, counted from the end of the video. */
function scrambling(): { name: string; at: number }[] {
  const move = golden('move', 'int8'), turns: { name: string; at: number }[] = [];
  for (let frame = T - 2; frame >= 0; frame--) if (move[frame] >= 0) {
    const turn = inverseTurn(move[frame]);
    turns.push({ name: FACELET_FACES[turnFace(turn)] + ['', '2', "'"][turnQuarters(turn) - 1], at: T - 1 - frame });
  }
  return turns;
}
/** Frames before the first of them, the cube held still, and after the last. */
const BEFORE = 45, AFTER = 30;
/** What a route worked out takes to come back. */
const ROUTE_FRAMES = 3;

interface GuideRun {
  /** The scramble shown; the video's own turns otherwise. */
  plan?: string[];
  look: (index: number) => Promise<LiveCube | null>;
  /** The reader is told what is to come. */
  expect: (states: readonly CubeState[]) => void;
  turns: { name: string; at: number }[];
  /** Until which frame (counted as `at`). */
  until?: number;
}

/**
 * The guide as the page has it (useCameraGuide), but for the solver: its
 * routes go on as the video does, as if the person did what they say. The
 * guide's state must be one the cube has been in, never an earlier one than before.
 */
async function guided(name: string, { plan, look, expect, turns, until = T + AFTER }: GuideRun) {
  const holding = toFrame('white-green'), made = turns.map((turn) => turn.name), scramble = (plan ?? made).join(' ');
  const states = [SOLVED];
  for (const turn of made) states.push(applyFaceTurns(states.at(-1)!, turn));
  const target = applyFaceTurns(SOLVED, scramble);
  // Halves of a half turn count for the turn begun.
  const reached = Array<number | null>(states.length).fill(null);
  let session: CubeSolveSession | null = null, sent: readonly CubeState[] | null = null, asked: number | null = null;
  let at = 0, lost = 0, away = 0, longest = 0, was = 'reading', found: number | null = null, sure = 0, undone: number | null = null, most = 0;
  const tell = () => {
    const now = guideStates(session!);
    if (sent && statesLeft(sent, now)) return;
    sent = now;
    expect(now);
  };
  session = followGuide(null, { phase: 'following', facelets: SOLVED_FACELETS, turns: [], found: true, sure: true, read: null }, scramble, holding);
  tell();
  session = null;
  const last = Math.min(T + AFTER, until);
  for (let index = 0; index < BEFORE + last; index++) {
    const frame = index - BEFORE;
    if (session && needsRoute(session) && asked !== null && index >= asked + ROUTE_FRAMES) {
      const from = states.findIndex((state) => stateEquals(state, session!.state));
      if (from >= 0) {
        const end = states.at(-1)!, moves = [...made.slice(from), ...(stateEquals(end, target) ? [] : [between(end, target)])].join(' ');
        session = withRoute({ ...session, fallback: null }, session.state, moves);
        assert.ok(!needsRoute(session), `${name}: no route from state ${from}`);
        tell();
      }
      asked = null;
    }
    const cube = await look(index);
    if (!cube) continue;
    if (cube.phase === 'lost') {
      if (was !== 'lost') [lost, away] = [lost + 1, 0];
      longest = Math.max(longest, ++away);
    }
    was = cube.phase;
    sure += Number(cube.sure);
    const next = followGuide(session, cube, scramble, holding);
    if (next && next !== session) {
      if (!session) found = index;
      session = next;
      tell();
      const here = states.findIndex((state, i) => i >= at && stateEquals(state, next.state));
      assert.ok(here >= 0, `${name}: on frame ${frame} the guide is in a state the cube was not in after turn ${at}`);
      // A turn is seen on the picture a frame or two before the reference puts it.
      assert.ok(here === 0 || frame >= turns[here - 1].at - 4, `${name}: turn ${here} marked on frame ${frame}, made on ${turns[here - 1]?.at}`);
      for (let i = at + 1; i <= here; i++) reached[i] ??= frame;
      at = here;
      const { undo } = cubeSolveView(next);
      if (undo && undone === null) undone = frame;
      most = Math.max(most, next.progress.wrong.length);
      if (needsRoute(next)) asked = index;
    }
  }
  const late = reached.flatMap((frame, i) => (frame === null ? [] : [((frame - turns[i - 1].at) * 1000) / FRAMES_PER_SECOND])).sort((a, b) => a - b);
  const ms = (part: number) => Math.round(late[Math.min(late.length - 1, Math.floor(late.length * part))]);
  return { at, late: late.length ? { median: ms(0.5), most: ms(1) } : null, lost, longest: Math.round((longest * 1000) / FRAMES_PER_SECOND), found, sure, undone, session };
}
/** Face turns from one state to another, by the app's solver. */
function between(from: CubeState, to: CubeState): string {
  const inverse = scrambleTo(faceletsOf(from)).split(' ').filter(Boolean).reverse().map((turn) => (turn.endsWith('2') ? turn : turn.endsWith("'") ? turn[0] : `${turn}'`)).join(' ');
  return scrambleTo(faceletsOf(applyFaceTurns(applyFaceTurns(SOLVED, inverse), scrambleTo(faceletsOf(to)))));
}
function sayGuided(name: string, { at, late, lost, longest, found }: Awaited<ReturnType<typeof guided>>, turns: number, more = '') {
  say(name, `${at} of ${turns} turns marked, none wrong; late ${late?.median} ms, ${late?.most} at most; lost ${lost} times${lost ? `, ${longest} ms at most` : ''}; the cube found on frame ${found}${more}`);
}

/** What the state's reader goes by on a frame; the reference keeps no hues. */
const rawLogs = golden('lp', 'float32'), noHues = new Float32Array(FRAME_HUES);
const coloursOn = (frame: number) => ({ logs: rawLogs.subarray(frame * 162, frame * 162 + 162), hues: noHues });

/** The follower on the reference's own faces and colours, so many cases in a few seconds. */
function followed(facing: Int8Array, softened: Float32Array, turns: ReturnType<typeof scrambling>, name: string, { plan, out = 0, seed = 1, cover, until }: { plan?: string[]; out?: number; seed?: number; cover?: [number, number]; until?: number } = {}) {
  const follower = createCubeFollower();
  let random = seed * 7919, left = 0;
  return guided(name, {
    plan, turns, until, expect: (states) => follower.expect(states.map(faceletsOf)),
    look: async (index) => {
      const frame = T - 1 - Math.min(T - 1, Math.max(0, index - BEFORE)), hidden = cover && index - BEFORE >= cover[0] && index - BEFORE < cover[1];
      random = (random * 1103515245 + 12345) & 0x7fffffff;
      if (random / 0x7fffffff < out) {
        left++;
        return null;
      }
      const missed = left;
      left = 0;
      return follower.next(hidden ? new Int8Array(3).fill(-1) : facing.subarray(frame * 3, frame * 3 + 3), softened.subarray(frame * 162, frame * 162 + 162), coloursOn(frame), missed);
    },
  });
}

async function guide() {
  const facing = golden('R', 'int8'), softened = golden('L', 'float32'), turns = scrambling();
  const run = (name: string, options?: Parameters<typeof followed>[4]) => followed(facing, softened, turns, name, options);
  const whole = (result: Awaited<ReturnType<typeof guided>>) => {
    assert.equal(result.at, turns.length);
    assert.equal(result.session!.phase, 'ready');
  };
  const plain = await run('guide');
  sayGuided('guide', plain, turns.length);
  whole(plain);
  for (const out of [0.25, 0.4]) for (const seed of [1, 2, 3]) {
    const result = await run('left out', { out, seed });
    sayGuided('left out', result, turns.length, ` (${out * 100} % of the frames, #${seed})`);
    whole(result);
  }
  for (const [from, to] of [[100, 115], [200, 215], [300, 330], [400, 460]]) {
    const result = await run('covered', { cover: [from, to] });
    sayGuided('covered', result, turns.length, ` (${(to - from) / FRAMES_PER_SECOND} s from frame ${from})`);
    whole(result);
  }
  await wrongTurns(facing, softened, turns);
}

/**
 * A scramble that is not what is turned, by one turn: made the other way,
 * left out, or one too many. The guide must say so, and nothing wrong before;
 * then the cube is held, and the turn taken back (the video played the other
 * way), and the guide must be where it was. Then on with the video, as by
 * somebody who does not look: lost is allowed, a wrong state is not.
 */
async function wrongTurns(facing: Int8Array, softened: Float32Array, turns: ReturnType<typeof scrambling>) {
  const names = turns.map((turn) => turn.name), other = (name: string) => (name.endsWith("'") ? name[0] : `${name[0]}'`);
  const PLANS = {
    'the other way': (i: number) => names.with(i, other(names[i])),
    'one too many': (i: number) => names.toSpliced(i, 1),
    'left out': (i: number) => names.toSpliced(i, 0, 'RL'.includes(names[i][0]) ? 'U' : 'R'),
  };
  /** Turns with a moment before and after them, whose plan is one turn off in each way. */
  const apart = turns.flatMap((turn, i) => {
    const [before, next] = [turns[i - 1], turns[i + 1]];
    return before && next && turn.at - before.at >= 4 && next.at - turn.at >= 5 && !turn.name.endsWith('2') && AXIS[next.name[0] as 'U'] !== AXIS[turn.name[0] as 'U'] && AXIS[before.name[0] as 'U'] !== AXIS[turn.name[0] as 'U'] ? [i] : [];
  });
  for (const [what, planned] of Object.entries(PLANS)) {
    const said: number[] = [], back: number[] = [];
    let marked = 0, lost = 0, none = 0;
    for (const i of apart) {
      const holding = toFrame('white-green'), plan = planned(i), here = Math.min(turns[i].at + 10, turns[i + 1].at - 2), before = Math.max(turns[i].at - 6, turns[i - 1].at + 2);
      const upTo = turns.slice(0, i + 1).reduce((state, { name }) => applyFaceTurns(state, name), SOLVED), from = applyFaceTurns(upTo, other(names[i]));
      const been = Array.from({ length: i + 2 }, (_, k) => names.slice(0, k).reduce((state, name) => applyFaceTurns(state, name), SOLVED));
      const follower = createCubeFollower();
      let session: CubeSolveSession | null = followGuide(null, { phase: 'following', facelets: SOLVED_FACELETS, turns: [], found: true, sure: true, read: null }, plan.join(' '), holding);
      const tell = () => follower.expect(guideStates(session!).map(faceletsOf));
      tell();
      session = null;
      // To the turn, held for two seconds, back to before it, and held again.
      const frames = [...Array<number>(BEFORE).fill(0), ...Array.from({ length: here + 1 }, (_, k) => k), ...Array<number>(30).fill(here), ...Array.from({ length: here - before + 1 }, (_, k) => here - k), ...Array<number>(30).fill(before)];
      const turnedAt = BEFORE + turns[i].at, backAt = BEFORE + here + 30 + (here - turns[i].at);
      let saidAt: number | null = null, backFrom: number | null = null;
      for (const [index, at] of frames.entries()) {
        const frame = T - 1 - at, cube = follower.next(facing.subarray(frame * 3, frame * 3 + 3), softened.subarray(frame * 162, frame * 162 + 162), coloursOn(frame));
        const next = followGuide(session, cube, plan.join(' '), holding);
        if (!next || next === session) continue;
        session = next;
        tell();
        if (index >= turnedAt - 4 && saidAt === null && stateEquals(next.state, upTo)) {
          assert.ok(needsRoute(next) || cubeSolveView(next).undo || cubeSolveView(next).remaining, `${what}, turn ${i}: made, but not said to be wrong`);
          saidAt = index;
        } else if (saidAt !== null && stateEquals(next.state, from)) {
          assert.equal(cubeSolveView(next).undo, '');
          backFrom ??= index;
        }
        assert.ok(been.some((state) => stateEquals(state, next.state)), `${what}, turn ${i}: the guide is in a state the cube was not in`);
      }
      const ms = (now: number, since: number) => Math.round(((now - since) * 1000) / FRAMES_PER_SECOND);
      if (saidAt === null) none++;
      else said.push(ms(saidAt, turnedAt));
      if (backFrom !== null) back.push(ms(backFrom, backAt));
      const on = await followed(facing, softened, turns, `${what}, turn ${i}`, { plan });
      marked += on.at;
      lost += on.lost;
    }
    const spread = (values: number[]) => { const sorted = [...values].sort((a, b) => a - b); return `${sorted[sorted.length >> 1]} ms, ${sorted.at(-1)} at most`; };
    say('wrong', `a turn ${what}, ${apart.length} times: said after ${spread(said)}${none ? `, ${none} not said` : ''}; taken back after ${spread(back)} (${back.length}); gone on with, ${Math.round((100 * marked) / (apart.length * turns.length))} % of the turns followed, lost ${lost} times`);
  }
}

/** The same with the networks, on the frames as a camera would give them. */
const GUIDED: Record<string, { mirrored?: boolean; small?: Small; out?: number; cover?: [number, number] }> = {
  plain: {}, mirrored: { mirrored: true }, 'left-out': { out: 0.3 }, covered: { cover: [300, 315] },
  'small-540': { small: { part: 0.5, short: 540 } }, 'small-1080': { small: { part: 0.4, short: 1080 } },
};
async function guideLive(nets: Networks, name: string) {
  const { mirrored = false, small, out = 0, cover } = GUIDED[name], turns = scrambling();
  const start = Uint8Array.from(json<{ start: number[] }>('golden', 'turns.json').start);
  let reader: ReturnType<typeof createLiveReader> | null = null, expected: Uint8Array[] = [], random = 7919;
  const ms: number[] = [], sizes: number[] = [], troubles = new Map<string, number>();
  const result = await guided(name, {
    turns, expect: (states) => {
      expected = states.map(faceletsOf);
      reader?.expect(expected);
    },
    look: async (index) => {
      const file = times[T - 1 - Math.min(T - 1, Math.max(0, index - BEFORE))].file, at = index - BEFORE;
      random = (random * 1103515245 + 12345) & 0x7fffffff;
      if (reader && random / 0x7fffffff < out) return null;
      const frame = await (small ? smallPicture(file, small) : picture('frames', file));
      if (mirrored) flipPicture(frame);
      if (cover && at >= cover[0] && at < cover[1]) frame.data.fill(90);
      if (!reader) {
        reader = createLiveReader(nets, frame, start);
        reader.expect(expected);
      }
      const look = await reader.look(frame, index, 1000 + index / FRAMES_PER_SECOND);
      ms.push(Object.values(look.ms).reduce((a, b) => a + b, 0));
      if (look.size !== null) sizes.push(look.size);
      if (look.trouble) {
        const words = typeof look.trouble === 'string' ? look.trouble : `${look.trouble.colour} as ${look.trouble.as}`;
        troubles.set(words, (troubles.get(words) ?? 0) + 1);
      }
      return look.phase === 'waiting' ? look.cube : null;
    },
  });
  const within = (values: number[], part: number) => values.sort((a, b) => a - b)[Math.floor(values.length * part)];
  sayGuided(name, result, turns.length, `; a frame ${within(ms, 0.5).toFixed(1)} ms, 95 % within ${within(ms, 0.95).toFixed(1)}; ${Math.round(within(sizes, 0.5))} px wide; ${[...troubles].map(([words, frames]) => `${words} ${frames}`).join(', ') || 'nothing said'}`);
  assert.ok(result.at >= turns.length - 1);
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
  '--many': async () => {
    await live(nets, { many: true });
    await live(nets, { many: true, far: { px: 150, width: 1920, height: 1920 } });
  },
  '--hand': hand,
  '--small': async () => {
    const [part, short] = only?.split('=')[1]?.split(':').map(Number) ?? [];
    for (const small of part && short ? [{ part, short }] : SMALL) await live(nets, { small });
  },
  '--far': async () => {
    const [, px, width, height] = (only?.match(/=(\d+)(?::(\d+)x(\d+))?/) ?? []).map(Number);
    for (const far of px ? [{ px, width: width || 1920, height: height || 1920 }] : FAR) await live(nets, { far });
  },
  '--red-orange': redOrange,
  '--guide': guide,
  '--guide-live': async () => { for (const name of only?.includes('=') ? [only.split('=')[1]] : Object.keys(GUIDED)) await guideLive(nets, name); },
};
for (const [name, part] of Object.entries(PARTS)) if (!only || only.split('=')[0] === name) await part();
await nets.release();
console.log('verify-video-reader: ok');
