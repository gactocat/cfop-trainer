'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { clearHints, getHints, getServerHints, setHints, subscribeHints, type CfopSolveContext, type TestCubeHint } from '@/lib/test-cube-hints';
import { getServerSnapshot, getSnapshot, subscribe } from '@/lib/test-cube-store';
import { getServerSnapshot as getServerPace, getSnapshot as getPace, subscribe as subscribePace } from '@/lib/test-cube-pace-store';

/** The test cube's controls: the sequence running and the grip. */
export function useTestCube() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function useTestCubeHints(): readonly TestCubeHint[] {
  return useSyncExternalStore(subscribeHints, getHints, getServerHints);
}

/**
 * Offer moves to the test cube while this screen shows them, and (a solve
 * page) what its "Solve with CFOP" solves up to and from which holding.
 */
export function useOfferTestCubeMoves(hints: readonly TestCubeHint[], solve: CfopSolveContext | null = null) {
  const [owner] = useState(() => ({}));
  const key = JSON.stringify([hints, solve]);
  useEffect(() => {
    const [h, s] = JSON.parse(key) as [TestCubeHint[], CfopSolveContext | null];
    setHints(owner, h, s);
  }, [owner, key]);
  useEffect(() => () => clearHints(owner), [owner]);
}

/** The developer cube's CFOP pace, each stage's TPS and recognition. */
export function useTestCubePace() {
  return useSyncExternalStore(subscribePace, getPace, getServerPace);
}
