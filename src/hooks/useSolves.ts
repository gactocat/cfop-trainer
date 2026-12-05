'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { getPracticeSolvesServerSnapshot, getPracticeSolvesSnapshot, getSolvesServerSnapshot, getSolvesSnapshot, subscribePracticeSolves, subscribeSolves } from '@/lib/solve-store';
import { practiceEvent } from '@/lib/practice-solve';
import type { TrainerPractice } from '@/lib/smart-cube/trainer-session';
import type { SolveEvent } from '@/lib/solve/solve-record';

/** This device's solves of one kind, newest first. */
export function useSolves(event: SolveEvent) {
  const getSnapshot = useCallback(() => getSolvesSnapshot(event), [event]);
  return useSyncExternalStore(subscribeSolves, getSnapshot, getSolvesServerSnapshot);
}

/** A practice's cube-timed attempts (kept beside their times), newest first. */
export function usePracticeSolves(practice: TrainerPractice) {
  const getSnapshot = useCallback(() => getPracticeSolvesSnapshot(practiceEvent(practice)), [practice]);
  return useSyncExternalStore(subscribePracticeSolves, getSnapshot, getPracticeSolvesServerSnapshot);
}
