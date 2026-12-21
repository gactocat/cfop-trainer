'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { getPracticeSolvesServerSnapshot, getPracticeSolvesSnapshot, getSolvesServerSnapshot, getSolvesSnapshot, subscribePracticeSolves, subscribeSolves } from '@/lib/solve-store';
import { practiceEvent } from '@/lib/practice-solve';
import { getShownScales, getShownScalesServer, subscribeShownScales } from '@/lib/shown-time';
import type { TrainerPractice } from '@/lib/smart-cube/trainer-session';
import type { SolveEvent, SolveRecord } from '@/lib/solve/solve-record';
import { shownSolve } from '@/lib/solve/shown-solve';

/**
 * This device's solves of one kind, newest first, as developer mode shows
 * them (shown-solve.ts): save, link or post `measuredRecord` of one.
 */
export function useSolves(event: SolveEvent) {
  const getSnapshot = useCallback(() => getSolvesSnapshot(event), [event]);
  const snapshot = useSyncExternalStore(subscribeSolves, getSnapshot, getSolvesServerSnapshot);
  return useShownSolves(snapshot);
}

/** A snapshot with its solves as shown: the same snapshot while no solve changes. */
export function useShownSolves<S extends { solves: readonly SolveRecord[] }>(snapshot: S): S {
  const scales = useSyncExternalStore(subscribeShownScales, getShownScales, getShownScalesServer);
  return useMemo(() => {
    void scales;
    const solves = snapshot.solves.map(shownSolve);
    return solves.every((solve, i) => solve === snapshot.solves[i]) ? snapshot : { ...snapshot, solves };
  }, [snapshot, scales]);
}

/** One solve as developer mode shows it (shown-solve.ts). */
export function useShownSolve(record: SolveRecord): SolveRecord {
  const scales = useSyncExternalStore(subscribeShownScales, getShownScales, getShownScalesServer);
  return useMemo(() => {
    void scales;
    return shownSolve(record);
  }, [record, scales]);
}

/** A practice's cube-timed attempts (kept beside their times), newest first. */
export function usePracticeSolves(practice: TrainerPractice) {
  const getSnapshot = useCallback(() => getPracticeSolvesSnapshot(practiceEvent(practice)), [practice]);
  return useSyncExternalStore(subscribePracticeSolves, getSnapshot, getPracticeSolvesServerSnapshot);
}
