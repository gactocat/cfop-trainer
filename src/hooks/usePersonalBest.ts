'use client';

import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { successHaptic } from '@/lib/haptics';
import { pbLabel, solvePersonalBest } from '@/lib/personal-best';
import { getSolvesServerSnapshot, getSolvesSnapshot, subscribeSolves } from '@/lib/solve-store';
import type { SolveEvent, SolveRecord } from '@/lib/solve/solve-record';

/**
 * The PB words for the solve on a result screen (null for none), from the
 * kind's solves as kept (measured, never as developer mode shows them),
 * the solve as recorded until the store has it. Worked out again as its
 * penalty changes. Nothing while the kind's solves are still loading.
 */
export function useSolvePersonalBest(event: SolveEvent, recorded: SolveRecord | null): string | null {
  const getSnapshot = useCallback(() => getSolvesSnapshot(event), [event]);
  const snapshot = useSyncExternalStore(subscribeSolves, getSnapshot, getSolvesServerSnapshot);
  return useMemo(() => {
    if (!recorded || snapshot.status === 'loading') return null;
    const kept = snapshot.solves.some((s) => s.id === recorded.id);
    return pbLabel(solvePersonalBest(kept ? snapshot.solves : [recorded, ...snapshot.solves], recorded.id));
  }, [snapshot, recorded]);
}

/**
 * The success tap for a PB on a result, once for each result (`key`): not
 * again when a penalty takes it away and gives it back.
 */
export function usePbHaptic(key: string | number | null, pb: boolean): void {
  const felt = useRef<string | number | null>(null);
  useEffect(() => {
    if (!pb || key === null || felt.current === key) return;
    felt.current = key;
    successHaptic();
  }, [key, pb]);
}
