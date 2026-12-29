// The Stats page's figures, from one kind's solves and what was read of each
// (record-facts.ts): the summary, the records (single and averages, best and
// latest), the figures by day, week or month, the five best by time, moves
// and TPS, and the stages of the solves timed by a smart cube. Days are the
// device's (its time zone). Pure, see scripts/verify-solve-analysis.mts.
//
// - Time is the time that counts (a +2 with its two seconds); a DNF has none
//   but the time it took, which the total counts (the time spent solving).
// - Moves and TPS are a smart cube's solves', not DNFs'; TPS is the whole
//   solve's moves over its time, as a records row gives it.

import { isRouxStage, isTwoLayerStage, LAYER_STAGES, ROUX_STAGES, solveTps, type SolveStage } from '@/lib/solve/cfop-split';
import type { RecordFacts, StageFacts } from '@/lib/solve/record-facts';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { averageOf, bestAveragesOf, countedMs, DNF } from '@/lib/solve/solve-stats';
import type { CubeColour } from '@/lib/smart-cube/holding';

/** A solve and what was read of it (nothing yet, or a hand-timed one's nothing). */
export interface Solve {
  record: SolveRecord;
  facts?: RecordFacts;
}

export type Metric = 'time' | 'moves' | 'tps';
/** Which way is better: time and moves fewer, TPS more. */
export const BETTER: Record<Metric, 'low' | 'high'> = { time: 'low', moves: 'low', tps: 'high' };

/** A solve's value of `metric`, null where it has none (a DNF, moves of a hand-timed solve). */
export function metricOf(solve: Solve, metric: Metric): number | null {
  const { record, facts } = solve;
  if (record.penalty === 'dnf') return null;
  if (metric === 'time') return countedMs(record);
  const moves = facts?.moves;
  if (moves === undefined) return null;
  return metric === 'moves' ? moves : solveTps(moves, record.ms);
}

const mean = (values: readonly number[]): number | null => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : null);

// --- Summary

export interface Best { value: number; id: string }

export interface Summary {
  count: number;
  /** Every solve's time as it took (a DNF's too, a +2 without its two seconds). */
  totalMs: number;
  /** The moves of the solves Mean Moves counts (no DNF, none timed by hand) added up; null without any. */
  totalMoves: number | null;
  best: Record<Metric, Best | null>;
  mean: Record<Metric, number | null>;
}

/** The best (lowest, or highest for TPS) of `metric`, the newer first among equals. */
export function bestOf(solves: readonly Solve[], metric: Metric): Best | null {
  let best: Best | null = null;
  for (const solve of solves) {
    const value = metricOf(solve, metric);
    if (value === null) continue;
    if (!best || (BETTER[metric] === 'low' ? value < best.value : value > best.value)) best = { value, id: solve.record.id };
  }
  return best;
}

export function summaryOf(solves: readonly Solve[]): Summary {
  const metrics: Metric[] = ['time', 'moves', 'tps'];
  const valuesOf = (m: Metric) => solves.flatMap((s) => {
    const v = metricOf(s, m);
    return v === null ? [] : [v];
  });
  const moves = valuesOf('moves');
  return {
    count: solves.length,
    totalMs: solves.reduce((sum, s) => sum + s.record.ms, 0),
    totalMoves: moves.length ? moves.reduce((sum, v) => sum + v, 0) : null,
    best: Object.fromEntries(metrics.map((m) => [m, bestOf(solves, m)])) as Summary['best'],
    mean: Object.fromEntries(metrics.map((m) => [m, mean(valuesOf(m))])) as Summary['mean'],
  };
}

// --- Records: single and the averages, best and latest

export const AVERAGES = [5, 12, 25, 50, 100, 200, 500, 1000, 2000, 5000, 10000] as const;

export interface RecordRow {
  /** 1 for the single, else the average's count. */
  n: number;
  /** DNF when every average of `n` is; null for a single when every solve is a DNF. */
  best: number | null;
  last: number;
}

/**
 * Single and each average there are solves enough for (so none of no
 * solves), of solves newest first, counted as the WCA counts them
 * (solve-stats.ts).
 */
export function recordRows(records: readonly SolveRecord[]): RecordRow[] {
  const times = records.map(countedMs);
  if (times.length === 0) return [];
  const single = times.reduce((best, t) => Math.min(best, t), DNF);
  const sizes = AVERAGES.filter((n) => n <= times.length);
  const best = bestAveragesOf(times, sizes);
  return [
    { n: 1, best: single === DNF ? null : single, last: times[0] },
    ...sizes.map((n, i) => ({ n, best: best[i], last: averageOf(times, n)! })),
  ];
}

// --- Days, weeks and months, on the device's clock

export type Period = 'day' | 'week' | 'month';

/** The day a time falls on here, as "2026-12-06". */
export function dayKey(at: Date): string {
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
}

/** The start of the day, week (from Sunday) or month a time falls in, here. */
export function periodStart(at: Date, period: Period): Date {
  if (period === 'month') return new Date(at.getFullYear(), at.getMonth(), 1);
  const day = new Date(at.getFullYear(), at.getMonth(), at.getDate());
  if (period === 'week') day.setDate(day.getDate() - day.getDay());
  return day;
}

export interface PeriodPoint {
  /** The period's start. */
  start: Date;
  /** The solves with a value in it. */
  count: number;
  mean: number;
  best: number;
}

/**
 * Each period with a value, oldest first: the mean and the best of the
 * values in it and how many there were.
 */
export function periodSeries(values: readonly { at: Date; value: number }[], period: Period, better: 'low' | 'high'): PeriodPoint[] {
  const groups = new Map<number, number[]>();
  for (const { at, value } of values) {
    const key = periodStart(at, period).getTime();
    const group = groups.get(key);
    if (group) group.push(value);
    else groups.set(key, [value]);
  }
  return [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([start, group]) => ({
    start: new Date(start),
    count: group.length,
    mean: mean(group)!,
    best: better === 'low' ? Math.min(...group) : Math.max(...group),
  }));
}

/** A metric's figures by period. */
export function progressOf(solves: readonly Solve[], metric: Metric, period: Period): PeriodPoint[] {
  const values = solves.flatMap((s) => {
    const value = metricOf(s, metric);
    return value === null ? [] : [{ at: new Date(s.record.recordedAt), value }];
  });
  return periodSeries(values, period, BETTER[metric]);
}

/** How many days back from today, today among them, the figures by day go. */
export const DAYS_SHOWN = 30;
/** From this many days between the oldest solve and today (8 weeks), the figures open by week. */
export const WEEKS_FROM_DAYS = 56;

/**
 * The period Progress opens with: days while the solves with a time go back
 * less than 8 weeks, then weeks. Weeks too when none of them is recent
 * enough for the figures by day, which would be empty.
 */
export function firstPeriod(solves: readonly Solve[], today: Date): Period {
  let oldest = Infinity;
  let newest = -Infinity;
  for (const solve of solves) {
    const at = Date.parse(solve.record.recordedAt);
    if (metricOf(solve, 'time') === null || Number.isNaN(at)) continue;
    oldest = Math.min(oldest, at);
    newest = Math.max(newest, at);
  }
  if (oldest === Infinity) return 'day';
  const daysAgo = (days: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - days).getTime();
  return oldest >= daysAgo(WEEKS_FROM_DAYS - 1) && newest >= daysAgo(DAYS_SHOWN - 1) ? 'day' : 'week';
}

// --- The five best

/** The `limit` best solves by `metric`, best first (the newer first among equals). */
export function topSolves(solves: readonly Solve[], metric: Metric, limit = 5): Solve[] {
  const valued = solves.flatMap((solve) => {
    const value = metricOf(solve, metric);
    return value === null ? [] : [{ solve, value }];
  });
  // Stable: solves come newest first.
  valued.sort((a, b) => (BETTER[metric] === 'low' ? a.value - b.value : b.value - a.value));
  return valued.slice(0, limit).map((v) => v.solve);
}

// --- Activity: solves and practice by day

export interface DayCount { solves: number; practice: number }

/** Solves and practice attempts by day (dayKey). */
export function activityByDay(solveTimes: readonly string[], practiceTimes: readonly string[]): Map<string, DayCount> {
  const days = new Map<string, DayCount>();
  const add = (iso: string, kind: keyof DayCount) => {
    const at = new Date(iso);
    if (Number.isNaN(at.getTime())) return;
    const key = dayKey(at);
    const day = days.get(key) ?? { solves: 0, practice: 0 };
    day[kind]++;
    days.set(key, day);
  };
  solveTimes.forEach((iso) => add(iso, 'solves'));
  practiceTimes.forEach((iso) => add(iso, 'practice'));
  return days;
}

/**
 * Each day's shade, 0 for none and 1 to 4 by its count against the other
 * active days', as GitHub's contributions: up to the first quartile 1, the
 * median 2, the third quartile 3, above 4.
 */
export function activityLevels(counts: readonly number[]): (count: number) => 0 | 1 | 2 | 3 | 4 {
  const active = counts.filter((c) => c > 0).sort((a, b) => a - b);
  const at = (q: number) => active[Math.min(active.length - 1, Math.floor(q * (active.length - 1)))] ?? 0;
  const [q1, q2, q3] = [at(0.25), at(0.5), at(0.75)];
  return (count) => (count <= 0 ? 0 : count <= q1 ? 1 : count <= q2 ? 2 : count <= q3 ? 3 : 4);
}

/** The weeks (Sunday first) of the last `weeks` up to the one with `today`, each day as its date; days after today are null. */
export function activityWeeks(today: Date, weeks = 53): (Date | null)[][] {
  const end = periodStart(today, 'day');
  const first = periodStart(end, 'week');
  first.setDate(first.getDate() - 7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, w) => Array.from({ length: 7 }, (_, d) => {
    const day = new Date(first.getFullYear(), first.getMonth(), first.getDate() + w * 7 + d);
    return day > end ? null : day;
  }));
}

/**
 * Days in a row with practice: the current run (up to today, or up to
 * yesterday while today has none yet) and the longest.
 */
export function streaks(days: ReadonlySet<string>, today: Date): { current: number; longest: number } {
  const sorted = [...days].sort();
  let longest = 0;
  let run = 0;
  let previous: Date | null = null;
  for (const key of sorted) {
    const [y, m, d] = key.split('-').map(Number);
    const day = new Date(y, m - 1, d);
    const next = previous && new Date(previous.getFullYear(), previous.getMonth(), previous.getDate() + 1);
    run = next && dayKey(next) === key ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = day;
  }
  let current = 0;
  const day = periodStart(today, 'day');
  if (!days.has(dayKey(day))) day.setDate(day.getDate() - 1);
  while (days.has(dayKey(day))) {
    current++;
    day.setDate(day.getDate() - 1);
  }
  return { current, longest };
}

// --- Stages of the solves timed by a smart cube

/** A stage's five figures as means, in the stages table's order. Null when there was none to take them of. */
export interface StageMeans {
  /** Its time: recognition plus execution. */
  ms: number | null;
  moves: number | null;
  /** The mean of each one's TPS (moves over its execution), not of the means. */
  tps: number | null;
  recognitionMs: number | null;
  executionMs: number | null;
}

/** Its means are of the stages that were no skip (StageFacts.skip) and no other kind (`apart`). */
export interface StageSummary extends StageMeans {
  stage: SolveStage;
  /** Solves that reached it (a skip included). */
  count: number;
  /** Its time per solve made with its method (Roux, or CFOP and the layers), a skip as it took (0, or a PLL skip's AUF), so the stages add up to that method's mean solve. */
  share: number;
  /** That mean solve. */
  wholeMs: number;
  /** Its fastest time of those the means are of. */
  bestMs: number | null;
  skips: number;
  /** The crosses made with pairs in them, the OLLs that were a ZBLL (StageFacts.kind). */
  apart: number;
}

export interface CaseSummary {
  id: string;
  count: number;
  /** Means over the times it was met: the time, and its recognition and execution (they add up to it). */
  ms: number;
  recognitionMs: number;
  executionMs: number;
}

export interface CaseStats {
  /** The stage's own summary, the same as in `stages`: of the OLLs that were no ZBLL, a skip left out. */
  means: StageSummary;
  /** Times the stage was met, a skip included. */
  met: number;
  skips: number;
  /** Each case met, the slowest first; none for an OLL met as a ZBLL alone. */
  cases: CaseSummary[];
  /** How many different cases were met, a ZBLL's OLL too. */
  seen: number;
}

export interface StageStats {
  solves: number;
  stages: StageSummary[];
  /** The stages' mean times added up: the mean solve as the stages read it. */
  totalMs: number;
  /** Recognition's share of the time, in whole percent; null with none (a cross alone). */
  recognitionPct: number | null;
  inspectionMs: number | null;
  cross: {
    /** `share` of the solves with a cross. */
    colours: { colour: CubeColour; count: number; share: number }[];
    /** The cross's own summary, the same as in `stages`: its means, of the crosses alone (no XCross), as the figures under here. */
    means: StageSummary;
    /** The crosses those means are of, one by one (CrossChart). */
    made: readonly StageFacts[];
    /** Mean moves over the fewest, of the solves whose fewest is known. */
    overFewest: number | null;
    /** Share of crosses in 8 moves or fewer. */
    withinEight: number | null;
  } | null;
  f2l: {
    /**
     * The four pairs together, of the solves that made all four: one with a
     * pair skipped (an XCross's too) is no whole F2L, as a skip is no stage,
     * and a layer at a time has no pairs. So with neither they are the
     * table's four rows added up.
     */
    means: StageMeans;
    /** Mean moves of a pair (a skip left out); null with none (layers alone). */
    pairMoves: number | null;
    overFewest: number | null;
    /** Share of these solves made a layer at a time. */
    lbl: number;
    m2l: number;
    cases: CaseSummary[];
  } | null;
  oll: CaseStats | null;
  pll: CaseStats | null;
}

const PAIRS = ['f2l1', 'f2l2', 'f2l3', 'f2l4'] as const;
const ORDER: readonly SolveStage[] = ['cross', 'f2l1', 'f2l2', 'f2l3', 'f2l4', ...LAYER_STAGES, 'oll', 'pll', ...ROUX_STAGES];

/** The stages whose cases have a table each: the four pairs together, OLL, PLL. */
export type CaseKind = 'f2l' | 'oll' | 'pll';

/** A case a solve met, with its stage's figures. */
export interface CaseMet { id: string; stage: StageFacts }

/**
 * The cases a solve met that count among its kind's: up to four for F2L (the
 * same one twice is two), one for OLL and PLL. No skip, nor an OLL met as a
 * ZBLL. Every figure by case is made of these, so a case's count is the
 * number of its times (caseTimes).
 */
export function casesMet({ facts }: Solve, kind: CaseKind): CaseMet[] {
  return (facts?.stages ?? []).flatMap((stage) => {
    if (kind === 'f2l' ? !(PAIRS as readonly string[]).includes(stage.stage) : stage.stage !== kind) return [];
    if (stage.skip || stage.kind) return [];
    const id = facts?.cases?.[stage.stage as (typeof PAIRS)[number] | 'oll' | 'pll'];
    return id && id !== 'skip' ? [{ id, stage }] : [];
  });
}

/** One time a case was met: the solve, and the stage it was. */
export interface CaseTime { solve: Solve; stage: StageFacts }

/** Every time a case was met in `solves`, in their order (newest first), a solve's pairs in the order they were made. */
export const caseTimes = (solves: readonly Solve[], kind: CaseKind, id: string): CaseTime[] =>
  solves.flatMap((solve) => casesMet(solve, kind).flatMap((met) => (met.id === id ? [{ solve, stage: met.stage }] : [])));

/** The solves the stages are of: all of them, or the latest 100 or 12. */
export type StageRange = 'all' | '100' | '12';
const LATEST = ['100', '12'] as const;

/** The solves with stages (timed by a smart cube, no DNF), newest first. */
export const stagedSolves = (solves: readonly Solve[]): Solve[] => solves.filter((s) => s.facts?.stages && s.record.penalty !== 'dnf');

/** The ranges that tell `count` solves with stages apart. */
export const stageRanges = (count: number): StageRange[] => ['all', ...LATEST.filter((n) => count > Number(n))];

/** The solves of a range among those with stages, and the range they are: every solve when there are no more than it asks for. */
export function inRange(staged: readonly Solve[], asked: StageRange): { range: StageRange; solves: readonly Solve[] } {
  const range = stageRanges(staged.length).includes(asked) ? asked : 'all';
  return { range, solves: range === 'all' ? staged : staged.slice(0, Number(range)) };
}

/** Times a kind of case was met, by case: how many and their means, slowest first. */
export function byCase(entries: readonly CaseMet[]): CaseSummary[] {
  const groups = new Map<string, StageFacts[]>();
  for (const { id, stage } of entries) {
    const group = groups.get(id);
    if (group) group.push(stage);
    else groups.set(id, [stage]);
  }
  return [...groups.entries()].map(([id, stages]) => ({
    id,
    count: stages.length,
    ms: mean(stages.map((s) => s.ms))!,
    recognitionMs: mean(stages.map((s) => s.recognitionMs))!,
    executionMs: mean(stages.map((s) => s.executionMs))!,
  })).sort((a, b) => b.ms - a.ms || b.count - a.count);
}

/** A stage its means are of: no skip, and no more than its stage (an XCross, a ZBLL). */
const isMade = (stage: StageFacts) => !stage.skip && !stage.kind;

/** The means of stages, or of what is timed as one (the four pairs). */
function meansOf(made: readonly Pick<StageFacts, keyof StageMeans>[]): StageMeans {
  return {
    ms: mean(made.map((s) => s.ms)),
    moves: mean(made.map((s) => s.moves)),
    tps: mean(made.flatMap((s) => (s.tps === null ? [] : [s.tps]))),
    recognitionMs: mean(made.map((s) => s.recognitionMs)),
    executionMs: mean(made.map((s) => s.executionMs)),
  };
}

/** A solve's four pairs as one stage; null unless it made all four (StageStats.f2l.means). */
function wholeF2L({ facts }: Solve): Pick<StageFacts, keyof StageMeans> | null {
  const pairs = facts!.stages!.filter((s) => (PAIRS as readonly string[]).includes(s.stage) && !s.skip);
  if (pairs.length < PAIRS.length) return null;
  const sum = (key: 'ms' | 'moves' | 'recognitionMs' | 'executionMs') => pairs.reduce((total, s) => total + s[key], 0);
  const [moves, executionMs] = [sum('moves'), sum('executionMs')];
  return { ms: sum('ms'), moves, tps: solveTps(moves, executionMs), recognitionMs: sum('recognitionMs'), executionMs };
}

function caseStats(solves: readonly Solve[], stage: 'oll' | 'pll', stages: readonly StageSummary[]): CaseStats | null {
  let met = 0;
  let skips = 0;
  const seen = new Set<string>();
  for (const { facts } of solves) {
    const figures = facts?.stages?.find((s) => s.stage === stage);
    if (!figures) continue;
    met++;
    if (figures.skip) skips++;
    const id = facts?.cases?.[stage];
    if (!id || id === 'skip' || figures.skip) continue;
    seen.add(id);
  }
  return met ? { means: stages.find((s) => s.stage === stage)!, met, skips, cases: byCase(solves.flatMap((solve) => casesMet(solve, stage))), seen: seen.size } : null;
}

/**
 * The stages of solves timed by a smart cube (DNFs left out), newest first:
 * each one's means and best, the cases met, the cross and the pairs against
 * their fewest moves.
 */
export function stageStatsOf(solves: readonly Solve[]): StageStats | null {
  const timed = stagedSolves(solves);
  if (timed.length === 0) return null;
  const byStage = new Map<SolveStage, StageFacts[]>();
  // Each method's solves by themselves, so a stage's share is of the solves that have it.
  const isRoux = (s: Solve) => s.facts!.stages!.some((st) => isRouxStage(st.stage));
  const wholes = [false, true].map((roux) => {
    const own = timed.filter((s) => isRoux(s) === roux);
    return { count: own.length, ms: mean(own.map((s) => s.facts!.stages!.reduce((sum, st) => sum + st.ms, 0))) ?? 0 };
  });
  for (const { facts } of timed) {
    for (const stage of facts!.stages!) {
      const group = byStage.get(stage.stage);
      if (group) group.push(stage);
      else byStage.set(stage.stage, [stage]);
    }
  }
  const stages = ORDER.filter((stage) => byStage.has(stage)).map((stage): StageSummary => {
    const all = byStage.get(stage)!;
    const made = all.filter(isMade);
    const total = all.reduce((sum, s) => sum + s.ms, 0);
    const whole = wholes[isRouxStage(stage) ? 1 : 0];
    return {
      stage,
      count: all.length,
      ...meansOf(made),
      share: total / whole.count,
      wholeMs: whole.ms,
      bestMs: made.length ? Math.min(...made.map((s) => s.ms)) : null,
      skips: all.filter((s) => s.skip).length,
      apart: all.filter((s) => !s.skip && s.kind).length,
    };
  });
  // Recognition's share of the whole time, as each solve's (recog-exec.ts): a PLL skip's look counts.
  let recognition = 0;
  let execution = 0;
  for (const { facts } of timed) {
    for (const s of facts!.stages!) {
      if (s.skipped) continue;
      recognition += s.recognitionMs;
      execution += s.executionMs;
    }
  }
  const inspections = timed.flatMap((s) => (s.record.inspectionMs === undefined ? [] : [s.record.inspectionMs]));

  const crosses = timed.flatMap((s) => {
    const cross = s.facts!.stages!.find((st) => st.stage === 'cross');
    return cross ? [{ solve: s, cross }] : [];
  });
  const alone = crosses.filter(({ cross }) => !cross.kind);
  const colourCounts = new Map<CubeColour, number>();
  for (const { solve } of crosses) if (solve.facts!.cross) colourCounts.set(solve.facts!.cross, (colourCounts.get(solve.facts!.cross) ?? 0) + 1);
  const crossOver = alone.flatMap(({ solve, cross }) => (solve.facts!.crossFewest === undefined ? [] : [cross.moves - solve.facts!.crossFewest]));

  const pairs = timed.flatMap((s) => s.facts!.stages!.filter((st) => (PAIRS as readonly string[]).includes(st.stage) && !st.skip).map((stage) => ({ solve: s, stage })));
  const pairOver = pairs.flatMap(({ solve, stage }) => {
    const fewest = solve.facts!.pairFewest?.[stage.stage as (typeof PAIRS)[number]];
    return fewest === undefined ? [] : [stage.moves - fewest];
  });
  const twoLayers = timed.filter((s) => s.facts!.stages!.some((st) => isTwoLayerStage(st.stage)));

  return {
    solves: timed.length,
    stages,
    totalMs: (wholes[0].ms * wholes[0].count + wholes[1].ms * wholes[1].count) / timed.length,
    recognitionPct: recognition > 0 ? Math.round((recognition / (recognition + execution)) * 100) : null,
    inspectionMs: mean(inspections),
    cross: crosses.length ? {
      colours: [...colourCounts.entries()].map(([colour, count]) => ({ colour, count, share: count / crosses.length })).sort((a, b) => b.count - a.count),
      means: stages.find((s) => s.stage === 'cross')!,
      made: byStage.get('cross')!.filter(isMade),
      overFewest: mean(crossOver),
      withinEight: alone.length ? alone.filter((c) => c.cross.moves <= 8).length / alone.length : null,
    } : null,
    f2l: twoLayers.length ? {
      means: meansOf(twoLayers.flatMap((s) => wholeF2L(s) ?? [])),
      pairMoves: mean(pairs.map((p) => p.stage.moves)),
      overFewest: mean(pairOver),
      lbl: twoLayers.filter((s) => s.facts!.layers === 'lbl').length / twoLayers.length,
      m2l: twoLayers.filter((s) => s.facts!.layers === 'm2l').length / twoLayers.length,
      cases: byCase(twoLayers.flatMap((s) => casesMet(s, 'f2l'))),
    } : null,
    oll: caseStats(timed, 'oll', stages),
    pll: caseStats(timed, 'pll', stages),
  };
}

/** Recognition's share of each solve timed by a smart cube, by period (as Progress), for solves with recognition. */
export function recognitionSeries(solves: readonly Solve[], period: Period): PeriodPoint[] {
  const values = solves.flatMap((s) => {
    if (!s.facts?.stages || s.record.penalty === 'dnf') return [];
    let recognition = 0;
    let execution = 0;
    for (const st of s.facts.stages) {
      if (st.skipped) continue;
      recognition += st.recognitionMs;
      execution += st.executionMs;
    }
    return recognition > 0 ? [{ at: new Date(s.record.recordedAt), value: (recognition / (recognition + execution)) * 100 }] : [];
  });
  return periodSeries(values, period, 'low');
}
