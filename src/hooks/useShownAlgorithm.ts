'use client';

import { useSyncExternalStore } from 'react';
import { F2L_PRESET_ALGORITHMS } from '@/data/f2l-preset-algorithms';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { useMounted } from '@/hooks/useMounted';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { splitF2LAuf } from '@/lib/f2l-auf';
import * as f2lStore from '@/lib/f2l-storage';
import * as ollStore from '@/lib/oll-storage';
import * as pllStore from '@/lib/storage';
import type { F2LId } from '@/types/f2l';
import type { OLLId } from '@/types/oll';
import type { Auf, PllId } from '@/types/pll';

// The algorithm a case is drawn with wherever its list's picture is: the
// starred one. Before a new list's presets are listed (the prerendered page,
// and while the session is checked: AccountBoundary's preview), the case as
// the list will have it, the first preset starred.
//
// Only read here: a picture (on Stats, in the catalog) does not list the
// presets, which is written to the account. The lists do (useAlgorithms).

type Shown = { auf: Auf; algorithm: string } | null;

interface Store<R> {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => R[];
  getServerSnapshot: () => R[];
  presetsUnlisted: () => boolean;
}

function useShown<Id, R extends { auf: Auf; algorithm: string; isStarred: boolean }>(
  store: Store<R>,
  caseOf: (record: R) => Id,
  first: (id: Id) => { auf: Auf; rest: string },
): (id: Id) => Shown {
  const records = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  const ready = useMounted();
  const unlisted = !ready || (records.length === 0 && store.presetsUnlisted());
  return (id) => {
    const star = ready ? records.find((record) => record.isStarred && caseOf(record) === id) : undefined;
    if (star || !unlisted) return star ?? null;
    const { auf, rest } = first(id);
    return { auf, algorithm: rest };
  };
}

export const useShownPll = () => useShown(pllStore, (record) => record.pllId, (id: PllId) => splitAuf(PRESET_ALGORITHMS[id][0]));
export const useShownOLL = () => useShown(ollStore, (record) => record.ollId, (id: OLLId) => splitAuf(OLL_PRESET_ALGORITHMS[id][0]));
export const useShownF2L = () => useShown(f2lStore, (record) => record.f2lId, (id: F2LId) => splitF2LAuf(F2L_PRESET_ALGORITHMS[id][0]));
