'use client';

import { useSyncExternalStore } from 'react';
import {
  aufDisplayOf, f2lSlotOf, getSnapshot, getServerSnapshot, setAufDisplay, setF2LSlot, subscribe, update,
} from '@/lib/practice-settings-store';
import { practiceHolding, type F2LSlot } from '@/lib/f2l-slot';
import type { CubeHolding } from '@/lib/smart-cube/holding';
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
 * How a practice holds the cube: the Practice orientation, which F2L turns
 * so its slot's colours sit at its place (f2l-slot.ts).
 */
export function usePracticeHolding(practice: TrainerPractice): CubeHolding {
  const { holding } = useSmartCubeSettings();
  const { slot } = useF2LSlot();
  return practice === 'f2l' ? practiceHolding(holding, slot) : holding;
}
