// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-solve-analysis.mts
//
// The Stats page's figures (solve-analysis.ts) and what is read of each
// solve for them (record-facts.ts): averages of 5 to 100 with +2 and DNF,
// the summary, days in the device's time zone, the activity's shades and
// streaks, the figures by period, the five best, and the stages of cube
// solves made by the developer cube's solver.
import assert from 'node:assert/strict';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { applyTurn } from '@/lib/smart-cube/cube-state';
import { colourFace, colourFrame, turnedDown, type ColourHolding } from '@/lib/smart-cube/holding';
import { cubeSolveTurn, startCubeSolve, type CubeSolveSession } from '@/lib/smart-cube/solve-session';
import { modeCubeSolve, modeHandSolve, modeMoveCount, modeRecordStages } from '@/lib/solve/mode-record';
import { recordFacts, type RecordFacts } from '@/lib/solve/record-facts';
import { generateScramble, scrambleState } from '@/lib/solve/scramble';
import {
  activityByDay, activityLevels, activityWeeks, dayKey, metricOf, periodSeries, periodStart, progressOf, recordRows,
  stageStatsOf, streaks, summaryOf, topSolves, type Solve,
} from '@/lib/solve/solve-analysis';
import { modeGoal } from '@/lib/solve/solve-goal';
import type { Penalty, SolveRecord } from '@/lib/solve/solve-record';
import { averageOf, averageTrim, bestAverageOf, countedMs, DNF } from '@/lib/solve/solve-stats';
import { solveCfop } from '@/lib/solver/cfop-solver';

let checks = 0;
const ok = (condition: boolean, message: string) => { assert.ok(condition, message); checks++; };
const eq = <T,>(actual: T, expected: T, message: string) => { assert.deepEqual(actual, expected, message); checks++; };
const near = (actual: number | null, expected: number, message: string) => { assert.ok(actual !== null && Math.abs(actual - expected) < 1e-9, `${message}: ${actual} ≠ ${expected}`); checks++; };

let seed = 20261206;
const random = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// --- Averages as the WCA counts them

eq([5, 12, 50, 100].map(averageTrim), [1, 1, 3, 5], '5 % at each end, rounded up');
near(averageOf([1, 2, 3, 4, 5], 5), 3, 'ao5 drops the best and the worst');
near(averageOf([5, 1, DNF, 3, 4], 5), 4, 'one DNF is dropped as the worst');
eq(averageOf([5, DNF, DNF, 3, 4], 5), DNF, 'two DNFs in an ao5 make it a DNF');
eq(averageOf([1, 2, 3, 4], 5), null, 'too few solves: no ao5');
eq(averageOf([1, 2, 3, 4, 5, 6], 5, 2), null, 'too few from where it starts');
const fifty = Array.from({ length: 50 }, (_, i) => (i + 1) * 1000);
near(averageOf(fifty, 50), (fifty.slice(3, 47).reduce((s, v) => s + v, 0)) / 44, 'ao50 drops three at each end');
const hundred = Array.from({ length: 100 }, (_, i) => (i + 1) * 100);
near(averageOf(hundred, 100), 5050, 'ao100 drops five at each end');
const fiveDnf = [...hundred.slice(0, 95), DNF, DNF, DNF, DNF, DNF];
ok(averageOf(fiveDnf, 100) !== DNF, 'five DNFs in an ao100 are dropped');
eq(averageOf([...hundred.slice(0, 94), DNF, DNF, DNF, DNF, DNF, DNF], 100), DNF, 'six DNFs make an ao100 a DNF');
near(bestAverageOf([9, 1, 2, 3, 4, 5, 9], 5), 3, 'the best ao5 anywhere in the list');
eq(countedMs({ ms: 10_000, penalty: 'plus2' }), 12_000, 'a +2 adds two seconds');

// --- Records rows and the summary

const hand = (ms: number, at: string, penalty?: Penalty): SolveRecord => modeHandSolve('cfop', 'R U', ms, penalty ? { penalty } : {}, new Date(at));
const recent = Array.from({ length: 13 }, (_, i) => hand(10_000 + i * 1000, `2026-12-0${(i % 6) + 1}T10:00:00Z`));
recent[0] = hand(9_000, '2026-12-06T10:00:00Z', 'dnf');
recent[1] = hand(8_000, '2026-12-06T09:00:00Z', 'plus2');
const rows = recordRows(recent);
eq(rows.map((r) => r.n), [1, 5, 12, 50, 100], 'single, ao5, ao12, ao50, ao100');
eq(rows[0].best, 10_000, 'the best single is no DNF and counts the +2');
eq(rows[0].last, DNF, 'the latest single may be a DNF');
eq(rows[3].best, null, 'no ao50 with 13 solves');
near(rows[1].last, 13_000, 'the latest ao5: the DNF dropped, the +2 counted');

const summary = summaryOf(recent.map((record) => ({ record })));
eq(summary.count, 13, 'every solve counted');
eq(summary.totalMs, recent.reduce((s, r) => s + r.ms, 0), 'the total: each as it took, a DNF too, a +2 without its two seconds');
near(summary.mean.time, recent.filter((r) => r.penalty !== 'dnf').reduce((s, r) => s + countedMs(r), 0) / 12, 'the mean leaves DNFs out and counts +2s');
eq(summary.best.moves, null, 'no moves by hand');
eq(summary.totalMoves, null, 'no total moves by hand');
const timed = (record: SolveRecord, moves: number): Solve => ({ record, facts: { id: record.id, moves } });
const movesSummary = summaryOf([timed(recent[0], 40), timed(recent[2], 50), timed(recent[3], 61), { record: recent[4] }]);
eq(movesSummary.totalMoves, 111, 'total moves: the DNF and the hand-timed solve left out, as Mean Moves');
near(movesSummary.mean.moves, 111 / 2, 'the same solves as Mean Moves');
eq(summary.mean.tps, null, 'no TPS by hand');

// --- Days in the device's time zone

process.env.TZ = 'Asia/Tokyo';
eq(dayKey(new Date('2026-12-05T15:30:00Z')), '2026-12-06', 'in Tokyo, 15:30 UTC is the next day');
process.env.TZ = 'America/Los_Angeles';
eq(dayKey(new Date('2026-12-05T15:30:00Z')), '2026-12-05', 'in Los Angeles, the same day');
process.env.TZ = 'Asia/Tokyo';
eq(dayKey(periodStart(new Date('2026-12-03T03:00:00Z'), 'week')), '2026-11-29', 'a week starts on Sunday');
eq(dayKey(periodStart(new Date('2026-12-31T16:00:00Z'), 'month')), '2027-01-01', 'a month on the device\'s clock');

const days = activityByDay(['2026-12-05T15:30:00Z', '2026-12-05T14:30:00Z'], ['2026-12-05T15:00:00Z', 'not a date']);
eq(days.get('2026-12-06'), { solves: 1, practice: 1 }, 'a solve and a practice after midnight in Tokyo');
eq(days.get('2026-12-05'), { solves: 1, practice: 0 }, 'one before it');

const level = activityLevels([1, 2, 3, 4, 5, 6, 7, 8, 0]);
eq([0, 1, 2, 3, 4, 5, 6, 7, 8].map(level), [0, 1, 1, 2, 2, 3, 3, 4, 4], 'shades by quartile of the active days');
eq(activityLevels([])(0), 0, 'no practice, no shade');

const today = new Date(2026, 11, 6, 12);
const weeks = activityWeeks(today);
eq(weeks.length, 53, 'a year of weeks');
eq(weeks[52][0]!.getDay(), 0, 'each week from Sunday');
eq(dayKey(weeks[52].filter(Boolean).at(-1)!), '2026-12-06', 'up to today');
ok(weeks[52].slice(1).every((d) => d === null), 'nothing after today (a Sunday)');

eq(streaks(new Set(['2026-12-04', '2026-12-05', '2026-12-06', '2026-11-01', '2026-11-02']), today), { current: 3, longest: 3 }, 'the run up to today');
eq(streaks(new Set(['2026-12-04', '2026-12-05']), today), { current: 2, longest: 2 }, 'today not practised yet: the run to yesterday');
eq(streaks(new Set(['2026-12-01', '2026-11-28', '2026-11-29', '2026-11-30']), today), { current: 0, longest: 4 }, 'a run across months, ended');
eq(streaks(new Set(), today), { current: 0, longest: 0 }, 'none');

// --- By period, and the five best

const series = periodSeries([
  { at: new Date(2026, 11, 6, 9), value: 10 }, { at: new Date(2026, 11, 6, 22), value: 14 }, { at: new Date(2026, 11, 4), value: 20 },
], 'day', 'low');
eq(series.map((p) => [dayKey(p.start), p.count, p.mean, p.best]), [['2026-12-04', 1, 20, 20], ['2026-12-06', 2, 12, 10]], 'each day\'s mean, best and count, oldest first');
const solves: Solve[] = recent.map((record) => ({ record }));
eq(progressOf(solves, 'time', 'month').reduce((s, p) => s + p.count, 0), 12, 'DNFs have no time to plot');
eq(topSolves(solves, 'time').map((s) => countedMs(s.record)), [10_000, 12_000, 13_000, 14_000, 15_000], 'the five fastest, a +2 counted');
eq(topSolves(solves, 'moves').length, 0, 'no moves, no five best by moves');

// --- Cube solves: what is read of them, and their stages

const WCA: ColourHolding = { top: 'white', front: 'green' };
const FRAME = colourFrame(WCA)!;
function cubeSolve(at: Date, penalty?: Penalty): SolveRecord {
  for (;;) {
    const scramble = generateScramble(random);
    const start = scrambleState(scramble, FRAME);
    const solution = solveCfop(start, { cross: colourFace('white'), frame: turnedDown(FRAME, 'white').frame, oll: Object.values(OLL_PRESET_ALGORITHMS), pll: Object.values(PRESET_ALGORITHMS) });
    if (!solution) continue;
    let session: CubeSolveSession = startCubeSolve(scramble, FRAME, start, modeGoal('cfop'));
    let t = 100_000;
    solution.stages.forEach((stage, s) => stage.turns.forEach(([face, amount], i) => {
      t += i === 0 && s > 0 ? 700 : 180;
      if (session.phase !== 'done') session = cubeSolveTurn(session, { face, amount, cubeTime: t, state: applyTurn(session.state, face, amount) }).session;
    }));
    if (session.phase !== 'done') continue;
    return modeCubeSolve('cfop', { scramble, scrambleHolding: WCA, start, turns: session.turns, inspectionMs: 8000, now: at, ...(penalty ? { penalty } : {}) });
  }
}
const cube = [cubeSolve(new Date(2026, 11, 6, 10)), cubeSolve(new Date(2026, 11, 5, 10)), cubeSolve(new Date(2026, 11, 4, 10), 'dnf'), cubeSolve(new Date(2026, 11, 3, 10))];
const read = (record: SolveRecord): RecordFacts => ({ ...recordFacts(record, 'figures'), ...recordFacts(record, 'cases'), ...recordFacts(record, 'optimal') });
const facts = cube.map(read);
for (const [i, f] of facts.entries()) {
  eq(f.moves, modeMoveCount(cube[i]), 'its moves as the screens count them');
  eq(f.stages!.map((s) => s.stage), modeRecordStages(cube[i])!.map((s) => s.stage), 'its stages as the table reads them');
  eq(f.cross, 'white', 'its cross');
  ok(!!f.cases?.oll && !!f.cases?.pll, 'its OLL and PLL cases');
  const crossMoves = f.stages!.find((s) => s.stage === 'cross')!.moves;
  ok(f.crossFewest !== undefined && f.crossFewest <= crossMoves, 'the fewest cross moves are no more than its own');
  for (const [stage, fewest] of Object.entries(f.pairFewest ?? {})) {
    ok(fewest <= f.stages!.find((s) => s.stage === stage)!.moves, `${stage}: the fewest no more than its own`);
  }
}
eq(recordFacts(recent[3], 'figures'), { id: recent[3].id }, 'nothing to read of a solve by hand');

const mixed: Solve[] = [...cube.map((record, i) => ({ record, facts: facts[i] })), ...recent.slice(2, 4).map((record) => ({ record }))];
const stats = stageStatsOf(mixed)!;
eq(stats.solves, 3, 'the stages of cube solves, DNFs left out');
eq(stats.stages.map((s) => s.stage), ['cross', 'f2l1', 'f2l2', 'f2l3', 'f2l4', 'oll', 'pll'], 'every stage, in order');
const counted = [0, 1, 3].map((i) => facts[i]);
near(stats.totalMs, counted.reduce((s, f) => s + f.stages!.reduce((t, st) => t + st.ms, 0), 0) / 3, 'the stages add up to the mean solve');
near(stats.stages[0].ms, counted.reduce((s, f) => s + f.stages![0].ms, 0) / 3, 'the cross\'s mean time');
eq(stats.stages[0].recognitionMs, 0, 'the cross has no recognition');
eq(stats.inspectionMs, 8000, 'the mean inspection');
eq(stats.cross!.colours, [{ colour: 'white', count: 3, share: 1 }], 'the cross colours');
ok(stats.cross!.overFewest! >= 0 && stats.f2l!.overFewest! >= 0, 'moves over the fewest are never fewer');
eq(stats.oll!.met, 3, 'OLL met in each');
eq(stats.oll!.cases.reduce((s, c) => s + c.count, 0) + stats.oll!.skips, 3, 'each OLL a case or a skip');
ok(stats.oll!.cases.every((c, i, all) => i === 0 || all[i - 1].ms >= c.ms), 'the slowest case first');
eq(stats.f2l!.lbl + stats.f2l!.m2l, 0, 'pairs, not layers');
eq(stageStatsOf(recent.map((record) => ({ record }))), null, 'no stages by hand');
eq(metricOf(mixed[2], 'moves'), null, 'a DNF has no moves to count');
ok(metricOf(mixed[0], 'tps')! > 0, 'a cube solve\'s TPS');

console.log(`verify-solve-analysis: ${checks} checks passed`);
