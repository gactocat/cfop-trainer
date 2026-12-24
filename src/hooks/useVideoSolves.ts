'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { useDevMode } from '@/hooks/useDevMode';
import { useShownSolves } from '@/hooks/useSolves';
import { getVideoSolvesSnapshot, subscribeVideoSolves } from '@/lib/solve-store';
import type { SolveMode } from '@/lib/solve/solve-modes';
import type { SolveRecord } from '@/lib/solve/solve-record';

const NONE: readonly SolveRecord[] = [];
const none = () => NONE;

/**
 * Full Solve's solves read from a video (solve/video-solve.ts), to list
 * beside its records: in developer mode only, and never to count.
 */
export function useVideoSolves(mode: SolveMode): readonly SolveRecord[] {
  const { active } = useDevMode();
  const solves = useSyncExternalStore(subscribeVideoSolves, active && mode === 'cfop' ? getVideoSolvesSnapshot : none, none);
  return useShownSolves(useMemo(() => ({ solves }), [solves])).solves;
}

/** Solves and those read from a video in one list, newest first. */
export const withVideoSolves = (solves: readonly SolveRecord[], videos: readonly SolveRecord[]): readonly SolveRecord[] => (
  videos.length ? [...solves, ...videos].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)) : solves
);
