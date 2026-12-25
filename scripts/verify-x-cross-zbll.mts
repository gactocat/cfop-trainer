// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-x-cross-zbll.mts
//
// A cross made with pairs in it (lib/solve/x-cross.ts) and a last layer made
// at once (lib/solve/zbll.ts): one to three pairs on the cross's last turn
// named XCross to XXXCross in every colour, four not; ZBLLs of every set
// named by it, from every side and after any AUF; and none for what ends the
// same way: every OLL preset and COLL followed by a PLL skip, two algorithms
// in a row, a beginner's corners twisted last. Of 120 developer cube solves
// of each method, who never aim for either, no ZBLL and only the XCrosses
// luck makes. What a solve with them shows, its link and share image, no
// shortest moves, and its figures apart from the ordinary ones' in the
// judgements and on Stats.
import assert from 'node:assert/strict';
import { COLL_ALGORITHMS, EDGES_UP_SETS, type EdgesUpSet } from '@/data/coll-algorithms';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { withoutOuterRotations } from '@/lib/cube-rotation';
import { applyTurn, FACES, SOLVED, stateEquals, type CubeState } from '@/lib/smart-cube/cube-state';
import { colourFace, colourFrame, CUBE_COLOURS, holdingFrame, oppositeColour, rotateFrame, turnedDown, type ColourHolding, type CubeColour } from '@/lib/smart-cube/holding';
import { planSetup } from '@/lib/smart-cube/setup-guide';
import { stepTurns, type TestCubeTurn } from '@/lib/smart-cube/test-cube';
import { cfopLevel } from '@/lib/solve/cfop-split';
import { modeCubeSolve, modeRecordStages, readModeRecord, recordReplay } from '@/lib/solve/mode-record';
import { recordFacts } from '@/lib/solve/record-facts';
import { scrambleState } from '@/lib/solve/scramble';
import { stageStatsOf } from '@/lib/solve/solve-analysis';
import { evaluateSolve } from '@/lib/solve/solve-evaluation';
import { decodeSolveLink, encodeSolveLink } from '@/lib/solve/solve-link';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { recordLastLayer } from '@/lib/solve/stage-algorithm';
import { plainShortNames, recordStageCases, recordStageKinds, stageCaseName } from '@/lib/solve/stage-case';
import { stageOptimalRequest } from '@/lib/solve/stage-optimal-request';
import { X_CROSSES } from '@/lib/solve/x-cross';
import { sharePayload } from '@/lib/share-image/from-record';
import { parseSharePayload } from '@/lib/share-image/payload';
import { paceSolution, solveCfop, type CfopPace, type HumanLevel, type TwoLayerMethod } from '@/lib/solver/cfop-solver';
import { paceRoux, solveRoux } from '@/lib/solver/roux-solver';
import { initTwoPhase, invertMoves, randomCubeState, solveTwoPhase } from '@/lib/solver/two-phase';
import type { OLLId } from '@/types/oll';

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

// One of each set as SpeedCubeDB lists it (https://www.speedcubedb.com/a/3x3/ZBLL, 2026-12-25).
const ZBLL: Record<EdgesUpSet, string> = {
  H: "R U2 R' U' R U' R D' R U' R' D R U R",
  Pi: "R' U' R U' R2 D' R U R' D R2 U' R' U2 R",
  U: "R' U2 R U R2 F' R U R U' R' F R",
  T: "R U R' U' D R' U R' U' R' U R2 D'",
  L: "R' U2 R U2 R' U' R2 D R' U2 R D' R2 U2 R",
  AS: "R U2 R2 F2 U' R2 U' R2 U F2 U R",
  S: "R' U R U2 R' U R2 D R' U R D' R'",
};

const OLL = Object.values(OLL_PRESET_ALGORITHMS);
const PLL = Object.values(PRESET_ALGORITHMS);
const WCA: ColourHolding = { top: 'white', front: 'green' };
const PACE: CfopPace = { cross: { tps: 5, recogMs: 0 }, f2l: { tps: 5, recogMs: 600 }, oll: { tps: 6, recogMs: 500 }, pll: { tps: 6, recogMs: 500 } };
initTwoPhase();

type Turns = readonly TestCubeTurn[];
const statesOf = (start: CubeState, turns: Turns) => { let s = start; return turns.map(([f, n]) => (s = applyTurn(s, f, n))); };
const after = (start: CubeState, turns: Turns) => turns.reduce((s, [f, n]) => applyTurn(s, f, n), start);
const undo = (turns: Turns): TestCubeTurn[] => [...turns].reverse().map(([f, n]) => [f, n === 1 ? 3 : 1]);
const frameOf = (cross: CubeColour) => turnedDown(colourFrame(WCA)!, cross).frame;
/** An algorithm's turns, held with the cross at the bottom and turned `side` quarters about the vertical. */
const written = (alg: string, cross: CubeColour, side = 0): TestCubeTurn[] =>
  planSetup(withoutOuterRotations(alg), rotateFrame(frameOf(cross), 'y', side))!.steps.flatMap((step) => stepTurns(step.turns));
const cfop = (start: CubeState, cross: CubeColour, extra: object = {}) => solveCfop(start, { cross: colourFace(cross), frame: frameOf(cross), oll: OLL, pll: PLL, ...extra })!;
const flat = (solution: ReturnType<typeof cfop>) => solution.stages.flatMap((s) => s.turns);

let made = 0;
/** A Full Solve record of `turns` from `start`, `gap` ms apart (or each wait given). */
function recordOf(start: CubeState, turns: Turns, gap: number | readonly number[] = 150): SolveRecord {
  const states = statesOf(start, turns);
  const scramble = invertMoves(solveTwoPhase(start, { targetLength: 25, timeLimitMs: 5000 })!).map((m) => `${m.face}${m.amount === 1 ? '' : m.amount === 2 ? '2' : "'"}`).join(' ');
  assert.ok(stateEquals(scrambleState(scramble, colourFrame(WCA)!)!, start), 'the scramble leaves the state');
  let t = 0;
  return modeCubeSolve('cfop', {
    scramble, scrambleHolding: WCA, start, now: new Date(Date.UTC(2026, 11, 1) + made++ * 60_000),
    turns: turns.map(([face, amount], i) => ({ face, amount, cubeTime: (t += typeof gap === 'number' ? gap : gap[i]), state: states[i] })),
  });
}

// --- XCross to XXXCross: a cube with the cross and n pairs in, its last turn before that the cross face's.
/** A solve whose cross and `pairs` pairs came in on one turn, the rest solved as usual. */
function xSolve(pairs: number, cross: CubeColour, random: () => number): { start: CubeState; turns: TestCubeTurn[] } {
  const face = colourFace(cross);
  for (;;) {
    const from = randomCubeState(random);
    const stages = cfop(from, cross).stages;
    const led = after(from, stages.slice(0, 1 + pairs).flatMap((s) => s.turns));
    if (cfopLevel(led, face) !== 1 + pairs) continue;
    const lead: TestCubeTurn[] = [...Array.from({ length: 6 }, (): TestCubeTurn => [FACES[Math.floor(random() * 6)], random() < 0.5 ? 1 : 3]), [face, random() < 0.5 ? 1 : 3]];
    const start = after(led, undo(lead));
    if (statesOf(start, lead).slice(0, -1).some((s) => cfopLevel(s, face) > 0) || cfopLevel(start, face) > 0) continue;
    return { start, turns: [...lead, ...(cfopLevel(led, face) < 7 ? flat(cfop(led, cross)) : [])] };
  }
}
const xRecords: SolveRecord[] = [];
for (let i = 0; i < 48; i++) {
  const random = seeded(100 + i * 7);
  const pairs = 1 + (i % 4);
  const cross = CUBE_COLOURS[Math.floor(i / 4) % 6];
  const { start, turns } = xSolve(pairs, cross, random);
  const record = recordOf(start, turns);
  const reading = readModeRecord(record)!;
  if (reading.split.cross !== colourFace(cross) || reading.layers) continue;
  const name = X_CROSSES[pairs - 1] ?? null;
  eq(recordStageKinds(record).cross ?? null, name, `${i}: ${pairs} pairs with the ${cross} cross`);
  eq(recordStageCases(record).cross ?? null, name && { stage: 'cross', id: name }, `${i}: named on its row`);
  if (pairs === 1) xRecords.push(record);
}
ok(xRecords.length >= 10, `${xRecords.length} XCross solves`);

// --- ZBLL
/** A last layer solved by `alg` alone, behind a solve's first two layers: from any side, `auf` quarters of the top before it. */
function endingWith(alg: string, cross: CubeColour, random: () => number, auf = 0): { start: CubeState; turns: TestCubeTurn[] } {
  const top = colourFace(oppositeColour(cross));
  const last: TestCubeTurn[] = [...Array.from({ length: auf }, (): TestCubeTurn => [top, 1]), ...written(alg, cross, Math.floor(random() * 4))];
  // The first two layers' turns from a cube they lead to where the algorithm solves it.
  const base = flat(cfop(randomCubeState(random), cross, { until: 'f2l' }));
  return { start: after(after(SOLVED, undo(last)), undo(base)), turns: [...base, ...last] };
}
const zRecords: SolveRecord[] = [];
EDGES_UP_SETS.forEach((set, k) => {
  for (let i = 0; i < 12; i++) {
    const cross = CUBE_COLOURS[(i + k) % 6];
    const { start, turns } = endingWith(ZBLL[set], cross, seeded(3000 + k * 100 + i), i % 4);
    const record = recordOf(start, turns);
    const reading = readModeRecord(record)!;
    if (reading.layers || reading.split.cross !== colourFace(cross)) continue;
    eq(recordStageKinds(record).oll, `ZBLL ${set}`, `${set} ${i}: named`);
    eq(recordStageCases(record).oll, { stage: 'oll', id: `ZBLL ${set}` }, `${set} ${i}: in place of its OLL`);
    eq(recordStageCases(record).pll ?? null, { stage: 'pll', skip: true }, `${set} ${i}: its PLL a skip`);
    zRecords.push(record);
  }
});
ok(zRecords.length >= 60, `${zRecords.length} ZBLL solves`);

// What ends the same way and is none.
let none = 0;
const notZbll = (name: string, alg: string, i: number) => {
  const cross = CUBE_COLOURS[i % 6];
  const { start, turns } = endingWith(alg, cross, seeded(9000 + i * 3), i % 4);
  const record = recordOf(start, turns);
  if (!recordStageCases(record).oll) return;
  eq(recordStageKinds(record).oll, undefined, `${name}: an OLL`);
  none++;
};
let n = 0;
for (let id = 21; id <= 27; id++) for (const alg of OLL_PRESET_ALGORITHMS[`OLL-${id}` as OLLId]) notZbll(`OLL ${id} ${alg}`, alg, n++);
for (const set of EDGES_UP_SETS) for (const alg of COLL_ALGORITHMS[set]) notZbll(`COLL ${set} ${alg}`, alg, n++);
notZbll('two Sunes', "R U R' U R U2 R' U R U R' U R U2 R'", n++);
notZbll('a Sune then an Antisune', "R U R' U R U2 R' U' R U2 R' U' R U' R'", n++);
notZbll("a beginner's: edges round, corners round, corners twisted", "R U R' U R U2 R' U R U' L' U R' U' L U2 R' D' R D R' D' R D U R' D' R D R' D' R D R' D' R D R' D' R D U'", n++);
ok(none >= 130, `${none} ended without a PLL, none a ZBLL`);

// --- Nobody aimed for either: the developer cube's solves of every method.
const luck: Record<string, number> = {};
for (const method of ['f2l', 'lbl', 'm2l', 'roux'] as const) {
  for (let i = 0; i < 120; i++) {
    const random = seeded(500_000 + i * 13);
    const start = randomCubeState(random);
    const cross = CUBE_COLOURS[i % 6];
    const human: HumanLevel = (['off', 'mild', 'strong'] as const)[i % 3];
    const paced = method === 'roux'
      ? paceRoux(solveRoux(start, { bottom: FACES[i % 6], algorithms: [...OLL, ...PLL].flat(), random })!, PACE, random, human)
      : paceSolution(start, cfop(start, cross, { method: method as TwoLayerMethod, human, random }), PACE, random, human);
    const record = recordOf(start, paced.map((p) => p.turn), paced.map((p) => p.waitMs));
    const kinds = recordStageKinds(record);
    const reading = readModeRecord(record)!;
    eq(kinds.oll, undefined, `${method} ${i}: no ZBLL`);
    if (reading.roux || reading.layers) eq(kinds, {}, `${method} ${i}: neither, read as ${reading.roux ? 'Roux' : reading.layers!.method}`);
    if (kinds.cross) luck[`${method} ${kinds.cross}`] = (luck[`${method} ${kinds.cross}`] ?? 0) + 1;
  }
}
ok(!Object.keys(luck).some((k) => k.startsWith('roux')), 'no XCross in a Roux solve, read as CFOP or not');
ok((luck['f2l XCross'] ?? 0) <= 6, `few XCrosses by luck (${JSON.stringify(luck)})`);

// --- What such a solve shows
for (const record of [xRecords[0], xRecords[1], zRecords[0], zRecords[30]]) {
  const kinds = recordStageKinds(record);
  const stages = modeRecordStages(record)!;
  const replay = recordReplay(record)!;
  ok(!/XCross|ZBLL/.test(JSON.stringify(record)), 'nothing stored');
  eq(stages.map((s) => s.stage), ['cross', 'f2l1', 'f2l2', 'f2l3', 'f2l4', 'oll', 'pll'], 'the same rows');
  const linked = decodeSolveLink(encodeSolveLink(record)!)!;
  eq(recordStageKinds(linked), kinds, 'its link says the same');
  const payload = parseSharePayload(JSON.parse(JSON.stringify(sharePayload(record, holdingFrame('white-green'), 'en', 'dark'))))!;
  if (kinds.cross) {
    eq(payload.stages[0].case, kinds.cross, 'on its share image');
    eq(stages[1].skipped, true, 'its first pair a skip still');
    eq(stageOptimalRequest(record, replay, 'cross'), null, 'no fewest for a cross alone');
  }
  if (kinds.oll) {
    eq(payload.stages[5].case, kinds.oll, 'on its share image');
    eq(stageOptimalRequest(record, replay, 'oll'), null, 'no fewest for an OLL alone');
    eq(recordLastLayer(record).oll?.algorithm, null, "none of the OLL's algorithms");
  }
}
eq(stageCaseName({ stage: 'oll', id: 'ZBLL AS' }), 'ZBLL AS', 'a ZBLL by its name');
eq(plainShortNames({ stage: 'oll', id: 'ZBLL AS' }), { lettered: 'ZBLL AS', set: 'ZBLL', letter: 'ZBLL' }, 'shorter without its set');
eq(plainShortNames({ stage: 'cross', id: 'XXCross' }), { lettered: 'XXCross', set: 'XXCross', letter: 'XX' }, 'an XXCross by its letters at the last');
eq(plainShortNames({ stage: 'cmll', id: 'Sune Left Bar' }), { lettered: 'S Left Bar', set: 'Sune', letter: 'S' }, 'a CMLL as before');

// --- Compared with their own kind only
{
  /** `record` with every time stretched, so its stages can be set fast or slow. */
  const scaled = (record: SolveRecord, by: number, i: number): SolveRecord => ({
    ...record, id: `${record.id}-${i}`, ms: Math.round(record.ms * by), turns: record.turns!.map((t) => ({ ...t, t: Math.round(t.t * by) })),
    recordedAt: new Date(Date.UTC(2026, 10, 1) + i * 60_000).toISOString(),
  });
  /** `record` with one stage's turns `by` times as long, the rest as they were. */
  const stretched = (record: SolveRecord, stage: 'cross' | 'oll', by: number, i: number): SolveRecord => {
    const ends = readModeRecord(record)!.split.ends;
    const [from, to] = stage === 'cross' ? [0, ends[0]] : [ends[4], ends[5]];
    const base = record.turns![from].t;
    const added = (record.turns![to].t - base) * (by - 1);
    return { ...scaled(record, 1, i), turns: record.turns!.map((t, k) => ({ ...t, t: Math.round(k <= from ? t.t : k <= to ? base + (t.t - base) * by : t.t + added) })) };
  };
  // Ordinary solves, their time alike; then an XCross and a ZBLL far slower and far faster.
  const plain: SolveRecord[] = [];
  for (let i = 0; plain.length < 12; i++) {
    const random = seeded(700_000 + i);
    const start = randomCubeState(random);
    const record = recordOf(start, flat(cfop(start, 'white')));
    if (Object.keys(recordStageKinds(record)).length === 0 && !recordStageCases(record).cross && 'id' in recordStageCases(record).oll!) plain.push(record);
  }
  const before = Array.from({ length: 48 }, (_, i) => scaled(plain[i % 12], 1 + (i % 7) / 50, i)).reverse();
  for (const by of [0.2, 5]) {
    for (const [record, stage] of [[xRecords[2], 'cross'], [zRecords[3], 'oll']] as const) {
      const judged = evaluateSolve(before, scaled(record, by, 900));
      eq(judged.stages.filter((m) => m.stage === stage), [], `${stage} made ${by < 1 ? 'fast' : 'slow'}: no word with none of its kind before it`);
      // An ordinary one that much off is told, so the silence is its kind's.
      ok(evaluateSolve(before, scaled(plain[0], by, 901)).stages.length > 0, `an ordinary solve ${by} times as long is told`);
    }
  }
  // The other way round: an XCross and a ZBLL a hundred times as fast before it change nothing in what an ordinary cross and OLL are told.
  for (const [record, stage] of [[xRecords[3], 'cross'], [zRecords[5], 'oll']] as const) {
    const target = stretched(scaled(plain[1], 1, 950), stage, 0.5, 950);
    const told = (list: SolveRecord[]) => evaluateSolve(list, target).stages.filter((m) => m.stage === stage).map((m) => [m.measure, m.tone, !!m.best]);
    ok(told(before).some(([, tone, best]) => tone === 'good' && best), `an ordinary ${stage} made fast is its best`);
    eq(told([stretched(record, stage, 0.01, 800), stretched(record, stage, 0.01, 801), ...before]), told(before), `an ordinary ${stage} is judged as without them`);
  }
  // With 20 of its own kind it is judged against them.
  const own = Array.from({ length: 24 }, (_, i) => scaled(xRecords[2], 1 + (i % 7) / 50, 1000 + i)).reverse();
  ok(evaluateSolve(own, scaled(xRecords[2], 0.5, 1100)).stages.some((m) => m.stage === 'cross' && m.tone === 'good'), 'an XCross among 24 is judged');

  // Stats: out of the means and bests, counted beside them.
  const factsOf = (record: SolveRecord) => ({ record, facts: { ...recordFacts(record, 'figures'), ...recordFacts(record, 'cases') } });
  const some = plain.map(factsOf);
  const [alone, both] = [stageStatsOf(some)!, stageStatsOf([...some, factsOf(xRecords[0]), factsOf(zRecords[0])])!];
  const row = (stats: typeof alone, stage: string) => stats.stages.find((s) => s.stage === stage)!;
  eq([row(alone, 'cross').apart, row(alone, 'oll').apart, row(both, 'cross').apart, row(both, 'oll').apart], [0, 0, 1, 1], 'counted apart');
  eq(row(both, 'cross').skips + row(both, 'oll').skips, row(alone, 'cross').skips + row(alone, 'oll').skips + (recordStageCases(xRecords[0]).oll && 'skip' in recordStageCases(xRecords[0]).oll! ? 1 : 0), 'and no skip');
  const crossMs = [...plain, zRecords[0]].map((r) => modeRecordStages(r)![0].ms);
  eq(Math.round(row(both, 'cross').ms!), Math.round(crossMs.reduce((a, b) => a + b, 0) / crossMs.length), "the Cross's mean is of crosses alone");
  // The first ZBLL is of H, OLL 21: met, though not among the cases' times.
  const only = stageStatsOf([factsOf(zRecords[0])])!.oll!;
  eq([only.cases.length, only.seen], [0, 1], "a ZBLL's OLL is no case's time, but met");
  eq(factsOf(zRecords[0]).facts.cases!.oll, 'OLL-21', 'and known by its number');
  eq(both.oll!.cases, stageStatsOf([...some, factsOf(xRecords[0])])!.oll!.cases, 'nothing of it among the OLL cases');
  const sum = both.stages.reduce((total, s) => total + s.share, 0);
  ok(Math.abs(sum - both.totalMs) < 1e-6, 'the shares still make the whole solve');
  eq(recordFacts(xRecords[0], 'optimal').crossFewest, undefined, "no fewest for an XCross's moves");
  ok(recordFacts(plain[0], 'optimal').crossFewest !== undefined, 'a cross alone has it');
}

console.log(`${checks} checks: ${xRecords.length} XCrosses, ${zRecords.length} ZBLLs, ${none} last layers that only end like one; by luck in 120 solves a method: ${JSON.stringify(luck)}`);
