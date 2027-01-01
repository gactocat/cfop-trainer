'use client';

import { useMemo } from 'react';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { countedMs, solveStats } from '@/lib/solve/solve-stats';

/** A lap without an average yet. */
export const FIRST_LAP_MS = 60_000;

/** How long the timer's ring takes for one lap: the latest ao12, else ao5, else a minute. */
export function useLapMs(solves: readonly SolveRecord[]): number {
  return useMemo(() => {
    const { ao5, ao12 } = solveStats(solves.map(countedMs));
    return [ao12, ao5].find((ms) => ms !== null && Number.isFinite(ms) && ms > 0) ?? FIRST_LAP_MS;
  }, [solves]);
}
