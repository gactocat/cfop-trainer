'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { usePersistence } from '@/hooks/usePersistence';
import { caseSets, type CaseSet } from '@/lib/case-sets';
import { ALL_CASES, getCaseViews, getServerCaseViews, setCaseView, subscribeCaseViews } from '@/lib/case-view-store';
import { f2lSelectionPresets } from '@/lib/f2l-selection-presets-store';
import { ollSelectionPresets } from '@/lib/oll-selection-presets-store';
import { pllSelectionPresets } from '@/lib/pll-selection-presets-store';
import type { SelectionPresetsStore, SetLook } from '@/lib/selection-presets-store';
import type { Practice } from '@/types/practice';

/** Each list's sets. The ids are the practice's own, checked by its store as they are read. */
export const CASE_SET_STORES = { f2l: f2lSelectionPresets, oll: ollSelectionPresets, pll: pllSelectionPresets } as unknown as Record<Practice, SelectionPresetsStore<string>>;

export interface CaseSets {
  /** False until the saved data is read: every set is then empty and none is chosen. */
  ready: boolean;
  /** Learning and Learned, the 2-look one, the user's own. */
  sets: CaseSet[];
  /** The one the list shows and Random practises, as it is now; null: every case (`all`), or those picked by hand. */
  chosen: CaseSet | null;
  all: boolean;
  /** A set's id, ALL_CASES, or null: the cases picked by hand. */
  choose: (view: string | null) => void;
  put: (setId: string, ids: Iterable<string>, within: boolean) => void;
  create: (name: string, look: SetLook, ids: Iterable<string>) => void;
  edit: (setId: string, name: string, look: SetLook) => void;
  remove: (setId: string) => void;
}

export function useCaseSets(practice: Practice): CaseSets {
  const store = CASE_SET_STORES[practice];
  const records = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  const views = useSyncExternalStore(subscribeCaseViews, getCaseViews, getServerCaseViews);
  const { mode } = usePersistence();
  // In the browser only: a build without accounts is a guest's on the server too.
  const ready = useMounted() && (mode === 'guest' || mode === 'account');
  const view = ready ? views[practice] : undefined;
  const sets = useMemo(() => caseSets(practice, records), [practice, records]);
  return useMemo(() => ({
    ready, sets,
    // One deleted since (or another account's) leaves the list as with none chosen.
    chosen: view === undefined ? null : sets.find((set) => set.id === view) ?? null,
    all: view === ALL_CASES,
    choose: (next) => setCaseView(practice, next),
    put: store.put,
    create: (name, look, ids) => { store.save(name, ids, look); },
    edit: store.edit,
    remove: store.remove,
  }), [ready, sets, view, practice, store]);
}
