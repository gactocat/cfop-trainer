// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-two-layer-method.mts
//
// How a solve made its first two layers (lib/solve/two-layer-method.ts):
// solves made by the developer cube's solver pair by pair (F2L, plain and
// human-like), a layer at a time (LBL: corners then edges; M2L: edges then
// corners), in every cross colour, as CFOP and F2L-only records, read back
// as made; a pair or a piece in by chance, a piece taken out and put back,
// and solves that mix the two read as the rules say; the stages, moves and
// replay with the layers in place of the pairs; a share link of one read
// back the same, and its share image's stages by these names and the earlier.
import assert from 'node:assert/strict';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { applyTurn, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { colourFace, colourFrame, CUBE_COLOURS, holdingFrame, turnedDown, type ColourHolding, type CubeColour } from '@/lib/smart-cube/holding';
import { type TestCubeTurn } from '@/lib/smart-cube/test-cube';
import { cfopLevel, isTwoLayerStage } from '@/lib/solve/cfop-split';
import { modeCubeSolve, modeMoveCount, modeRecordStages, readModeRecord, recordReplay } from '@/lib/solve/mode-record';
import { decodeSolveLink, encodeSolveLink } from '@/lib/solve/solve-link';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { sharePayload } from '@/lib/share-image/from-record';
import { parseSharePayload } from '@/lib/share-image/payload';
import { layerPieces } from '@/lib/solve/two-layer-method';
import { scrambleState } from '@/lib/solve/scramble';
import { paceSolution, solveCfop, type CfopPace, type CfopSolution, type HumanLevel, type TwoLayerMethod } from '@/lib/solver/cfop-solver';
import { initTwoPhase, invertMoves, randomCubeState, solveTwoPhase } from '@/lib/solver/two-phase';

let checks = 0;
const ok = (condition: boolean, message: string) => { assert.ok(condition, message); checks++; };
const eq = <T,>(actual: T, expected: T, message: string) => { assert.deepEqual(actual, expected, message); checks++; };

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

initTwoPhase();
const OLL = Object.values(OLL_PRESET_ALGORITHMS);
const PLL = Object.values(PRESET_ALGORITHMS);
const WCA: ColourHolding = { top: 'white', front: 'green' };
const HOLDINGS: ColourHolding[] = [WCA, { top: 'yellow', front: 'blue' }, { top: 'green', front: 'red' }];
const PACE: CfopPace = { cross: { tps: 5, recogMs: 0 }, f2l: { tps: 5, recogMs: 600 }, oll: { tps: 6, recogMs: 500 }, pll: { tps: 6, recogMs: 500 } };

/** A scramble that leaves `state` when turned in `holding`. */
function scrambleOf(state: CubeState, holding: ColourHolding): string {
  const frame = colourFrame(holding)!;
  // Solved in the cube's frame, then written as turned from the holding: the cube frame's state is the same.
  const moves = invertMoves(solveTwoPhase(state, { targetLength: 21, timeLimitMs: 5000 })!);
  const scramble = moves.map((m) => {
    const held = (Object.keys(frame) as Face[]).find((f) => frame[f] === m.face)!;
    return `${held}${m.amount === 1 ? '' : m.amount === 2 ? '2' : "'"}`;
  }).join(' ');
  assert.ok(JSON.stringify(scrambleState(scramble, frame)) === JSON.stringify(state), 'scramble leaves the state');
  return scramble;
}

const play = (state: CubeState, turns: readonly TestCubeTurn[]) => turns.reduce((s, [f, n]) => applyTurn(s, f, n), state);
const turnsOf = (solution: CfopSolution) => solution.stages.flatMap((s) => s.turns);

/** A record of `turns` made from `start` (scrambled as `scramble`), timed at `pace`. */
function recordOf(mode: 'cfop' | 'f2l', scramble: string, holding: ColourHolding, cross: CubeColour, start: CubeState, turns: readonly TestCubeTurn[], random: () => number, human: HumanLevel = 'off'): SolveRecord {
  const paced = paceSolution(start, { cross: colourFace(cross), stages: [{ stage: 'cross', moves: '', moveCount: turns.length, turns: [...turns], moveEnds: turns.map((_, i) => i) }] }, PACE, random, human);
  let t = 5_000;
  let s = start;
  const timed = paced.map(({ turn: [face, amount], waitMs }) => {
    t += waitMs;
    s = applyTurn(s, face, amount);
    return { face, amount, cubeTime: t, state: s };
  });
  return modeCubeSolve(mode, { scramble, scrambleHolding: holding, cross, start, turns: timed });
}

const methodOf = (record: SolveRecord) => readModeRecord(record)?.layers?.method ?? 'f2l';
const options = (cross: CubeColour, holding: ColourHolding, method: TwoLayerMethod, extra: object = {}) =>
  ({ cross: colourFace(cross), frame: turnedDown(colourFrame(holding)!, cross).frame, oll: OLL, pll: PLL, method, ...extra });

// --- Many solves of each method, every cross colour, CFOP and F2L-only
const tally: Record<string, Record<string, number>> = {};
const other = { lbl: [0, 0, 0, 0, 0], m2l: [0, 0, 0, 0, 0] };
for (const method of ['f2l', 'lbl', 'm2l'] as const) {
  for (const human of method === 'f2l' ? (['off', 'mild', 'strong'] as const) : (['off', 'strong'] as const)) {
    const key = `${method}${human === 'off' ? '' : ` (${human})`}`;
    tally[key] = { f2l: 0, lbl: 0, m2l: 0 };
    const count = method === 'f2l' && human !== 'off' ? 60 : 120;
    for (let i = 0; i < count; i++) {
      const random = seeded(1_000 * (method.length + human.length) + i * 7 + (method === 'm2l' ? 500_000 : 0));
      const cross = CUBE_COLOURS[i % 6];
      const holding = HOLDINGS[i % HOLDINGS.length];
      const mode = i % 4 === 3 ? 'f2l' : 'cfop';
      // F2L-only: a state with the cross solved (a random one, its cross made).
      const random0 = randomCubeState(random);
      const from = mode === 'cfop' ? random0 : play(random0, turnsOf(solveCfop(random0, { ...options(cross, holding, 'f2l'), until: 'cross' })!));
      const scramble = scrambleOf(from, holding);
      const solution = solveCfop(from, { ...options(cross, holding, method, { human, random }), until: mode === 'f2l' ? 'f2l' : 'solved' });
      ok(!!solution, `${key} ${i}: solved`);
      const turns = turnsOf(solution!);
      if (mode === 'f2l') ok(cfopLevel(play(from, turns), colourFace(cross)) >= 5, `${key} ${i}: the first two layers made`);
      const record = recordOf(mode, scramble, holding, cross, from, turns, random, human);
      // How many of the other kind were in when the first kind was first all in (cross whole), counted here on its own:
      // two or more is a solve that made pairs as it went (by chance), which the rule reads as F2L.
      const crossFace = colourFace(cross);
      let st = from;
      let early = -1;
      for (const [f, n] of turns) {
        st = applyTurn(st, f, n);
        const p = layerPieces(st, crossFace);
        if (p && (method === 'lbl' ? p.corners === 4 : p.edges === 4)) {
          early = method === 'lbl' ? p.edges : p.corners;
          break;
        }
      }
      const expected = method !== 'f2l' && early >= 2 ? 'f2l' : method;
      if (method !== 'f2l') other[method][early]++;
      const read = methodOf(record);
      tally[key][read]++;
      eq(read, expected, `${key} ${i} (${mode}, ${cross} cross, ${early} of the other kind in): read as ${expected}`);
      if (read !== method) continue;
      // The stages: the cross, then two layers in the order made (or the four pairs), each ending where the reading says.
      const stages = modeRecordStages(record)!;
      const names = stages.map((s) => s.stage).filter(isTwoLayerStage);
      eq(names, method === 'f2l' ? ['f2l1', 'f2l2', 'f2l3', 'f2l4'] : method === 'lbl' ? ['lbl1', 'lbl2'] : ['m2l1', 'm2l2'], `${key} ${i}: its stages`);
      eq(stages.reduce((n, s) => n + s.moves, 0) , modeMoveCount(record), `${key} ${i}: the moves add up to the solve's`);
      const replay = recordReplay(record);
      ok(!!replay && replay.stages.map((s) => s.stage).join() === stages.map((s) => s.stage).join(), `${key} ${i}: the replay in the same stages`);
      if (method !== 'f2l') {
        const layer = replay!.stages.find((s) => s.stage === `${method}1`)!;
        const at = layerPieces(replay!.points[layer.to].state, colourFace(cross))!;
        ok(method === 'lbl' ? at.corners === 4 : at.edges === 4, `${key} ${i}: the first layer's stage ends with it done`);
        ok(!stages.some((s) => s.skipped && isTwoLayerStage(s.stage)), `${key} ${i}: neither layer skipped`);
      }
    }
  }
}

// --- Pieces in before: a pair or a piece by chance, taken out and put back, mixed
function caseRecord(name: string, seed: number, build: (start: CubeState, cross: CubeColour, holding: ColourHolding, random: () => number) => TestCubeTurn[]) {
  const random = seeded(seed);
  const cross = CUBE_COLOURS[seed % 6];
  const holding = HOLDINGS[seed % HOLDINGS.length];
  const start = randomCubeState(random);
  const turns = build(start, cross, holding, random);
  ok(play(start, turns).cp.every((p, k) => p === k), `${name}: solved`);
  return recordOf('cfop', scrambleOf(start, holding), holding, cross, start, turns, random);
}
/** The first `pairs` F2L pieces (after the cross) of a pair-by-pair solve, then the rest by `method`. */
const thenBy = (pairs: number, method: TwoLayerMethod) => (start: CubeState, cross: CubeColour, holding: ColourHolding): TestCubeTurn[] => {
  const first = solveCfop(start, { ...options(cross, holding, 'f2l'), until: 'f2l' })!;
  const kept = first.stages.filter((s, k) => s.stage === 'cross' || first.stages.slice(0, k + 1).filter((x) => x.stage === 'f2l').length <= pairs).flatMap((s) => s.turns);
  const mid = play(start, kept);
  return [...kept, ...turnsOf(solveCfop(mid, options(cross, holding, method))!)];
};
/** The first `pieces` pieces of a `method` solve, then the rest pair by pair. */
const piecesThenPairs = (pieces: number, method: TwoLayerMethod) => (start: CubeState, cross: CubeColour, holding: ColourHolding): TestCubeTurn[] => {
  const first = solveCfop(start, { ...options(cross, holding, method), until: 'f2l' })!;
  const kept = first.stages.filter((s, k) => s.stage === 'cross' || first.stages.slice(0, k + 1).filter((x) => x.stage === 'f2l').length <= pieces).flatMap((s) => s.turns);
  return [...kept, ...turnsOf(solveCfop(play(start, kept), options(cross, holding, 'f2l'))!)];
};
/** A `method` solve with, after `after` pieces, a slot lifted out and put back (its face, the top, its face back), and solved on from there. */
const brokenOnTheWay = (after: number, method: TwoLayerMethod) => (start: CubeState, cross: CubeColour, holding: ColourHolding): TestCubeTurn[] => {
  const first = solveCfop(start, { ...options(cross, holding, method), until: 'f2l' })!;
  const kept = first.stages.filter((s, k) => s.stage === 'cross' || first.stages.slice(0, k + 1).filter((x) => x.stage === 'f2l').length <= after).flatMap((s) => s.turns);
  const frame = turnedDown(colourFrame(holding)!, cross).frame;
  // R U R' as held: lifts the front right slot out and puts it back elsewhere.
  const lift: TestCubeTurn[] = [[frame.R, 1], [frame.U, 1], [frame.R, 3]];
  const mid = play(start, [...kept, ...lift]);
  return [...kept, ...lift, ...turnsOf(solveCfop(mid, options(cross, holding, method))!)];
};

const CASES: [string, (start: CubeState, cross: CubeColour, holding: ColourHolding, random: () => number) => TestCubeTurn[], TwoLayerMethod][] = [
  ['a pair first, then LBL (one edge in early)', thenBy(1, 'lbl'), 'lbl'],
  ['a pair first, then M2L (one corner in early)', thenBy(1, 'm2l'), 'm2l'],
  ['two pairs first, then LBL (mixed)', thenBy(2, 'lbl'), 'f2l'],
  ['two pairs first, then M2L (mixed)', thenBy(2, 'm2l'), 'f2l'],
  ['three pairs first, then LBL (mixed)', thenBy(3, 'lbl'), 'f2l'],
  // Read by how many edges (corners) were in when the corners (edges) were: LBL (M2L) with one at most, else F2L.
  ['two LBL corners, then pairs', piecesThenPairs(2, 'lbl'), 'lbl'],
  ['three LBL corners, then pairs', piecesThenPairs(3, 'lbl'), 'lbl'],
  ['two M2L edges, then pairs', piecesThenPairs(2, 'm2l'), 'm2l'],
  ['three M2L edges, then pairs', piecesThenPairs(3, 'm2l'), 'm2l'],
  ['LBL, a slot lifted out after two corners', brokenOnTheWay(2, 'lbl'), 'lbl'],
  ['LBL, a slot lifted out after all four corners', brokenOnTheWay(4, 'lbl'), 'lbl'],
  ['M2L, a slot lifted out after three edges', brokenOnTheWay(3, 'm2l'), 'm2l'],
  ['F2L, a slot lifted out after two pairs', brokenOnTheWay(2, 'f2l'), 'f2l'],
];
const caseResults: string[] = [];
for (const [name, build, expected] of CASES) {
  const got: Record<string, number> = { f2l: 0, lbl: 0, m2l: 0 };
  let byChance = 0;
  for (let i = 0; i < 24; i++) {
    const record = caseRecord(`${name} ${i}`, 90_000 + i * 13 + name.length, build);
    const read = methodOf(record);
    got[read]++;
    // A layer-by-layer case that made a second pair by chance before its first layer was in reads as F2L (as above).
    const split = readModeRecord(record)!.split;
    const start = recordReplay(record)!.points[0].state;
    let st = start;
    let early = -1;
    for (const [k, t] of record.turns!.entries()) {
      st = applyTurn(st, t.face, t.amount);
      if (k <= split.ends[0]) continue;
      const p = layerPieces(st, split.cross);
      if (p && (expected === 'lbl' ? p.corners === 4 : p.edges === 4)) {
        early = expected === 'lbl' ? p.edges : p.corners;
        break;
      }
    }
    const want = expected !== 'f2l' && (early >= 2 || early < 0) ? 'f2l' : expected;
    if (want !== expected) byChance++;
    eq(read, want, `${name} ${i}: read as ${want}`);
  }
  caseResults.push(`${name}: ${JSON.stringify(got)}${byChance ? ` (${byChance} with two or more of the other kind in, F2L)` : ''}`);
}

// --- A share link of a layer-by-layer solve reads back the same
for (const method of ['lbl', 'm2l'] as const) {
  const random = seeded(77 + method.length);
  const start = randomCubeState(random);
  const record = recordOf('cfop', scrambleOf(start, WCA), WCA, 'white', start, turnsOf(solveCfop(start, options('white', WCA, method))!), random);
  const shared = decodeSolveLink(encodeSolveLink(record));
  ok(!!shared, `${method}: a share link`);
  eq(modeRecordStages(shared!)!.map((s) => [s.stage, s.moves, s.notation]), modeRecordStages(record)!.map((s) => [s.stage, s.moves, s.notation]), `${method}: its link shows the same stages`);
  eq(methodOf(shared!), method, `${method}: read from the link as made`);

  // The share image's stages, sent as an app from before the names LBL1 to M2L2 sends them too.
  const payload = sharePayload(record, holdingFrame('white-green'), 'en', 'dark');
  const names = ['cross', `${method}1`, `${method}2`];
  eq(payload.stages.slice(0, 3).map((x) => x.stage as string), names, `${method}: the share image's stages`);
  eq(parseSharePayload(JSON.parse(JSON.stringify(payload)))!.stages, payload.stages, `${method}: read by the server as sent`);
  const before = method === 'lbl' ? ['cross', 'layer1', 'layer2'] : ['cross', 'layer2', 'layer1'];
  const old = { ...payload, stages: payload.stages.map((x, i) => ({ ...x, stage: before[i] ?? x.stage })) };
  eq(parseSharePayload(JSON.parse(JSON.stringify(old)))!.stages, payload.stages, `${method}: an earlier app's names read as these`);
}

console.log(Object.entries(tally).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n'));
console.log(`other kind in when the first layer was done (0..4): LBL edges ${other.lbl}, M2L corners ${other.m2l}`);
console.log(caseResults.join('\n'));
console.log(`${checks} checks passed`);
