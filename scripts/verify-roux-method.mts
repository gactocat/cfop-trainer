// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-roux-method.mts [part]
//
// Solves made with Roux (lib/solve/roux-method.ts, roux-holds.ts): 240 of the
// developer cube's (every bottom colour, first blocks on every side, plain and
// human-like) read back with the stages and the moves they were made with;
// 240 each of CFOP, LBL and M2L never read as Roux, nor do the traps: an
// X-cross, both blocks in before the cross, a last layer ending in M turns, a
// stage skipped, a solve stopped halfway. M turned slowly in the
// last six edges stays one move; what a Roux solve shows and leaves out; its
// link and share image. `part` (roux, cfop, layers, traps, shown) runs one part.
import assert from 'node:assert/strict';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { applyTurn, FACES, SOLVED, stateEquals, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { colourFace, colourFrame, CUBE_COLOURS, FACE_COLOUR, holdingFrame, turnedDown, type ColourHolding, type CubeColour } from '@/lib/smart-cube/holding';
import { readTurns } from '@/lib/smart-cube/slice-moves';
import { planSetup } from '@/lib/smart-cube/setup-guide';
import { stepTurns, type TestCubeTurn } from '@/lib/smart-cube/test-cube';
import { solveWeakFacts } from '@/lib/drills/weakness';
import { cfopLevel, OPPOSITE, ROUX_STAGES, type TimedTurn } from '@/lib/solve/cfop-split';
import { modeCubeSolve, modeMoveCount, modeRecordStages, readModeRecord, recordReplay } from '@/lib/solve/mode-record';
import { recordFacts } from '@/lib/solve/record-facts';
import { rouxHolds } from '@/lib/solve/roux-holds';
import { readRoux } from '@/lib/solve/roux-method';
import { scrambleState } from '@/lib/solve/scramble';
import { stageStatsOf } from '@/lib/solve/solve-analysis';
import { decodeSolveLink, encodeSolveLink } from '@/lib/solve/solve-link';
import { recordMoveCount, type SolveRecord } from '@/lib/solve/solve-record';
import { recordStageCases, stageCaseName } from '@/lib/solve/stage-case';
import { recordStageColours, shownCross } from '@/lib/solve/stage-colours';
import { OPTIMAL_STAGES } from '@/lib/solve/stage-optimal-request';
import { sharePayload } from '@/lib/share-image/from-record';
import { parseSharePayload } from '@/lib/share-image/payload';
import { paceSolution, solveCfop, type CfopPace, type HumanLevel, type TwoLayerMethod } from '@/lib/solver/cfop-solver';
import { paceRoux, solveRoux, type RouxSolution } from '@/lib/solver/roux-solver';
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

const OLL = Object.values(OLL_PRESET_ALGORITHMS);
const PLL = Object.values(PRESET_ALGORITHMS);
const CORNERS = [...OLL, ...PLL].flat();
const WCA: ColourHolding = { top: 'white', front: 'green' };
const PACE: CfopPace = { cross: { tps: 5, recogMs: 0 }, f2l: { tps: 5, recogMs: 600 }, oll: { tps: 6, recogMs: 500 }, pll: { tps: 6, recogMs: 500 } };
const part = process.argv[2];
const runs = (name: string) => !part || part === name;

/** A scramble that leaves `state`, turned with white on top and green in front. */
function scrambleOf(state: CubeState): string {
  initTwoPhase();
  const scramble = invertMoves(solveTwoPhase(state, { targetLength: 22, timeLimitMs: 5000 })!)
    .map((m) => `${m.face}${m.amount === 1 ? '' : m.amount === 2 ? '2' : "'"}`).join(' ');
  assert.ok(stateEquals(scrambleState(scramble, colourFrame(WCA)!)!, state), 'the scramble leaves the state');
  return scramble;
}
const statesOf = (start: CubeState, turns: readonly (TestCubeTurn | TimedTurn)[]): CubeState[] => {
  let s = start;
  return turns.map((t) => (s = 'face' in t ? applyTurn(s, t.face, t.amount) : applyTurn(s, t[0], t[1])));
};
type Paced = { turn: TestCubeTurn; waitMs: number }[];
const timed = (paced: Paced): TimedTurn[] => {
  let t = -(paced[0]?.waitMs ?? 0);
  return paced.map(({ turn: [face, amount], waitMs }) => ({ face, amount, t: (t += waitMs) }));
};
function recordOf(start: CubeState, turns: readonly TimedTurn[], extra: { inspectionMs?: number } = {}): SolveRecord {
  const states = statesOf(start, turns);
  return modeCubeSolve('cfop', {
    scramble: scrambleOf(start), scrambleHolding: WCA, start, ...extra,
    turns: turns.map(({ face, amount, t }, i) => ({ face, amount, cubeTime: 1000 + t, state: states[i] })),
  });
}
const cfop = (start: CubeState, cross: CubeColour, method: TwoLayerMethod = 'f2l', extra: object = {}) =>
  solveCfop(start, { cross: colourFace(cross), frame: turnedDown(colourFrame(WCA)!, cross).frame, oll: OLL, pll: PLL, method, ...extra });

/** A Roux solve as made: each stage's last turn, and the moves as written, turns of one face in a row joined. */
function made(solution: RouxSolution) {
  let last = -1;
  const ends = solution.stages.map((g) => (last += g.moves.reduce((n, m) => n + m.turns.length, 0)));
  return { ends, moves: solution.stages.map((g) => g.moves.map((m) => m.move)) };
}

// --- Roux solves, as made
if (runs('roux')) {
  const tally = { roux: 0, cfop: 0, ends: { fb: 0, sb: 0, cmll: 0, lse: 0 }, otherSide: 0, m: 0, wide: 0, sides: new Set<string>(), written: { fb: [0, 0], sb: [0, 0], cmll: [0, 0], lse: [0, 0] } };
  for (let i = 0; i < 240; i++) {
    const random = seeded(4_000 + i * 11);
    const bottom = FACES[i % 6];
    const sides = FACES.filter((f) => f !== bottom && f !== OPPOSITE[bottom]);
    const human: HumanLevel = (['off', 'mild', 'strong'] as const)[Math.floor(i / 6) % 3];
    const start = randomCubeState(random);
    const solution = solveRoux(start, { bottom, first: sides[Math.floor(i / 6) % 4], algorithms: CORNERS, random });
    ok(!!solution, `${i}: solved`);
    tally.sides.add(solution!.frame.D + solution!.frame.L);
    const turns = timed(paceRoux(solution!, PACE, random, human));
    const states = statesOf(start, turns);
    ok(stateEquals(states[states.length - 1], SOLVED), `${i}: ends solved`);
    const split = readRoux(start, states);
    if (!split) { tally.cfop++; continue; }
    tally.roux++;
    eq(split.ends[3], turns.length - 1, `${i}: LSE ends the solve`);
    ok(split.ends.every((end, k) => k === 0 || end >= split.ends[k - 1]), `${i}: the stages in order`);
    if (split.left !== solution!.frame.L || split.bottom !== bottom) { tally.otherSide++; continue; }
    const { ends, moves } = made(solution!);
    if (human !== 'off') continue; // An AUF tried first moves the ends made.
    ROUX_STAGES.forEach((stage, k) => { if (split.ends[k] !== ends[k]) tally.ends[stage]++; });
    if (split.ends.join() !== ends.join()) continue;
    const plan = rouxHolds(turns, split);
    ROUX_STAGES.forEach((stage, k) => {
      const from = k === 0 ? 0 : ends[k - 1] + 1;
      const read = readTurns(turns.slice(from, ends[k] + 1), plan.frames[from], { held: { plan, offset: from } }).moves.map((m) => m.move);
      tally.m += read.filter((m) => m[0] === 'M').length;
      tally.wide += read.filter((m) => m[0] === 'r').length;
      // An algorithm written with rotations is compared by its count of moves alone.
      if (stage === 'cmll' && /[xyz]/.test(moves[k].join(''))) return;
      const same = read.join(' ') === moves[k].join(' ').replace(/([RUFLDB])' \1'/g, '$12').replace(/2'/g, '2');
      tally.written[stage][same ? 0 : 1]++;
      if (stage === 'sb' || stage === 'lse') ok(same, `${i}: ${stage} written as made (${read.join(' ')} for ${moves[k].join(' ')})`);
    });
  }
  eq(tally.sides.size, 24, 'every bottom colour with every side first');
  ok(tally.roux >= 238, `${tally.roux} of 240 read as Roux`);
  console.log(`Roux: ${tally.roux} read as Roux, ${tally.cfop} as CFOP; ${tally.otherSide} with the other block first; of the plain ones, ends elsewhere than made ${JSON.stringify(tally.ends)}, written as made or not ${JSON.stringify(tally.written)}, ${tally.m} M and ${tally.wide} r read`);
}

// --- CFOP and layer solves never read as Roux
const never = (method: TwoLayerMethod, levels: readonly HumanLevel[]) => {
  for (let i = 0; i < 240; i++) {
    const human = levels[i % levels.length];
    const random = seeded(9_000 + i * 17 + method.charCodeAt(0));
    const start = randomCubeState(random);
    const solution = cfop(start, CUBE_COLOURS[i % 6], method, { human, random })!;
    const turns = timed(paceSolution(start, solution, PACE, random, human));
    ok(readRoux(start, statesOf(start, turns)) === null, `${method} ${human} ${i}: not Roux`);
  }
  console.log(`${method}: 240 solves, none read as Roux`);
};
if (runs('cfop')) never('f2l', ['off', 'mild', 'strong']);
if (runs('layers')) { never('lbl', ['off']); never('m2l', ['off']); }

if (runs('traps')) {
  const notRoux = (name: string, start: CubeState, turns: readonly TestCubeTurn[]) => {
    const states = statesOf(start, turns);
    ok(readRoux(start, states) === null, `${name}: not Roux`);
    return states;
  };
  const turnsOf = (solution: NonNullable<ReturnType<typeof cfop>>) => solution.stages.flatMap((s) => s.turns);
  const undo = (turns: readonly TestCubeTurn[]): TestCubeTurn[] => [...turns].reverse().map(([f, n]) => [f, n === 1 ? 3 : 1]);
  const some = (random: () => number, faces: readonly Face[], count: number): TestCubeTurn[] =>
    Array.from({ length: count }, () => [faces[Math.floor(random() * faces.length)], random() < 0.5 ? 1 : 3] as const);
  const mPll = PLL.map((algs) => algs.filter((alg) => /^[^a-zES]*M[^a-zES]*$/.test(alg))).filter((algs) => algs.length > 0);
  const count = { xcross: 0, m: 0, blocks: 0, oll: 0, pll: 0, stopped: 0 };
  /** `turns` made from the state they lead to `after` from, then the rest of a CFOP solve. */
  const leadingTo = (after: CubeState, turns: readonly TestCubeTurn[]) => statesOf(after, undo(turns))[turns.length - 1];
  for (let i = 0; i < 60; i++) {
    const random = seeded(30_000 + i * 7);
    const cross = CUBE_COLOURS[i % 6];
    const face = colourFace(cross);
    const frame = turnedDown(colourFrame(WCA)!, cross).frame;

    // An X-cross: a cube with the cross and a pair in, reached by turns that make both at once.
    const from = randomCubeState(random);
    const first = cfop(from, cross)!.stages.slice(0, 2).flatMap((s) => s.turns);
    const paired = statesOf(from, first)[first.length - 1];
    const wreck = [...some(random, FACES, 9), [frame.R, 1] as const, [frame.F, 1] as const, [frame.L, 3] as const];
    const begun = leadingTo(paired, wreck);
    const xcross = [...wreck, ...turnsOf(cfop(paired, cross)!)];
    if (cfopLevel(statesOf(begun, xcross)[wreck.length - 2], face) === 0 && cfopLevel(paired, face) >= 2) count.xcross++;
    notRoux(`X-cross ${i}`, begun, xcross);

    // Both blocks in without a cross, by chance: its two middle edges out until the pairs are in, then the last layer.
    const pairs = turnsOf(cfop(from, cross, 'f2l', { until: 'f2l' })!);
    const twoLayers = statesOf(from, pairs)[pairs.length - 1];
    const lift = planSetup("M' U2 M", frame)!.steps.flatMap((step) => stepTurns(step.turns));
    const blocks = statesOf(twoLayers, undo(lift))[lift.length - 1];
    const lead = some(random, FACES, 14);
    ok(cfopLevel(blocks, face) === 0, `blocks ${i}: no cross`);
    count.blocks++;
    notRoux(`blocks by chance ${i}`, leadingTo(blocks, lead), [...lead, ...lift, ...turnsOf(cfop(twoLayers, cross)!)]);

    // A last layer ending in M turns: a PLL made of them.
    for (let k = 0; k < 40; k++) {
      const start = randomCubeState(random);
      const solution = solveCfop(start, { cross: face, frame, oll: OLL, pll: mPll });
      if (!solution || !solution.stages.some((x) => x.stage === 'pll' && x.moves.includes('M'))) continue;
      notRoux(`M last layer ${i}`, start, turnsOf(solution));
      count.m++;
      break;
    }

    // A skipped OLL or PLL: a solve up to it, from where its turns lead to the cube solved.
    for (const [until, kind] of [['f2l', 'oll'], ['oll', 'pll']] as const) {
      const base = turnsOf(cfop(randomCubeState(random), cross, 'f2l', { until })!);
      notRoux(`${kind} skipped ${i}`, leadingTo(SOLVED, base), base);
      count[kind]++;
    }

    // Stopped halfway.
    const start = randomCubeState(random);
    const states = notRoux(`whole ${i}`, start, turnsOf(cfop(start, cross)!));
    for (let k = 5; k < states.length; k += 9) {
      ok(readRoux(start, states.slice(0, k)) === null, `stopped after ${k} turns ${i}: not Roux`);
      count.stopped++;
    }
  }
  // A Roux solve stopped before its corners are done stays CFOP; after them it is Roux with the stages reached.
  let halves = 0;
  for (let i = 0; i < 40; i++) {
    const random = seeded(50_000 + i);
    const start = randomCubeState(random);
    const states = statesOf(start, solveRoux(start, { bottom: FACES[i % 6], algorithms: CORNERS, random })!.stages.flatMap((g) => g.moves.flatMap((x) => x.turns)));
    const split = readRoux(start, states);
    if (!split) continue;
    ok(readRoux(start, states.slice(0, split.ends[2])) === null, `Roux stopped before the corners are done ${i}: CFOP`);
    eq(readRoux(start, states.slice(0, split.ends[2] + 1))?.ends, split.ends.slice(0, 3), `Roux stopped after them ${i}: three stages`);
    halves++;
  }
  // Turns at random, far from any method.
  for (let i = 0; i < 100; i++) {
    const random = seeded(60_000 + i);
    notRoux(`random turns ${i}`, randomCubeState(random), some(random, FACES, 200));
  }
  ok(count.xcross >= 50 && count.m === 60, `${count.xcross} X-crosses and ${count.m} last layers with M`);
  console.log(`Traps, none read as Roux: ${count.xcross} X-crosses, ${count.blocks} with both blocks before the cross, ${count.m} last layers with M, ${count.oll} without OLL, ${count.pll} without PLL, ${count.stopped} stopped halfway, 100 of random turns; ${halves} Roux solves stopped before and after their corners`);
}

if (runs('shown')) {
  const roux: SolveRecord[] = [];
  let slow = 0;
  let crossed = 0;
  for (let i = 0; roux.length < 24; i++) {
    const random = seeded(70_000 + i);
    const start = randomCubeState(random);
    const bottom = FACES[i % 6];
    const solution = solveRoux(start, { bottom, algorithms: CORNERS, random })!;
    const paced = paceRoux(solution, PACE, random);
    const turns = timed(paced);
    const record = recordOf(start, turns, { inspectionMs: 8000 });
    const reading = readModeRecord(record)!;
    if (!reading.roux) continue;
    roux.push(record);
    const stages = modeRecordStages(record)!;
    eq(stages.map((s) => s.stage), [...ROUX_STAGES], `${i}: its stages`);
    eq(stages.reduce((n, s) => n + s.ms, 0), record.ms, `${i}: the stages' times add up to the solve's`);
    for (const s of stages) eq(s.recognitionMs + s.executionMs, s.ms, `${i}: ${s.stage}: recognition and execution`);
    eq(modeMoveCount(record), stages.reduce((n, s) => n + s.moves, 0), `${i}: the moves add up`);
    ok(/^[MU2' ]+$/.test(stages[3].notation), `${i}: LSE in M and U (${stages[3].notation})`);
    ok(!stages.some((s) => /[xyz]/.test(s.notation)), `${i}: no rotation written`);
    const replay = recordReplay(record)!;
    eq(replay.stages.map((s) => s.stage), [...ROUX_STAGES], `${i}: the replay's stages`);
    eq(replay.moves.length, modeMoveCount(record), `${i}: a step a move`);
    ok(stateEquals(replay.points[replay.points.length - 1].state, SOLVED), `${i}: the replay ends solved`);
    // The blocks stay at the bottom, the first at the left, at the end of every stage; the centres home at the end.
    const end = replay.points[replay.points.length - 1].frame;
    eq([end.L, end.D], [reading.roux.left, reading.roux.bottom], `${i}: held at the end with the first block at the left`);

    // M whose faces come far apart in LSE, up to 0.6 s, is still M; each M2 one move.
    let t = 0;
    const slowed = paced.map(({ turn: [face, amount, together], waitMs }, k): TimedTurn => ({ face, amount, t: (t += k === 0 ? 0 : together && k > reading.roux!.ends[2] ? 60 + Math.round(540 * random()) : waitMs) }));
    eq(modeRecordStages(recordOf(start, slowed))![3].notation, stages[3].notation, `${i}: LSE with slow M reads the same`);
    slow++;

    // A U begun before an M's second face, reported between the two: not the same cube, so no such solve ends solved.
    const swap = turns.findIndex((x, k) => k > reading.roux!.ends[2] && k + 1 < turns.length && paced[k].turn[2] && turns[k + 1].face !== x.face && turns[k + 1].face !== OPPOSITE[x.face]);
    if (swap >= 0) {
      const over = [...turns.slice(0, swap), turns[swap + 1], turns[swap], ...turns.slice(swap + 2)];
      ok(!stateEquals(statesOf(start, over)[over.length - 1], SOLVED), `${i}: a U inside an M leaves another cube`);
      crossed++;
    }

    // Shown and left out.
    eq(shownCross(record), null, `${i}: no cross colour`);
    const colours = recordStageColours(record);
    eq([colours.fb, colours.sb, colours.cross], [[FACE_COLOUR[reading.roux.left], FACE_COLOUR[bottom === reading.roux.bottom ? bottom : reading.roux.bottom]], [FACE_COLOUR[OPPOSITE[reading.roux.left]], FACE_COLOUR[reading.roux.bottom]], undefined], `${i}: each block's colours`);
    // Its CMLL's case alone (verify-cmll-case.mts), on the table and the share image.
    const cases = recordStageCases(record);
    eq(Object.keys(cases), ['cmll'], `${i}: a case for CMLL and no other stage`);
    ok(!stages.some((s) => OPTIMAL_STAGES.includes(s.stage)), `${i}: no shortest solution`);
    eq(solveWeakFacts(record), null, `${i}: out of the drills' advice`);
    // What is stored is CFOP's reading, as older apps show it; the link gives the solve back with Roux's.
    eq(record.split!.ends.length, 7, `${i}: stored as CFOP's seven stages`);
    ok(record.moveCount === recordMoveCount(record), `${i}: its stored count as before`);
    const link = encodeSolveLink(record)!;
    ok(!/roux|cmll/i.test(JSON.stringify(record)), `${i}: nothing of Roux stored`);
    eq(modeRecordStages(decodeSolveLink(link)!)!.map((s) => [s.stage, s.moves, s.notation]), stages.map((s) => [s.stage, s.moves, s.notation]), `${i}: its link shows the same`);
    const payload = sharePayload(record, holdingFrame('white-green'), 'en', 'dark');
    eq([payload.cross, payload.stages.map((s) => s.stage)], [null, [...ROUX_STAGES]], `${i}: its share image`);
    eq(payload.stages.map((s) => s.case), [null, null, 'id' in cases.cmll! ? stageCaseName(cases.cmll) : 'Skip', null], `${i}: its case on the share image`);
    eq(parseSharePayload(JSON.parse(JSON.stringify(payload)))!.stages, payload.stages, `${i}: read by the server as sent`);
  }

  // Stats: a Roux solve leaves CFOP's stages as they were.
  const cfops = Array.from({ length: 6 }, (_, i) => {
    const random = seeded(80_000 + i);
    const start = randomCubeState(random);
    return recordOf(start, timed(paceSolution(start, cfop(start, CUBE_COLOURS[i])!, PACE, random)));
  });
  const solvesOf = (records: readonly SolveRecord[]) => records.map((record) => ({ record, facts: { ...recordFacts(record, 'figures'), ...recordFacts(record, 'cases') } }));
  const alone = stageStatsOf(solvesOf(cfops))!;
  const both = stageStatsOf(solvesOf([...cfops, ...roux]))!;
  eq(both.stages.slice(0, 7), alone.stages, 'CFOP\'s stages the same with Roux solves among them');
  eq([both.cross, both.f2l, both.oll, both.pll], [alone.cross, alone.f2l, alone.oll, alone.pll], 'and the cross, F2L, OLL and PLL');
  eq(both.stages.slice(7).map((s) => [s.stage, s.count]), ROUX_STAGES.map((s) => [s, roux.length]), 'Roux\'s stages of their own');
  console.log(`Shown: ${roux.length} Roux solves, ${slow} with M up to 0.6 s apart, ${crossed} with a U inside an M (none ends solved)`);
}

console.log(`${checks} checks passed`);
