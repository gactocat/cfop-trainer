'use client';

import { useSyncExternalStore } from 'react';
import {
  aufDisplayOf, f2lSlotOf, getSnapshot, getServerSnapshot, setAufDisplay, setF2LSlot, subscribe, update,
} from '@/lib/practice-settings-store';
import type { Practice } from '@/types/practice';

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

/** Where the F2L list and case pages draw a case's pair, and the way to change it. */
export function useF2LSlot() {
  const { settings } = usePracticeSettings();
  return { slot: f2lSlotOf(settings), setSlot: setF2LSlot };
}
