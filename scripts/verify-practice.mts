// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-practice.mts
//
// Session figures (the whole session and per case), the AUF a case starts
// with, the hold-to-start timer, the practice's screens and pages, each
// selected case once, and move counts.
import assert from 'node:assert/strict';
import { cube3x3x3 } from 'cubing/puzzles';
import { F2L_PRESET_ALGORITHMS } from '@/data/f2l-preset-algorithms';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { aufStartOf, aufStartPatch, caseOffset, type AufStart } from '@/lib/auf-start';
import { rotationNeutral } from '@/lib/cube-rotation';
import { appendUTurn, prefixAuf, splitF2LAuf } from '@/lib/f2l-auf';
import { buildF2LSetup, seededRandom } from '@/lib/f2l-scramble';
import { evenParts, eventTime, handTime, HOLD_MS, heldLongEnough, holdStep, momentOf, type HoldInput, type HoldPhase } from '@/lib/hold-timer';
import { saveCubeSolve, type SavedTime, type TimeScope } from '@/lib/practice-log';
import { practiceTimes } from '@/lib/practice-times';
import { casePracticePath, caseTimesPath, practicePageOf, practicePathOf, practiceSessionPath, randomPracticePath } from '@/lib/practice-pages';
import { practiceScreenOf } from '@/lib/practice-screen';
import { countMoves, movesPerSecond, solutionMoves } from '@/lib/move-count';
import { doneCases, nextRoundCase, roundPosition, shuffled } from '@/lib/practice-round';
import { buildLastLayerSetup, buildPracticeSetup } from '@/lib/last-layer-setup';
import { summarizeByCase, summarizeSession, type SessionSolve } from '@/lib/session-stats';
import type { F2LId } from '@/types/f2l';
import { AUFS } from '@/types/pll';

let checks = 0;
const ok = (condition: boolean, message: string) => { assert.ok(condition, message); checks++; };
const near = (a: number | undefined, b: number, message: string) => ok(a !== undefined && Math.abs(a - b) < 1e-9, `${message}: ${a} vs ${b}`);

// --- Session figures per case
const solve = (caseId: string, seconds: number, recognitionMs: number | null, moveCount: number | null = null): SessionSolve =>
  ({ caseId, name: `${caseId} Perm`, seconds, recognitionMs, moveCount, tps: moveCount === null ? null : movesPerSecond(moveCount, seconds) });
// Newest first, as the session log keeps them.
const rows = summarizeByCase([
  solve('T', 1.5, 900),
  solve('Aa', 2.0, null),
  solve('T', 2.5, 1100),
  solve('Aa', 1.0, 700),
  solve('Z', 4.0, null),
]);
ok(rows.map((r) => r.caseId).join() === 'T,Aa,Z', 'cases ordered by their latest solve');
const [t, aa, z] = rows;
ok(t.count === 2 && t.name === 'T Perm', 'T counts its two solves');
near(t.solve.mean, 2.0, 'T solve mean');
near(t.solve.best, 1.5, 'T solve best');
near(t.recognition?.mean, 1.0, 'T recognition mean');
near(t.recognition?.best, 0.9, 'T recognition best');
ok(aa.count === 2, 'Aa counts a solve without recognition');
near(aa.solve.mean, 1.5, 'Aa solve mean includes both');
near(aa.recognition?.mean, 0.7, 'Aa recognition mean only over solves that had one');
near(aa.recognition?.best, 0.7, 'Aa recognition best');
ok(t.solve.count === 2 && t.recognition?.count === 2 && aa.solve.count === 2 && aa.recognition?.count === 1,
  'each mean knows how many solves it is over (a mean of one shows as that solve)');
ok(z.recognition === null, 'no recognition at all shows as none');
ok(summarizeByCase([]).length === 0, 'empty session');

// --- The whole session: mean time, moves and TPS
const session = [
  solve('T', 2.0, null, 14),
  solve('Aa', 1.5, null, 9),
  solve('T', 3.0, null, null),
];
const totals = summarizeSession(session);
ok(totals.count === 3, 'every solve is counted');
near(totals.meanSeconds ?? undefined, (2.0 + 1.5 + 3.0) / 3, 'mean time over the solves');
near(totals.meanMoves ?? undefined, (14 + 9) / 2, 'mean moves over solves whose moves are known');
near(totals.meanTps ?? undefined, (7 + 6) / 2, 'mean TPS: the mean of each solve\'s TPS');
const empty = summarizeSession([]);
ok(empty.count === 0 && empty.meanSeconds === null && empty.meanMoves === null && empty.meanTps === null, 'an empty session has no figures');
const byCase = summarizeByCase(session);
ok(byCase.map((r) => r.caseId).join() === 'T,Aa', 'per case, newest first');
near(byCase[0].moves ?? undefined, 14, 'per case moves over the known ones');
near(byCase[0].tps ?? undefined, 7, 'per case TPS');
ok(byCase[1].recognition === null, 'no recognition without a cube');

// --- Move counts: face and wide turns 1, slices 2, rotations 0, groups times their repeat
ok(countMoves("R U R' U'") === 4, 'plain turns');
ok(countMoves("R U2 R' U2") === 4, 'a half turn is one move');
ok(countMoves("y R U R'") === 3 && countMoves("x2 z' R") === 1, 'rotations are not moves');
ok(countMoves("r U r' M2") === 4 && countMoves("M2 U M U2 M' U M2") === 7, 'a wide turn is one, a slice one');
ok(countMoves("Rw U Rw' 2R") === 4, 'Rw-style wide turns and layer prefixes');
ok(countMoves("(R U R' U')2") === 8 && countMoves("(R U R' U')'") === 4, 'groups count times their repeat');
ok(countMoves('') === 0 && solutionMoves('U0', '') === null, 'no algorithm, no moves');
ok(solutionMoves('U0', "R U R'") === 3 && solutionMoves("U'", "R U R'") === 4, 'an AUF needed first is one more move');
ok(movesPerSecond(12, 2) === 6 && movesPerSecond(10, 3) === 3.33 && movesPerSecond(5, 0) === null, 'TPS to two decimals');

// --- The hold-to-start timer
const walk = (inputs: HoldInput[], from: HoldPhase = 'idle', pressOnNext = false) => {
  let phase = from;
  const effects: string[] = [];
  for (const input of inputs) {
    const step = holdStep(phase, input, { pressOnNext });
    phase = step.phase;
    if (step.effect) effects.push(step.effect);
  }
  return { phase, effects: effects.join() };
};
ok(walk(['press', 'release']).phase === 'idle' && walk(['press', 'release']).effects === '', 'letting go too soon does not start');
ok(walk(['press', 'held']).phase === 'armed', 'held long enough arms');
ok(walk(['press', 'held', 'release']).effects === 'start' && walk(['press', 'held', 'release']).phase === 'running', 'letting go when armed starts');
ok(walk(['press', 'held', 'release', 'release']).phase === 'running', 'a stray release while running does nothing');
ok(walk(['press', 'held', 'release', 'press']).effects === 'start,stop', 'a press while running stops');
ok(walk(['press', 'held', 'release', 'press', 'release']).phase === 'stopped', 'the release after stopping does nothing');
ok(walk(['press', 'cancel']).phase === 'idle' && walk(['press', 'held', 'cancel']).effects === '', 'Escape drops a hold without starting');
ok(walk(['press', 'held', 'release', 'cancel']).effects === 'start,abort', 'Escape while running drops the attempt');
ok(walk(['held', 'release'], 'idle').phase === 'idle', 'nothing happens without a press');
ok(walk(['press'], 'stopped').effects === 'next' && walk(['press'], 'stopped').phase === 'idle', 'a press on the result goes on');
ok(walk(['press', 'held', 'release'], 'stopped', true).effects === 'next,start', 'without a setup, holding on the result starts the next case');
ok(walk(['press', 'release'], 'stopped', true).phase === 'idle', 'a short press on the result only goes on');

// Long enough by the times of the press and the release, whichever callback a busy page ran first.
const letGo = (phase: HoldPhase, pressed: number | null, released: number | null) => holdStep(phase, 'release', { longEnough: heldLongEnough(pressed, released) });
ok(letGo('pressed', 1000, 1500).effect === 'start' && letGo('pressed', 1000, 1500).phase === 'running', 'let go after 500 ms before the timer of 300 ms has run: starts');
ok(letGo('armed', 1000, 1150).effect === null && letGo('armed', 1000, 1150).phase === 'idle', 'let go after 150 ms, told after that timer has run: does not start');
ok(letGo('pressed', 1000, 1000 + HOLD_MS).effect === 'start' && letGo('pressed', 1000, 999 + HOLD_MS).effect === null, 'from 300 ms on, not a millisecond less');
ok(letGo('armed', 1000, 1500).effect === 'start' && letGo('pressed', 1000, 1150).phase === 'idle', 'in the usual order as ever');
for (const [pressed, released] of [[null, 1500], [1000, null], [1500, 1000], [1000, 1000]] as const) {
  ok(letGo('armed', pressed, released).effect === 'start' && letGo('pressed', pressed, released).phase === 'idle', 'no times to go by: the timer of 300 ms decides');
}
ok(['idle', 'running', 'stopped'].every((phase) => letGo(phase as HoldPhase, 1000, 1500).phase === phase), 'a release without a hold does nothing, however late');
ok(eventTime(1000, 1000.4) === 1000 && eventTime(1000, 1900) === 1000 && eventTime(1001, 1000) === 1001, 'an event\'s time, also handled late or rounded up');
ok(eventTime(0, 1000) === null && eventTime(NaN, 1000) === null && eventTime(1.7e12, 1000) === null && eventTime(1000, 90_000) === null,
  'no time: none given, one by the calendar, one of another clock');

// The times taken: from the release to the press that stops, by their own times where they have any, each on its own.
ok(handTime(momentOf(1000, 1250, 500), momentOf(3000, 3000), 3000) === 2000 && handTime(momentOf(1000, 1000, 500), momentOf(3000, 3250), 3250) === 2000
  && handTime(momentOf(1000, 1250, 500), momentOf(3000, 3400), 3400) === 2000, 'handled late at the start, at the stop or at both: the same time');
ok(momentOf(1000, 1250, 1000) === 1250 && momentOf(900, 1250, 1000) === 1250, "a release with its press's time (iOS's on-screen keyboard), or an earlier one: as it is handled");
ok(momentOf(1000, 1250, null) === 1000, 'a press without a time does not take the release\'s away');
for (const wrong of [0, NaN, 1.7e12, 90_000]) {
  ok(momentOf(wrong, 1250, 500) === 1250 && handTime(1000, momentOf(wrong, 3250), 3250) === 2250, `${wrong}: no time, so as it is handled, at that end alone`);
}
ok(handTime(1250, momentOf(1100, 1400), 1400) === 150, 'a stop that seems to come before a start taken late: as it is handled, never below zero');
ok(momentOf(1040, 1000) === 1000 && handTime(1000, 1000, 1000) === 0, 'never later than now, so the digits begin at zero');
{
  const random = seededRandom(3);
  const exact = Array.from({ length: 500 }, () => {
    const tap = 1000 + random() * 1e6;
    const release = tap + 300 + random() * 20_000;
    const stop = release + random() * 60_000;
    const [a, b, c] = [tap, release, stop].map((at) => momentOf(at, at + random() * 700));
    return handTime(a, b, b) + handTime(b, c, c) === handTime(a, c, c) && Math.abs(handTime(a, c, c) - (stop - tap)) < 1;
  });
  ok(exact.every(Boolean), 'an inspection and its solve add up to the whole, to the millisecond');
  ok([1000, 1001, 7, 0, 98_765].every((ms) => [1, 3, 5, 7, 10].every((count) => {
    const parts = evenParts(ms, count);
    return parts.length === count && parts.reduce((a, b) => a + b, 0) === ms && Math.max(...parts) - Math.min(...parts) <= 1;
  })), 'repetitions timed as one add up to it, none more than a millisecond longer');
}

// --- The practice's screens: the case, the timer once a press is held (or the attempt runs), the result
ok(practiceScreenOf({ state: 'idle', hold: 'idle' }) === 'case', 'a case waits on the case screen');
ok(practiceScreenOf({ state: 'idle', hold: 'pressed' }) === 'timer' && practiceScreenOf({ state: 'idle', hold: 'armed' }) === 'timer',
  'a press held brings up the timer, red then green');
ok(practiceScreenOf({ state: 'running', hold: 'running' }) === 'timer', 'the timer runs on the timer screen');
ok(practiceScreenOf({ state: 'running', hold: 'idle' }) === 'timer', 'a cube attempt (no hold timer) runs on the timer screen');
ok(practiceScreenOf({ state: 'stopped', hold: 'stopped' }) === 'result' && practiceScreenOf({ state: 'stopped', hold: 'idle' }) === 'result',
  'a stopped attempt shows its result');
const screens = (inputs: HoldInput[]) => {
  let phase: HoldPhase = 'idle';
  let state: 'idle' | 'running' | 'stopped' = 'idle';
  const seen: string[] = [];
  for (const input of inputs) {
    const step = holdStep(phase, input);
    phase = step.phase;
    if (step.effect === 'start') state = 'running';
    if (step.effect === 'stop') state = 'stopped';
    if (step.effect === 'abort' || step.effect === 'next') state = 'idle';
    const screen = practiceScreenOf({ state, hold: phase });
    if (seen.at(-1) !== screen) seen.push(screen);
  }
  return seen.join(' > ');
};
ok(screens(['press', 'held', 'release', 'press', 'release', 'press']) === 'timer > result > case', 'hold, go, stop, then on to the next case');
ok(screens(['press', 'release']) === 'timer > case', 'letting go too soon goes back to the case');
ok(screens(['press', 'held', 'release', 'cancel']) === 'timer > case', 'Escape while running goes back to the case');

// --- The practice's pages
ok(randomPracticePath('pll') === '/pll/random' && randomPracticePath('f2l') === '/f2l/random', 'random practice under its list');
ok(casePracticePath('oll', 'OLL-21', 'a b') === '/oll/OLL-21/practice?alg=a%20b', 'case practice under its case, the algorithm in the query');
const page = (path: string) => JSON.stringify(practicePageOf(path));
ok(page('/oll/random') === JSON.stringify({ kind: 'random', practice: 'oll', session: false }), 'a random practice page');
ok(page('/f2l/F2L-17/practice/') === JSON.stringify({ kind: 'case', practice: 'f2l', caseId: 'F2L-17', session: false }), 'a case practice page (with the iOS trailing slash)');
ok(page('/pll/random/session/') === JSON.stringify({ kind: 'random', practice: 'pll', session: true }), "a random practice's session page");
ok(page('/f2l/F2L-17/practice/session') === JSON.stringify({ kind: 'case', practice: 'f2l', caseId: 'F2L-17', session: true }), "a case practice's session page");
ok(['/pll', '/pll/T', '/solve/cfop', '/pll/random/x', '/pll/T/practice/x', '/zbll/random', '/', '/pll/session', '/pll/T/session', '/pll/random/session/session'].every((path) => practicePageOf(path) === null),
  'other pages are not practice pages');
ok(practiceSessionPath(practicePageOf('/pll/random/')!) === '/pll/random/session', 'the session page of random practice');
ok(practiceSessionPath(practicePageOf('/pll/T/practice/session')!) === '/pll/T/practice/session', 'the session page of a case practice');
ok(practicePathOf(practicePageOf('/oll/OLL-21/practice/session')!) === '/oll/OLL-21/practice', 'back from a session page to its practice');
ok(caseTimesPath('f2l', 'F2L-17') === '/f2l/F2L-17/times', 'a case\'s times page');
ok(practicePageOf('/pll/T/times') === null && practicePageOf('/pll/T/times/') === null, 'a case\'s times page is no practice page');

// --- Each selected case once
const cases = ['T', 'Aa', 'Ua', 'Z'];
const order = shuffled(cases, seededRandom(7));
ok([...order].sort().join() === [...cases].sort().join(), 'the round deals every case once');
const orders = new Set(Array.from({ length: 20 }, (_, i) => shuffled(cases, seededRandom(i + 1)).join()));
ok(orders.size > 1, 'the order is random');
const dealt = (caseId: string) => ({ caseId });
ok(nextRoundCase(order, []) === order[0], 'the round starts with its first case');
ok(nextRoundCase(order, [dealt(order[0])]) === order[1], 'then the next');
ok(doneCases(order, [dealt(order[0]), dealt(order[0]), dealt('Ga')]).size === 1, 'a case counts once, other cases not at all');
ok(nextRoundCase(order, order.map((id) => dealt(id))) === null, 'done once every case has a solve');
ok(roundPosition(2, 4, false) === 3 && roundPosition(3, 4, true) === 3 && roundPosition(4, 4, false) === 4, 'which case of the round is on screen');

// --- What a solve saves: its time to the algorithm it was solved with (the
// record's, or a preset registered for it) and the cube's record by the time's id
const saved: string[] = [];
type Rec = { id: string; caseId: string; auf: 'U0'; algorithm: string; times: []; isStarred: boolean; createdAt: string; updatedAt: string };
const rec = (id: string, caseId: string, algorithm: string): Rec => ({ id, caseId, auf: 'U0', algorithm, times: [], isStarred: true, createdAt: '', updatedAt: '' });
const timesOf = (scope: TimeScope, records: Rec[]) => practiceTimes({
  scope, records, caseOf: (r) => r.caseId,
  register: (caseId, used) => { saved.push(`register ${caseId} ${used.algorithm}`); return rec('new', caseId, used.algorithm); },
  addTime: (algorithmId, seconds, s) => { saved.push(`time ${seconds} to ${algorithmId} (${s})`); return 't1'; },
  removeTime: (algorithmId, timeId) => { saved.push(`no ${timeId} in ${algorithmId}`); },
});
const caseTimes = timesOf('case', [rec('a1', 'T', "R U R'")]);
const smartSaves = { saveSmart: (solve: string, at: SavedTime | null) => { saved.push(`smart ${solve}${at ? ` as ${at.timeId}` : ''}`); return at?.timeId ?? 's1'; } };
const used = { id: 'a1', auf: 'U0' as const, algorithm: "R U R'" };
saveCubeSolve({ times: caseTimes, caseId: 'T', used, seconds: 1.2, solve: 'turns', ...smartSaves });
ok(saved.join() === 'time 1.2 to a1 (case),smart turns as t1', 'case practice saves the time and the cube record by the time\'s id');
saved.length = 0;
saveCubeSolve({ times: caseTimes, caseId: 'T', used, seconds: 2, solve: null, ...smartSaves });
ok(saved.join() === 'time 2 to a1 (case)', 'a solve stopped by hand saves its time only');
saved.length = 0;
const randomTimes = timesOf('random', [rec('a1', 'T', "R U R'"), rec('b1', 'Y', 'F R')]);
randomTimes.add('Y', { id: 'b1', auf: 'U0', algorithm: 'F R' }, 3);
ok(saved.join() === 'time 3 to b1 (random)', 'random practice saves to the case\'s starred algorithm');
saved.length = 0;
randomTimes.add('Y', { auf: 'U0', algorithm: '(F  R)' }, 3);
ok(saved.join() === 'time 3 to b1 (random)', 'a preset already listed takes the time');
saved.length = 0;
randomTimes.add('Z', { auf: 'U0', algorithm: 'L U' }, 3);
ok(saved.join() === 'register Z L U,time 3 to new (random)', 'a case without algorithms gets its preset registered');
saved.length = 0;
ok(randomTimes.add('T', used, 0) === null && saved.length === 0, 'no time is saved for nothing');
randomTimes.remove(randomTimes.add('Y', { id: 'b1', auf: 'U0', algorithm: 'F R' }, 3)!);
ok(saved.join() === 'time 3 to b1 (random),no t1 in b1', 'an attempt deleted takes its time from the algorithm it went to');
saved.length = 0;

// --- The AUF choice
ok(aufStartOf({ randomAuf: true }) === 'random', 'saved random AUF reads as random');
ok(aufStartOf({ randomAuf: false }) === 'in-algorithm', 'the old "as set" reads as the AUF in the algorithm');
ok(aufStartOf({ randomAuf: false, alignAuf: true }) === 'pre-applied', 'aligned AUF reads as pre-applied');
ok(aufStartOf({ randomAuf: true, alignAuf: true }) === 'pre-applied', 'aligning wins over a stale random flag');
for (const choice of ['pre-applied', 'in-algorithm', 'random'] as AufStart[]) {
  ok(aufStartOf(aufStartPatch(choice)) === choice, `${choice} survives saving`);
}
ok(aufStartPatch('pre-applied').randomAuf === false, 'versions before alignAuf read pre-applied as "as set", not random');
ok(!aufStartPatch('in-algorithm').randomAuf && !aufStartPatch('in-algorithm').alignAuf, 'in-algorithm is stored as the old "as set"');
const noRandom = () => { throw new Error('random drawn'); };
ok(caseOffset('in-algorithm', "U'", noRandom) === 'U0', 'in-algorithm adds no turn and draws nothing');
ok(caseOffset('pre-applied', "U'", noRandom) === "U'", 'pre-applied turns by the AUF and draws nothing');
ok(caseOffset('random', "U'", () => 0.6) === AUFS[2], 'random draws a turn and ignores the algorithm');

// --- Last-layer practice cases, for every AUF: pre-applied leaves the body
// alone to solve and looks like the list's pre-applied card, in-algorithm
// needs the AUF too and looks like the list's in-algorithm card, and every
// random turn is solved by the solution shown. None depends on the list's
// AUF display, which the practice setup does not take.
const kpuzzle = await cube3x3x3.kpuzzle();
const solved = kpuzzle.defaultPattern();
const same = (a: typeof solved, orbit: string, from = 0) =>
  JSON.stringify(a.patternData[orbit].pieces.slice(from)) === JSON.stringify(solved.patternData[orbit].pieces.slice(from)) &&
  a.patternData[orbit].orientation.slice(from).every((o: number) => o === 0);
const solvedBy = (scramble: string, solution: string) => {
  const after = solved.applyAlg(scramble).applyAlg(rotationNeutral(solution));
  return same(after, 'CORNERS') && same(after, 'EDGES');
};
const sameState = (a: string, b: string) =>
  JSON.stringify(solved.applyAlg(a).patternData) === JSON.stringify(solved.applyAlg(b).patternData);
let lastLayer = 0;
for (const [id, presets] of Object.entries({ ...PRESET_ALGORITHMS, ...OLL_PRESET_ALGORITHMS })) {
  for (const preset of presets) {
    const { rest: algorithm } = splitAuf(preset);
    for (const auf of AUFS) {
      const record = { algorithm, auf };
      const label = `${id} ${preset} ${auf}`;
      const applied = buildPracticeSetup(record, caseOffset('pre-applied', auf, noRandom));
      ok(applied.effectiveAuf === 'U0' && applied.solution === algorithm, `${label}: pre-applied leaves no AUF before the algorithm`);
      ok(solvedBy(applied.scramble, algorithm), `${label}: pre-applied is solved by the algorithm alone`);
      ok(sameState(applied.scramble, buildLastLayerSetup(record, 'cube').scramble), `${label}: pre-applied matches the list's pre-applied card`);
      const included = buildPracticeSetup(record, caseOffset('in-algorithm', auf, noRandom));
      ok(included.effectiveAuf === auf && included.solution === prefixAuf(auf, algorithm), `${label}: in-algorithm starts with the AUF`);
      ok(solvedBy(included.scramble, included.solution), `${label}: in-algorithm is solved by the AUF and the algorithm`);
      ok(sameState(included.scramble, buildLastLayerSetup(record, 'prefix').scramble), `${label}: in-algorithm matches the list's in-algorithm card`);
      AUFS.forEach((turn, index) => {
        const random = buildPracticeSetup(record, caseOffset('random', auf, () => index / AUFS.length));
        ok(solvedBy(random.scramble, random.solution) && solvedBy(random.scramble, prefixAuf(random.effectiveAuf, algorithm)),
          `${label} ${turn}: a random turn is solved by the solution shown`);
      });
      lastLayer++;
    }
  }
}

// --- Aligned F2L cases: the same setup turned by the algorithm's AUF, so the
// body alone does what the AUF and the body did. The primary algorithms
// (seeded for every user) are also checked to solve F2L outright.
let f2l = 0;
for (const [id, presets] of Object.entries(F2L_PRESET_ALGORITHMS) as [F2LId, readonly string[]][]) {
  presets.forEach((preset, index) => {
    const { auf, rest: body } = splitF2LAuf(preset);
    for (const seed of [1, 2, 3]) {
      const label = `${id} ${preset} seed ${seed}`;
      const included = buildF2LSetup(id, { auf, body }, 'in-algorithm', seededRandom(seed));
      const aligned = buildF2LSetup(id, { auf, body }, 'pre-applied', seededRandom(seed));
      ok(aligned.uOffset === auf && aligned.scramble === appendUTurn(included.scramble, auf), `${label}: the setup turned by the AUF`);
      const viaBody = solved.applyAlg(aligned.scramble).applyAlg(rotationNeutral(body));
      const viaAuf = solved.applyAlg(included.scramble).applyAlg(rotationNeutral(`${auf === 'U0' ? '' : auf} ${body}`));
      ok(same(viaBody, 'CORNERS', 4) === same(viaAuf, 'CORNERS', 4) && same(viaBody, 'EDGES', 4) === same(viaAuf, 'EDGES', 4),
        `${label}: the body alone ends like the AUF and the body`);
      if (index === 0) ok(same(viaBody, 'CORNERS', 4) && same(viaBody, 'EDGES', 4), `${label}: the primary algorithm solves F2L`);
      f2l++;
    }
  });
}

console.log(`Verified ${checks} checks: session figures, move counts, the hold timer, the practice's screens and pages, each case once, the AUF choice, ${lastLayer} last-layer practice cases and ${f2l} aligned F2L setups.`);
