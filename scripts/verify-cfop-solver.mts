// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-cfop-solver.mts
//
// The developer cube's "Solve with CFOP" (lib/solver/cfop-solver.ts): random
// states solved stage by stage (the cross, each pair, OLL, PLL) and always
// solved, in every cross colour, from each solve mode's start, up to each
// screen's goal; the starred algorithms first; the pace (recognition and
// TPS) as the result reads it; the moves read back as made; and how long
// it takes; and the human-like solve (uneven, with wasted moves) read back
// in the right stages, its averages near the pace.
import assert from 'node:assert/strict';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { applyTurn, FACES, SOLVED, stateEquals, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { colourFace, colourFrame, CUBE_COLOURS, FACE_COLOUR, turnedDown, type ColourHolding, type CubeColour } from '@/lib/smart-cube/holding';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import { invertAlg } from '@/lib/invert-alg';
import { rotationNeutral } from '@/lib/cube-rotation';
import { lastSlotCaseOf, ollCaseOf, pairCaseOf, pllCaseOf, recordStageCases } from '@/lib/solve/stage-case';
import { recordStageSlots } from '@/lib/solve/stage-colours';
import { F2L_DEFINITIONS } from '@/data/f2l-definitions';
import { F2L_IDS } from '@/types/f2l';
import { OLL_IDS } from '@/types/oll';
import { PLL_IDS } from '@/types/pll';
import { cubeSolveTurn, startCubeSolve, type CubeSolveSession } from '@/lib/smart-cube/solve-session';
import { cfopLevel, CORNER_FACES, crossFace, EDGE_FACES, OPPOSITE, slotPieces, splitOnFace } from '@/lib/solve/cfop-split';
import { modeCubeSolve, modeRecordStages, recordReplay } from '@/lib/solve/mode-record';
import { generateModeScramble, randomModeState, scrambleCrossFace } from '@/lib/solve/mode-scramble';
import { scrambleState } from '@/lib/solve/scramble';
import { modeGoal } from '@/lib/solve/solve-goal';
import { SOLVE_MODES, type SolveMode } from '@/lib/solve/solve-modes';
import { solveCfopRequest } from '@/lib/solver/cfop-request';
import { paceSolution, prepareCfopSolver, solveCfop, type CfopPace, type CfopSolution, type PaceStage, type StagePace } from '@/lib/solver/cfop-solver';
import { initTwoPhase, randomCubeState } from '@/lib/solver/two-phase';

let checks = 0;
const ok = (condition: boolean, message: string) => { assert.ok(condition, message); checks++; };
const eq = <T,>(actual: T, expected: T, message: string) => { assert.deepEqual(actual, expected, message); checks++; };

/** A repeatable source of numbers in [0, 1) (mulberry32). */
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

const OLL = Object.values(OLL_PRESET_ALGORITHMS);
const PLL = Object.values(PRESET_ALGORITHMS);
const WCA: ColourHolding = { top: 'white', front: 'green' };
const solvingFrame = (cross: CubeColour, scramble: ColourHolding = WCA) => turnedDown(colourFrame(scramble)!, cross).frame;
const solve = (state: CubeState, cross: CubeColour, until?: 'cross' | 'f2l' | 'oll' | 'pll' | 'solved') =>
  solveCfop(state, { cross: colourFace(cross), frame: solvingFrame(cross), until, oll: OLL, pll: PLL });
const play = (state: CubeState, solution: CfopSolution) => solution.stages.reduce((s, stage) => stage.turns.reduce((x, [f, n]) => applyTurn(x, f, n), s), state);

// --- Tables
let started = performance.now();
prepareCfopSolver('U');
const tablesMs = performance.now() - started;

// --- 100 random states with a white cross: solved, stage by stage
{
  const counts = { cross: [] as number[], f2l: [] as number[], oll: [] as number[], pll: [] as number[], total: [] as number[] };
  const times: number[] = [];
  for (let i = 0; i < 100; i++) {
    const state = randomCubeState(seeded(1_000 + i));
    started = performance.now();
    const solution = solve(state, 'white')!;
    times.push(performance.now() - started);
    ok(solution !== null, `state ${i}: solved`);
    ok(stateEquals(play(state, solution), SOLVED), `state ${i}: the moves solve it`);
    // Each stage leaves the cube further along, in CFOP's order.
    let s = state;
    let level = cfopLevel(s, 'U');
    let pairs = 0;
    for (const stage of solution.stages) {
      s = stage.turns.reduce((x, [f, n]) => applyTurn(x, f, n), s);
      const next = cfopLevel(s, 'U');
      if (stage.stage === 'cross') ok(next >= 1, `state ${i}: the cross`);
      if (stage.stage === 'f2l') {
        pairs++;
        ok(next > level && next >= 1 + pairs && next <= 5, `state ${i}: a pair more (level ${level} to ${next})`);
      }
      if (stage.stage === 'oll') ok(level === 5 && next >= 6, `state ${i}: OLL after F2L (a PLL skip at times)`);
      if (stage.stage === 'pll') ok(level >= 6 && next === 7, `state ${i}: PLL last`);
      ok(stage.moveCount > 0 && stage.moveEnds.length === stage.moveCount && stage.moveEnds[stage.moveEnds.length - 1] === stage.turns.length - 1, `state ${i}: each move's turns`);
      counts[stage.stage].push(stage.moveCount);
      level = next;
    }
    ok(solution.stages.map((st) => st.stage).join(',').replace(/(f2l,)+/, 'f2l,').startsWith('cross'), `state ${i}: the cross first`);
    ok(solution.stages.filter((st) => st.stage === 'cross').every((st) => st.moveCount <= 8), `state ${i}: a cross of 8 moves at most`);
    counts.total.push(solution.stages.reduce((n, st) => n + st.moveCount, 0));
    // As a solve's result reads it: the cross colour read is white, the stages end in order.
    const states: CubeState[] = [];
    solution.stages.flatMap((st) => st.turns).reduce((x, [f, n]) => { const y = applyTurn(x, f, n); states.push(y); return y; }, state);
    eq(crossFace(state, states, 'D'), 'U', `state ${i}: the cross colour read from the solve is white`);
    const ends = splitOnFace(state, states, 'U').ends;
    ok(ends.length === 7 && ends.every((e, k) => k === 0 || e >= ends[k - 1]), `state ${i}: every stage reached, in order`);
  }
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  ok(mean(counts.cross) <= 8 && mean(counts.f2l) <= 9 && mean(counts.total) < 70, 'move counts as a person would make them');
  ok(Math.max(...counts.f2l) <= 16, 'no pair over 16 moves');
  const sorted = [...times].sort((a, b) => a - b);
  ok(sorted[sorted.length - 1] < 1000, `each solve well under a second: ${sorted[sorted.length - 1].toFixed(0)} ms at most`);
  console.log(`100 random states: cross ${mean(counts.cross).toFixed(1)}, F2L ${mean(counts.f2l).toFixed(1)} a pair (at most ${Math.max(...counts.f2l)}), OLL ${mean(counts.oll).toFixed(1)}, PLL ${mean(counts.pll).toFixed(1)}, ${mean(counts.total).toFixed(1)} moves in all; ${mean(times).toFixed(1)} ms a solve (at most ${sorted[sorted.length - 1].toFixed(0)}), tables ${tablesMs.toFixed(0)} ms.`);
}

// --- 1000 random states in every cross colour: no two moves of one face in a
// row (U' U, U U, an algorithm's last U and the AUF after it, across stages),
// solved by the last turn and not a turn before, each stage still where it
// ends, and each stage's notation making its turns.
{
  for (let i = 0; i < 1000; i++) {
    const cross = CUBE_COLOURS[i % 6];
    const face = colourFace(cross);
    const frame = solvingFrame(cross);
    const state = randomCubeState(seeded(20_000 + i));
    const solution = solve(state, cross)!;
    ok(solution !== null, `random ${i}: solved`);
    // Every move, across the stages: its quarter turns.
    const moves = solution.stages.flatMap((st) => st.moveEnds.map((end, k) => st.turns.slice(k ? st.moveEnds[k - 1] + 1 : 0, end + 1)));
    const oneFace = (m: readonly (readonly [Face, number, boolean?])[]) => m.every(([f, , together]) => f === m[0][0] && !together) ? m[0][0] : null;
    const pairs = moves.slice(1).filter((m, k) => oneFace(m) !== null && oneFace(m) === oneFace(moves[k]));
    ok(pairs.length === 0, `random ${i}: no two moves of one face in a row: ${solution.stages.map((st) => st.moves).join(' / ')}`);
    let s = state;
    let level = cfopLevel(s, face);
    const turns = solution.stages.flatMap((st) => st.turns);
    turns.forEach(([f, n], k) => {
      s = applyTurn(s, f, n);
      if (k < turns.length - 1) ok(!stateEquals(s, SOLVED), `random ${i}: not solved before the last turn (${k} of ${turns.length})`);
    });
    ok(stateEquals(s, SOLVED), `random ${i}: the moves solve it`);
    s = state;
    let pairsIn = 0;
    for (const stage of solution.stages) {
      const end = stage.turns.reduce((x, [f, n]) => applyTurn(x, f, n), s);
      const next = cfopLevel(end, face);
      if (stage.stage === 'cross') ok(next >= 1, `random ${i}: the cross`);
      if (stage.stage === 'f2l') ok(next >= 2 + pairsIn++ && next > level, `random ${i}: a pair more`);
      if (stage.stage === 'oll') ok(next >= 6, `random ${i}: OLL`);
      if (stage.stage === 'pll') ok(stateEquals(end, SOLVED), `random ${i}: PLL last`);
      ok(stateEquals(applyPlan(s, planSetup(stage.moves, frame)!), end), `random ${i}: ${stage.stage}'s notation (${stage.moves}) makes its turns`);
      s = end;
      level = next;
    }
  }
  console.log('1000 random states: no move of one face twice in a row, nothing turned after solved.');
}

// --- Every cross colour
for (const cross of CUBE_COLOURS) {
  const face = colourFace(cross);
  for (let i = 0; i < 10; i++) {
    const state = randomCubeState(seeded(5_000 + 100 * CUBE_COLOURS.indexOf(cross) + i));
    const solution = solve(state, cross)!;
    ok(solution !== null && solution.cross === face && stateEquals(play(state, solution), SOLVED), `${cross} cross ${i}: solved`);
    const states: CubeState[] = [];
    solution.stages.flatMap((st) => st.turns).reduce((x, [f, n]) => { const y = applyTurn(x, f, n); states.push(y); return y; }, state);
    eq(crossFace(state, states, OPPOSITE[face]), face, `${cross} cross ${i}: read as ${cross}`);
  }
}

// --- Up to each screen's goal, and from each mode's start
{
  const state = randomCubeState(seeded(77));
  const upTo = (until: 'cross' | 'f2l' | 'oll' | 'pll') => play(state, solve(state, 'white', until)!);
  ok(cfopLevel(upTo('cross'), 'U') >= 1 && solve(state, 'white', 'cross')!.stages.every((s) => s.stage === 'cross'), 'up to the cross: the cross alone');
  ok(cfopLevel(upTo('f2l'), 'U') >= 5 && !solve(state, 'white', 'f2l')!.stages.some((s) => s.stage === 'oll' || s.stage === 'pll'), 'up to F2L');
  ok(cfopLevel(upTo('oll'), 'U') >= 6 && !solve(state, 'white', 'oll')!.stages.some((s) => s.stage === 'pll'), 'up to OLL');
  const pll = upTo('pll');
  ok(!stateEquals(pll, SOLVED) || cfopLevel(state, 'U') === 7, 'up to PLL: the last AUF left (or none needed)');
  ok([0, 1, 2, 3].some((n) => stateEquals(n ? applyTurn(pll, 'D', n) : pll, SOLVED)), 'up to PLL: an AUF from solved');
  for (let i = 0; i < 20; i++) {
    const face = FACES[i % 6];
    const cross = FACE_COLOUR[face];
    const f2l = randomModeState('f2l', face, seeded(8_000 + i));
    const f2lSolve = solve(f2l, cross, 'f2l')!;
    ok(f2lSolve.stages.every((s) => s.stage === 'f2l') && cfopLevel(play(f2l, f2lSolve), face) >= 5, `F2L mode start ${i}: the pairs only`);
    const ll = randomModeState('ll', face, seeded(9_000 + i));
    const llSolve = solve(ll, cross)!;
    ok(llSolve.stages.every((s) => s.stage === 'oll' || s.stage === 'pll') && stateEquals(play(ll, llSolve), SOLVED), `LL mode start ${i}: OLL and PLL only`);
  }
  eq(solve(SOLVED, 'white')!.stages, [], 'a solved cube needs nothing');
  eq(solve({ ...SOLVED, co: [1, 0, 0, 0, 0, 0, 0, 0] }, 'white'), null, 'an illegal state (a twisted corner) is not solved');
}

// --- The starred algorithms first, the presets after
{
  // A cube one T perm from solved, the T perm starred as written.
  const T = "R U R' U' R' F R2 U' R' U' R U R' F'";
  const frame = solvingFrame('white');
  const plan = planSetup(T, frame)!;
  const state = plan.steps.reduce((s, step) => Object.entries(step.turns).reduce((x, [f, n]) => applyTurn(x, f as Face, n!), s), SOLVED);
  const tIndex = Object.keys(PRESET_ALGORITHMS).indexOf('T');
  const withStar = solveCfopRequest({ state, cross: 'U', frame, until: 'solved', starred: { oll: {}, pll: { T } } })!;
  eq(withStar.stages.map((s) => [s.stage, s.moves]), [['pll', T]], 'the starred T perm, as starred');
  const broken = solveCfopRequest({ state, cross: 'U', frame, until: 'solved', starred: { oll: {}, pll: { T: 'Q W E' } } })!;
  ok(broken !== null && stateEquals(play(state, broken), SOLVED), 'a starred algorithm that cannot be read gives way to the presets');
  ok(tIndex >= 0, 'T is a PLL');
  // Starred with a turn about the vertical first: made without it, after the AUF that does the same.
  const turned = solveCfopRequest({ state, cross: 'U', frame, until: 'solved', starred: { oll: {}, pll: { T: `y2 ${T}` } } })!;
  ok(stateEquals(play(state, turned), SOLVED) && turned.stages.every((s) => !/(^|\s)\(?y/.test(s.moves)), `a starred y2 T perm made as an AUF and the T perm: ${turned.stages.map((s) => s.moves)}`);
}

// --- The pace, as a result reads it
function runSession(scramble: string, holding: ColourHolding, goal: ReturnType<typeof modeGoal>, paced: ReturnType<typeof paceSolution>) {
  let session: CubeSolveSession = startCubeSolve(scramble, colourFrame(holding)!, scrambleState(scramble, colourFrame(holding)!), goal);
  const events: string[] = [];
  let t = 10_000;
  for (const { turn: [face, amount], waitMs } of paced) {
    t += waitMs;
    if (session.phase === 'done') break;
    const result = cubeSolveTurn(session, { face, amount, cubeTime: t, state: applyTurn(session.state, face, amount) });
    session = result.session;
    if (result.event) events.push(result.event);
  }
  return { session, events };
}
const stagePace = (cross: StagePace, f2l: StagePace, oll: StagePace, pll: StagePace): CfopPace => ({ cross, f2l, oll, pll });
const PACES: [string, CfopPace][] = [
  ['6 TPS, 0.5 s', stagePace({ tps: 6, recogMs: 0 }, { tps: 6, recogMs: 500 }, { tps: 6, recogMs: 500 }, { tps: 6, recogMs: 500 })],
  ['per stage', stagePace({ tps: 3, recogMs: 2000 }, { tps: 9, recogMs: 300 }, { tps: 4, recogMs: 1500 }, { tps: 12, recogMs: 800 })],
];
const paceOf = (stage: string) => (p: CfopPace): StagePace => p[stage.startsWith('f2l') ? 'f2l' : stage as PaceStage];
for (const mode of SOLVE_MODES as SolveMode[]) {
  for (const [[holding, seed], [paceName, pace]] of [[[WCA, 6], PACES[0]], [[{ top: 'yellow', front: 'blue' }, 10], PACES[1]]] as [[ColourHolding, number], [string, CfopPace]][]) {
    const name = `${mode}, ${holding.top} top, ${paceName}`;
    const face = scrambleCrossFace(holding, 'white')!;
    const scramble = generateModeScramble(mode, face, seeded(600 + seed));
    const frame = colourFrame(holding)!;
    const start = scrambleState(scramble, frame);
    const cross = mode === 'cfop' || mode === 'cross' ? FACE_COLOUR[frame.U] : 'white';
    const until = mode === 'cross' ? 'cross' : mode === 'f2l' ? 'f2l' : 'solved';
    const solution = solveCfop(start, { cross: colourFace(cross), frame: turnedDown(frame, cross).frame, until, oll: OLL, pll: PLL })!;
    const paced = paceSolution(start, solution, pace, seeded(seed));
    const level = cfopLevel(start, solution.cross);
    const first: PaceStage = level === 0 ? 'cross' : level <= 4 ? 'f2l' : level === 5 ? 'oll' : 'pll';
    eq(paced[0].waitMs, pace[first].recogMs, `${name}: the first turn after its stage's recognition (before the timer starts)`);
    const run = runSession(scramble, holding, modeGoal(mode, 'white'), paced);
    ok(run.session.phase === 'done' && run.events.join() === 'start,stop', `${name}: started by the first turn, stopped at the goal`);
    const record = modeCubeSolve(mode, { scramble, scrambleHolding: holding, cross: 'white', start, turns: run.session.turns });
    const stages = modeRecordStages(record)!.filter((s) => !s.skipped);
    ok(stages.length > 0 && stages[0].recognitionMs === 0, `${name}: the first stage has no recognition`);
    ok(stages.slice(1).every((s) => Math.abs(s.recognitionMs - paceOf(s.stage)(pace).recogMs) <= 1), `${name}: each later stage's recognition as set: ${stages.map((s) => `${s.stage} ${s.recognitionMs}`)}`);
    ok(stages.filter((s) => s.moves >= 3).every((s) => Math.abs(s.tps! - paceOf(s.stage)(pace).tps) < paceOf(s.stage)(pace).tps * 0.08), `${name}: TPS as set: ${stages.map((s) => `${s.stage} ${s.tps}`)}`);
    // The moves read back as made: each stage's steps, made from its frame, take its start to its end
    // (the solve's first led by the turn over to its holding).
    const replay = recordReplay(record);
    ok(!!replay, `${name}: can be stepped through, move by move`);
    for (const stage of stages) {
      const span = replay!.stages.find((s) => s.stage === stage.stage)!;
      ok(span.to - span.from === stage.moves, `${name}: ${stage.stage} a step for each move`);
      const [first, last] = [replay!.points[span.from], replay!.points[span.to]];
      const alg = replay!.moves.slice(span.from, span.to).map((m) => m.move).join(' ');
      ok(alg === stage.notation || (span.from === 0 && alg.endsWith(` ${stage.notation}`)), `${name}: ${stage.stage}'s steps are its moves (${stage.notation})`);
      const plan = planSetup(alg, first.frame)!;
      const reached = plan.steps.reduce((s, step) => Object.entries(step.turns).reduce((x, [f, n]) => applyTurn(x, f as Face, n!), s), first.state);
      ok(stateEquals(reached, last.state), `${name}: ${stage.stage}'s moves (${stage.notation}) read back as made`);
    }
  }
}

const lastSlotCases = new Set<string>();
// F2L1-3 stages made, and those named a case.
const earlyPairs = { made: 0, named: 0, byStage: {} as Record<string, [named: number, made: number]> };

// --- Human-like: wasted F2L moves keep every stage where it is, the waste
// quarters and the pace's unevenness read back right, the means near the pace.
{
  const HUMAN_PACE = stagePace({ tps: 4, recogMs: 0 }, { tps: 5, recogMs: 1000 }, { tps: 6, recogMs: 800 }, { tps: 7, recogMs: 700 });
  for (const level of ['mild', 'strong'] as const) {
    let extra = 0;
    let base = 0;
    const recog: Record<string, number[]> = {};
    const tps: Record<string, number[]> = {};
    let spreadPairs = 0;
    let solves = 0;
    for (let i = 0; i < 200; i++) {
      const random = seeded(40_000 + i);
      const mode = (['cfop', 'cfop', 'cfop', 'f2l', 'll'] as const)[i % 5];
      const holding: ColourHolding = i % 2 ? WCA : { top: 'yellow', front: 'blue' };
      const face = scrambleCrossFace(holding, 'white')!;
      const scramble = generateModeScramble(mode, face, random);
      const frame = colourFrame(holding)!;
      const start = scrambleState(scramble, frame);
      const cross = mode === 'cfop' ? FACE_COLOUR[frame.U] : 'white';
      const until = mode === 'f2l' ? 'f2l' : 'solved';
      const options = { cross: colourFace(cross), frame: turnedDown(frame, cross).frame, until, oll: OLL, pll: PLL } as const;
      const plain = solveCfop(start, options)!;
      const solution = solveCfop(start, { ...options, human: level, random })!;
      const name = `human ${level} ${i} (${mode})`;
      ok(solution !== null && (mode === 'f2l' ? cfopLevel(play(start, solution), options.cross) >= 5 : stateEquals(play(start, solution), SOLVED)), `${name}: solved as far`);
      const firstTwo = (x: CfopSolution) => x.stages.map((st) => st.stage).filter((st) => st === 'cross' || st === 'f2l');
      eq(firstTwo(solution), firstTwo(plain), `${name}: the same cross and pairs (the last layer may differ)`);
      // Each pair piece puts in a pair more.
      let s = start;
      let reached = cfopLevel(s, options.cross);
      for (const stage of solution.stages) {
        const before = reached;
        for (const [f, n] of stage.turns) {
          s = applyTurn(s, f, n);
          reached = Math.max(reached, cfopLevel(s, options.cross));
        }
        if (stage.stage === 'f2l') ok(reached > before, `${name}: a pair more`);
      }
      const count = (x: CfopSolution) => x.stages.reduce((n, st) => n + st.moveCount, 0);
      extra += count(solution) - count(plain);
      base += count(plain);
      // Paced and run as a solve: started and stopped once, the stages read in order.
      const paced = paceSolution(start, solution, HUMAN_PACE, random, level);
      let q = start;
      paced.forEach(({ turn: [f, n] }) => { q = applyTurn(q, f, n); });
      ok(stateEquals(q, play(start, solution)), `${name}: the paced turns make the same state`);
      const run = runSession(scramble, holding, modeGoal(mode, 'white'), paced);
      ok(run.session.phase === 'done' && run.events.join() === 'start,stop', `${name}: started by the first turn, stopped at the goal`);
      const record = modeCubeSolve(mode, { scramble, scrambleHolding: holding, cross: 'white', start, turns: run.session.turns });
      const stages = modeRecordStages(record)!.filter((st) => !st.skipped);
      ok(stages.length > 0 && stages[0].recognitionMs === 0, `${name}: the first stage has no recognition`);
      // The last pair is always one of the 41 cases, or a skip when the pair before put it in too.
      const last = modeRecordStages(record)!.find((st) => st.stage === 'f2l4');
      if (last) {
        const met = recordStageCases(record).f2l4;
        ok(!!met && ('skip' in met) === last.skipped, `${name}: F2L4 named (${JSON.stringify(met)}, skipped ${last.skipped})`);
        if (met && 'id' in met) lastSlotCases.add(met.id);
      }
      // An earlier pair is named just when its corner and edge are each in the top layer or its own slot.
      const cases = recordStageCases(record);
      const slots = recordStageSlots(record)?.slots ?? {};
      for (const st of modeRecordStages(record)!.filter((x) => ['f2l1', 'f2l2', 'f2l3'].includes(x.stage) && !x.skipped)) {
        const stage = st.stage as 'f2l1' | 'f2l2' | 'f2l3';
        const slot = slots[stage];
        ok(!!slot, `${name}: ${stage} has its slot`);
        const top = OPPOSITE[colourFace(record.crossColour!)];
        const c = slot!.start.cp.indexOf(slot!.corner);
        const e = slot!.start.ep.indexOf(slot!.edge);
        const fits = (c === slot!.corner || CORNER_FACES[c].includes(top)) && (e === slot!.edge || EDGE_FACES[e].includes(top));
        const met = cases[stage];
        ok(fits === !!met, `${name}: ${stage} named (${JSON.stringify(met)}) just when its pieces fit (${fits})`);
        // The case named is the pair's: its own algorithm, after an AUF, held with the slot at front-right, puts it in.
        if (met && 'id' in met && met.stage !== 'oll' && met.stage !== 'pll' && met.stage !== 'cmll' && met.stage !== 'cross') {
          const solvedBy = FACES.filter((f) => f !== OPPOSITE[top] && f !== top).some((front) => {
            const frame = colourFrame({ top: FACE_COLOUR[top], front: FACE_COLOUR[front] })!;
            return ['', 'U', 'U2', "U'"].some((auf) => {
              const after = applyPlan(slot!.start, planSetup(rotationNeutral(`${auf} ${F2L_DEFINITIONS[met.id].primaryAlg}`), frame)!);
              return after.cp[slot!.corner] === slot!.corner && after.co[slot!.corner] === 0 && after.ep[slot!.edge] === slot!.edge && after.eo[slot!.edge] === 0;
            });
          });
          ok(solvedBy, `${name}: ${stage}'s ${met.id} algorithm puts its pair in`);
        }
        const tally = (earlyPairs.byStage[stage] ??= [0, 0]);
        earlyPairs.made++;
        tally[1]++;
        if (met) { earlyPairs.named++; tally[0]++; }
      }
      if (mode !== 'cfop') continue;
      solves++;
      eq(stages.map((st) => st.stage), ['cross', 'f2l1', 'f2l2', 'f2l3', 'f2l4', 'oll', 'pll'].filter((st) => stages.some((x) => x.stage === st)), `${name}: stages in order`);
      for (const st of stages.slice(1)) {
        const key = st.stage.startsWith('f2l') ? 'f2l' : st.stage;
        (recog[key] ??= []).push(st.recognitionMs);
        if (st.moves >= 4) (tps[key] ??= []).push(st.tps!);
      }
      const pairs = stages.filter((st) => st.stage.startsWith('f2l') && st.stage !== 'f2l1');
      if (pairs.length === 3 && Math.max(...pairs.map((p) => p.recognitionMs)) > 1.8 * Math.min(...pairs.map((p) => p.recognitionMs))) spreadPairs++;
    }
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const report = Object.keys(recog).map((k) => `${k} recog ${mean(recog[k]).toFixed(0)}, TPS ${mean(tps[k] ?? [0]).toFixed(2)}`).join('; ');
    for (const k of ['f2l', 'oll', 'pll'] as const) {
      ok(Math.abs(mean(recog[k]) - HUMAN_PACE[k].recogMs) < HUMAN_PACE[k].recogMs * 0.2, `${level}: ${k} recognition near the pace on average (${report})`);
      ok(Math.abs(mean(tps[k]) - HUMAN_PACE[k].tps) < HUMAN_PACE[k].tps * 0.15, `${level}: ${k} TPS near the pace on average (${report})`);
    }
    ok(spreadPairs > solves * 0.6, `${level}: the pairs' recognition differs in most solves (${spreadPairs} of ${solves})`);
    ok(extra > 0, `${level}: wasted moves`);
    console.log(`human ${level}: ${(100 * extra / base).toFixed(1)}% more moves; pairs spread in ${spreadPairs} of ${solves}; ${report}.`);
  }
}

// --- The OLL and PLL cases a result names: every case, set up with any of
// its algorithms between two AUFs, on every cross face, is named as itself;
// a stage begun done is a skip.
{
  const random = seeded(27);
  const AUF = ['', 'U', 'U2', "U'"];
  const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  const setUp = (cross: Face, alg: string, from: CubeState = SOLVED) => {
    const frame = colourFrame({ top: FACE_COLOUR[OPPOSITE[cross]], front: FACE_COLOUR[FACES.find((f) => f !== cross && f !== OPPOSITE[cross])!] })!;
    const plan = planSetup(invertAlg(rotationNeutral(`${pick(AUF)} ${alg} ${pick(AUF)}`)), frame);
    return applyPlan(from, plan!);
  };
  for (const cross of FACES) {
    for (const id of OLL_IDS) {
      const algs = OLL_PRESET_ALGORITHMS[id];
      const named = ollCaseOf(setUp(cross, pick(algs)), cross);
      eq(named, { stage: 'oll', id }, `${id} on ${cross} named as itself`);
    }
    for (const id of PLL_IDS) {
      const named = pllCaseOf(setUp(cross, pick(PRESET_ALGORITHMS[id])), cross);
      eq(named, { stage: 'pll', id }, `${id} on ${cross} named as itself`);
    }
    eq(ollCaseOf(setUp(cross, PRESET_ALGORITHMS.T[0]), cross), { stage: 'oll', skip: true }, `an oriented last layer on ${cross} is an OLL skip`);
    eq(pllCaseOf(setUp(cross, 'U'), cross), { stage: 'pll', skip: true }, `an AUF alone on ${cross} is a PLL skip`);
  }
}

// --- The last pair's F2L case: every case, set up in each of the four slots
// (turned by y to front-right), after each AUF, on every cross face, is named
// as itself; with all four pairs in it is a skip; with fewer it is none.
{
  const AUF = ['', 'U', 'U2', "U'"];
  const Y = ['', 'y', 'y2', "y'"];
  for (const cross of FACES) {
    const top = OPPOSITE[cross];
    const front = FACES.find((f) => f !== cross && f !== top)!;
    const frame = colourFrame({ top: FACE_COLOUR[top], front: FACE_COLOUR[front] })!;
    const setUp = (alg: string) => applyPlan(SOLVED, planSetup(rotationNeutral(alg), frame)!);
    for (const id of F2L_IDS) {
      for (const y of Y) {
        for (const auf of AUF) {
          const state = setUp(`${y} ${F2L_DEFINITIONS[id].setupAlg} ${auf}`);
          eq(lastSlotCaseOf(state, cross), { stage: 'f2l4', id }, `${id} on ${cross}, ${y || 'no y'}, ${auf || 'no AUF'}: named as itself`);
          // Its own solving algorithm puts the pair in.
          eq(cfopLevel(setUp(`${y} ${F2L_DEFINITIONS[id].setupAlg} ${auf} ${invertAlg(auf)} ${F2L_DEFINITIONS[id].primaryAlg}`), cross) >= 5, true, `${id} on ${cross}, ${y || 'no y'}: its algorithm solves it`);
        }
      }
    }
    eq(lastSlotCaseOf(setUp("R U R' U R U2 R'"), cross), { stage: 'f2l4', skip: true }, `four pairs on ${cross} is an F2L4 skip`);
    eq(lastSlotCaseOf(setUp("R U R' L' U L"), cross), null, `two pairs out on ${cross}: no last pair`);
  }
}

// --- An earlier pair's F2L case: every case set up in each slot (by y),
// after each AUF, on every cross face, with two other slots open, is named as
// itself; with a piece in another open slot it is none.
{
  const AUF = ['', 'U', 'U2', "U'"];
  const Y = ['', 'y', 'y2', "y'"];
  for (const cross of FACES) {
    const top = OPPOSITE[cross];
    const front = FACES.find((f) => f !== cross && f !== top)!;
    const frame = colourFrame({ top: FACE_COLOUR[top], front: FACE_COLOUR[front] })!;
    const setUp = (alg: string) => applyPlan(SOLVED, planSetup(rotationNeutral(alg), frame)!);
    // The slot at front-right after each y: its corner at DFR as held.
    const slotAfter = (y: string) => {
      const s = setUp(`${y} R U R'`);
      return slotPieces(cross).slots.find(({ corner, edge }) => s.cp[corner] !== corner || s.ep[edge] !== edge)!;
    };
    for (const y of Y) {
      const slot = slotAfter(y);
      for (const id of F2L_IDS) {
        for (const auf of AUF) {
          // The back-left and front-left pairs taken out first (L moves leave the front-right slot alone).
          const state = setUp(`${y} L' U' L U2 L U L' ${F2L_DEFINITIONS[id].setupAlg} ${auf}`);
          eq(cfopLevel(state, cross) <= 3, true, `${id} on ${cross}, ${y || 'no y'}: two slots more are open`);
          eq(pairCaseOf(state, cross, slot), id, `${id} on ${cross}, ${y || 'no y'}, ${auf || 'no AUF'}: named as itself with other slots open`);
        }
      }
      // The pair put into the back-left slot: in another open slot, no case.
      const elsewhere = setUp(`${y} R U R' U' L' U L`);
      const c = elsewhere.cp.indexOf(slot.corner);
      ok(!CORNER_FACES[c].includes(top) && c !== slot.corner, `${cross}, ${y || 'no y'}: the corner is in another slot`);
      eq(pairCaseOf(elsewhere, cross, slot), null, `${cross}, ${y || 'no y'}: a corner in another slot, no case`);
      const edgeOut = setUp(`${y} R U R' U2 L' U' L U2 R U' R'`);
      const e = edgeOut.ep.indexOf(slot.edge);
      ok(!EDGE_FACES[e].includes(top) && e !== slot.edge, `${cross}, ${y || 'no y'}: the edge is in another slot`);
      eq(pairCaseOf(edgeOut, cross, slot), null, `${cross}, ${y || 'no y'}: an edge in another slot, no case`);
      eq(pairCaseOf(SOLVED, cross, slot), null, `${cross}, ${y || 'no y'}: a pair in place, no case`);
    }
  }
}

ok(earlyPairs.made > 0 && earlyPairs.named > 0, `the solves' earlier pairs are named sometimes (${earlyPairs.named} of ${earlyPairs.made})`);
ok(lastSlotCases.size >= 30, `the solves' last pairs cover the cases (${lastSlotCases.size} of 41)`);
initTwoPhase();
console.log(`verify-cfop-solver: ${checks} checks passed; the solves met ${lastSlotCases.size} of the 41 last-pair cases; F2L1-3 named in ${earlyPairs.named} of ${earlyPairs.made} (${(100 * earlyPairs.named / earlyPairs.made).toFixed(1)}%; ${Object.entries(earlyPairs.byStage).map(([k, [n, m]]) => `${k} ${n}/${m}`).join(', ')}).`);
