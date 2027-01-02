// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-solve-analysis.mts
//
// The Stats page's figures (solve-analysis.ts) and what is read of each
// solve for them (record-facts.ts): averages of 5 to 10,000 with +2 and DNF,
// the summary, days in the device's time zone, the activity's shades,
// the figures by period, the five best, and the stages of cube
// solves made by the developer cube's solver; and the chart of the crosses
// (cross-chart.ts): of the same crosses as the card's means, 5 to 10,000 of
// them each in a dot that lies on no other and leaves no column.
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
  activityByDay, activityLevels, activityWeeks, AVERAGES, dayKey, firstPeriod, inRange, metricOf, periodSeries, periodStart, progressOf, recordRows,
  stagedSolves, stageStatsOf, summaryOf, topSolves, type Solve,
} from '@/lib/solve/solve-analysis';
import { along, alongMoves, CROSS_CHART_FROM, movesScale, placeDots, timeScale } from '@/lib/solve/cross-chart';
import { periodsAfter, roundedParts, stackTop, stageTrend } from '@/lib/solve/stage-trend';
import { modeGoal } from '@/lib/solve/solve-goal';
import type { Penalty, SolveRecord } from '@/lib/solve/solve-record';
import { averageOf, averageTrim, bestAverageOf, bestAveragesOf, countedMs, DNF, formatSplit } from '@/lib/solve/solve-stats';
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
eq(rows.map((r) => r.n), [1, 5, 12], '13 solves: single, ao5, ao12 and no more');
eq(rows[0].best, 10_000, 'the best single is no DNF and counts the +2');
eq(rows[0].last, DNF, 'the latest single may be a DNF');
near(rows[1].last, 13_000, 'the latest ao5: the DNF dropped, the +2 counted');

// Each average's row comes with its last solve, not before.
eq([...AVERAGES], [5, 12, 25, 50, 100, 200, 500, 1000, 2000, 5000, 10000], 'the averages there are');
eq(AVERAGES.map(averageTrim), [1, 1, 2, 3, 5, 10, 25, 50, 100, 250, 500], 'what each drops at each end');
const many = Array.from({ length: 10_001 }, (_, i) => hand(10_000 + ((i * 7919) % 10_007), '2026-12-01T10:00:00Z'));
const sizesOf = (records: readonly SolveRecord[]) => recordRows(records).map((r) => r.n);
eq(sizesOf([]), [], 'no solves: no rows');
eq(sizesOf(many.slice(0, 1)), [1], 'one solve: the single alone');
for (const n of AVERAGES) {
  const upTo = (count: number) => [1, ...AVERAGES.filter((size) => size <= count)];
  for (const count of [n - 1, n, n + 1]) eq(sizesOf(many.slice(0, count)), upTo(count), `the rows of ${count} solves`);
  const row = recordRows(many.slice(0, n)).at(-1)!;
  eq(row.best, row.last, `one ao${n}: the best is the latest`);
  // DNFs: as many as are dropped, then one more, in the only average there is; its row stays.
  const trim = averageTrim(n);
  const dnfs = (count: number) => many.slice(0, n).map((r, i): SolveRecord => (i % 2 === 0 && i < 2 * count ? { ...r, penalty: 'dnf' } : r));
  const dropped = recordRows(dnfs(trim)).at(-1)!;
  const finished = dnfs(trim).filter((r) => r.penalty !== 'dnf').map((r) => r.ms).sort((a, b) => a - b).slice(trim);
  near(dropped.last, finished.reduce((s, v) => s + v, 0) / (n - 2 * trim), `ao${n} drops ${trim} DNFs, and the ${trim} fastest`);
  eq(dropped.best, dropped.last, `ao${n} with ${trim} DNFs: its best`);
  eq(recordRows(dnfs(trim + 1)).at(-1), { n, best: DNF, last: DNF }, `ao${n} with ${trim + 1} DNFs is a DNF, its row there`);
  // A best among DNF averages: the latest is a DNF, the one before it is not.
  const after = [{ ...many[0], penalty: 'dnf' as const }, ...dnfs(trim)];
  if (n < 10_000) eq(recordRows(after).at(-1)!.best, dropped.last, `ao${n}: the best is the one that is no DNF`);
}
eq(recordRows(many.slice(0, 3).map((r) => ({ ...r, penalty: 'dnf' as const }))), [{ n: 1, best: null, last: DNF }], 'nothing but DNFs: a single without a best');

// The quick calculation against the plain one, on random times with +2 and DNF: the same numbers, not nearly.
for (let round = 0; round < 60; round++) {
  const count = 1 + Math.floor(random() * 420);
  const dnf = [0, 0.03, 0.08, 0.5, 1][round % 5];
  const range = [3, 400, 20_000][round % 3]; // many equal times, some, few
  // Whole milliseconds as they are kept; every fourth round scaled, as developer mode shows them.
  const scale = round % 4 === 3 ? 0.87 : 1;
  const times = Array.from({ length: count }, () => countedMs({
    ms: (9_000 + Math.floor(random() * range)) * scale,
    ...(random() < dnf ? { penalty: 'dnf' as const } : random() < 0.1 ? { penalty: 'plus2' as const } : {}),
  }));
  const sizes = [2, ...AVERAGES.filter((n) => n <= 500), 3, 7, 60];
  const quick = bestAveragesOf(times, sizes);
  sizes.forEach((n, i) => {
    const plain = n < 3 ? null : bestAverageOf(times, n);
    if (scale === 1 || plain === null || plain === DNF) eq(quick[i], plain, `round ${round}: the best ao${n} of ${count}`);
    else near(quick[i], plain, `round ${round}: the best ao${n} of ${count}, scaled`);
  });
}
{
  // The large ones, over a few windows of each.
  const times = Array.from({ length: 10_012 }, () => (random() < 0.045 ? DNF : 15_000 + Math.floor(random() * 15_000)));
  for (const n of [1000, 2000, 5000, 10_000]) {
    const part = times.slice(0, n + 12);
    eq(bestAveragesOf(part, [n])[0], bestAverageOf(part, n), `the best ao${n} of ${part.length}`);
  }
}

const summary = summaryOf(recent.map((record) => ({ record })));
eq(summary.count, 13, 'every solve counted');
near(summary.mean.time, recent.filter((r) => r.penalty !== 'dnf').reduce((s, r) => s + countedMs(r), 0) / 12, 'the mean leaves DNFs out and counts +2s');
eq(summary.best.moves, null, 'no moves by hand');
const timed = (record: SolveRecord, moves: number): Solve => ({ record, facts: { id: record.id, moves } });
const movesSummary = summaryOf([timed(recent[0], 40), timed(recent[2], 50), timed(recent[3], 61), { record: recent[4] }]);
near(movesSummary.mean.moves, 111 / 2, 'the mean of moves leaves the DNF and the hand-timed solve out');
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

// --- By period, and the five best

const series = periodSeries([
  { at: new Date(2026, 11, 6, 9), value: 10 }, { at: new Date(2026, 11, 6, 22), value: 14 }, { at: new Date(2026, 11, 4), value: 20 },
], 'day', 'low');
eq(series.map((p) => [dayKey(p.start), p.count, p.mean, p.best]), [['2026-12-04', 1, 20, 20], ['2026-12-06', 2, 12, 10]], 'each day\'s mean, best and count, oldest first');
const solves: Solve[] = recent.map((record) => ({ record }));
eq(progressOf(solves, 'time', 'month').reduce((s, p) => s + p.count, 0), 12, 'DNFs have no time to plot');

// The period Progress opens with: by the days between the oldest solve with a time and today, on the device's clock.
{
  const now = new Date(2026, 11, 6, 12);
  const ago = (days: number, hour = 12, penalty?: Penalty): Solve => ({ record: hand(10_000, new Date(2026, 11, 6 - days, hour).toISOString(), penalty) });
  const daily = (days: number) => Array.from({ length: days + 1 }, (_, i) => ago(i));
  eq(firstPeriod([], now), 'day', 'no solves: days');
  eq(firstPeriod([ago(0)], now), 'day', 'one day of solves: days');
  eq(firstPeriod(daily(35), now), 'day', '5 weeks: days');
  eq(firstPeriod(daily(55), now), 'day', 'the day before 8 weeks: days');
  eq(firstPeriod(daily(56), now), 'week', '8 weeks: weeks');
  eq(firstPeriod(daily(212), now), 'week', '7 months: weeks');
  eq(firstPeriod([ago(0), ago(55, 0)], new Date(2026, 11, 6, 23, 59)), 'day', 'whole days, not hours: the start of the 55th day back');
  eq(firstPeriod([ago(0, 0), ago(56, 23)], new Date(2026, 11, 6, 0, 1)), 'week', 'and the end of the 56th');
  eq(firstPeriod([ago(0), ago(100, 12, 'dnf')], now), 'day', 'an old DNF has no time to plot');
  eq(firstPeriod([ago(29), ago(40)], now), 'day', 'the latest 29 days back: the first of the days shown');
  eq(firstPeriod([ago(30), ago(40)], now), 'week', 'none within the 30 days: weeks, as days would be empty');
  // The same instants on another clock: 15:30 UTC is the next day in Tokyo.
  const edge: Solve[] = [ago(0), { record: hand(10_000, '2026-10-11T15:30:00Z') }];
  eq(firstPeriod(edge, new Date('2026-12-06T03:00:00Z')), 'day', 'in Tokyo, October 12: 55 days');
  process.env.TZ = 'America/Los_Angeles';
  eq(firstPeriod(edge, new Date('2026-12-06T20:00:00Z')), 'week', 'in Los Angeles, October 11: 56 days, the clocks set back between');
  process.env.TZ = 'Asia/Tokyo';
}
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

// The cross's card shows the table's Cross row, in every range: an XCross and a skipped cross in neither's means.
{
  const cross = facts[0].stages![0];
  const made = Array.from({ length: 150 }, (_, i): Solve => {
    const recognitionMs = i % 4 ? 0 : 120 + i;
    const executionMs = 900 + ((i * 7919) % 997);
    const kind = i % 10 === 3 ? { kind: 'xcross' as const } : {};
    const skip = i % 25 === 7;
    const own = skip ? { ...cross, ms: 0, recognitionMs: 0, executionMs: 0, moves: 0, tps: null, skipped: true, skip } : { ...cross, ms: recognitionMs + executionMs, recognitionMs, executionMs, moves: 5 + (i % 6), tps: 4, ...kind };
    return { record: { ...cube[0], id: `cross-${i}` }, facts: { ...facts[0], id: `cross-${i}`, stages: [own, ...facts[0].stages!.slice(1)] } };
  });
  const seen = (['all', '100', '12'] as const).map((asked) => {
    const { range, solves: latest } = inRange(stagedSolves(made), asked);
    eq(range, asked, `${asked}: its own range`);
    const { stages, cross: card } = stageStatsOf(latest)!;
    const row = stages.find((s) => s.stage === 'cross')!;
    eq(card!.means, row, `${asked}: the card's means are the table's Cross row`);
    const alone = latest.map((s) => s.facts!.stages![0]).filter((s) => !s.skip && !s.kind);
    eq(card!.made, alone, `${asked}: the chart's crosses are those the means are of, no XCross and no skip`);
    near(row.ms, alone.reduce((s, c) => s + c.ms, 0) / alone.length, `${asked}: of the crosses alone`);
    near(row.moves, alone.reduce((s, c) => s + c.moves, 0) / alone.length, `${asked}: their moves too`);
    near(row.recognitionMs! + row.executionMs!, row.ms!, `${asked}: Recog and Exec make Time`);
    const [time, recognition, execution] = Object.values(formatSplit({ ms: row.ms!, recognitionMs: row.recognitionMs! }, '')).map((s) => Math.round(Number(s) * 1000));
    eq(recognition + execution, time, `${asked}: as written too`);
    return row.ms;
  });
  eq(new Set(seen).size, 3, 'each range has means of its own');
  eq(stageStatsOf([]), null, 'no solves: no card');
}

// The chart of the crosses: its lines at the card's means, its dots the crosses the means are of.
{
  const cross = facts[0].stages![0];
  type Cross = { moves: number; ms: number };
  const carded = (crosses: readonly Cross[], change: (i: number) => Partial<typeof cross> = () => ({})) => stageStatsOf(crosses.map((own, i): Solve => ({
    record: { ...cube[0], id: `chart-${i}` },
    facts: { ...facts[0], id: `chart-${i}`, stages: [{ ...cross, ...own, recognitionMs: 0, executionMs: own.ms, ...change(i) }, ...facts[0].stages!.slice(1)] },
  })))!.cross!;
  /** Mostly 5 to 8 moves, up to 14, about 0.7 s each with a long slow end. */
  const some = (count: number): Cross[] => Array.from({ length: count }, () => {
    const moves = 5 + Math.floor(random() * 4) + (random() < 0.1 ? Math.floor(random() * 6) : 0);
    return { moves, ms: Math.round(moves * 450 + random() * random() * 5000 + (random() < 0.05 ? random() * 20_000 : 0)) };
  });
  const HEIGHT = 154;
  // The plot in a card of a 320 px phone, of one of 382 px, and beside the figures on a wide screen.
  const WIDTHS = [205, 265, 670];

  const checkChart = ({ made, means }: ReturnType<typeof carded>, what: string) => {
    const [moves, times] = [made.map((s) => s.moves), made.map((s) => s.ms)];
    const [across, up] = [movesScale(moves), timeScale(times)];
    near(moves.reduce((s, v) => s + v, 0) / made.length, means.moves!, `${what}: the dots' mean moves are the card's`);
    near(times.reduce((s, v) => s + v, 0) / made.length / 1000, means.ms! / 1000, `${what}: their mean time too`);
    ok(up.steps <= 14 && across.steps <= 40, `${what}: ${up.steps} steps of time, ${across.steps} columns`);
    ok(across.from === Math.min(...moves) && up.from <= Math.min(...times), `${what}: the scales begin at the least`);
    for (const [scale, values] of [[across, moves], [up, times]] as const) {
      const end = scale.from + scale.steps * scale.step;
      eq(scale.open, Math.max(...values) >= end, `${what}: the last step takes the rest where there is a rest`);
      ok(values.filter((v) => v >= end).length <= values.length / 4, `${what}: and that is the few`);
    }
    // The lines: at the mean on its scale, within the plot.
    const [x, y] = [alongMoves(across, means.moves!), along(up, means.ms!)];
    ok(x >= 0.5 && x <= across.steps - 0.5 && y >= 0 && y <= up.steps, `${what}: the lines within the plot`);
    if (x < across.steps - 0.5) near(across.from + x - 0.5, means.moves!, `${what}: the line across at the mean moves`);
    if (!(up.open && y === up.steps - 0.5)) near((up.from + y * up.step) / 1000, means.ms! / 1000, `${what}: the line up at the mean time`);

    return WIDTHS.map((width) => {
      const column = Math.min(width / across.steps, 72);
      const row = HEIGHT / up.steps;
      const { dots, size, each } = placeDots({ moves, times, across, up, column, row });
      const where = `${what}, ${width} px`;
      const cells = dots.map((dot) => ({ ...dot, column: Math.floor(dot.x / column + 1e-9), line: Math.floor(dot.y / size + 1e-9) }));
      // None lies on another, leaves its column or the plot.
      const beside = new Map<string, number[]>();
      for (const { column: at, line, x } of cells) beside.set(`${at} ${line}`, [...beside.get(`${at} ${line}`) ?? [], x]);
      ok([...beside.values()].every((xs) => xs.every((x, i) => i === 0 || x - xs[i - 1] >= size - 1e-6)), `${where}: no dot on another`);
      if (column >= size) ok(cells.every((dot) => Math.abs(dot.x - (dot.column + 0.5) * column) + size / 2 <= column / 2 + 1e-6), `${where}: no dot out of its column`);
      ok(dots.every((dot) => dot.x > 0 && dot.x < across.steps * column && dot.y > 0 && dot.y < HEIGHT), `${where}: nor out of the plot`);
      // Each cross is in a dot: one each, or up to `each` in one.
      for (let i = 0; i < across.steps; i++) {
        const own = made.filter((s) => Math.min(across.steps - 1, s.moves - across.from) === i).length;
        const drawn = cells.filter((dot) => dot.column === i).length;
        ok(each === 1 ? drawn === own : drawn <= own && drawn * each >= own, `${where}: ${own} crosses in ${drawn} dots of ${each}`);
      }
      ok(each > 1 || dots.every((dot) => !dot.faint), `${where}: a dot for each is never faint`);
      // A cross's dot is in its column, at its time or in the row beside.
      for (const s of made.slice(0, 200)) {
        const time = (s.ms - up.from) / up.step;
        const at = up.open && time >= up.steps - 1 ? null : time * row;
        const [low, high] = at === null ? [(up.steps - 1) * row - 2 * size, HEIGHT] : [at - 1.5 * size - 1e-6, at + 1.5 * size + 1e-6];
        ok(cells.some((dot) => dot.column === Math.min(across.steps - 1, s.moves - across.from) && dot.y >= low && dot.y <= high), `${where}: a dot at ${s.moves} moves, ${s.ms} ms`);
      }
      return each;
    });
  };

  eq([0, 4].map((count) => (count ? carded(some(count)).made.length : 0) >= CROSS_CHART_FROM), [false, false], 'under five crosses: no chart');
  eq([5, 12, 100].map((count) => checkChart(carded(some(count)), `${count} crosses`)), Array.from({ length: 3 }, () => [1, 1, 1]), 'to a hundred: a dot each, on a phone too');
  const manyEach = [1200, 5000, 10_000].map((count) => checkChart(carded(some(count)), `${count} crosses`));
  ok(manyEach.every(([narrow, , wide]) => narrow > 1 && narrow >= wide), `thousands: several to a dot (${manyEach.join(' / ')})`);

  const mixedKinds = carded(some(100), (i) => (i % 10 === 3 ? { kind: 'XCross' } : i % 10 === 7 ? { moves: 0, ms: 0, executionMs: 0, tps: null, skipped: true, skip: true } : {}));
  eq(mixedKinds.made.length, 80, 'an XCross and a skip have no dot');
  checkChart(mixedKinds, 'with XCrosses and skips');
  eq(carded(some(12), () => ({ kind: 'XCross' })).made.length, 0, 'nothing but XCrosses: none');
  checkChart(carded(some(100).map((s) => ({ ...s, moves: 7 }))), 'one number of moves');
  checkChart(carded(some(12).map(() => ({ moves: 7, ms: 4321 }))), 'one cross again and again');
  checkChart(carded(some(12).map((s, i) => (i === 5 ? { moves: 31, ms: 240_000 } : s))), 'one of four minutes');
  checkChart(carded(some(300).map((s, i) => ({ moves: 8 + ((i * 7919) % 45), ms: s.ms * 8 }))), 'a beginner\'s');
}

// The F2L, OLL and PLL cards: OLL's and PLL's figures are the table's rows, F2L's the four pairs of the solves that made all four.
{
  const PAIRS = ['f2l1', 'f2l2', 'f2l3', 'f2l4'];
  type Facts = NonNullable<RecordFacts['stages']>[number];
  type Change = (stage: Facts, i: number) => Partial<Facts>;
  const NOTHING = { ms: 0, recognitionMs: 0, executionMs: 0, moves: 0, tps: null, skipped: true, skip: true };
  /** 150 solves with figures of their own at every stage, each stage then as `change` has it. */
  const made = (change: Change = () => ({})) => Array.from({ length: 150 }, (_, i): Solve => ({
    record: { ...cube[0], id: `card-${i}` },
    facts: {
      ...facts[0], id: `card-${i}`,
      stages: facts[0].stages!.map((stage, s) => {
        const recognitionMs = stage.stage === 'cross' ? 0 : 300 + ((i * 7919 + s * 104729) % 1301);
        const executionMs = 700 + ((i * 6131 + s * 7907) % 2399);
        const moves = 5 + ((i + s) % 7);
        const own: Facts = { stage: stage.stage, ms: recognitionMs + executionMs, recognitionMs, executionMs, moves, tps: Math.round((moves / executionMs) * 100_000) / 100, skipped: false, skip: false };
        return { ...own, ...change(own, i) };
      }),
    },
  }));
  const RANGES = ['all', '100', '12'] as const;
  const FIGURES = ['ms', 'moves', 'tps', 'recognitionMs', 'executionMs'] as const;
  const pairsOf = (solve: Solve) => solve.facts!.stages!.filter((s) => PAIRS.includes(s.stage));
  const total = (stages: readonly Facts[], key: 'ms' | 'moves' | 'recognitionMs' | 'executionMs') => stages.reduce((sum, s) => sum + s[key], 0);
  const meanOf = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
  /** The card's F2L against the solves of `whole`, worked out plainly. */
  const checkF2L = (means: Record<(typeof FIGURES)[number], number | null>, whole: readonly Solve[], what: string) => {
    for (const key of ['ms', 'moves', 'recognitionMs', 'executionMs'] as const) near(means[key], meanOf(whole.map((s) => total(pairsOf(s), key))), `${what}: ${key}`);
    const tps = meanOf(whole.map((s) => total(pairsOf(s), 'moves') / (total(pairsOf(s), 'executionMs') / 1000)));
    ok(Math.abs(means.tps! - tps) <= 0.005, `${what}: the mean of each F2L's own TPS, ${means.tps} for ${tps}`);
    const [time, recognition, execution] = Object.values(formatSplit({ ms: means.ms!, recognitionMs: means.recognitionMs! }, '')).map((text) => Math.round(Number(text) * 1000));
    eq(recognition + execution, time, `${what}: Recog and Exec make Time as written`);
  };

  const plain = made();
  const seen = RANGES.map((asked) => {
    const { range, solves: latest } = inRange(stagedSolves(plain), asked);
    eq(range, asked, `${asked}: its own range`);
    const { stages, f2l, oll, pll } = stageStatsOf(latest)!;
    for (const [kind, card] of [['oll', oll], ['pll', pll]] as const) eq(card!.means, stages.find((s) => s.stage === kind), `${asked}: ${kind}'s card is its row`);
    const rows = stages.filter((s) => PAIRS.includes(s.stage));
    for (const key of ['ms', 'moves', 'recognitionMs', 'executionMs'] as const) near(f2l!.means[key], rows.reduce((sum, row) => sum + row[key]!, 0), `${asked}: with no skip F2L's ${key} is its four rows added up`);
    checkF2L(f2l!.means, latest, `F2L, ${asked}`);
    return [f2l, oll, pll].map((card) => card!.means.ms);
  });
  for (const i of [0, 1, 2]) eq(new Set(seen.map((times) => times[i])).size, 3, 'each range has means of its own');

  // An XCross's first pair, and a last pair begun done, are skips: those solves made no whole F2L.
  const xcross = (i: number) => i % 10 === 3;
  const lastIn = (i: number) => i % 25 === 7;
  const skipping = made(({ stage }, i) => (xcross(i) && stage === 'cross' ? { kind: 'XCross' }
    : (xcross(i) && stage === 'f2l1') || (lastIn(i) && stage === 'f2l4') ? NOTHING : {}));
  for (const asked of RANGES) {
    const { solves: latest } = inRange(stagedSolves(skipping), asked);
    const whole = latest.filter((s) => pairsOf(s).every((p) => !p.skip));
    ok(whole.length > 0 && whole.length < latest.length, `${asked}: some with a pair skipped`);
    const { f2l } = stageStatsOf(latest)!;
    checkF2L(f2l!.means, whole, `F2L with an XCross and a skip, ${asked}`);
  }
  const none = { ms: null, moves: null, tps: null, recognitionMs: null, executionMs: null };
  const everyX = stageStatsOf(made(({ stage }) => (stage === 'cross' ? { kind: 'XCross' } : stage === 'f2l1' ? NOTHING : {})))!;
  eq(everyX.f2l!.means, none, 'an XCross every time: no whole F2L');

  // Skipped OLLs and PLLs (a PLL's AUF took time) and a ZBLL's OLL are out of the card as they are out of the row.
  const lastLayer = made(({ stage }, i) => (stage === 'oll' && i % 9 === 2 ? NOTHING : stage === 'oll' && i % 9 === 5 ? { kind: 'ZBLL T' }
    : stage === 'pll' && i % 9 === 4 ? { skip: true, moves: 1 } : {}));
  for (const asked of RANGES) {
    const { solves: latest } = inRange(stagedSolves(lastLayer), asked);
    const { stages, oll, pll } = stageStatsOf(latest)!;
    for (const [kind, card] of [['oll', oll], ['pll', pll]] as const) {
      eq(card!.means, stages.find((s) => s.stage === kind), `${asked}: ${kind}'s card is its row, with skips`);
      const own = latest.map((s) => s.facts!.stages!.find((st) => st.stage === kind)!).filter((s) => !s.skip && !s.kind);
      ok(own.length < latest.length && card!.means.skips > 0, `${asked}: some ${kind} skipped`);
      near(card!.means.ms, meanOf(own.map((s) => s.ms)), `${asked}: ${kind}'s time without the skips`);
      near(card!.means.moves, meanOf(own.map((s) => s.moves)), `${asked}: ${kind}'s moves too`);
    }
  }
  const skipped = stageStatsOf(made(({ stage }) => (stage === 'oll' || stage === 'pll' ? NOTHING : {})))!;
  for (const card of [skipped.oll!, skipped.pll!]) eq(FIGURES.map((key) => card.means[key]), [null, null, null, null, null], 'nothing but skips: no means');

  // A layer at a time has no pairs: out of F2L's means, and alone it has none.
  const layered = (solve: Solve): Solve => ({
    ...solve,
    facts: { ...solve.facts!, layers: 'lbl', stages: solve.facts!.stages!.flatMap((s) => (s.stage === 'f2l1' ? [{ ...s, stage: 'lbl1' as const }] : s.stage === 'f2l2' ? [{ ...s, stage: 'lbl2' as const }] : PAIRS.includes(s.stage) ? [] : [s])) },
  });
  const both = stageStatsOf(plain.map((s, i) => (i % 2 ? layered(s) : s)))!.f2l!;
  checkF2L(both.means, plain.filter((_, i) => i % 2 === 0), 'F2L beside layers');
  near(both.lbl, 0.5, 'half of them LBL');
  const layers = stageStatsOf(plain.map(layered))!.f2l!;
  eq(layers.means, none, 'layers alone: no F2L means');

  // The cube solves as they are read, and none.
  checkF2L(stats.f2l!.means, stagedSolves(mixed).filter((s) => pairsOf(s).every((p) => !p.skip)), 'F2L of the cube solves');
  eq(stageStatsOf([]), null, 'no solves: no cards');
}
ok(stats.cross!.overFewest! >= 0, 'moves over the fewest are never fewer');
eq(stats.oll!.means.count, 3, 'OLL met in each');
eq(stats.oll!.cases.reduce((s, c) => s + c.count, 0) + stats.oll!.means.skips, 3, 'each OLL a case or a skip');
ok(stats.oll!.cases.every((c, i, all) => i === 0 || all[i - 1].ms >= c.ms), 'the slowest case first');
eq(stats.f2l!.lbl + stats.f2l!.m2l, 0, 'pairs, not layers');
eq(stageStatsOf(recent.map((record) => ({ record }))), null, 'no stages by hand');

// --- The stages on each other over time (stage-trend.ts)
{
  const NOTHING = { ms: 0, moves: 0, tps: null, recognitionMs: 0, executionMs: 0, skipped: true, skip: true };
  const on = (day: number, change: (stage: string) => object = () => ({})): Solve => ({
    record: { ...cube[0], id: `trend-${day}`, recordedAt: new Date(2026, 9, day, 12).toISOString(), penalty: undefined },
    facts: { ...facts[0], stages: facts[0].stages!.map((s) => ({ ...s, ...change(s.stage) })) },
  });
  const made = [
    on(1), on(1, (stage) => (stage === 'pll' ? NOTHING : {})),
    on(2, (stage) => (stage === 'cross' ? { kind: 'XCross' } : stage === 'f2l1' ? NOTHING : {})),
    on(5, (stage) => (stage === 'oll' ? { kind: 'ZBLL T' } : stage === 'pll' ? NOTHING : {})),
  ];
  const byHand: Solve = { record: { ...recent[0], recordedAt: new Date(2026, 9, 3, 12).toISOString() } };
  const dnf: Solve = { ...made[0], record: { ...made[0].record, penalty: 'dnf' } };
  const { parts, points } = stageTrend([...made, byHand, dnf], 'day');
  eq(parts, ['cross', 'f2l1', 'oll', 'pll'], 'the four parts, from the foot up');
  eq(points.map((p) => [p.start.getDate(), p.count]), [[1, 2], [2, 1], [5, 1]], 'a day with solves of a smart cube each, no DNF');
  const month = stageTrend([...made, byHand, dnf], 'month').points[0];
  const whole = stageStatsOf(made)!;
  near(month.total, whole.totalMs, 'the whole is the mean solve of the table');
  const shares = (names: string[]) => whole.stages.filter((s) => names.includes(s.stage)).reduce((sum, s) => sum + s.share, 0);
  [['cross'], ['f2l1', 'f2l2', 'f2l3', 'f2l4'], ['oll'], ['pll']].forEach((names, i) => near(month.parts[i], shares(names), `${names[0]}: its share of the mean solve, a skip as it took`));
  // Recognition is counted as the time it is part of: a skip as none, an XCross's and a ZBLL's in.
  const recognition = (names: string[]) => made.reduce((sum, { facts }) => sum + facts!.stages!.filter((s) => names.includes(s.stage)).reduce((all, s) => all + s.recognitionMs, 0), 0) / made.length;
  [['cross'], ['f2l1', 'f2l2', 'f2l3', 'f2l4'], ['oll'], ['pll']].forEach((names, i) => near(month.recognition[i], recognition(names), `${names[0]}: recognition's part of it`));
  ok(month.recognition.slice(1).every((ms, i) => ms > 0 && ms < month.parts[i + 1]), 'recognition is a part of F2L, OLL and PLL');
  whole.stages.forEach((s) => near(s.shareRecognitionMs, recognition([s.stage]), `${s.stage}: recognition's part of its share`));
  eq(Math.round((whole.stages.reduce((sum, s) => sum + s.shareRecognitionMs, 0) / whole.totalMs) * 100), whole.recognitionPct, 'together the share of recognition beside the bar');
  eq(points.map((p) => periodsAfter(points[0].start, p.start, 'day')), [0, 1, 4], 'a day without a solve keeps its place');
  eq([periodsAfter(new Date(2026, 9, 31), new Date(2026, 10, 3), 'day'), periodsAfter(new Date(2026, 9, 25), new Date(2026, 10, 8), 'week'), periodsAfter(new Date(2025, 10, 1), new Date(2026, 1, 1), 'month')], [3, 2, 3], 'periods between two');
  eq([stackTop([30, 28, 31]), stackTop([95, 28, 31]), stackTop([60, 31, 28]), stackTop([95])], [31, 31 * 1.15, 60, 95], 'only a total over twice the others is cut');
  eq(roundedParts([1.4, 1.4, 1.4]).reduce((a, b) => a + b, 0), 4, 'parts add up as written');
  eq(stageTrend([byHand], 'day').points, [], 'nothing by hand');
  const layers: Solve = { ...made[0], facts: { ...made[0].facts!, stages: made[0].facts!.stages!.map((s) => (s.stage === 'f2l1' ? { ...s, stage: 'lbl1' } : s)) } };
  eq(stageTrend([layers], 'day'), stageTrend([made[0]], 'day'), 'layers are F2L\'s part');
  // Roux's four stages are parts of their own, and never stand on CFOP's: the method most solves were made with is shown.
  const rouxOn = (day: number): Solve => ({ ...on(day), facts: { ...facts[0], stages: (['fb', 'sb', 'cmll', 'lse'] as const).map((stage, i) => ({ ...facts[0].stages![0], stage, ms: 1000 * (i + 1), kind: undefined })) } });
  const roux = [rouxOn(7), rouxOn(8), rouxOn(8)];
  eq(stageTrend(roux, 'month').parts, ['fb', 'sb', 'cmll', 'lse'], 'Roux from the foot up, in the table\'s order');
  eq(stageTrend(roux, 'month').parts, stageStatsOf(roux)!.stages.map((s) => s.stage), 'as the table\'s rows');
  eq(stageTrend(roux, 'month').points[0].parts, [1000, 2000, 3000, 4000], 'each its mean');
  near(stageTrend(roux, 'month').points[0].total, stageStatsOf(roux)!.totalMs, 'the whole is the table\'s with Roux alone');
  eq(stageTrend([...made, ...roux], 'month'), stageTrend(made, 'month'), 'fewer Roux solves change nothing of CFOP\'s');
  eq(stageTrend([made[0], ...roux], 'month'), stageTrend(roux, 'month'), 'nor fewer CFOP solves of Roux\'s');
}
eq(metricOf(mixed[2], 'moves'), null, 'a DNF has no moves to count');
ok(metricOf(mixed[0], 'tps')! > 0, 'a cube solve\'s TPS');

console.log(`verify-solve-analysis: ${checks} checks passed`);
