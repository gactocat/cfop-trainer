'use client';

import { useMemo, useSyncExternalStore } from 'react';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { countedMs, solveStats } from '@/lib/solve/solve-stats';
import { getLap, getRing, getServerLap, getServerRing, getServerTimerSample, getTimerSample, subscribeTimerSample } from '@/lib/timer-sample';

// SAMPLE, this branch only: the button chosen in the header's switch, its ring while it waits, and how long one lap of the ring takes.

export const useTimerSample = () => useSyncExternalStore(subscribeTimerSample, getTimerSample, getServerTimerSample);
export const useLap = () => useSyncExternalStore(subscribeTimerSample, getLap, getServerLap);
export const useRing = () => useSyncExternalStore(subscribeTimerSample, getRing, getServerRing);

const MINUTE = 60_000;

/** How long the line takes for one lap: the latest ao12, else ao5, else a minute. */
export function useLapMs(solves: readonly SolveRecord[]): number {
  const lap = useLap();
  return useMemo(() => {
    if (lap === 'minute') return MINUTE;
    const { ao5, ao12 } = solveStats(solves.map(countedMs));
    return [ao12, ao5].find((ms) => ms !== null && Number.isFinite(ms) && ms > 0) ?? MINUTE;
  }, [solves, lap]);
}
