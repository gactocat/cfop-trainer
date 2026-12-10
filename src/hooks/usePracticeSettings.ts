'use client';

import { useSyncExternalStore } from 'react';
import {
  aufDisplayOf, f2lSlotOf, getSnapshot, getServerSnapshot, keepTops, setAufDisplay, setF2LSlot, setTop, subscribe, topOf, update,
} from '@/lib/practice-settings-store';
import { caseHolding, practiceHolding, type F2LSlot } from '@/lib/f2l-slot';
import { frontFor, holdingColours, holdingOf, type CubeColour, type CubeHolding } from '@/lib/smart-cube/holding';
import { setHolding } from '@/lib/smart-cube-settings-store';
import type { TrainerPractice } from '@/lib/smart-cube/trainer-session';
import type { Practice } from '@/types/practice';
import { useSmartCubeSettings } from './useSmartCube';

export function usePracticeSettings() {
  const settings = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return { settings, update };
}

/** One list's AUF display (see aufDisplayOf) and the way to change it. */
export function useAufDisplay(practice: Practice) {
  const { settings } = usePracticeSettings();
  return {
    aufDisplay: aufDisplayOf(settings, practice),
    setAufDisplay: (display: Parameters<typeof setAufDisplay>[1]) => setAufDisplay(practice, display),
  };
}

/** Which slot an F2L case's pair goes into (its colours and, in practice, its place), and the way to change it. */
export function useF2LSlot() {
  const { settings } = usePracticeSettings();
  const { holding } = useSmartCubeSettings();
  return { slot: f2lSlotOf(settings, holding), setSlot: (patch: Partial<F2LSlot>) => setF2LSlot(patch, holding) };
}

/**
 * The colour on top of a list's cube (its cards, case pages and practice;
 * F2L's bottom is opposite it), and the way to change it.
 */
export function useCubeTop(practice: Practice) {
  const { settings } = usePracticeSettings();
  const { holding } = useSmartCubeSettings();
  return { top: topOf(settings, practice, holding), setTop: (top: CubeColour) => setTop(practice, top, holding) };
}

/**
 * How a practice holds the cube: its list's top, with OLL's and PLL's front
 * the Practice orientation's (frontFor), F2L's turned so its slot's colours
 * sit at its place (f2l-slot.ts).
 */
export function usePracticeHolding(practice: TrainerPractice): CubeHolding {
  const { holding } = useSmartCubeSettings();
  const { slot } = useF2LSlot();
  const { top } = useCubeTop(practice);
  return practice === 'f2l' ? practiceHolding(top, slot) : holdingOf({ top, front: frontFor(top, holdingColours(holding).front) })!;
}

/** How a list's cards and case pages hold the cube: as its practice, F2L's slot in front-right. */
export function useCaseHolding(practice: TrainerPractice): CubeHolding {
  const held = usePracticeHolding(practice);
  const { slot } = useF2LSlot();
  const { top } = useCubeTop(practice);
  return practice === 'f2l' ? caseHolding(top, slot.colours) : held;
}

/** Choose OLL's or PLL's front colour (the Practice orientation's front), every list's top kept. */
export function setPracticeFront(top: CubeColour, front: CubeColour, holding: CubeHolding): void {
  const next = holdingOf({ top, front });
  if (!next) return;
  keepTops(holding);
  setHolding(next);
}
