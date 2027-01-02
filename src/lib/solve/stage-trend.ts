// The mean solve stage by stage over time, for Stats' chart of it
// (StageTrend.tsx): each day, week or month as the mean time of its four
// stages, which stand on each other. Pure, see scripts/verify-solve-analysis.mts.
//
// The parts add up to the mean solve, as the stages table's shares do: every
// solve counts in every stage, a skip as it took (0, or a PLL skip's AUF),
// an XCross in the cross and a ZBLL in OLL. So a part may be less than the
// table's Time, which leaves those out. A +2's two seconds are no stage's.

import { isRouxStage, type SolveStage } from '@/lib/solve/cfop-split';
import { dayKey, periodStart, stagedSolves, type Period, type Solve } from '@/lib/solve/solve-analysis';

/** The four parts from the foot up, each by a stage of its colour: F2L is the four pairs, or LBL's or M2L's layers. */
const PARTS = { cfop: ['cross', 'f2l1', 'oll', 'pll'], roux: ['fb', 'sb', 'cmll', 'lse'] } as const satisfies Record<string, readonly SolveStage[]>;

export interface StagePoint {
  /** The period's start. */
  start: Date;
  /** Its solves with stages. */
  count: number;
  /** Mean ms of each part, in the series' order. */
  parts: readonly number[];
  /** Their sum: the mean solve. */
  total: number;
}

export interface StageTrend {
  parts: readonly SolveStage[];
  /** Each period with a solve, oldest first. */
  points: StagePoint[];
}

/** The stages by period, of the solves made with the method most of them were (CFOP's and Roux's stages do not stand on each other). */
export function stageTrend(solves: readonly Solve[], period: Period): StageTrend {
  const timed = stagedSolves(solves).filter((s) => s.facts!.stages!.length > 1);
  const isRoux = (s: Solve) => s.facts!.stages!.some((stage) => isRouxStage(stage.stage));
  const roux = timed.filter(isRoux).length * 2 > timed.length;
  const parts: readonly SolveStage[] = roux ? PARTS.roux : PARTS.cfop;
  const groups = new Map<number, { count: number; sums: number[] }>();
  for (const solve of timed) {
    if (isRoux(solve) !== roux) continue;
    const key = periodStart(new Date(solve.record.recordedAt), period).getTime();
    const group = groups.get(key) ?? { count: 0, sums: parts.map(() => 0) };
    groups.set(key, group);
    group.count++;
    for (const { stage, ms } of solve.facts!.stages!) {
      const at = parts.indexOf(stage);
      group.sums[at < 0 ? 1 : at] += ms;
    }
  }
  const points = [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([start, { count, sums }]) => ({
    start: new Date(start), count, parts: sums.map((sum) => sum / count), total: sums.reduce((a, b) => a + b, 0) / count,
  }));
  return { parts, points };
}

/** How many periods after `first` one starts: a period without a solve keeps its place. */
export function periodsAfter(first: Date, start: Date, period: Period): number {
  if (period === 'month') return (start.getFullYear() - first.getFullYear()) * 12 + start.getMonth() - first.getMonth();
  // Rounded: a day is 23 or 25 hours as the clocks change.
  const days = Math.round((start.getTime() - first.getTime()) / 86_400_000);
  return period === 'week' ? Math.round(days / 7) : days;
}

/** A total is cut off the chart when it is more than this many times every other. */
const APART = 2;

/**
 * What the chart's height stands for: the highest total, or, where up to
 * one in ten (one at the least) is more than twice every other, a little
 * over the highest of the others, so a day with one solve gone wrong does
 * not flatten the rest. A total over it is drawn cut.
 */
export function stackTop(totals: readonly number[]): number {
  const sorted = [...totals].sort((a, b) => b - a);
  for (let k = Math.max(1, Math.floor(sorted.length / 10)); k >= 1; k--) {
    if (k < sorted.length && sorted[k - 1] > sorted[k] * APART) return sorted[k] * 1.15;
  }
  return sorted[0] ?? 0;
}

/** Parts rounded to `step` so that they add up to the rounded whole as written. */
export function roundedParts(parts: readonly number[], step = 1): number[] {
  let sum = 0;
  let written = 0;
  return parts.map((part) => {
    sum += part;
    const own = Math.round(sum / step) - written;
    written += own;
    return own * step;
  });
}

/** Points in runs with no empty period between them. */
export function runsOf(points: readonly StagePoint[], period: Period): StagePoint[][] {
  const runs: StagePoint[][] = [];
  for (const point of points) {
    const run = runs.at(-1);
    if (run && periodsAfter(run.at(-1)!.start, point.start, period) === 1) run.push(point);
    else runs.push([point]);
  }
  return runs;
}

/** The period's name in a check or a mark (its first day). */
export const pointKey = (point: StagePoint) => dayKey(point.start);
