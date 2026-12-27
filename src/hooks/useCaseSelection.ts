'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { useCaseLabels } from '@/hooks/useCaseLabels';
import { useMounted } from '@/hooks/useMounted';
import type { createRandomSelectionStore } from '@/lib/random-selection-store';
import { setCaseView } from '@/lib/case-view-store';
import type { Practice } from '@/types/practice';

export interface CaseSelection<Id extends string> {
  ready: boolean;
  /** The cases the list shows and Random practises: the chosen label's as they are now, every case, or the selected cases, which have no label (every case while there are none, also with none stored). */
  selected: Set<Id>;
  count: number;
  isSelected: (id: Id) => boolean;
  /** The selected cases as stored, kept while a label's, or every case, is shown: all of them until some are left out, none after a Deselect all. */
  picked: Set<Id>;
  /** Select these without a label, and show them; the label chosen before stays as it is. */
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
    const { chosen, all } = useCaseLabels(practice);
    // Store snapshots differ between server and client, so `ready` must flip
    // only after hydration (a `typeof window` check would mismatch the SSR markup).
    const ready = useMounted();
    const shown = chosen?.ids;
    return useMemo(() => {
      const selected = shown ? new Set(shown as readonly Id[]) : all || (ready && picked.size === 0) ? every : picked;
      return {
        ready, selected, picked, count: selected.size,
        isSelected: (id) => selected.has(id),
        replace: (list) => { setCaseView(practice, null); mutate(() => new Set(list)); },
      };
    }, [ready, shown, all, picked]);
  };
}
