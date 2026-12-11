// A personal best (PB) on a result: a solve's single, ao5 or ao12 better
// than any of its kind before it, or a practice attempt faster than any
// time of its algorithm before it. Only against something: the first
// single, ao5 or ao12 is no PB, nor is a DNF. Times are the ones kept (as
// measured, a +2 added), never as developer mode shows them. Pure.

import type { Penalty, SolveEvent } from '@/lib/solve/solve-record';
import { averageOf, bestAverageOf, countedMs, DNF } from '@/lib/solve/solve-stats';

/** What a PB is of: a single, or an average of 5 or 12. */
export type PbKind = 'single' | 'ao5' | 'ao12';
export const PB_KINDS: readonly PbKind[] = ['single', 'ao5', 'ao12'];

/** Faster than `best`, when there is a best to beat (a DNF best is none). */
const beats = (time: number | null, best: number | null) =>
  time !== null && time !== DNF && best !== null && best !== DNF && time < best;

/**
 * What the solve `id` is a PB of among `solves` (newest first): against the
 * earlier solves of its kind only (Full, Cross, F2L, LL each count apart).
 * Empty when none, or when it is not there.
 */
export function solvePersonalBest(solves: readonly { id: string; event: SolveEvent; ms: number; penalty?: Penalty }[], id: string): PbKind[] {
  const solve = solves.find((s) => s.id === id);
  if (!solve || solve.penalty === 'dnf') return [];
  const kind = solves.filter((s) => s.event === solve.event);
  const at = kind.indexOf(solve);
  const times = kind.map(countedMs);
  const before = times.slice(at + 1);
  const finished = before.filter((t) => t !== DNF);
  const kinds: PbKind[] = [];
  if (beats(times[at], finished.length ? Math.min(...finished) : null)) kinds.push('single');
  for (const [average, n] of [['ao5', 5], ['ao12', 12]] as const) {
    if (beats(averageOf(times, n, at), bestAverageOf(before, n))) kinds.push(average);
  }
  return kinds;
}

/** Whether `seconds` beats every one of `before` (an algorithm's times); never with none before. */
export const practicePersonalBest = (seconds: number, before: readonly { seconds: number }[]): boolean =>
  before.length > 0 && seconds < Math.min(...before.map((t) => t.seconds));

/**
 * The PB's words, in English in every language: "PB" for a single, "PB ao5"
 * for an average, "PB single · ao5" for both; null for none.
 */
export function pbLabel(kinds: readonly PbKind[]): string | null {
  if (kinds.length === 0) return null;
  if (kinds.length === 1 && kinds[0] === 'single') return 'PB';
  return `PB ${PB_KINDS.filter((k) => kinds.includes(k)).join(' · ')}`;
}
