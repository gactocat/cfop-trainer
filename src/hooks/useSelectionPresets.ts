'use client';

import { useSyncExternalStore } from 'react';
import type { SelectionPreset, SelectionPresetsStore } from '@/lib/selection-presets-store';

export interface UseSelectionPresetsResult<Id extends string> {
  presets: SelectionPreset<Id>[];
  save: (name: string, ids: Iterable<Id>) => SelectionPreset<Id>;
  update: (presetId: string, name: string, ids: Iterable<Id>) => void;
  remove: (presetId: string) => void;
  /** The set loaded or saved last on this list (see the store). */
  current: string | null;
  setCurrent: (presetId: string | null) => void;
}

export function useSelectionPresets<Id extends string>(
  store: SelectionPresetsStore<Id>,
): UseSelectionPresetsResult<Id> {
  const presets = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  const current = useSyncExternalStore(store.subscribe, store.getCurrent, store.getServerCurrent);
  return { presets, save: store.save, update: store.update, remove: store.remove, current, setCurrent: store.setCurrent };
}
