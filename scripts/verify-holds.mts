// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-holds.mts
//
// Solves with holds (lib/smart-cube/holds.ts): how the cube was held in the
// hands, read from a video. Made-up solves, each turned by a stand-in
// solver from a holding (outer turns reported from the centres, a change of
// holding a few ms from a wide turn's or slice's turn), are read back:
// - the notation: rotations, wide turns and slices as made, a rotation
//   right after an unrelated turn or a same-axis turn the other way still a
//   rotation, one just outside the window too, rotations in a pause merged
//   (y y' none), rotations counting no move;
// - each move's holding is the holds', and each replay step plays in
//   cubing.js from the cube before it to the cube after it (the 3D cube
//   never jumps), as setup-guide.ts reads the same move;
// - the record's stages, moves and replay, a solve shown scaled (developer
//   mode) and its link read the same;
// - share link version 2 round trips; broken, cut and hostile data is
//   refused quickly; a record without holds still writes version 1;
// - storage keeps holds and drops broken ones;
// - a video with several solves: the camera's side, a cube that only stands
//   there, and where the cube rests solved.
import assert from 'node:assert/strict';
import { KTransformation } from 'cubing/kpuzzle';
import { cube3x3x3 } from 'cubing/puzzles';
import { applyTurn, SOLVED, stateEquals, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { cubingTransformationData } from '@/lib/smart-cube/guide-cube';
import { colourFrame, frameColours, frameRotation, rotateFrame, type ColourHolding, type Frame } from '@/lib/smart-cube/holding';
import { HOLD_JOIN_MS, planHolds, type Hold } from '@/lib/smart-cube/holds';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import { countMoves, readTurns } from '@/lib/smart-cube/slice-moves';
import type { TimedTurn } from '@/lib/solve/cfop-split';
import { modeMoveCount, modeRecordStages, recordReplay } from '@/lib/solve/mode-record';
import { stretchedSolve } from '@/lib/solve/shown-solve';
import { linkedSolve } from '@/lib/solve/shown-link';
import { bySmartCube, cubeSolve, handSolve, parseSolveRecord, recordHoldPlan, type SolveRecord } from '@/lib/solve/solve-record';
import { decodeSolveLink, encodeSolveLink, fromBase64Url, SOLVE_LINK_MAX, toBase64Url, Writer } from '@/lib/solve/solve-link';
import { quartersTo, sideChoices, turnedHolds } from '@/lib/video-reader/camera-side';
import { framesOfOthers } from '@/lib/video-reader/find-in-video';
import { solvedRests } from '@/lib/video-reader/split-solves';
import { canBeCounted, countedId, countedSolve, filmedRecord, withoutReadTurns, withReadTurns, withSureTurns, videoSolveMark } from '@/lib/solve/video-solve';

const OPPOSITE: Record<Face, Face> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' };
const AXIS: Record<string, 'x' | 'y' | 'z'> = { R: 'x', L: 'x', M: 'x', U: 'y', D: 'y', E: 'y', F: 'z', B: 'z', S: 'z' };
const POSITIVE = new Set(['R', 'U', 'F', 'S']);
const amountOf = (move: string) => (move.endsWith("'") ? 3 : move.endsWith('2') ? 2 : 1);

/** One move as made, its time and, for a wide turn or slice, how far from its turn the holding was seen to change. */
type Made = [move: string, t: number, holdAt?: number];

/**
 * A stand-in solver: each move made from `start`, reported as a smart cube
 * would (outer turns from the centres, a half turn as two quarters 60 ms
 * apart) with the holding a video would see.
 */
function perform(start: ColourHolding, made: readonly Made[]): { turns: TimedTurn[]; holds: Hold[] } {
  let frame = colourFrame(start)!;
  const turns: TimedTurn[] = [];
  const holds: Hold[] = [{ t: -500, holding: start }];
  const report = (face: Face, quarters: number, t: number) => {
    const q = ((quarters % 4) + 4) % 4;
    if (q === 2) turns.push({ face, amount: 1, t }, { face, amount: 1, t: t + 60 });
    else if (q !== 0) turns.push({ face, amount: q as 1 | 3, t });
  };
  const hold = (next: Frame, t: number) => {
    frame = next;
    holds.push({ t, holding: frameColours(frame) });
  };
  for (const [move, t, holdAt = 15] of made) {
    const base = move[0];
    const n = amountOf(move);
    if ('xyz'.includes(base)) hold(rotateFrame(frame, base as 'x', n), t);
    else if ('MES'.includes(base)) {
      // M = R L' x', E = U D' y', S = F' B z.
      const [plus, minus] = base === 'M' ? ['R', 'L'] : base === 'E' ? ['U', 'D'] : ['B', 'F'];
      const dir = base === 'S' ? 1 : -1;
      const next = rotateFrame(frame, AXIS[base], dir * n);
      report(frame[plus as Face], n, t);
      report(frame[minus as Face], -n, t);
      hold(next, t + holdAt);
    } else if (base === base.toLowerCase()) {
      const face = base.toUpperCase() as Face;
      const next = rotateFrame(frame, AXIS[face], (POSITIVE.has(face) ? 1 : -1) * n);
      report(frame[OPPOSITE[face]], n, t);
      hold(next, t + holdAt);
    } else report(frame[base as Face], n, t);
  }
  turns.sort((a, b) => a.t - b.t);
  holds.sort((a, b) => a.t - b.t);
  return { turns, holds };
}

/** The scramble that the turns solve: their inverse, white top and green front. */
function scrambleFor(turns: readonly TimedTurn[]): string {
  const out: [Face, number][] = [];
  for (const turn of [...turns].reverse()) {
    const last = out[out.length - 1];
    const amount = 4 - turn.amount;
    if (last && last[0] === turn.face) {
      last[1] = (last[1] + amount) % 4;
      if (last[1] === 0) out.pop();
    } else out.push([turn.face, amount]);
  }
  return out.map(([face, a]) => `${face}${['', '', '2', "'"][a]}`).join(' ');
}

function record(start: ColourHolding, made: readonly Made[]): SolveRecord {
  const { turns, holds } = perform(start, made);
  const scramble = scrambleFor(turns);
  const from = applyPlan(SOLVED, planSetup(scramble, colourFrame({ top: 'white', front: 'green' })!)!);
  let state = from;
  const solve = cubeSolve({
    scramble, scrambleHolding: { top: 'white', front: 'green' }, start: from,
    turns: turns.map((turn) => ({ ...turn, cubeTime: turn.t, state: (state = applyTurn(state, turn.face, turn.amount)) })),
  });
  return { ...solve, holds };
}

const kpuzzle = await cube3x3x3.kpuzzle();
const shown = (state: CubeState, frame: Frame) => new KTransformation(kpuzzle, cubingTransformationData(state)).applyAlg(frameRotation(frame));
type Orbits = Record<string, { permutation: number[]; orientationDelta: number[] }>;
/** The same cube on screen: every piece in place and turned alike (a centre's own turn cannot be seen). */
function sameOnScreen(a: KTransformation, b: KTransformation): boolean {
  const [x, y] = [a.transformationData as unknown as Orbits, b.transformationData as unknown as Orbits];
  return ['EDGES', 'CORNERS', 'CENTERS'].every((orbit) => x[orbit].permutation.every((p, i) => p === y[orbit].permutation[i])
    && (orbit === 'CENTERS' || x[orbit].orientationDelta.every((o, i) => o === y[orbit].orientationDelta[i])));
}

/** The holding in force once every change before `t` (up to it, `inclusive`) is made. */
const heldAt = (holds: readonly Hold[], t: number, inclusive: boolean) => colourFrame([holds[0], ...holds.slice(1).filter((h) => (inclusive ? h.t <= t : h.t < t))].pop()!.holding)!;

let checked = 0;
/**
 * `whole`: the record's readings too. A stage that ends between a slice's
 * two turns (as one can on these short made-up cubes) reads the slice's
 * parts as outer turns, as the window does for a smart cube's slice.
 */
function check(name: string, start: ColourHolding, made: readonly Made[], expected: string, moves: number, whole = true) {
  const r = record(start, made);
  const plan = recordHoldPlan(r)!;
  const read = readTurns(r.turns!, colourFrame(start)!, { held: { plan, offset: 0 } });
  assert.equal(read.moves.map((m) => m.move).join(' '), expected, `${name}: notation`);
  assert.equal(countMoves(read.moves), moves, `${name}: moves`);
  // Each move leaves the cube held as the holds say once it is made (a joined change counted with its turn).
  read.moves.forEach((m) => {
    // A rotation's own change; a wide turn's or slice's within the window; none made with an outer turn.
    const outer = /^[URFDLB]/.test(m.move);
    const want = heldAt(r.holds!, m.rotation || outer ? m.t : m.t + HOLD_JOIN_MS, !outer);
    assert.ok(m.frame.U === want.U && m.frame.F === want.F, `${name}: held after ${m.move}`);
  });
  if (!whole) {
    checked++;
    return;
  }
  // The record: its moves, stages and replay.
  assert.equal(modeMoveCount(r), moves, `${name}: the record's moves`);
  const stages = modeRecordStages(r)!;
  assert.equal(stages.reduce((n, s) => n + s.moves, 0), moves, `${name}: the stages' moves`);
  const replay = recordReplay(r)!;
  assert.ok(replay, `${name}: a replay`);
  replay.moves.forEach((m, i) => {
    const before = replay.points[i];
    const after = replay.points[i + 1];
    // cubing.js plays the move from the cube before to the cube after: no jump on screen.
    assert.ok(sameOnScreen(shown(before.state, before.frame).applyAlg(m.move), shown(after.state, after.frame)), `${name}: step ${i} ${m.move} plays to the next point`);
    // setup-guide.ts reads it the same: the cube's turns and the holding after.
    const plan = planSetup(m.move, before.frame)!;
    assert.ok(stateEquals(applyPlan(before.state, plan), after.state), `${name}: ${m.move} turns the cube as setup-guide reads it`);
    assert.ok(plan.finalFrame.U === after.frame.U && plan.finalFrame.F === after.frame.F, `${name}: ${m.move} leaves it held as setup-guide reads it`);
  });
  assert.equal(replay.moves.filter((m) => !m.rotation).length, moves);
  // Shown scaled, and its link: read the same.
  for (const stretch of [0.4, 2.5]) {
    const scaled = stretchedSolve(r, stretch);
    assert.deepEqual(modeRecordStages(scaled)!.map((s) => s.notation), stages.map((s) => s.notation), `${name}: shown at ${stretch}`);
    assert.equal(scaled.holds!.length, r.holds!.length);
  }
  for (const scales of [{ recog: 0.5, exec: 0.8 }, { recog: 2, exec: 1.3 }]) {
    const back = decodeSolveLink(encodeSolveLink(linkedSolve(r, scales)))!;
    assert.deepEqual(modeRecordStages(back)!.map((s) => s.notation), stages.map((s) => s.notation), `${name}: linked at ${JSON.stringify(scales)}`);
  }
  // Its link: version 2, read back the same.
  const data = encodeSolveLink(r)!;
  assert.ok(data, `${name}: a link`);
  assert.equal(fromBase64Url(data)![0], 4, `${name}: version 2's first byte`);
  const back = decodeSolveLink(data)!;
  assert.deepEqual(back.holds, r.holds, `${name}: holds back`);
  assert.deepEqual(back.turns, r.turns, `${name}: turns back, to the ms`);
  assert.deepEqual(modeRecordStages(back)!.map((s) => [s.notation, s.moves, s.ms]), stages.map((s) => [s.notation, s.moves, s.ms]), `${name}: stages back`);
  assert.equal(encodeSolveLink(back), data, `${name}: written again the same`);
  // Without its holds, the same record writes version 1 as before.
  const plain = { ...r };
  delete plain.holds;
  assert.equal(fromBase64Url(encodeSolveLink(plain)!)![0], 1, `${name}: version 1 without holds`);
  checked++;
}

const YG: ColourHolding = { top: 'yellow', front: 'green' };
const WG: ColourHolding = { top: 'white', front: 'green' };

// A rotation in a pause between two F2L pairs.
check('rotation', YG, [['R', 0], ['U', 150], ["R'", 300], ['y', 800], ['U', 1300], ['R', 1450], ["U'", 1600], ["R'", 1750]],
  "R U R' y U R U' R'", 7);
// Wide turns, their change seen before and after the turn.
check('wide', YG, [['F', 0], ['R', 150], ['U', 300], ["R'", 450], ["U'", 600], ["F'", 750], ['f', 1400, -14], ['R', 1550], ['U', 1700], ["R'", 1850], ["U'", 2000], ["f'", 2150, 20]],
  "F R U R' U' F' f R U R' U' f'", 12);
// Every wide turn, either way, and a half one.
check('wide all', WG, [['r', 0, 10], ["l'", 300, -10], ['u', 600, 22], ["d'", 900, -22], ['b', 1200, 8], ["f'", 1500, -8], ['r2', 1800, 30]],
  "r l' u d' b f' r2", 7);
// An H perm made with slices: M2 as two pairs with its change between, M and M' either side.
check('slices', YG, [['M2', 0, 10], ["U'", 700], ['M', 1000, -8], ['U2', 1300], ["M'", 1700, 14], ["U'", 2000], ['M2', 2300, 10], ['U2', 3000]],
  "M2 U' M U2 M' U' M2 U2", 8);
// E and S.
check('E S', WG, [['E', 0, 12], ["S'", 400, -12], ['E2', 800, 20]], "E S' E2", 3, false);
// A rotation right after an unrelated turn (25 ms) stays a rotation, as does one after a turn on its axis the other way.
check('rotation after a turn', YG, [['R', 0], ['y', 25], ['U', 400], ['y', 425], ['R', 800]], 'R y U y R', 3);
// A change that would make a wide turn, but just outside the window: a turn, then a rotation.
check('just outside', YG, [["R'", 0], ['x', HOLD_JOIN_MS + 30], ['U', 500]], "R' x U", 2);
// Rotations in a pause merge: y y' is none, y y is y2, x2 then y two.
check('pause', YG, [['R', 0], ['y', 400], ["y'", 900], ['U', 1500], ['y', 1900], ['y', 2300], ['R', 2800], ['x2', 3300], ['y', 3700], ['U', 4200]],
  'R U y2 R x2 y U', 4);
// A wide turn at the very start, its change seen before the first turn.
check('first wide', YG, [['r', 0, -20], ['U', 300], ["r'", 600, 15]], "r U r'", 3);

// --- What a smart cube's solve reads stays as it was: no holds, the window.
{
  const r = record(YG, [['M', 0, 10], ['U', 500]]);
  const plain: SolveRecord = { ...r };
  delete plain.holds;
  const read = readTurns(plain.turns!, colourFrame(YG)!);
  assert.equal(read.moves.map((m) => m.move).join(' '), 'M U', 'without holds, the 60 ms rule');
  // With holds, two opposite turns and no change of holding are two turns.
  const held = { ...r, holds: [{ t: 0, holding: YG }] };
  assert.equal(readTurns(held.turns!, colourFrame(YG)!, { held: { plan: recordHoldPlan(held)!, offset: 0 } }).moves.map((m) => m.move).join(' '), "R L' B", 'with holds that never change, two turns, and the next read as held');
}

// --- Storage keeps holds and drops broken ones.
{
  const r = record(YG, [['R', 0], ['y', 400], ['U', 800]]);
  assert.deepEqual(parseSolveRecord(JSON.parse(JSON.stringify(r)))!.holds, r.holds);
  for (const bad of [[], [{ t: 0 }], [{ t: 0, holding: { top: 'white', front: 'yellow' } }], [{ t: 5, holding: YG }, { t: 1, holding: WG }], 'x', [{ t: NaN, holding: YG }]]) {
    const parsed = parseSolveRecord({ ...JSON.parse(JSON.stringify(r)), holds: bad })!;
    assert.ok(parsed && parsed.holds === undefined, `broken holds dropped: ${JSON.stringify(bad)}`);
  }
}

// --- Broken, cut and hostile version 2 data is refused quickly.
{
  const r = record(YG, [['F', 0], ['R', 150], ['U', 300], ["R'", 450], ["U'", 600], ["F'", 750], ['y', 1200], ['f', 1400, -14], ['R', 1550]]);
  const good = encodeSolveLink(r)!;
  const bytes = fromBase64Url(good)!;
  for (let cut = 1; cut < bytes.length; cut++) assert.equal(decodeSolveLink(toBase64Url(bytes.slice(0, cut))), null, `cut at ${cut}`);
  for (let i = 0; i < bytes.length * 8; i++) {
    const flipped = bytes.slice();
    flipped[i >> 3] ^= 0x80 >> (i & 7);
    const back = decodeSolveLink(toBase64Url(flipped));
    // A flip may still read as some solve, but never throws and always holds together.
    if (back) assert.ok(back.turns && modeRecordStages(back), `flip ${i}`);
  }
  // As many turns and changes as fit, all at one time: read, or refused, in time.
  const w = new Writer();
  w.put(4, 8); w.put(0, 2); w.put(1, 1); w.put(0, 2); w.eg(0, 10); w.put(0, 1);
  w.put(0, 1); w.eg(1, 4); w.put(0, 5); // scramble: U
  w.put(0, 2); w.put(0, 1); w.put(0, 1);
  w.put(1, 1); w.eg(1999, 6); w.put(0, 3);
  for (let i = 0; i < 2000; i++) { w.put(i % 2 ? 2 : 4, 4); w.eg(0, 0); }
  w.put(0, 1);
  w.eg(1999, 2); w.put(0, 3);
  for (let i = 0; i < 2000; i++) { w.put(i % 24, 5); if (i === 0) { w.put(0, 1); w.eg(0, 6); } else w.eg(0, 0); }
  const hostile = toBase64Url(w.bytes());
  const started = performance.now();
  decodeSolveLink(hostile.slice(0, SOLVE_LINK_MAX));
  const plan = planHolds(Array.from({ length: 2000 }, (_, i) => ({ face: (i % 2 ? 'R' : 'L') as Face, amount: 1, t: 0 })), Array.from({ length: 2000 }, (_, i) => ({ t: 0, holding: [YG, { top: 'yellow', front: 'red' } as ColourHolding][i % 2] })));
  assert.ok(plan.frames.length === 2001);
  const took = performance.now() - started;
  assert.ok(took < 1500, `hostile data read in ${Math.round(took)} ms`);
  for (const text of ['BA', 'BAAA', `B${'_'.repeat(400)}`]) assert.equal(decodeSolveLink(text), null);
}

// A solve in front of the camera (docs/camera-solve.md): turns read onto the one its hand timed, and off again.
{
  const scramble = "R U F", holding = { top: 'white', front: 'green' } as const;
  const read = filmedRecord({
    scramble, scrambleHolding: holding, holds: [{ t: 0, holding }], clock: { from: 0, to: 1234.4, byHand: true },
    turns: (['F', 'U', 'R'] as const).map((face, i) => ({ face, amount: 3 as const, t: 300 + i * 300 })),
  })!;
  assert.ok(read.solved);
  // The hand's time a thousandth off the frames' clock, a star and +2 set while it was read.
  const timed: SolveRecord = { ...handSolve("U R' F2", 1235, { inspectionMs: 9000 }), readFrom: 'camera', penalty: 'plus2', favorite: true };
  const full = withReadTurns(timed, read.record, true);
  assert.deepEqual([full.id, full.ms, full.recordedAt, full.timer, full.penalty, full.favorite, full.inspectionMs, full.event], [timed.id, 1235, timed.recordedAt, 'hand', 'plus2', true, 9000, 'cfop']);
  assert.deepEqual([full.scramble, full.turns!.length, full.turns!.at(-1)!.t], [scramble, 3, 1235], 'on the scramble its turns start from, the last until the press');
  assert.equal(modeRecordStages(full)!.reduce((sum, stage) => sum + stage.ms, 0), 1235, 'its stages add up to the time');
  assert.ok(!bySmartCube(full) && !bySmartCube({ ...full, timer: 'cube' }) && bySmartCube({ timer: 'cube' }));
  assert.equal(decodeSolveLink(encodeSolveLink({ ...full, timer: 'cube' }))!.timer, 'hand', 'nor does its link say so');
  assert.deepEqual(withoutReadTurns(full, timed.scramble), timed, 'off again, it is as it was');
  const unsure = withReadTurns(timed, read.record, false);
  assert.deepEqual(unsure, { ...full, turnsUnsure: true }, 'turns nobody is sure of: the same record, with a mark');
  assert.deepEqual([withSureTurns(unsure), withReadTurns(unsure, read.record, true)], [full, full], 'told to be right, or read again and sure');
  assert.deepEqual(withoutReadTurns(unsure, timed.scramble), timed);
  assert.deepEqual([unsure, full, {}].map(videoSolveMark), ['カメラ・未確認', 'カメラ', '動画']);
  assert.equal(parseSolveRecord(JSON.parse(JSON.stringify(unsure)))!.turnsUnsure, true, 'and it is kept');
  // One kept before they counted.
  const kept: SolveRecord = { ...full, videoFit: -0.4, timer: 'cube', recordedAt: '2026-12-25T00:00:00.000Z' };
  assert.deepEqual([kept, { ...kept, readFrom: undefined }, { ...kept, recordedAt: '2026-12-24T12:00:00.000Z' }, full].map(canBeCounted), [true, false, false, false]);
  assert.ok(countedId(kept.id) !== kept.id && countedId(countedId(kept.id)) === kept.id && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(countedId(kept.id)));
  assert.deepEqual([countedSolve(kept).timer, 'videoFit' in countedSolve(kept)], ['hand', false]);
}

// Several solves in one video (docs/video-solve.md): the side the camera sees, cubes that only stand there, the solved rests.
{
  assert.deepEqual([sideChoices(181).map(({ side }) => side), sideChoices(47).map(({ side }) => side)], [['F', 'R', 'B', 'L'], ['FR', 'BR', 'BL', 'FL']]);
  assert.deepEqual([[180, 180], [180, 0], [137, 47], [47, 137], [10, 350]].map(([from, to]) => quartersTo(from, to)), [0, 2, 1, 3, 0]);
  const holds: Hold[] = [{ t: 0, holding: { top: 'white', front: 'green' } }];
  assert.deepEqual([0, 1, 2, 3].map((quarters) => turnedHolds(holds, quarters)[0].holding.front), ['green', 'red', 'blue', 'orange'], 'the camera at R after a quarter: what was their R is their F');

  const place = (x: number, still: boolean) => ({ box: { x, y: 200, side: 100 }, still });
  const many = (count: number, x: number, still: boolean) => Array.from({ length: count }, () => place(x, still));
  // Solved here, another cube over there while this one is out of sight, solved here again.
  const seen = [...many(300, 200, false), null, ...many(90, 500, true), ...many(20, 505, false), ...many(300, 210, false)];
  assert.deepEqual([framesOfOthers(seen, 30).length, framesOfOthers(seen, 30)[0]], [110, 301]);
  assert.deepEqual(framesOfOthers([...many(300, 200, false), ...many(900, 500, true), ...many(120, 500, false)], 30), [], 'one that lay long and was then solved is no other');
  assert.deepEqual(framesOfOthers(many(300, 200, true), 30), [], 'the only one there');

  // Two faces a frame, each cell's colour certain: of one colour where solved.
  const frames = 360, facing = new Int8Array(frames * 3).fill(-1), logs = new Float32Array(frames * 3 * 9 * 6).fill(-6);
  const solved = (frame: number) => frame < 30 || (frame >= 120 && frame < 150) || (frame >= 180 && frame < 200) || frame >= 350;
  for (let frame = 0; frame < frames; frame++) for (const place of [0, 1]) {
    facing[frame * 3 + place] = place * 2;
    for (let cell = 0; cell < 9; cell++) logs[(frame * 27 + place * 9 + cell) * 6 + (solved(frame) ? place * 2 : cell % 6)] = -0.01;
  }
  // A last algorithm in a blur, a second before the last rest: its faces look nearly of one colour, one of them for certain.
  for (let frame = 310; frame < 324; frame++) for (const place of [0, 1]) for (let cell = 0; cell < 9; cell++) {
    const at = (frame * 27 + place * 9 + cell) * 6;
    logs.fill(-6, at, at + 6);
    logs[at + place * 2] = place ? -0.01 : -1.2;
  }
  const rests = solvedRests(facing, logs, 30);
  assert.equal(rests.length, 3, 'solved again within 3 seconds is the same rest');
  assert.ok([[0, 30, 30], [120, 150, 200], [350, 360, 360]].every((want, i) => [rests[i].from, rests[i].solved, rests[i].to].every((frame, k) => Math.abs(frame - want[k]) <= 3)), JSON.stringify(rests));
}

console.log(`ok: ${checked} solves with holds read, replayed, scaled and linked; storage, version 1 and hostile links checked`);
