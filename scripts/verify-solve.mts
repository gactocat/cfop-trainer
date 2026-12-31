// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-solve.mts
//
// Solves from a scramble: random-state scrambles (two-phase search), the
// best / ao5 / ao12 figures with +2 and DNF, the inspection's penalties,
// holdings by colour and where each CFOP stage ends in them, the guide that
// leads a smart cube to the scrambled state (routes worked out again from
// where the cube is), and how solves move between the device and an account.
import assert from 'node:assert/strict';
import { applyFaceTurns, applyTurn, multiply, SOLVED, stateEquals, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import {
  colourFace, colourFrame, CUBE_COLOURS, FACE_COLOUR, fitsTop, frameColours, holdingColours, holdingFrame, turnedDown,
  type ColourHolding, type CubeColour, type CubeHolding, type Frame,
} from '@/lib/smart-cube/holding';
import { solveSettingsOf } from '@/lib/practice-settings-store';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import { SolveHolder } from '@/hooks/useCubeSolve';
import { mergeTurns } from '@/lib/smart-cube/solve-record';
import {
  cubeSolveResync,
  cubeSolveTurn,
  cubeSolveView,
  needsRoute,
  startCubeSolve,
  withRoute,
  WRONG_TURNS_BEFORE_REROUTE,
  type CubeSolveSession,
} from '@/lib/smart-cube/solve-session';
import { cfopLevel, cfopMoveCount, cfopStages, crossFace, splitCfop, splitOnFace, type TimedTurn } from '@/lib/solve/cfop-split';
import { applyMoves, generateScramble, inverseState, movesInHolding, routeBetween, scrambleState, SCRAMBLE_MAX_MOVES } from '@/lib/solve/scramble';
import { inspectionCall, inspectionPenalty, inspectionShown } from '@/lib/solve/inspection';
import { pressStops, solveScreenOf, timerStageOf, type SolveFlow } from '@/lib/solve/solve-screen';
import { holdStep, toneOf, type HoldInput, type HoldPhase } from '@/lib/hold-timer';
import {
  applyOutbox, createSolveLibrary, hasSolves, isMissingOnServer, type LeftBehind, type LeftNote,
  type AccountSolves, type DeviceSolves, type ImportDecision, type Outbox, type SolvesHint, type SyncMemory,
} from '@/lib/solve/solve-library';
import { cubeSolve, handSolve, parseSolveRecord, readRecord, recordFrame, SOLVE_EVENTS, recordMoveCount, withFavorite, withPenalty, type SolveRecord } from '@/lib/solve/solve-record';
import { testCubeTurns } from '@/lib/smart-cube/test-cube';
import { averageOf, bestAverageOf, countedMs, DNF, formatInspection, formatRecordTime, formatSolveTime, formatTimerTime, solveStats, timerParts } from '@/lib/solve/solve-stats';
import { initTwoPhase, isSolvable, randomCubeState, solveTwoPhase } from '@/lib/solver/two-phase';
import { scrambleFeed } from '@/lib/solve/scramble-client';
import { atMacSpeed, madeFor, outOfTime } from './search-clock.mts';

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

// --- The two-phase search and random states
let started = performance.now();
initTwoPhase();
const initMs = performance.now() - started;
ok(stateEquals(applyMoves(SOLVED, solveTwoPhase(SOLVED)!), SOLVED) && solveTwoPhase(SOLVED)!.length === 0, 'a solved cube needs no moves');
for (let i = 0; i < 200; i++) ok(isSolvable(randomCubeState(seeded(i))), `random state ${i} is a legal cube`);
ok(!isSolvable({ ...SOLVED, co: [1, 0, 0, 0, 0, 0, 0, 0] }), 'a twisted corner is not a legal cube');
ok(solveTwoPhase({ ...SOLVED, co: [1, 0, 0, 0, 0, 0, 0, 0] }) === null, 'an illegal state has no solution');
{
  // Every corner orientation and permutation appears; the twist is spread evenly.
  const twists = [0, 0, 0];
  for (let i = 0; i < 3000; i++) twists[randomCubeState(seeded(10_000 + i)).co[0]]++;
  ok(twists.every((n) => n > 850 && n < 1150), `corner twists are uniform: ${twists}`);
}

// --- Scrambles
const FACE_TURN = /^[URFDLB](2|')?$/;
started = performance.now();
// On the search's own clock: on a slow or busy machine one would run out of time and be made for the next state drawn.
const scrambles = await atMacSpeed(() => Array.from({ length: 40 }, (_, i) => generateScramble(seeded(i + 1))));
const scrambleMs = (performance.now() - started) / scrambles.length;
for (const [i, scramble] of scrambles.entries()) {
  const tokens = scramble.split(' ');
  ok(tokens.every((t) => FACE_TURN.test(t)), `scramble ${i} is face turns: ${scramble}`);
  ok(tokens.every((t, k) => k === 0 || t[0] !== tokens[k - 1][0]), `scramble ${i} never turns one face twice in a row: ${scramble}`);
  ok(tokens.length >= 15 && tokens.length <= SCRAMBLE_MAX_MOVES, `scramble ${i} has 15-${SCRAMBLE_MAX_MOVES} moves: ${tokens.length}`);
  // It leads to the state drawn for it (the same seed draws the same state)...
  const drawn = randomCubeState(seeded(i + 1));
  ok(stateEquals(applyFaceTurns(SOLVED, scramble), drawn), `scramble ${i} reaches the random state it was made for`);
  // ...and solving that state gets back to solved.
  const solution = solveTwoPhase(drawn)!;
  ok(stateEquals(applyMoves(drawn, solution), SOLVED), `the scrambled state ${i} solves`);
}
ok(new Set(scrambles).size === scrambles.length, 'scrambles differ');
{
  // On a device too slow for a search, its state is thrown away: the scramble leads to the last state drawn, never to one given up.
  let thrown = 0;
  for (let i = 0; i < 40; i++) {
    const { made, drawn, draws } = await outOfTime(() => madeFor(() => seeded(i + 1), randomCubeState, generateScramble));
    ok(stateEquals(applyFaceTurns(SOLVED, made), drawn), `slow device, scramble ${i} reaches the last of the ${draws} states drawn for it`);
    ok(made.split(' ').length <= SCRAMBLE_MAX_MOVES, `slow device, scramble ${i} has at most ${SCRAMBLE_MAX_MOVES} moves`);
    thrown += draws - 1;
  }
  ok(thrown > 0, 'slow device: some states were thrown away');
}
ok(generateScramble() !== generateScramble(), 'scrambles from the platform generator differ');
{
  // Turned in a holding: faces map through it, so yellow top / blue front swaps U-D and F-B.
  const scramble = scrambles[0];
  ok(stateEquals(scrambleState(scramble, 'white-green'), applyFaceTurns(SOLVED, scramble)), 'white top, green front is the cube\'s own frame');
  const swapped = scramble.replace(/[UDFB]/g, (f) => ({ U: 'D', D: 'U', F: 'B', B: 'F' })[f]!);
  ok(stateEquals(scrambleState(scramble, 'yellow-blue'), applyFaceTurns(SOLVED, swapped)), 'yellow top, blue front turns the opposite faces');
}

// --- Routes between states
for (let i = 0; i < 20; i++) {
  const from = randomCubeState(seeded(500 + i));
  const to = randomCubeState(seeded(900 + i));
  const route = routeBetween(from, to)!;
  ok(route !== null && stateEquals(applyMoves(from, route), to), `route ${i} leads from one state to the other`);
  ok(route.length <= 22, `route ${i} is short: ${route.length}`);
}
/** What a smart cube in `state` is told on the solve's screen, once there is something to tell. */
async function guided(state: CubeState) {
  const holder = new SolveHolder();
  holder.set(startCubeSolve(scrambles[4], 'yellow-blue', state));
  for (const until = performance.now() + 20_000; performance.now() < until; await new Promise((resolve) => setTimeout(resolve, 5))) {
    const screen = holder.getSnapshot()!;
    if (screen.routeFailed || screen.routeKind !== null) return { screen, route: holder.session!.route };
  }
  return assert.fail('neither a route nor a word about the cube');
}
for (let i = 0; i < 20; i++) {
  const state = randomCubeState(seeded(300 + i));
  const { screen, route } = await outOfTime(() => guided(state));
  ok(!screen.routeFailed, `slow device, legal cube ${i}: not called illegal`);
  ok(stateEquals(applyPlan(state, route!.plan), scrambleState(scrambles[4], 'yellow-blue')), `slow device, legal cube ${i}: a route to the scramble`);
  ok(route!.moves.split(' ').length <= 22, `slow device, legal cube ${i}: the route is short: ${route!.moves}`);
}
{
  const { cp, co, ep, eo } = randomCubeState(seeded(321));
  const swapped = [...ep];
  [swapped[0], swapped[5]] = [swapped[5], swapped[0]];
  const illegal: [string, CubeState][] = [
    ['a twisted corner', { cp, co: co.map((v, k) => (k === 2 ? (v + 1) % 3 : v)), ep, eo }],
    ['a flipped edge', { cp, co, ep, eo: eo.map((v, k) => (k === 7 ? 1 - v : v)) }],
    ['two pieces swapped', { cp, co, ep: swapped, eo }],
  ];
  for (const [what, state] of illegal) {
    const holder = new SolveHolder();
    holder.set(startCubeSolve(scrambles[4], 'yellow-blue', state));
    ok(holder.getSnapshot()!.routeFailed, `${what}: told at once`);
    eq(routeBetween(state, SOLVED), null, `${what}: no route`);
    holder.set(cubeSolveResync(holder.session!, randomCubeState(seeded(322))));
    ok(!holder.getSnapshot()!.routeFailed, `${what}: no longer told once the cube is legal`);
  }
  // Where only a short one will do, the time still ends the search.
  eq(await outOfTime(() => routeBetween(randomCubeState(seeded(323)), SOLVED, 40, 21)), null, 'a search with a longest length ends with its time');
}
{
  const target = scrambleState(scrambles[1], 'yellow-blue');
  const near = applyTurn(applyTurn(target, 'R', 1), 'U', 3);
  eq(routeBetween(near, target)!.length, 2, 'two turns away takes two moves back');
  eq(routeBetween(target, target), [], 'no route needed to stay');
  ok(stateEquals(inverseState(inverseState(target)), target), 'undoing twice is the state again');
  ok(stateEquals(applyMoves(SOLVED, solveTwoPhase(inverseState(target))!), target), 'solving the inverse state scrambles');
}

// --- Best, ao5, ao12 (newest first, milliseconds)
eq(averageOf([10_000, 12_000, 11_000, 30_000, 9_000], 5), 11_000, 'ao5 drops the best and the worst');
eq(averageOf([10_000, 12_000, 11_000, 30_000], 5), null, 'ao5 needs five solves');
eq(averageOf([10_000, 12_000, 11_000, 30_000, 9_000, 1_000], 5), 11_000, 'ao5 is over the latest five');
const twelve = [12_000, 11_000, 13_000, 10_000, 60_000, 11_500, 12_500, 9_500, 14_000, 10_500, 11_000, 13_500];
eq(averageOf(twelve, 12), (twelve.reduce((a, t) => a + t, 0) - 9_500 - 60_000) / 10, 'ao12 drops one best and one worst');
eq(averageOf(twelve.slice(1), 12), null, 'ao12 needs twelve solves');
eq(bestAverageOf([20_000, 10_000, 10_000, 10_000, 10_000, 10_000, 30_000], 5), 10_000, 'the best ao5 can be an older one');
const stats = solveStats([12_000, 8_000, 15_000]);
ok(stats.count === 3 && stats.best === 8_000 && stats.ao5 === null && stats.ao12 === null, 'stats with three solves');
eq(formatSolveTime(12_345), '12.345', 'a single to the thousandth');
eq(formatSolveTime(12_345.6), '12.345', 'a single is cut');
eq(formatSolveTime(1.23 * 1000), '1.230', 'a sum just under its thousandth still shows it');
eq(formatSolveTime(12_345.6, { average: true }), '12.346', 'an average is rounded');
eq(formatSolveTime((12_345 + 12_346) / 2, { average: true }), '12.346', 'an average keeps its own thousandth');
eq(formatSolveTime(65_320), '1:05.320', 'a minute and more');
eq(formatSolveTime(60_005), '1:00.005', 'a minute pads its seconds');
eq(formatSolveTime(null), '-', 'no time is a dash');
eq([formatTimerTime(12_345), formatTimerTime(62_005), formatTimerTime(880)], ['12.345', '1:02.005', '0.880'], 'beside the timer, to the thousandth in one piece');
eq([formatInspection(8_999), formatInspection(15_000), formatInspection(400)], ['8s', '15s', '0s'], 'the inspection in whole seconds with their unit, cut');
// The big timer: to the thousandth, cut, in two parts (the thousandths drawn smaller).
const timer = (ms: number) => { const p = timerParts(ms); return `${p.whole}|${p.fraction}`; };
eq(timer(0), '0|.000', 'the timer before it starts');
eq(timer(12_345), '12|.345', 'seconds and thousandths');
eq(timer(12_345.9), '12|.345', 'thousandths are cut, not rounded');
eq(timer(1.23 * 1000), '1|.230', "a practice's seconds times 1000 (1229.999…) shows as .230");
eq(timer(62_345), '1:02|.345', 'a minute and more, the seconds in two digits');
eq(timer(599_999), '9:59|.999', 'just under ten minutes');
eq(timer(3_600_000), '60:00|.000', 'an hour shows as minutes');
eq(timer(-5), '0|.000', 'never below zero');

// --- +2 and DNF
eq(countedMs({ ms: 6_900, penalty: 'plus2' }), 8_900, '+2 adds two seconds');
eq(countedMs({ ms: 6_900, penalty: 'dnf' }), DNF, 'a DNF counts as no time');
eq(formatRecordTime({ ms: 6_900, penalty: 'plus2' }), '8.900+', '+2 shows the added time with a plus');
eq(formatRecordTime({ ms: 6_900, penalty: 'dnf' }), 'DNF', 'a DNF shows as DNF');
eq(formatSolveTime(DNF, { average: true }), 'DNF', 'a DNF average shows as DNF');
{
  const times = [10_000, DNF, 12_000, 8_000, 11_000];
  eq(solveStats(times).best, 8_000, 'the best leaves DNFs out');
  eq(solveStats([DNF, DNF]).best, null, 'no best when every solve is a DNF');
  eq(solveStats([countedMs({ ms: 7_000, penalty: 'plus2' }), 8_500]).best, 8_500, 'a +2 competes with its two seconds added');
  eq(averageOf(times, 5), 11_000, 'ao5 with one DNF drops it as the worst');
  eq(averageOf([10_000, DNF, 12_000, DNF, 11_000], 5), DNF, 'ao5 with two DNFs is a DNF');
  const dozen = [12_000, 11_000, 13_000, DNF, 10_000, 11_500, 12_500, 9_500, 14_000, 10_500, 11_000, 13_500];
  eq(averageOf(dozen, 12), (dozen.filter((t) => t !== DNF).reduce((a, t) => a + t, 0) - 9_500) / 10, 'ao12 with one DNF drops it as the worst');
  eq(averageOf(dozen.map((t, i) => (i === 0 ? DNF : t)), 12), DNF, 'ao12 with two DNFs is a DNF');
  eq(bestAverageOf([DNF, DNF, 9_000, 9_000, 9_000, 9_000, 9_000], 5), 9_000, 'the best ao5 skips windows that are DNF');
  eq(bestAverageOf([DNF, DNF, 9_000, 9_000, 9_000], 5), DNF, 'every window a DNF: the best ao5 is a DNF');
  const record = handSolve('R U', 6_900);
  const plus2 = withPenalty(record, 'plus2');
  ok(plus2.penalty === 'plus2' && plus2.ms === 6_900 && record.penalty === undefined, 'a penalty is set on a copy; the time stays as measured');
  ok(withPenalty(plus2, null).penalty === undefined && !('penalty' in withPenalty(plus2, null)), 'and taken off again');
  eq(withPenalty(plus2, 'dnf').penalty, 'dnf', 'one penalty at a time');
  const starred = withFavorite(plus2, true);
  ok(starred.favorite === true && starred.penalty === 'plus2' && plus2.favorite === undefined, 'a favourite is set on a copy, the penalty kept');
  ok(!('favorite' in withFavorite(starred, false)), 'and taken off again');
  eq(withPenalty(starred, null).favorite, true, 'a penalty taken off keeps the star');
}

// --- Inspection (WCA: over 15 s is +2, over 17 s DNF; calls at 8 and 12 s)
eq(inspectionPenalty(15_000), null, '15.00 s is still in time');
eq(inspectionPenalty(15_001), 'plus2', 'over 15 s is +2');
eq(inspectionPenalty(17_000), 'plus2', '17.00 s is still +2');
eq(inspectionPenalty(17_001), 'dnf', 'over 17 s is DNF');
eq(inspectionShown(0), { seconds: 0 }, 'counts up from 0');
eq(inspectionShown(1_000), { seconds: 1 }, 'a second later 1');
eq(inspectionShown(14_999), { seconds: 14 }, '14 until 15');
eq(inspectionShown(15_000), { seconds: 15 }, '15.00 s shows 15');
eq(inspectionShown(15_500), { penalty: 'plus2' }, 'then +2');
eq(inspectionShown(17_500), { penalty: 'dnf' }, 'then DNF');
eq([7_999, 8_000, 11_999, 12_000, 14_999, 15_000].map((ms) => inspectionCall(ms)), [null, 8, 8, 12, 12, null], 'calls at 8 and 12 seconds');
// 45 seconds: the same rules from its own limit.
eq([45_000, 45_001, 47_000, 47_001].map((ms) => inspectionPenalty(ms, 45)), [null, 'plus2', 'plus2', 'dnf'], '45 s: +2 over 45 s, DNF over 47 s');
eq(inspectionPenalty(16_000, 45), null, '45 s: 16 s is in time');
eq(inspectionShown(44_999, 45), { seconds: 44 }, '45 s: 44 until 45');
eq(inspectionShown(45_000, 45), { seconds: 45 }, '45 s: 45.00 s shows 45');
eq(inspectionShown(46_000, 45), { penalty: 'plus2' }, '45 s: then +2');
eq(inspectionShown(48_000, 45), { penalty: 'dnf' }, '45 s: then DNF');
eq([12_000, 37_999, 38_000, 41_999, 42_000, 44_999, 45_000].map((ms) => inspectionCall(ms, 45)), [null, null, 38, 38, 42, 42, null], '45 s: calls 7 and 3 seconds before the end');
{
  const timed = handSolve('R U', 9_000, { penalty: inspectionPenalty(16_200)!, inspectionMs: 16_200.4 });
  ok(timed.penalty === 'plus2' && timed.inspectionMs === 16_200, 'a solve keeps its inspection and its penalty');
}

// --- The three screens: scramble, timer, result
{
  const idle: SolveFlow = { result: false, timing: false, inspectionSince: null, hold: 'idle', cubeReady: false };
  const screenAfter = (changes: Partial<SolveFlow>) => solveScreenOf({ ...idle, ...changes });
  // What the frame shows then (its data-stage), with the digits in the colour of the press held.
  const shown = (changes: Partial<SolveFlow>) => {
    const flow = { ...idle, ...changes };
    return [timerStageOf({ ...flow, inspecting: flow.inspectionSince !== null }), toneOf(flow.hold)];
  };
  eq(shown({}), ['rest', 'plain'], '0.00 waiting for a press');
  eq(screenAfter({}), 'scramble', 'nothing to time: the scramble');
  // Without a cube, inspection off: hold (red), held long enough (green), let go (running), press (result).
  let phase: HoldPhase = 'idle';
  const steps: [HoldInput, HoldPhase, string, string][] = [
    ['press', 'pressed', 'timer', 'held: the timer, red'],
    ['held', 'armed', 'timer', 'held long enough: green'],
    ['release', 'running', 'timer', 'let go: running, plain'],
  ];
  for (const [input, expected, screen, what] of steps) {
    phase = holdStep(phase, input).phase;
    eq([phase, solveScreenOf({ ...idle, hold: phase, timing: phase === 'running' })], [expected, screen], what);
  }
  eq(shown({ hold: 'pressed' }), ['held', 'held'], 'red 0.00 while held');
  eq(shown({ hold: 'armed' }), ['ready', 'ready'], 'green 0.00 once letting go starts');
  eq(shown({ hold: 'running', timing: true }), ['timing', 'plain'], 'running in the plain colour');
  eq([toneOf('pressed'), toneOf('armed'), toneOf('running'), toneOf('idle')], ['held', 'ready', 'plain', 'plain'], 'red, green, then plain');
  eq(holdStep('pressed', 'release').phase, 'idle', 'let go too soon...');
  eq(screenAfter({ hold: 'idle' }), 'scramble', '...and back to the scramble');
  eq(screenAfter({ result: true }), 'result', 'stopped: the result');
  // Inspection on: a tap starts it on the timer screen; a press held there turns the count its colour.
  eq(screenAfter({ inspectionSince: 100 }), 'timer', 'the inspection is on the timer screen');
  eq(shown({ inspectionSince: 100 }), ['inspection', 'plain'], 'it counts up');
  eq(shown({ inspectionSince: 100, hold: 'pressed' }), ['held', 'held'], 'held during it: red');
  eq(shown({ inspectionSince: 100, hold: 'armed' }), ['ready', 'ready'], 'then green');
  // With a smart cube: scrambled, it is the timer screen by itself; the first turn times; solved, the result.
  eq(screenAfter({ cubeReady: true }), 'timer', 'the cube scrambled: the timer');
  eq(shown({ cubeReady: true }), ['armed', 'plain'], 'inspection off: 0.00 waiting for the first turn');
  eq(screenAfter({ cubeReady: true, inspectionSince: 50 }), 'timer', 'inspection on: counting up');
  eq(shown({ cubeReady: true, inspectionSince: 50 }), ['inspection', 'plain'], 'the count, with the cube too');
  eq(screenAfter({ timing: true }), 'timer', 'the first turn: running');
  eq(screenAfter({ result: true, cubeReady: true, timing: true }), 'result', 'the result stays until Retry or Next');
  eq(shown({ result: true, cubeReady: true, timing: true }), ['result', 'plain'], 'and the frame shows it');
  // What a press (tap, click, Space) stops: a hand-timed solve, never one the cube is timing, and the cube's again once it stops timing.
  eq(pressStops('hand', false), true, 'by hand: a press stops it');
  eq(pressStops('cube', true), false, 'the cube timing: a press does not stop it');
  eq(pressStops('cube', false), true, 'the cube dropped mid-solve: a press stops it');
  eq(pressStops(null, true), false, 'nothing timed: nothing to stop');
}

// --- Holdings by colour
eq(colourFrame({ top: 'yellow', front: 'blue' }), holdingFrame('yellow-blue'), 'yellow top, blue front is the app\'s default holding');
eq(colourFrame({ top: 'yellow', front: 'green' }), holdingFrame('yellow-green'), 'yellow top, green front');
eq(colourFrame({ top: 'white', front: 'green' }), holdingFrame('white-green'), 'white top, green front is the cube\'s own frame');
for (const holding of ['yellow-blue', 'yellow-green', 'white-green'] as const) {
  eq(colourFrame(holdingColours(holding)), holdingFrame(holding), `${holding} as colours and back`);
}
{
  const frames = new Set<string>();
  for (const top of CUBE_COLOURS) {
    for (const front of CUBE_COLOURS) {
      const frame = colourFrame({ top, front });
      ok((frame === null) === !fitsTop(top, front), `${top} with ${front}: ${fitsTop(top, front) ? 'a holding' : 'no holding'}`);
      if (!frame) continue;
      ok(FACE_COLOUR[frame.U] === top && FACE_COLOUR[frame.F] === front, `${top} top, ${front} front sits as asked`);
      frames.add(JSON.stringify(frame));
    }
  }
  eq(frames.size, 24, 'the 24 ways to hold a cube');
  eq(FACE_COLOUR[colourFrame({ top: 'white', front: 'green' })!.R], 'red', 'white top, green front has red on the right');
  eq(FACE_COLOUR[colourFrame({ top: 'yellow', front: 'blue' })!.R], 'red', 'yellow top, blue front has red on the right too');
}
{
  eq(solveSettingsOf({}, 'cfop'), { top: 'white', front: 'green', inspection: true, inspectionSeconds: 15 }, 'unset: white top and green front for the scramble, inspection on');
  eq(solveSettingsOf({ solves: { cfop: { top: 'white', front: 'red', inspection: false } } }, 'cfop'),
    { top: 'white', front: 'red', inspection: false, inspectionSeconds: 15 }, 'set for CFOP');
  eq(solveSettingsOf({ solves: { cfop: { inspection: false } } }, 'cfop'), { top: 'white', front: 'green', inspection: false, inspectionSeconds: 15 }, 'only the inspection set');
  eq(solveSettingsOf({ solves: { cfop: { inspectionSeconds: 45 } } }, 'cfop'), { top: 'white', front: 'green', inspection: true, inspectionSeconds: 45 }, 'only the length set');
  // Saved by versions that solved in the one holding: it is the scramble's.
  eq(solveSettingsOf({ solves: { cfop: { top: 'yellow', front: 'blue', inspection: true } } }, 'cfop'),
    { top: 'yellow', front: 'blue', inspection: true, inspectionSeconds: 15 }, 'an older holding is the scramble\'s');
  // The cross colour one version kept as a setting is not read.
  const withCross = { solves: { cfop: { top: 'white', front: 'green', cross: 'yellow', inspection: true } } } as unknown as Parameters<typeof solveSettingsOf>[0];
  eq(solveSettingsOf(withCross, 'cfop'), { top: 'white', front: 'green', inspection: true, inspectionSeconds: 15 }, 'a cross colour saved as a setting is ignored');
}
{
  // Turned over by the fewest rotations to put the cross colour at the bottom.
  const wca = colourFrame({ top: 'white', front: 'green' })!;
  const down = (cross: CubeColour) => turnedDown(wca, cross);
  eq([down('white').rotation, frameColours(down('white').frame)], ['x2', { top: 'yellow', front: 'blue' }],
    'white top, green front, white cross: x2 to yellow top, blue front');
  eq([down('yellow').rotation, down('yellow').frame], ['', wca], 'a yellow cross is at the bottom already');
  eq(['green', 'blue', 'red', 'orange'].map((c) => down(c as CubeColour).rotation), ["x'", 'x', 'z', "z'"],
    'from the front x\', from the back x, from the right z, from the left z\'');
  eq(turnedDown(holdingFrame('yellow-blue'), 'white').rotation, '', 'yellow top, blue front, white cross: no rotation');
  for (const top of CUBE_COLOURS) {
    for (const front of CUBE_COLOURS) {
      const frame = colourFrame({ top, front });
      if (!frame) continue;
      for (const cross of CUBE_COLOURS) {
        const turned = turnedDown(frame, cross);
        ok(turned.frame.D === colourFace(cross), `${top} top, ${front} front, ${cross} cross: the cross at the bottom`);
        ok(turned.rotation === '' ? FACE_COLOUR[frame.D] === cross : turned.rotation.split(' ').length === 1,
          `${top} top, ${front} front, ${cross} cross: one rotation at most (${turned.rotation || 'none'})`);
      }
    }
  }
}

// --- CFOP stages on a smart cube
/** Quarter turns a cube reports for an algorithm in a holding (a half turn is two quarters one way). */
function quarterTurns(alg: string, holding: CubeHolding | Frame): { face: Face; amount: 1 | 3 }[] {
  const plan = planSetup(alg, holding)!;
  const out: { face: Face; amount: 1 | 3 }[] = [];
  for (const step of plan.steps) {
    for (const [face, amount] of Object.entries(step.turns) as [Face, number][]) {
      if (amount === 3) out.push({ face, amount: 3 });
      else for (let k = 0; k < amount; k++) out.push({ face, amount: 1 });
    }
  }
  return out;
}
/** Solver moves (cube frame) as the quarter turns a cube reports. */
const solverQuarters = (moves: readonly { face: Face; amount: number }[]) =>
  moves.flatMap((m): { face: Face; amount: 1 | 3 }[] => (m.amount === 3 ? [{ face: m.face, amount: 3 }] : Array.from({ length: m.amount }, () => ({ face: m.face, amount: 1 as const }))));
function play(start: CubeState, turns: readonly { face: Face; amount: 1 | 3 }[]) {
  const states: CubeState[] = [];
  let s = start;
  for (const t of turns) states.push(s = applyTurn(s, t.face, t.amount));
  return states;
}
const invert = (alg: string) => alg.split(' ').reverse().map((t) => (t.endsWith("'") ? t.slice(0, -1) : t.endsWith('2') ? t : `${t}'`)).join(' ');
/**
 * Face turns from one state to another: the first route of 30 moves or
 * fewer the search finds, so the same every run (routeBetween keeps looking
 * for shorter ones until its time is up).
 */
const routeTo = (from: CubeState, to: CubeState) => solveTwoPhase(multiply(inverseState(to), from), { targetLength: 30, timeLimitMs: 10_000 })!;
/** When `face`'s cross was first complete (index into [start, ...states]). */
const firstCross = (start: CubeState, states: readonly CubeState[], face: Face) => [start, ...states].findIndex((s) => cfopLevel(s, face) >= 1);

// A solve built backwards from solved, so each stage ends where intended.
// Neighbouring stages never turn the same face across their boundary.
const CROSS = 'D R2';
const PAIRS = ['L U L\'', 'R\' U\' R', 'L\' U\' L', 'R U R\''];
const OLL = 'U R U R\' U R U2 R\'';
const PLL = 'U R U R\' U\' R\' F R2 U\' R\' U\' R U R\' F\'';
const PARTS = [CROSS, ...PAIRS, OLL, PLL];
const ENDS = [2, 5, 8, 11, 14, 23, 39];

function solveOf(parts: string[], holding: CubeHolding | Frame) {
  const solution = parts.join(' ');
  const start = applyMoves(SOLVED, quarterTurns(invert(solution), holding));
  const turns = quarterTurns(solution, holding);
  const states = play(start, turns);
  return { start, turns, states, timed: turns.map((t, i): TimedTurn => ({ ...t, t: i * 100 })) };
}
/** A record the cube would make of these turns from `start`, scrambled in `scrambleHolding`. */
const recordOf = (scramble: string, scrambleHolding: ColourHolding, start: CubeState, turns: readonly { face: Face; amount: 1 | 3 }[], states: readonly CubeState[]) => cubeSolve({
  scramble, scrambleHolding, start, turns: turns.map((t, i) => ({ ...t, cubeTime: 2_000 + i * 100, state: states[i] })),
});

{
  const solve = solveOf(PARTS, 'yellow-blue');
  ok(stateEquals(solve.states[solve.states.length - 1], SOLVED), 'the built solve ends solved');
  const split = splitCfop(solve.start, solve.states, 'D');
  eq(split.cross, 'U', 'the cross is read from the solve: white, the cube\'s U face (yellow preferred only on a tie)');
  eq(split.ends, ENDS, 'each stage ends on its last turn');
  ok(cfopLevel(solve.states[1], 'U') === 0, 'half the cross is no cross');
  const stages = cfopStages(solve.timed, split, holdingFrame('yellow-blue'));
  eq(stages.map((s) => s.moves), [2, 3, 3, 3, 3, 8, 15], 'moves per stage (a half turn is one move)');
  eq(stages.map((s) => s.ms), [200, 300, 300, 300, 300, 900, 1600], 'time per stage');
  // A turn every 100 ms: each stage after the cross waits 100 ms from the last turn before it to its first.
  eq(stages.map((s) => s.recognitionMs), [0, 100, 100, 100, 100, 100, 100], 'recognition: from the stage before to the first turn (none for the cross)');
  eq(stages.map((s) => s.executionMs), [200, 200, 200, 200, 200, 800, 1500], 'execution: first turn to last');
  ok(stages.every((s) => s.recognitionMs + s.executionMs === s.ms), 'recognition and execution make the stage\'s time');
  eq(stages.map((s) => s.tps), [10, 15, 15, 15, 15, 10, 10], 'TPS per stage, over its execution as practice counts it');
  const pllSkip = solveOf([CROSS, ...PAIRS, OLL], 'yellow-blue');
  const skipped = cfopStages(pllSkip.timed, splitCfop(pllSkip.start, pllSkip.states, 'D'), holdingFrame('yellow-blue'))[6];
  eq([skipped.skipped, skipped.ms, skipped.recognitionMs, skipped.executionMs, skipped.tps], [true, 0, 0, 0, null], 'a skipped stage: no time, recognition, execution or TPS');
  ok(stages.every((s) => !s.skipped), 'no stage skipped');
  eq(stages.map((s) => s.notation), PARTS, 'each stage\'s moves read as made, in the holding');
  eq(cfopMoveCount(solve.timed, split), 37, 'the solve\'s moves add up the stages');

  const record = cubeSolve({
    scramble: 'R U', scrambleHolding: { top: 'yellow', front: 'blue' }, start: solve.start,
    turns: solve.turns.map((t, i) => ({ ...t, cubeTime: 5_000 + i * 100, state: solve.states[i] })),
  });
  ok(record.timer === 'cube' && record.ms === 3_900 && record.moveCount === 37 && record.turns![0].t === 0, 'a cube solve is timed first turn to last');
  eq(record.split, split, 'the record keeps where the stages ended');
  eq(record.crossColour, 'white', 'and the cross colour read');
  const hand = handSolve('R U', 12_345.6);
  ok(hand.timer === 'hand' && hand.ms === 12_346 && hand.turns === undefined, 'a hand solve keeps its time only');
  // Nothing tells the faces apart (no turns from solved): the preferred face.
  eq(crossFace(SOLVED, [], 'L'), 'L', 'a tie goes to the preferred face');
}

/**
 * A CFOP solve as a solver makes it: the scramble turned holding the cube
 * one way, then the cube turned over to put the cross colour at the bottom
 * and solved stage by stage (`parts`, in that holding's notation).
 */
function cfopSolve(scrambleHolding: ColourHolding, cross: CubeColour, parts = PARTS) {
  const scrambleFrame = colourFrame(scrambleHolding)!;
  const solving = turnedDown(scrambleFrame, cross).frame;
  const solve = solveOf(parts, solving);
  // The scramble that leads there, written as it is turned.
  const scramble = movesInHolding(mergeTurns(quarterTurns(invert(parts.join(' ')), solving)), scrambleFrame);
  const record = recordOf(scramble, scrambleHolding, solve.start, solve.turns, solve.states);
  return { ...solve, scramble, solving, record };
}
const WCA: ColourHolding = { top: 'white', front: 'green' };
{
  // Every scramble orientation with every cross colour: the colour is read
  // from the solve, the stages end where the solver made them, and the moves
  // read in the holding the solve was made in.
  for (const top of CUBE_COLOURS) {
    for (const front of CUBE_COLOURS) {
      if (!fitsTop(top, front)) continue;
      for (const cross of CUBE_COLOURS) {
        const name = `${top} top, ${front} front, ${cross} cross`;
        const { record, scramble, solving, start } = cfopSolve({ top, front }, cross);
        ok(stateEquals(scrambleState(scramble, colourFrame({ top, front })!), start), `${name}: the scramble leads to the solve's start`);
        ok(record.crossColour === cross && record.split!.cross === colourFace(cross), `${name}: the cross colour is read from the solve`);
        eq(record.split!.ends, ENDS, `${name}: each stage ends on its last turn`);
        ok(record.scrambleHolding!.top === top && record.scrambleHolding!.front === front, `${name}: the record keeps the scramble orientation`);
        eq(frameColours(recordFrame(record)), frameColours(solving), `${name}: and the holding it was solved in`);
        const reading = readRecord(record)!;
        eq(reading.split, record.split, `${name}: read again, the same stages`);
        const stages = cfopStages(record.turns!, reading.split, reading.frame);
        eq(stages.map((s) => s.notation), PARTS, `${name}: each stage's moves read as made`);
        ok(stages.every((s) => !s.skipped), `${name}: no stage skipped`);
        eq(recordMoveCount(record), 37, `${name}: moves`);
      }
    }
  }
  // Named cases: the holding the moves are read in.
  const named: [ColourHolding, CubeColour, string][] = [
    [WCA, 'white', 'yellow-blue'],
    [{ top: 'yellow', front: 'blue' }, 'white', 'yellow-blue'],
    [WCA, 'yellow', 'white-green'],
    [{ top: 'yellow', front: 'green' }, 'white', 'yellow-green'],
  ];
  for (const [scrambleHolding, cross, solvedIn] of named) {
    const { record } = cfopSolve(scrambleHolding, cross);
    eq([record.crossColour, recordFrame(record)], [cross, holdingFrame(solvedIn as CubeHolding)], `${scrambleHolding.top} top, ${scrambleHolding.front} front, ${cross} cross: solved ${solvedIn}`);
  }
  const blue = cfopSolve(WCA, 'blue').record;
  eq([blue.crossColour, frameColours(recordFrame(blue))], ['blue', { top: 'green', front: 'yellow' }], 'white top, green front, blue cross: x to green top, yellow front');
  // An older version reads a new record's stored stages in its holding: the same table.
  const asOlder = cfopStages(blue.turns!, blue.split!, recordFrame(blue));
  eq(asOlder.map((s) => s.notation), PARTS, 'an older version shows a new record\'s stages as made');
  eq(FACE_COLOUR[blue.split!.cross], 'blue', 'with its blue cross');
  const read = parseSolveRecord(JSON.parse(JSON.stringify(blue)))!;
  ok(read.crossColour === 'blue' && readRecord(read)!.split.ends.join() === ENDS.join(), 'read back, the same');
  eq(readRecord(handSolve('R U', 10_000)), null, 'a hand solve has no stages');
  eq(recordFrame({ holding: 'yellow-green' }), holdingFrame('yellow-green'), 'records from the first version keep their smart cube holding');
  eq(recordFrame({}), holdingFrame('yellow-blue'), 'a record without a holding reads as yellow top, blue front');
}
{
  // Solves that do not go stage by stage, in every colour: an X-cross, a
  // cross broken and built again, skips, and all pairs with the cross.
  const shapes: [string, string[], number[]][] = [
    ['an X-cross (the cross and a pair on one turn)', ["L U L' D", ...PAIRS.slice(1), OLL, PLL], [3, 3, 6, 9, 12, 21, 37]],
    ['the cross broken and built again', [CROSS, "L2 R L2 R'", ...PAIRS, OLL, PLL], [2, 11, 14, 17, 20, 29, 45]],
    ['an OLL skip', [CROSS, ...PAIRS, PLL], [2, 5, 8, 11, 14, 14, 30]],
    ['a PLL skip', [CROSS, ...PAIRS, OLL], [2, 5, 8, 11, 14, 23, 23]],
    // The last pair ends with R', so one turn before the end the cube is one
    // R from solved and the left face has its two layers: the pairs decide.
    ['the last layer skipped', [CROSS, ...PAIRS], [2, 5, 8, 11, 14, 14, 14]],
    ['the cross and all pairs on one turn', ['D', OLL, PLL], [0, 0, 0, 0, 0, 9, 25]],
  ];
  for (const [what, parts, ends] of shapes) {
    for (const cross of CUBE_COLOURS) {
      const { record } = cfopSolve(WCA, cross, parts);
      eq([record.crossColour, record.split!.ends], [cross, ends], `${what}, ${cross} cross`);
    }
  }
  const llSkip = cfopSolve(WCA, 'white', [CROSS, ...PAIRS]);
  const left = colourFace(FACE_COLOUR[turnedDown(colourFrame(WCA)!, 'white').frame.L]);
  ok(cfopLevel(llSkip.states[13], left) >= 5 && cfopLevel(llSkip.states[13], 'U') < 5,
    'the last layer skipped: the left face\'s two layers come a turn before the cross face\'s');
  const pllStages = cfopStages(llSkip.timed, llSkip.record.split!, recordFrame(llSkip.record));
  ok(pllStages[5].skipped && pllStages[6].skipped && pllStages[4].moves === 3, 'OLL and PLL skipped, F2L4 as made');
}
{
  // A cross of another colour made first, then left for the one solved on;
  // and solves whose cross is reached by a route from a random scramble, the
  // last layer solved or skipped. The routes are the solver's (any face turns).
  // On the last layer skipped, reading the colour by the first two layers
  // done would take the face opposite the last pair's last turn.
  const restAfterCross = (cross: CubeColour, rest: string[]) => {
    const solving = turnedDown(colourFrame(WCA)!, cross).frame;
    return { solving, afterCross: applyPlan(SOLVED, planSetup(invert(rest.join(' ')), solving)!), rest: quarterTurns(rest.join(' '), solving) };
  };
  const REST = [...PAIRS, OLL, PLL];
  for (const [i, cross] of CUBE_COLOURS.entries()) {
    const other = CUBE_COLOURS[(i + 2) % 6];
    const start = scrambleState(scrambles[10 + i], colourFrame(WCA)!);
    const stray = restAfterCross(other, REST);
    const real = restAfterCross(cross, REST);
    const toStray = solverQuarters(routeTo(start, stray.afterCross));
    const toReal = solverQuarters(routeTo(stray.afterCross, real.afterCross));
    const turns = [...toStray, ...toReal, ...real.rest];
    const states = play(start, turns);
    ok(stateEquals(states[states.length - 1], SOLVED), `stray ${other} cross, then ${cross}: solved`);
    const strayAt = firstCross(start, states, colourFace(other));
    const realAt = firstCross(start, states, colourFace(cross));
    ok(strayAt >= 0 && strayAt < realAt, `a ${other} cross comes first (${strayAt}), the ${cross} one later (${realAt})`);
    const record = recordOf(scrambles[10 + i], WCA, start, turns, states);
    const last = turns.length - 1;
    eq([record.crossColour, record.split!.ends.slice(4)], [cross, [last - 25, last - 16, last]], `the ${other} cross first does not decide: ${cross}`);

    // Pairs end 3, 6, 9, 12 quarter turns after the route; OLL 9 and PLL 16 more.
    for (const [what, rest, after] of [['', REST, [6, 9, 12, 21, 37]], [', last layer skipped', PAIRS, [6, 9, 12, 12, 12]]] as const) {
      const solve = restAfterCross(cross, [...rest]);
      const route = solverQuarters(routeTo(start, solve.afterCross));
      const all = [...route, ...solve.rest];
      const r = recordOf(scrambles[10 + i], WCA, start, all, play(start, all));
      const base = route.length - 1;
      eq([r.crossColour, r.split!.ends.slice(2)], [cross, after.map((n) => base + n)], `routed ${cross} cross${what}`);
    }
  }
}
{
  // The solve reported on 27 November: scrambled white top, green front as
  // the WCA does, then turned over (x2) and solved from a white cross. The
  // stages were read on the bottom of the scramble's holding, yellow, so the
  // cross ended with the solve and every other stage was a skip.
  const { record, start, states } = cfopSolve(WCA, 'white');
  const before = splitOnFace(start, states, colourFace('yellow'));
  eq(before.ends, [39, 39, 39, 39, 39, 39, 39], 'read on yellow: the cross ends with the solve, the rest skipped');
  const stored: SolveRecord = { ...record, holding: WCA, split: before };
  delete stored.crossColour;
  delete stored.scrambleHolding;
  const asStored = cfopStages(stored.turns!, stored.split!, recordFrame(stored));
  ok(asStored[0].moves === 37 && asStored.slice(1).every((s) => s.skipped), 'as it was shown: Cross with every move, then skips');
  const again = readRecord(stored)!;
  eq(again.split, { cross: 'U', ends: ENDS }, 'read again: the white cross and each stage where it ended');
  eq(again.frame, holdingFrame('yellow-blue'), 'its moves read turned over from the scramble: yellow top, blue front');
  const stages = cfopStages(stored.turns!, again.split, again.frame);
  eq(stages.map((s) => s.notation), PARTS, 'each stage\'s moves as made');
  ok(stages.every((s) => !s.skipped), 'no stage skipped');
  eq(recordMoveCount(stored), 37, 'its moves counted with those stages');
  ok(readRecord(stored) === again, 'read once per record');
  // Recorded while the cross colour was a setting, set to yellow, but solved white.
  const setYellow: SolveRecord = { ...record, crossColour: 'yellow', split: before, holding: frameColours(turnedDown(colourFrame(WCA)!, 'yellow').frame) };
  eq(readRecord(setYellow), { split: { cross: 'U', ends: ENDS }, frame: holdingFrame('yellow-blue') }, 'a cross colour set to yellow does not decide: white');
  // And a blue cross recorded with the setting left on white.
  const blue = cfopSolve(WCA, 'blue');
  const setWhite: SolveRecord = { ...blue.record, crossColour: 'white', split: splitOnFace(blue.start, blue.states, 'U'), holding: { top: 'yellow', front: 'blue' } };
  eq([FACE_COLOUR[readRecord(setWhite)!.split.cross], readRecord(setWhite)!.split.ends, frameColours(readRecord(setWhite)!.frame)],
    ['blue', ENDS, { top: 'green', front: 'yellow' }], 'a blue cross recorded as white reads as blue');
  // A record from before with the cross on its bottom reads the same as stored.
  const yellowBlue = cfopSolve({ top: 'yellow', front: 'blue' }, 'white').record;
  const older: SolveRecord = { ...yellowBlue, holding: { top: 'yellow', front: 'blue' } };
  delete older.crossColour;
  delete older.scrambleHolding;
  eq(readRecord(older), { split: yellowBlue.split!, frame: holdingFrame('yellow-blue') }, 'an older yellow top, blue front record reads as before');
  // Turns that do not replay to the stages stored (the cube resynced mid-solve): the stored stages stand.
  const resynced: SolveRecord = { ...stored, turns: stored.turns!.filter((_, i) => i !== 20) };
  eq(readRecord(resynced), { split: before, frame: holdingFrame('white-green') }, 'a record that does not replay keeps its stored stages');
  const unreadable: SolveRecord = { ...stored, scramble: 'Q W E' };
  eq(readRecord(unreadable)!.split, before, 'a scramble that cannot be read keeps its stored stages');
}
{
  // A PLL with slices, reported as a cube does (a slice's two faces 10 ms
  // apart): the stage reads as Ua, a slice is one move, and the record and
  // the screens count the same.
  const UA = "M2 U M U2 M' U M2";
  const solution = [CROSS, ...PAIRS, OLL, UA].join(' ');
  const frame = holdingFrame('yellow-blue');
  const start = applyMoves(SOLVED, quarterTurns(invert(solution), frame));
  let t = 0;
  const turns = testCubeTurns(solution, frame)!.turns.map(([face, amount, together], i) => ({ face, amount, t: i === 0 ? 0 : (t += together ? 10 : 100) }));
  const states = play(start, turns);
  ok(stateEquals(states[states.length - 1], SOLVED), 'the Ua solve ends solved');
  const split = splitCfop(start, states, 'D');
  const stages = cfopStages(turns, split, frame);
  eq([split.cross, stages[6].notation, stages[6].moves], ['U', UA, 7], 'the PLL stage reads as Ua, 7 moves');
  eq(cfopMoveCount(turns, split), 2 + 12 + 8 + 7, 'the solve counts each slice once');
  const record = cubeSolve({
    scramble: 'R U', scrambleHolding: { top: 'yellow', front: 'blue' }, start,
    turns: turns.map((x, i) => ({ face: x.face, amount: x.amount, cubeTime: 1_000 + x.t, state: states[i] })),
  });
  eq([record.moveCount, recordMoveCount(record), recordMoveCount({ ...record, moveCount: 34 })], [29, 29, 29], 'records count slices once, older ones read again');
  eq(recordMoveCount(handSolve('R U', 10_000)), undefined, 'a hand solve has no moves');
}
{
  // Stopped before the end: only the stages reached, on the face furthest along.
  const solve = solveOf(PARTS, 'yellow-blue');
  const partial = splitCfop(solve.start, solve.states.slice(0, 10), 'D');
  eq(partial, { cross: 'U', ends: [2, 5, 8] }, 'cross and two pairs reached');
  eq(cfopMoveCount(solve.timed.slice(0, 10), partial), 2 + 3 + 3 + 1, 'turns after the last stage still count');
}

// --- The smart cube's guide to the scrambled state
function feed(session: CubeSolveSession, alg: string) {
  const events: string[] = [];
  let n = 0;
  for (const t of quarterTurns(alg, session.holding)) {
    const result = cubeSolveTurn(session, { ...t, cubeTime: 1_000 + n++ * 100, state: applyTurn(session.state, t.face, t.amount) });
    session = result.session;
    if (result.event) events.push(result.event);
  }
  return { session, events };
}
{
  const scramble = scrambles[2];
  let session = startCubeSolve(scramble, 'yellow-blue', SOLVED);
  ok(session.phase === 'scramble' && session.route?.kind === 'scramble', 'from solved the guide is the scramble itself');
  const half = scramble.split(' ').slice(0, 5).join(' ');
  session = feed(session, half).session;
  eq(cubeSolveView(session).doneTokens, 5, 'five tokens turned');
  // Two wrong turns: shown as the turns that take them back.
  const wrong = session.route!.plan.tokens[5][0] === 'R' ? 'L' : 'R';
  const other = wrong === 'R' ? 'F' : 'B';
  session = feed(session, `${wrong} ${other}`).session;
  ok(cubeSolveView(session).undo === `${other}' ${wrong}'` && !needsRoute(session), 'two wrong turns: take them back');
  session = feed(session, `${other}'`).session;
  ok(cubeSolveView(session).undo === `${wrong}'`, 'one taken back, one to go');
  session = feed(session, `${other} ${wrong === 'R' ? 'D' : 'U'}`).session;
  ok(needsRoute(session) && session.route === null, `${WRONG_TURNS_BEFORE_REROUTE} wrong turns: the route is worked out again`);
  const rest = session.fallback!;
  eq(rest.split(' ').slice(0, 3).join(' '), `${wrong === 'R' ? 'D' : 'U'}' ${other}' ${wrong}'`, 'meanwhile: the wrong turns taken back, then the rest');
  ok(stateEquals(applyMoves(session.state, quarterTurns(rest, 'yellow-blue')), session.target), 'taking them back and finishing reaches the scramble');
  {
    const longer = `${rest} U U'`.replace(/ U U'$/, ' U2 U2');
    eq(withRoute(session, session.state, longer).route?.moves, rest, 'a longer route from the solver loses to the way back');
    eq(withRoute(session, session.state, null).route?.moves, rest, 'without a route from the solver, the way back');
  }
  // The solver's route from here, in the user's notation.
  const from = session.state;
  const route = movesInHolding(routeBetween(from, session.target)!, 'yellow-blue');
  ok(withRoute({ ...session, state: applyTurn(from, 'U', 1) }, from, route).route === null, 'a route for a state the cube has left is dropped');
  session = withRoute(session, from, route);
  ok(session.route?.kind === 'reroute' && !needsRoute(session), 'the new route is guided');
  const done = feed(session, session.route!.moves);
  ok(done.session.phase === 'ready' && done.events.join() === 'ready', 'following the new route makes the cube ready');
  ok(stateEquals(done.session.state, done.session.target), 'ready means the scrambled state');

  // Solving: the first turn starts, solved stops on the cube's clock.
  const solved = feed(done.session, invert(scramble));
  eq(solved.events, ['start', 'stop'], 'the first turn starts the timer and solving stops it');
  ok(solved.session.phase === 'done' && solved.session.elapsedMs === (solved.session.turns.length - 1) * 100, 'timed from the first turn to the last');
}
{
  // Not solved at the start: a route from where the cube is.
  const scramble = scrambles[3];
  const elsewhere = randomCubeState(seeded(77));
  let session = startCubeSolve(scramble, 'yellow-blue', elsewhere);
  ok(needsRoute(session), 'an unsolved cube waits for a route');
  const toElsewhere = movesInHolding(routeBetween(elsewhere, scrambleState(scrambles[4], 'yellow-blue'))!, 'yellow-blue');
  ok(withRoute(session, elsewhere, toElsewhere) === session, 'a route to another scramble is not taken');
  session = withRoute(session, elsewhere, movesInHolding(routeBetween(elsewhere, session.target)!, 'yellow-blue'));
  const follow = feed(session, session.route!.moves);
  ok(follow.session.phase === 'ready', 'the route from an unsolved cube leads to the scrambled state');
  // Back to solved on the way: the scramble itself again.
  const back = startCubeSolve(scramble, 'yellow-blue', elsewhere);
  const resolved = cubeSolveResync(back, SOLVED);
  ok(resolved.route?.kind === 'scramble', 'a cube solved again goes back to the scramble');
  // A resync that does not fit the guide asks for a new route.
  const guided = startCubeSolve(scramble, 'yellow-blue', SOLVED);
  ok(needsRoute(cubeSolveResync(guided, applyTurn(SOLVED, 'F', 1))), 'a resync off the guide asks for a new route');
  ok(startCubeSolve(scramble, 'yellow-blue', scrambleState(scramble, 'yellow-blue')).phase === 'ready', 'a cube already scrambled is ready');
}

// --- On the cube: ready in the scrambled state, the first turn starts (the inspection runs between, on the screen's clock)
{
  const scramble = scrambles[5];
  let session = startCubeSolve(scramble, colourFrame({ top: 'yellow', front: 'blue' })!, SOLVED);
  const events: string[] = [];
  for (const t of quarterTurns(scramble, session.holding)) {
    const result = cubeSolveTurn(session, { ...t, cubeTime: 0, state: applyTurn(session.state, t.face, t.amount) });
    session = result.session;
    if (result.event) events.push(result.event);
  }
  ok(session.phase === 'ready' && events.join() === 'ready', 'turning the scramble makes the cube ready');
  const first = quarterTurns('R', session.holding)[0];
  ok(cubeSolveTurn(session, { ...first, cubeTime: 0, state: applyTurn(session.state, first.face, first.amount) }).event === 'start', 'its first turn starts the solve');
}

// --- Records read back: from the first version, from this one, and from a later one
{
  const first = { id: 'a1b2c3d4-0000-4000-8000-000000000001', version: 1, event: 'cfop', recordedAt: '2026-11-26T01:18:00.000Z', scramble: 'R U', ms: 6_900, timer: 'cube', holding: 'yellow-blue', turns: [], moveCount: 0, split: { cross: 'U', ends: [] } };
  const read = parseSolveRecord(JSON.parse(JSON.stringify(first)))!;
  ok(read !== null && read.penalty === undefined && recordFrame(read) === holdingFrame('yellow-blue'), 'a record from the first version reads as it was');
  const later = parseSolveRecord({ ...first, penalty: 'plus2', inspectionMs: 12_000, holding: { top: 'white', front: 'green' }, futureField: { x: 1 } })!;
  ok(later.penalty === 'plus2' && later.inspectionMs === 12_000 && (later as unknown as { futureField: unknown }).futureField !== undefined,
    'a later version\'s fields are kept, so saving here does not drop them');
  ok(parseSolveRecord({ ...first, penalty: 'plus3' })!.penalty === undefined, 'an unknown penalty is left off');
  ok(read.favorite === undefined, 'an older record is not a favourite');
  eq(parseSolveRecord({ ...first, favorite: true })!.favorite, true, 'a favourite is read back');
  ok(!('favorite' in parseSolveRecord({ ...first, favorite: 'yes' })!), 'anything else is not a favourite');
  for (const bad of [null, [], { ...first, version: 2 }, { ...first, event: 'skewb' }, { ...first, ms: -1 }, { ...first, recordedAt: 'never' }, { ...first, timer: 'watch' }]) {
    ok(parseSolveRecord(bad) === null, `not a record: ${JSON.stringify(bad)?.slice(0, 40)}`);
  }
  ok(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(handSolve('R', 1).id), 'ids are UUIDs, as the account keeps them');
}

// --- Solves between the device and an account (in-memory backends)
{
  const solve = (n: number, extra: Partial<SolveRecord> = {}): SolveRecord => ({
    ...handSolve('R U', 10_000 + n), id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    recordedAt: new Date(Date.UTC(2026, 10, 26, 0, n)).toISOString(), ...extra,
  });
  /** Looking back: how, which of the device's solves may be a user's, and the notes, kept across worlds. */
  interface LeftWorld { how: LeftBehind<SolveRecord>['how']; pick: LeftBehind<SolveRecord>['pick']; notes: Map<string, LeftNote> }
  /** The device's note of which kinds had solves, kept across worlds as localStorage is across launches. */
  function seenNotes() {
    const notes = new Map<string, boolean>();
    const hint: SolvesHint = {
      read: (owner, event) => notes.get(`${owner}/${event}`) ?? null,
      write: (owner, event, has) => { notes.set(`${owner}/${event}`, has); },
    };
    return { notes, hint };
  }
  function world({ server = [] as SolveRecord[], onDevice = [] as SolveRecord[], missing = false, decision = null as ImportDecision | null, hint = undefined as SolvesHint | undefined, chosenAt = '2027-01-01T00:00:00Z' as string | null, left = undefined as LeftWorld | undefined } = {}) {
    const deviceRows = new Map(onDevice.map((r) => [r.id, r]));
    const serverRows = new Map(server.map((r) => [r.id, r]));
    const outboxes = new Map<string, Outbox>();
    /** When a server row was last saved, where it matters; how often the account was asked what it has; whether storage takes an outbox. */
    const savedAt = new Map<string, string>();
    const asks = { stamps: 0 };
    const storage = { full: false };
    const decisions = new Map<string, ImportDecision>(decision ? [['u1', decision]] : []);
    // hang: the account's load never answers (a request WebKit left behind in the background).
    const failures = { save: 0, load: 0, device: 0, hang: 0 };
    const gate: { held: Promise<void> | null; reading: Promise<void> | null } = { held: null, reading: null };
    let online = true;
    const device: DeviceSolves = {
      load: async (event) => {
        if (failures.device > 0) { failures.device--; throw new DOMException('IndexedDB did not answer', 'TimeoutError'); }
        return [...deviceRows.values()].filter((r) => r.event === event);
      },
      put: async (r) => { deviceRows.set(r.id, JSON.parse(JSON.stringify(r))); },
      remove: async (id) => { deviceRows.delete(id); },
    };
    const missingError = () => Object.assign(new Error('missing'), { code: 'PGRST205', status: 404 });
    const account: AccountSolves = {
      load: async () => {
        if (missing) throw missingError();
        if (failures.hang > 0) { failures.hang--; return new Promise<never>(() => {}); }
        if (failures.load > 0) { failures.load--; throw Object.assign(new Error('offline'), { status: 0 }); }
        const rows = [...serverRows.values()];
        if (gate.reading) await gate.reading;
        return rows;
      },
      save: async (_user, records) => {
        if (gate.held) await gate.held;
        if (failures.save > 0) { failures.save--; throw new Error('network'); }
        for (const r of records) { serverRows.set(r.id, JSON.parse(JSON.stringify(r))); savedAt.set(r.id, new Date().toISOString()); }
      },
      remove: async (_user, ids) => {
        if (failures.save > 0) { failures.save--; throw new Error('network'); }
        for (const id of ids) serverRows.delete(id);
      },
      stamps: async (_user, event) => {
        asks.stamps++;
        if (failures.load > 0) { failures.load--; throw Object.assign(new Error('offline'), { status: 0 }); }
        return [...serverRows.values()].filter((r) => r.event === event).map((r) => ({ id: r.id, savedAt: savedAt.get(r.id) ?? r.recordedAt }));
      },
    };
    const memory: SyncMemory = {
      // Stored as JSON, as on the device.
      readOutbox: (user) => JSON.parse(JSON.stringify(outboxes.get(user) ?? { upserts: {}, deletes: [] })),
      writeOutbox: (user, outbox) => { outboxes.set(user, JSON.parse(JSON.stringify(outbox))); return !storage.full; },
      importDecision: (user) => decisions.get(user) ?? null,
      // As solve-import.ts: an answer to the ordinary offer settles what was left behind.
      setImportDecision: (user, d) => { decisions.set(user, d); left?.notes.set(user, { ids: [] }); },
      importChosenAt: () => chosenAt,
    };
    const looking = left && { ...left, read: (user: string) => left.notes.get(user) ?? {}, write: (user: string, note: LeftNote) => { left.notes.set(user, JSON.parse(JSON.stringify(note))); } };
    const library = createSolveLibrary({ device, account, memory, online: () => online, events: SOLVE_EVENTS, hint, loadTimeoutMs: 20, left: looking });
    return { library, deviceRows, serverRows, outboxes, decisions, failures, gate, savedAt, asks, storage, setOnline: (v: boolean) => { online = v; } };
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const ids = (list: readonly SolveRecord[]) => list.map((r) => r.id.slice(-2));

  // A guest: the device.
  {
    const w = world({ onDevice: [solve(1)] });
    w.library.setSource({ kind: 'device' });
    w.library.getSnapshot('cfop');
    await settle();
    ok(w.library.getSnapshot('cfop').where === 'device' && w.library.getSnapshot('cfop').solves.length === 1, 'a guest sees the device\'s solves');
    await w.library.save(solve(2));
    await w.library.save(withPenalty(solve(2), 'dnf'));
    await w.library.remove('cfop', solve(1).id);
    ok(w.deviceRows.size === 1 && w.deviceRows.get(solve(2).id)!.penalty === 'dnf', 'a guest\'s changes stay on the device');
    ok(w.serverRows.size === 0, 'and never reach a server');
  }
  // Signed in: the account, through the outbox.
  {
    const w = world({ server: [solve(1)], onDevice: [solve(1), solve(2), solve(3)] });
    w.library.setSource({ kind: 'account', userId: 'u1' });
    w.library.getSnapshot('cfop');
    await settle(); await settle();
    let snap = w.library.getSnapshot('cfop');
    ok(snap.where === 'account' && eqIds(snap.solves, ['01']), 'signed in: the account\'s solves, not the device\'s');
    eq(snap.offer, 2, 'the device\'s solves not in the account are offered');
    await w.library.save(solve(4));
    await settle();
    ok(w.serverRows.has(solve(4).id) && w.library.getSnapshot('cfop').unsaved === 0, 'a new solve is saved to the account');
    await w.library.save(withPenalty(solve(4), 'plus2'));
    await settle();
    eq(w.serverRows.get(solve(4).id)!.penalty, 'plus2', 'a penalty reaches the account');
    await w.library.save(withPenalty(solve(4), null));
    await settle();
    eq(w.serverRows.get(solve(4).id)!.penalty, undefined, 'and taking it off too');
    // Offline: kept in the outbox, sent when back.
    w.setOnline(false);
    await w.library.save(solve(5));
    await w.library.remove('cfop', solve(1).id);
    snap = w.library.getSnapshot('cfop');
    ok(snap.unsaved === 2 && eqIds(snap.solves, ['05', '04']) && !w.serverRows.has(solve(5).id), 'offline: shown at once, waiting in the outbox');
    w.setOnline(true);
    w.failures.save = 1;
    w.library.resume();
    await settle(); await settle();
    snap = w.library.getSnapshot('cfop');
    ok(snap.failed && snap.unsaved === 2, 'a failed save is kept and flagged');
    w.library.retry('cfop');
    await settle(); await settle();
    snap = w.library.getSnapshot('cfop');
    ok(!snap.failed && snap.unsaved === 0 && w.serverRows.has(solve(5).id) && !w.serverRows.has(solve(1).id), 'retried: saved and deleted on the server');
    // A failed save goes again by itself after two seconds.
    w.failures.save = 1;
    await w.library.save(solve(6));
    await settle();
    ok(w.library.getSnapshot('cfop').failed && !w.serverRows.has(solve(6).id), 'a failed save waits');
    await new Promise((resolve) => setTimeout(resolve, 2100));
    await settle();
    snap = w.library.getSnapshot('cfop');
    ok(!snap.failed && snap.unsaved === 0 && w.serverRows.has(solve(6).id), 'and is saved without asking');
    // The offer: bring the device's solves in once; the device keeps its copies.
    await w.library.importDevice('cfop');
    await settle(); await settle();
    snap = w.library.getSnapshot('cfop');
    ok(w.serverRows.has(solve(2).id) && w.serverRows.has(solve(3).id) && snap.offer === 0, 'imported: the device\'s solves are in the account');
    ok(w.serverRows.has(solve(1).id) === false, 'a solve deleted from the account is not brought back by the import');
    ok(w.deviceRows.size === 3 && w.decisions.get('u1') === 'imported', 'the device keeps its copies; the import is remembered');
    // Another device signing in sees them.
    const other = world({ server: [...w.serverRows.values()] });
    other.library.setSource({ kind: 'account', userId: 'u1' });
    other.library.getSnapshot('cfop');
    await settle(); await settle();
    eq(other.library.getSnapshot('cfop').solves.length, w.serverRows.size, 'another device sees the same solves');
    // Signing out: the guest's solves again.
    w.library.setSource({ kind: 'device' });
    await settle();
    eq(w.library.getSnapshot('cfop').solves.length, 3, 'signed out: the device\'s solves again');
  }
  // Chosen at the first sign-in: imported without asking; declined: never offered.
  {
    const wanted = world({ onDevice: [solve(1), solve(2)], decision: 'wanted' });
    wanted.library.setSource({ kind: 'account', userId: 'u1' });
    wanted.library.getSnapshot('cfop');
    await settle(); await settle(); await settle();
    ok(wanted.serverRows.size === 2 && wanted.library.getSnapshot('cfop').offer === 0, 'import chosen at the first sign-in: brought in at once');
    const declined = world({ onDevice: [solve(1)], decision: 'declined' });
    declined.library.setSource({ kind: 'account', userId: 'u1' });
    declined.library.getSnapshot('cfop');
    await settle(); await settle();
    ok(declined.library.getSnapshot('cfop').offer === 0 && declined.serverRows.size === 0, 'declined: not offered again');
    const decide = world({ onDevice: [solve(1)] });
    decide.library.setSource({ kind: 'account', userId: 'u1' });
    decide.library.getSnapshot('cfop');
    await settle(); await settle();
    decide.library.declineImport('cfop');
    ok(decide.library.getSnapshot('cfop').offer === 0 && decide.decisions.get('u1') === 'declined', 'declining the offer is remembered');
  }
  // A server without the solves table: the device keeps a signed-in user's solves.
  {
    const w = world({ onDevice: [solve(1)], missing: true });
    w.library.setSource({ kind: 'account', userId: 'u1' });
    w.library.getSnapshot('cfop');
    await settle(); await settle();
    let snap = w.library.getSnapshot('cfop');
    ok(snap.where === 'device-for-account' && snap.solves.length === 1, 'server not ready: the device\'s solves');
    await w.library.save(solve(2));
    snap = w.library.getSnapshot('cfop');
    ok(w.deviceRows.has(solve(2).id) && snap.unsaved === 0 && w.outboxes.size === 0, 'and new solves stay on the device, as before');
  }
  // The account cannot be read (offline): new solves wait in the outbox.
  {
    const w = world({ server: [solve(1)] });
    w.failures.load = 1;
    w.library.setSource({ kind: 'account', userId: 'u1' });
    w.library.getSnapshot('cfop');
    await settle();
    ok(w.library.getSnapshot('cfop').status === 'error', 'a failed load is shown');
    w.setOnline(false);
    await w.library.save(solve(2));
    ok(eqIds(w.library.getSnapshot('cfop').solves, ['02']) && !w.deviceRows.has(solve(2).id), 'a solve timed meanwhile waits for the account');
    w.setOnline(true);
    w.library.retry('cfop');
    await settle(); await settle(); await settle();
    const snap = w.library.getSnapshot('cfop');
    ok(snap.status === 'ready' && eqIds(snap.solves, ['02', '01']) && w.serverRows.has(solve(2).id), 'loaded again: the waiting solve is saved and shown with the rest');
  }
  // A load refused twice (a good token turned away, docs/accounts.md): read again by itself, and what is shown stays meanwhile.
  {
    const w = world({ server: [solve(1)] });
    w.failures.load = 2;
    w.library.setSource({ kind: 'account', userId: 'u1' });
    w.library.getSnapshot('cfop');
    await settle();
    ok(w.library.getSnapshot('cfop').status === 'error', 'a failed load is shown');
    const shown: string[] = [];
    const loaded = await new Promise<boolean>((resolve) => {
      const late = setTimeout(() => resolve(false), 15_000);
      w.library.subscribe(() => {
        const { status } = w.library.getSnapshot('cfop');
        shown.push(status);
        if (status === 'ready') { clearTimeout(late); resolve(true); }
      });
    });
    ok(loaded && eqIds(w.library.getSnapshot('cfop').solves, ['01']), 'and loaded by itself, without a press or a return to the page');
    ok(!shown.includes('loading'), 'the message stays until then: nothing flickers');
    eq(w.failures.load, 0, 'after both refusals');
  }
  // The records icon: its place kept while the solves are not known, never shown and then taken away.
  {
    eq(hasSolves(world({ server: [solve(1)] }).library.getSnapshot('cfop')), null, 'waiting for sign-in: not known yet');
    const w = world({ server: [solve(1)] });
    w.failures.load = 1;
    w.library.setSource({ kind: 'account', userId: 'u1' });
    eq(hasSolves(w.library.getSnapshot('cfop')), null, 'loading, nothing remembered: not known yet');
    await settle();
    eq(hasSolves(w.library.getSnapshot('cfop')), true, 'a failed load, nothing remembered: the icon, to the page that says why and tries again');
    w.setOnline(false);
    w.library.resume();
    await settle();
    ok(w.library.getSnapshot('cfop').status === 'error', 'offline: a failed load waits');
    w.setOnline(true);
    w.library.resume();
    await settle(); await settle();
    eq(hasSolves(w.library.getSnapshot('cfop')), true, 'back in the foreground: loaded again by itself, there are solves');
    const empty = world();
    empty.library.setSource({ kind: 'account', userId: 'u1' });
    empty.library.getSnapshot('cfop');
    await settle();
    eq(hasSolves(empty.library.getSnapshot('cfop')), false, 'loaded, none: no icon');
    eq(hasSolves({ status: 'unavailable', solves: [] }), false, 'no storage: no icon');
    eq(hasSolves({ status: 'error', solves: [solve(2)] }), true, 'a failed load with solves waiting: they are listed');
  }
  // The records icon in the iOS app (dev note e159aced): back from the
  // background, the cube cut off, the account's solves failed to load or
  // never answered, and the icon stayed away. What this device last found
  // decides it now, and the solves at hand stay.
  {
    const { notes, hint } = seenNotes();
    const first = world({ server: [solve(1)], hint });
    first.library.setSource({ kind: 'account', userId: 'u1' });
    first.library.getSnapshot('cfop');
    await settle(); await settle();
    eq(notes.get('u1/cfop'), true, 'loaded with solves: the device notes it');
    // The next launch: the account's load fails.
    const failed = world({ server: [solve(1)], hint });
    failed.failures.load = 1;
    failed.library.setSource({ kind: 'account', userId: 'u1' });
    eq(hasSolves(failed.library.getSnapshot('cfop')), true, 'loading, solves last time: the icon at once');
    await settle();
    ok(failed.library.getSnapshot('cfop').status === 'error', 'the load failed');
    eq(hasSolves(failed.library.getSnapshot('cfop')), true, 'a failed load, solves last time: the icon stays');
    // The next launch: the account's load never answers.
    const hung = world({ server: [solve(1)], hint });
    hung.failures.hang = 1;
    hung.library.setSource({ kind: 'account', userId: 'u1' });
    hung.library.getSnapshot('cfop');
    await new Promise((resolve) => setTimeout(resolve, 40));
    ok(hung.library.getSnapshot('cfop').status === 'error', 'a load with no answer fails after a while, not loading for good');
    eq(hasSolves(hung.library.getSnapshot('cfop')), true, 'and the icon stays');
    hung.library.resume();
    await settle(); await settle();
    ok(hung.library.getSnapshot('cfop').status === 'ready' && eqIds(hung.library.getSnapshot('cfop').solves, ['01']), 'back in the foreground: loaded again');
    // In one session: loaded, then a load again (signed in again) fails: the solves loaded stay listed.
    const again = world({ server: [solve(1)] });
    again.library.setSource({ kind: 'account', userId: 'u1' });
    again.library.getSnapshot('cfop');
    await settle(); await settle();
    again.failures.load = 1;
    again.library.setSource({ kind: 'waiting' });
    again.library.setSource({ kind: 'account', userId: 'u1' });
    ok(eqIds(again.library.getSnapshot('cfop').solves, ['01']), 'loading again: the solves loaded before show meanwhile');
    await settle();
    const kept = again.library.getSnapshot('cfop');
    ok(kept.status === 'error' && eqIds(kept.solves, ['01']) && hasSolves(kept) === true, 'a failed load again: the solves loaded before stay, with the icon');
    // None last time: no icon while loading, nor when the load fails.
    const none = seenNotes();
    const emptied = world({ server: [], hint: none.hint });
    emptied.library.setSource({ kind: 'account', userId: 'u1' });
    emptied.library.getSnapshot('cfop');
    await settle(); await settle();
    eq(none.notes.get('u1/cfop'), false, 'loaded, none: noted');
    const noneFailed = world({ server: [solve(1)], hint: none.hint });
    noneFailed.failures.load = 1;
    noneFailed.library.setSource({ kind: 'account', userId: 'u1' });
    eq(hasSolves(noneFailed.library.getSnapshot('cfop')), false, 'loading, none last time: no icon');
    await settle();
    eq(hasSolves(noneFailed.library.getSnapshot('cfop')), false, 'a failed load, none last time: no icon');
    // Another account on the same device knows nothing of the first one's.
    const other = world({ server: [solve(1)], hint });
    other.library.setSource({ kind: 'account', userId: 'u2' });
    eq(hasSolves(other.library.getSnapshot('cfop')), null, 'another account: not known yet');
    // A guest whose device did not answer (WebKit's IndexedDB): solves last time, the icon stays.
    const guestNotes = seenNotes();
    const guest = world({ onDevice: [solve(1)], hint: guestNotes.hint });
    guest.library.setSource({ kind: 'device' });
    guest.library.getSnapshot('cfop');
    await settle();
    eq(guestNotes.notes.get('device/cfop'), true, 'a guest\'s solves: noted');
    const stuck = world({ onDevice: [solve(1)], hint: guestNotes.hint });
    stuck.failures.device = 1;
    stuck.library.setSource({ kind: 'device' });
    stuck.library.getSnapshot('cfop');
    await settle();
    ok(stuck.library.getSnapshot('cfop').status === 'unavailable', 'the device did not answer');
    eq(hasSolves(stuck.library.getSnapshot('cfop')), true, 'solves last time: the icon stays');
    // Deleting the last solve: no icon, now or next time.
    await guest.library.remove('cfop', solve(1).id);
    eq(hasSolves(guest.library.getSnapshot('cfop')), false, 'the last solve deleted: no icon');
    eq(guestNotes.notes.get('device/cfop'), false, 'and noted');
  }
  // A guest's device that did not answer (WebKit): nothing to wait for, read again back in the foreground.
  {
    const w = world({ onDevice: [solve(1)] });
    w.failures.device = 1;
    w.library.setSource({ kind: 'device' });
    w.library.getSnapshot('cfop');
    await settle();
    eq(w.library.getSnapshot('cfop').status, 'unavailable', 'a device read that failed ends the loading');
    w.library.resume();
    await settle();
    const snap = w.library.getSnapshot('cfop');
    ok(snap.status === 'ready' && eqIds(snap.solves, ['01']), 'back in the foreground: the device is read again');
  }
  // A list nothing has read (case practice opened straight): still the account's.
  {
    const w = world({ server: [solve(1)] });
    w.library.setSource({ kind: 'account', userId: 'u1' });
    await w.library.save(solve(2));
    await settle();
    ok(w.serverRows.has(solve(2).id) && w.deviceRows.size === 0, 'no list read: a solve goes to the account, not the device');
    w.library.getSnapshot('cfop');
    await settle(); await settle();
    ok(w.library.getSnapshot('cfop').status === 'ready' && eqIds(w.library.getSnapshot('cfop').solves, ['02', '01']), 'and the list asked for later is read');
    const gone = world({ server: [solve(1)] });
    gone.library.setSource({ kind: 'account', userId: 'u1' });
    await gone.library.remove('cfop', solve(1).id);
    await settle();
    eq(gone.serverRows.size, 0, 'no list read: a delete reaches the account');
    const guest = world({ onDevice: [solve(1)] });
    guest.library.setSource({ kind: 'device' });
    await guest.library.save(solve(2));
    guest.library.getSnapshot('cfop');
    await settle();
    ok(guest.library.getSnapshot('cfop').status === 'ready' && eqIds(guest.library.getSnapshot('cfop').solves, ['02', '01']), 'a guest\'s is on the device and listed with the rest');
  }
  // Signed in, the account not loaded: a solve is the user's at once.
  {
    const w = world({ server: [solve(1)], onDevice: [solve(9)], decision: 'imported' });
    w.setOnline(false);
    w.library.setSource({ kind: 'waiting', userId: 'u1' });
    w.library.getSnapshot('cfop');
    await settle();
    await w.library.save(solve(2));
    await w.library.save(solve(3));
    await w.library.save(withPenalty(solve(2), 'dnf'));
    await w.library.remove('cfop', solve(3).id);
    ok(w.outboxes.get('u1')!.upserts[solve(2).id].penalty === 'dnf' && !w.deviceRows.has(solve(2).id), 'before the account loads: in the user\'s outbox, with its penalty');
    ok(eqIds(w.library.getSnapshot('cfop').solves, ['02']), 'and shown, the deleted one gone');
    eq(w.library.unsaved(), 0, 'leaving asks nothing before the account loads, as before');
    w.library.setSource({ kind: 'account', userId: 'u1' });
    ok(eqIds(w.library.getSnapshot('cfop').solves, ['02']), 'it stays shown while the list is read');
    w.setOnline(true);
    w.library.resume();
    await settle(); await settle();
    ok(eqIds(w.library.getSnapshot('cfop').solves, ['02', '01']) && w.serverRows.get(solve(2).id)!.penalty === 'dnf' && !w.serverRows.has(solve(3).id), 'then it is in the account and the list, and the deleted one is not');
    ok(w.library.getSnapshot('cfop').offer === 0 && !w.serverRows.has(solve(9).id) && w.deviceRows.has(solve(9).id), 'what was on the device already is not brought in');
    // Sent before the account's list is read, which then fails: still shown.
    const early = world({ server: [solve(1)] });
    early.library.setSource({ kind: 'waiting', userId: 'u1' });
    early.library.getSnapshot('cfop');
    await early.library.save(solve(2));
    await settle();
    ok(early.serverRows.has(solve(2).id), 'online it is sent without waiting for the account to load');
    early.failures.load = 1;
    early.library.setSource({ kind: 'account', userId: 'u1' });
    await settle(); await settle();
    ok(early.library.getSnapshot('cfop').status === 'error' && eqIds(early.library.getSnapshot('cfop').solves, ['02']), 'sent, it stays shown when the list then fails to load');
  }
  // Not known yet who is signed in: the device keeps it, and it goes to the first user found, or to no one.
  {
    const start = async (changes?: (w: ReturnType<typeof world>) => Promise<void>) => {
      const w = world({ onDevice: [solve(9)], decision: 'imported' });
      w.library.setSource({ kind: 'waiting', userId: null });
      w.library.setSource({ kind: 'waiting' });
      w.library.getSnapshot('cfop');
      await settle();
      await w.library.save(solve(2));
      ok(w.deviceRows.has(solve(2).id) && w.outboxes.size === 0, 'not known who is signed in: safe on the device');
      await changes?.(w);
      return w;
    };
    const everywhere = (w: ReturnType<typeof world>) => w.serverRows.has(solve(2).id) || [...w.outboxes.values()].some((o) => solve(2).id in o.upserts);
    const found = await start((w) => w.library.save(withPenalty(solve(2), 'plus2')));
    found.library.setSource({ kind: 'waiting', userId: 'u1' });
    await settle();
    found.library.setSource({ kind: 'account', userId: 'u1' });
    await settle(); await settle();
    ok(found.serverRows.get(solve(2).id)?.penalty === 'plus2' && !found.deviceRows.has(solve(2).id), 'found signed in: the user\'s, and no longer the device\'s');
    ok(found.deviceRows.has(solve(9).id) && !found.serverRows.has(solve(9).id), 'the device\'s others stay where they are');
    const guest = await start();
    guest.library.setSource({ kind: 'device' });
    ok(eqIds(guest.library.getSnapshot('cfop').solves, ['02']), 'found a guest: still shown');
    await settle();
    ok(eqIds(guest.library.getSnapshot('cfop').solves, ['09', '02']) || eqIds(guest.library.getSnapshot('cfop').solves, ['02', '09']), 'and among the device\'s');
    guest.library.setSource({ kind: 'account', userId: 'u1' });
    await settle(); await settle();
    ok(!everywhere(guest) && guest.deviceRows.has(solve(2).id), 'a guest\'s solve does not go to who signs in after');
    const unsure = await start();
    unsure.library.setSource({ kind: 'waiting', userId: null });
    unsure.library.setSource({ kind: 'account', userId: 'u1' });
    await settle(); await settle();
    ok(!everywhere(unsure) && unsure.deviceRows.has(solve(2).id), 'nor one made where it could not be told');
    const deleted = await start((w) => w.library.remove('cfop', solve(2).id));
    deleted.library.setSource({ kind: 'account', userId: 'u1' });
    await settle(); await settle();
    ok(!everywhere(deleted) && !deleted.deviceRows.has(solve(2).id), 'one deleted meanwhile does not come back');
  }
  // Another user on the same device: each keeps their own.
  {
    const w = world({});
    w.setOnline(false);
    w.library.setSource({ kind: 'waiting', userId: 'u1' });
    w.library.getSnapshot('cfop');
    await w.library.save(solve(2));
    w.setOnline(true);
    w.library.setSource({ kind: 'device' });
    await settle();
    eq(w.library.getSnapshot('cfop').solves.length, 0, 'signed out: a user\'s unsent solve is not the guest\'s');
    w.library.setSource({ kind: 'account', userId: 'u2' });
    await settle(); await settle();
    ok(w.serverRows.size === 0 && w.library.getSnapshot('cfop').solves.length === 0 && w.library.getSnapshot('cfop').offer === 0, 'nor another user\'s, and is not offered to them');
    w.library.setSource({ kind: 'account', userId: 'u1' });
    await settle(); await settle();
    ok(w.serverRows.has(solve(2).id), 'its own user signed in again: sent');
  }
  // Changes made while the list is being read, sent before it answers with the list from before them.
  {
    const w = world({ server: [solve(1), solve(4)] });
    let answer!: () => void;
    w.gate.reading = new Promise<void>((resolve) => { answer = resolve; });
    w.library.setSource({ kind: 'account', userId: 'u1' });
    w.library.getSnapshot('cfop');
    await settle();
    await w.library.save(solve(2));
    await w.library.remove('cfop', solve(4).id);
    await settle();
    ok(w.serverRows.has(solve(2).id) && !w.serverRows.has(solve(4).id) && eqIds(w.library.getSnapshot('cfop').solves, ['02']), 'while the list is read: saved, and shown at once');
    answer();
    await settle(); await settle();
    ok(w.library.getSnapshot('cfop').status === 'ready' && eqIds(w.library.getSnapshot('cfop').solves, ['02', '01']), 'the list read then keeps the new solve and not the deleted one');
  }
  // What older versions left on the device while someone was signed in.
  {
    const wait = async () => { for (let i = 0; i < 8; i++) await settle(); };
    /** solve(n) is n minutes into 26 November: those of 10 to 49 may have been left behind. */
    const window = () => (r: SolveRecord) => r.recordedAt >= solve(10).recordedAt && r.recordedAt < solve(50).recordedAt;
    const asking = (notes = new Map<string, LeftNote>()): LeftWorld => ({ how: 'ask', pick: window, notes });
    const offered = (w: ReturnType<typeof world>) => w.library.getSnapshot('cfop').offer;
    const open = async (w: ReturnType<typeof world>, userId = 'u1') => {
      w.library.setSource({ kind: 'account', userId });
      w.library.getSnapshot('cfop');
      await wait();
      await w.library.lookBack();
      await wait();
    };
    const has = (w: ReturnType<typeof world>) => [...w.serverRows.keys()].map((id) => id.slice(-2)).sort();

    for (const decision of ['declined', 'imported'] as const) {
      const notes = new Map<string, LeftNote>();
      const onDevice = [solve(1), solve(20), solve(21, { event: 'f2l' }), solve(60)];
      const w = world({ server: [solve(5)], onDevice, decision, left: asking(notes) });
      await open(w);
      eq(offered(w), 2, `${decision} before: offered once more, of every kind, those of the time only`);
      w.library.getSnapshot('f2l');
      await wait();
      eq(w.library.getSnapshot('f2l').offer, 2, 'also in a list opened after');
      eq(has(w), ['05'], 'nothing by itself');
      // Closed without an answer: asked again, without asking the account again.
      const again = world({ server: [solve(5)], onDevice, decision, left: asking(notes) });
      again.library.setSource({ kind: 'account', userId: 'u1' });
      again.library.getSnapshot('cfop');
      await wait();
      ok(offered(again) === 2 && again.asks.stamps === 0, 'not answered: offered the next time, looked for once');
      await again.library.importDevice('cfop');
      await wait();
      eq(has(again), ['05', '20', '21'], '"add" brings in the solves counted, no others');
      ok(offered(again) === 0 && again.decisions.get('u1') === decision, 'the earlier choice stays');
      const after = world({ server: [...again.serverRows.values()], onDevice, decision, left: asking(notes) });
      await open(after);
      ok(offered(after) === 0 && after.asks.stamps === 0, 'answered: never again');

      const no = world({ server: [solve(5)], onDevice, decision, left: asking() });
      await open(no);
      no.library.declineImport('cfop');
      await no.library.lookBack();
      await wait();
      ok(offered(no) === 0 && no.decisions.get('u1') === decision && no.deviceRows.size === 4, 'left where they are: nothing changes');
      eq(has(no), ['05'], 'and nothing is added');
    }
    // Pressed in a second tab after the first answered: nothing more happens.
    {
      const notes = new Map<string, LeftNote>();
      const tab = world({ onDevice: [solve(1), solve(20)], decision: 'declined', left: asking(notes) });
      await open(tab);
      notes.set('u1', { ids: [] });
      await tab.library.importDevice('cfop');
      await tab.library.importDevice('cfop');
      await wait();
      ok(offered(tab) === 0 && tab.serverRows.size === 0, 'answered in another tab: nothing is added');
    }
    // The ordinary offer still open: only that one.
    {
      const notes = new Map<string, LeftNote>();
      const w = world({ onDevice: [solve(1), solve(20)], left: asking(notes) });
      await open(w);
      eq(offered(w), 2, 'not answered before: the ordinary offer, of all there is');
      w.library.declineImport('cfop');
      await w.library.lookBack();
      await wait();
      ok(offered(w) === 0 && w.serverRows.size === 0, 'answered: not asked again');
    }
    // Deleted in the account after an import: the device's copy is not left behind.
    {
      const w = world({ server: [solve(11), solve(13)], onDevice: [solve(11), solve(12), solve(13), solve(14), solve(30)], decision: 'imported', left: asking() });
      w.savedAt.set(solve(11).id, solve(15).recordedAt);
      w.savedAt.set(solve(13).id, solve(40).recordedAt); // starred later
      await open(w);
      eq(offered(w), 1, 'imported, then deleted: only the one made after the import is offered');
      await w.library.importDevice('cfop');
      await wait();
      eq(has(w), ['11', '13', '30'], 'the deleted ones do not come back');
    }
    // Deleted here before the look-back could be done.
    {
      const notes = new Map<string, LeftNote>();
      const w = world({ server: [solve(20)], onDevice: [solve(20), solve(30)], decision: 'declined', left: asking(notes) });
      w.library.setSource({ kind: 'account', userId: 'u1' });
      w.library.getSnapshot('cfop');
      await wait();
      await w.library.remove('cfop', solve(20).id);
      await wait();
      const next = world({ onDevice: [solve(20), solve(30)], decision: 'declined', left: asking(notes) });
      await open(next);
      eq(offered(next), 1, 'one deleted before it was looked for is not offered');
    }
    // Failures: nothing noted, nothing lost, done the next time.
    {
      const notes = new Map<string, LeftNote>();
      const w = world({ onDevice: [solve(20)], decision: 'declined', left: asking(notes) });
      w.library.setSource({ kind: 'account', userId: 'u1' });
      w.library.getSnapshot('cfop');
      await wait();
      w.failures.load = 1;
      await w.library.lookBack();
      ok(offered(w) === 0 && notes.size === 0, 'the account does not answer: not offered, not settled');
      w.failures.device = 1;
      await w.library.lookBack();
      ok(offered(w) === 0 && notes.size === 0, 'nor the device');
      await w.library.lookBack();
      eq(offered(w), 1, 'then it is');
      w.setOnline(false);
      await w.library.importDevice('cfop');
      ok(has(w).length === 0 && solve(20).id in w.outboxes.get('u1')!.upserts && w.library.getSnapshot('cfop').solves.length === 1, 'added offline: in the outbox and shown');
      w.setOnline(true);
      w.library.resume();
      await wait();
      eq(has(w), ['20'], 'sent when back online');
    }
    // "Add", and the page closed with the outbox in memory only, or before the device was read.
    for (const how of ['storage full', 'device silent']) {
      const notes = new Map<string, LeftNote>();
      const w = world({ onDevice: [solve(20), solve(30)], decision: 'declined', left: asking(notes) });
      await open(w);
      w.setOnline(false);
      if (how === 'storage full') w.storage.full = true; else w.failures.device = 1;
      await w.library.importDevice('cfop');
      const next = world({ server: how === 'storage full' ? [withPenalty(solve(30), 'dnf')] : [], onDevice: [solve(20), solve(30)], decision: 'declined', left: asking(notes) });
      await open(next);
      ok(offered(next) === 0 && has(next).join() === '20,30', `${how}: finished the next time, without asking again`);
      ok(how !== 'storage full' || next.serverRows.get(solve(30).id)!.penalty === 'dnf', 'and not over what the account has');
      ok(notes.get('u1')?.ids?.length === 0, 'then settled');
    }
    // Two accounts and a guest.
    {
      const notes = new Map<string, LeftNote>();
      const w = world({ onDevice: [solve(20)], decision: 'declined', left: asking(notes) });
      w.decisions.set('u2', 'imported');
      w.library.setSource({ kind: 'device' });
      w.library.getSnapshot('cfop');
      await w.library.lookBack();
      await wait();
      ok(offered(w) === 0 && notes.size === 0, 'a guest: nothing is looked for or offered');
      await open(w);
      eq(offered(w), 1, 'the first account is asked');
      w.library.setSource({ kind: 'account', userId: 'u2' });
      w.library.getSnapshot('cfop');
      eq(offered(w), 0, 'its offer does not stay for the second');
      await open(w, 'u2');
      ok(offered(w) === 1 && w.serverRows.size === 0, 'which is asked itself, and nothing goes to it unasked');
      w.library.declineImport('cfop');
      await open(w, 'u1');
      ok(offered(w) === 1 && w.serverRows.size === 0, 'one\'s answer is not the other\'s');
      // The account changes while the look-back is on its way.
      const slow = world({ onDevice: [solve(20)], decision: 'declined', left: { how: 'bring', pick: (u) => (u === 'u1' ? () => true : null), notes: new Map() } });
      slow.library.setSource({ kind: 'account', userId: 'u1' });
      const looking = slow.library.lookBack();
      slow.library.setSource({ kind: 'account', userId: 'u2' });
      await looking;
      await wait();
      ok(slow.serverRows.size === 0 && slow.outboxes.size === 0, 'someone else signs in meanwhile: nothing goes to them');
    }
    // Certain to be the user's (practice moves, by their times): brought in without a word, whatever was chosen.
    for (const decision of [null, 'wanted', 'imported', 'declined'] as const) {
      const notes = new Map<string, LeftNote>();
      const times = new Set([solve(20).id, solve(21).id, solve(22).id]);
      const left: LeftWorld = { how: 'bring', pick: () => (r) => times.has(r.id), notes };
      const w = world({ server: [withPenalty(solve(21), 'dnf')], onDevice: [solve(20), solve(21), solve(30)], decision, chosenAt: solve(1).recordedAt, left });
      w.library.setSource({ kind: 'account', userId: 'u1' });
      await w.library.lookBack();
      await wait();
      eq(has(w), ['20', '21'], `${decision}: the user's own is brought in, another's stays`);
      ok(w.serverRows.get(solve(21).id)!.penalty === 'dnf' && w.deviceRows.size === 3 && notes.get('u1')?.ids?.length === 0, 'the account\'s copy stays as it is, and it is settled');
    }
    // An import chosen at the first sign-in takes what was there then.
    {
      const w = world({ onDevice: [solve(1), solve(30)], decision: 'wanted', chosenAt: solve(10).recordedAt });
      await open(w);
      eq(has(w), ['01'], 'a solve made here after the choice is not taken along');
      const old = world({ onDevice: [solve(1), solve(30)], decision: 'wanted', chosenAt: null });
      await open(old);
      ok(old.serverRows.size === 0 && offered(old) === 2, 'chosen in a version that did not note when: asked');
    }
  }
  // Halted (developer mode's reset): waits for the save on its way, then sends nothing more.
  {
    const w = world({ server: [solve(1)] });
    w.library.setSource({ kind: 'account', userId: 'u1' });
    w.library.getSnapshot('cfop');
    await settle();
    let release!: () => void;
    w.gate.held = new Promise<void>((resolve) => { release = resolve; });
    await w.library.save(solve(2));
    let halted = false;
    const halt = w.library.halt().then(() => { halted = true; });
    await settle();
    ok(!halted, 'halt waits while a save is on its way');
    release();
    await halt;
    ok(w.serverRows.has(solve(2).id), 'and resolves once it is done');
    w.gate.held = null;
    await w.library.save(solve(3));
    await settle(); await settle();
    ok(!w.serverRows.has(solve(3).id) && w.library.unsaved() === 0, 'halted, nothing more is sent to the account');
  }
  eq(applyOutbox([solve(1), solve(2)], { upserts: { [solve(3).id]: solve(3), [solve(1).id]: withPenalty(solve(1), 'dnf') }, deletes: [solve(2).id] }, 'cfop').map((r) => `${r.id.slice(-2)}${r.penalty ?? ''}`),
    ['03', '01dnf'], 'the outbox over a list: added, changed and deleted');
  ok(isMissingOnServer({ code: 'PGRST205' }) && isMissingOnServer({ code: '42P01' }) && isMissingOnServer({ code: 'PGRST202' }) && isMissingOnServer({ status: 404 }), 'a missing table or function');
  ok(!isMissingOnServer({ code: 'PT409' }) && !isMissingOnServer(new Error('Failed to fetch')) && !isMissingOnServer(null), 'other errors are not');
  void ids;
}
// --- The scramble feed: a solved scramble is never shown again once the
// screen is left (and opened again); one not solved, or tried again, stays.
{
  const feed = scrambleFeed({ mode: 'll' });
  const shown = async () => {
    for (let i = 0; i < 400 && feed.getSnapshot().scramble === null; i++) await new Promise((resolve) => setTimeout(resolve, 25));
    return feed.getSnapshot().scramble!;
  };
  // The screen opens (subscribes) and leaves (unsubscribes).
  const open = () => feed.subscribe(() => {});
  let leave = open();
  const first = await shown();
  ok(typeof first === 'string' && first.length > 0, 'the screen opened shows a scramble');
  leave();
  leave = open();
  eq(await shown(), first, 'left before solving: the same scramble again');
  feed.spend(first);
  leave();
  ok(feed.getSnapshot().scramble !== first, 'left after solving: the solved scramble is no longer shown');
  leave = open();
  const second = await shown();
  ok(second !== first, 'opened again after solving: a new scramble');
  feed.spend(second);
  feed.reuse();
  leave();
  leave = open();
  eq(await shown(), second, 'Try again, then left before solving: that scramble again');
  feed.spend(second);
  feed.give(first);
  leave();
  leave = open();
  eq(await shown(), first, "a record's Try again: its scramble, though it was solved before");
  feed.spend(first);
  feed.next();
  const third = await shown();
  leave();
  leave = open();
  eq(await shown(), third, 'Next after a solve, then left: the new scramble stays');
  leave();
}

function eqIds(list: readonly SolveRecord[], expected: string[]) {
  return JSON.stringify(list.map((r) => r.id.slice(-2))) === JSON.stringify(expected);
}

console.log(`verify-solve: ${checks} checks passed. Tables ${initMs.toFixed(0)} ms, ${scrambleMs.toFixed(1)} ms per scramble.`);
