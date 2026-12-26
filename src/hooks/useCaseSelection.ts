'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { useCaseSets } from '@/hooks/useCaseSets';
import { useMounted } from '@/hooks/useMounted';
import type { createRandomSelectionStore } from '@/lib/random-selection-store';
import { setCaseView } from '@/lib/case-view-store';
import type { Practice } from '@/types/practice';

export interface CaseSelection<Id extends string> {
  ready: boolean;
  /** The cases the list shows and Random practises: the chosen set's as it is now, every case, or those picked by hand (all, until some are left out). */
  selected: Set<Id>;
  count: number;
  isSelected: (id: Id) => boolean;
  /** The cases picked by hand, kept while a set, or every case, is shown. */
  picked: Set<Id>;
  // Picking by hand starts from what is shown and leaves the chosen set as it is.
  toggle: (id: Id) => void;
  selectAll: () => void;
  clear: () => void;
  replace: (ids: Iterable<Id>) => void;
}

/** A list's selection (usePllRandomSelection, useOLLRandomSelection, useF2LRandomSelection). */
export function createCaseSelectionHook<Id extends string>(
  practice: Practice, ids: readonly Id[],
  { getSnapshot, getServerSnapshot, subscribe, mutate }: Pick<ReturnType<typeof createRandomSelectionStore<Id>>, 'getSnapshot' | 'getServerSnapshot' | 'subscribe' | 'mutate'>,
) {
  const every = new Set(ids);
  return function useCaseSelection(): CaseSelection<Id> {
    const picked = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
    const { chosen, all } = useCaseSets(practice);
    // Store snapshots differ between server and client, so `ready` must flip
    // only after hydration (a `typeof window` check would mismatch the SSR markup).
    const ready = useMounted();
    const shown = chosen?.ids;
    return useMemo(() => {
      const selected = shown ? new Set(shown as readonly Id[]) : all ? every : picked;
      const pick = (next: Set<Id>) => { setCaseView(practice, null); mutate(() => next); };
      return {
        ready, selected, picked, count: selected.size,
        isSelected: (id) => selected.has(id),
        toggle: (id) => {
          const next = new Set(selected);
          if (!next.delete(id)) next.add(id);
          pick(next);
        },
        selectAll: () => pick(new Set(ids)),
        clear: () => pick(new Set()),
        replace: (list) => pick(new Set(list)),
      };
    }, [ready, shown, all, picked]);
  };
}
