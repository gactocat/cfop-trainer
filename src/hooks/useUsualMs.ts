'use client';

import { useMemo } from 'react';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { countedMs, solveStats } from '@/lib/solve/solve-stats';

/** What a solve takes this solver: the latest ao12, else ao5; 0 before there is one. */
export function useUsualMs(solves: readonly SolveRecord[]): number {
  return useMemo(() => {
    const { ao5, ao12 } = solveStats(solves.map(countedMs));
    return [ao12, ao5].find((ms) => ms !== null && Number.isFinite(ms) && ms > 0) ?? 0;
  }, [solves]);
}
