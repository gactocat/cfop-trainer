'use client';

import { useSyncExternalStore } from 'react';
import { useSolveSettings } from '@/hooks/useSolveSettings';
import { scrambleCrossFace } from '@/lib/solve/mode-scramble';
import { scrambleFeed, type ScrambleSpec } from '@/lib/solve/scramble-client';
import { DEFAULT_MODE_CROSS, SOLVE_MODE, type SolveMode } from '@/lib/solve/solve-modes';

const CFOP: ScrambleSpec = { mode: 'cfop' };

/**
 * The scramble on screen for a kind of solve (CFOP unless given; null while
 * it is being made) and the way to the next one. For f2l and ll, `face` is
 * where the scramble leaves the cross (scrambleCrossFace).
 */
export function useScramble(spec: ScrambleSpec = CFOP) {
  const feed = scrambleFeed(spec);
  const snapshot = useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getServerSnapshot);
  return { ...snapshot, next: feed.next, spend: feed.spend, reuse: feed.reuse };
}

/**
 * The scrambles a kind of solve's screen shows, with its scramble
 * orientation as set: F2L and the last layer leave a white cross where
 * that orientation puts it.
 */
export function useModeScrambleSpec(mode: SolveMode): ScrambleSpec {
  const { top, front } = useSolveSettings(mode);
  const face = SOLVE_MODE[mode].setsCross ? scrambleCrossFace({ top, front }, DEFAULT_MODE_CROSS) ?? 'U' : undefined;
  return { mode, face };
}
