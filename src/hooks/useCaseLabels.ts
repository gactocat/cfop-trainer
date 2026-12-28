'use client';

import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { usePersistence } from '@/hooks/usePersistence';
import { isDataLoaded } from '@/lib/persistence';
import type { Translator } from '@/hooks/useT';
import { caseLabels, LEARNED, LEARNING, type CaseLabel } from '@/lib/case-labels';
import { ALL_CASES, getCaseViews, getServerCaseViews, setCaseView, subscribeCaseViews } from '@/lib/case-view-store';
import { f2lSelectionPresets } from '@/lib/f2l-selection-presets-store';
import { ollSelectionPresets } from '@/lib/oll-selection-presets-store';
import { pllSelectionPresets } from '@/lib/pll-selection-presets-store';
import type { LabelLook, SelectionPresetsStore } from '@/lib/selection-presets-store';
import type { Practice } from '@/types/practice';

/** Each list's labels. The ids are the practice's own, checked by its store as they are read. */
const STORES = { f2l: f2lSelectionPresets, oll: ollSelectionPresets, pll: pllSelectionPresets } as unknown as Record<Practice, SelectionPresetsStore<string>>;

/** A label's name: a built-in one's in the reader's language, an own one's as it was typed. */
export const labelName = (label: CaseLabel, t: Translator['t']) => (label.id === LEARNING ? t('labels.learning') : label.id === LEARNED ? t('labels.learned') : label.name);

export interface CaseLabels {
  /** The device's or the account's data is read: the labels have their cases, and `chosen` is what is chosen. */
  ready: boolean;
  /** Learning and Learned, the 2-look one, the user's own; none has a case until the saved data is read. */
  labels: CaseLabel[];
  /** The one whose cases the list shows and Random deals, as it is now; null: every case (`all`), or those selected without a label. */
  chosen: CaseLabel | null;
  all: boolean;
  /** A label's id, ALL_CASES, or null: the cases selected without a label. */
  choose: (view: string | null) => void;
  put: (labelId: string, ids: Iterable<string>, within: boolean) => void;
  /** The new label's id. */
  create: (name: string, look: LabelLook, ids: Iterable<string>) => string;
  edit: (labelId: string, name: string, look: LabelLook) => void;
  remove: (labelId: string) => void;
}

export function useCaseLabels(practice: Practice): CaseLabels {
  const store = STORES[practice];
  const records = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  const views = useSyncExternalStore(subscribeCaseViews, getCaseViews, getServerCaseViews);
  const state = usePersistence();
  // In the browser only: a build without accounts is a guest's on the server too.
  const ready = useMounted() && isDataLoaded(state);
  const view = ready ? views[practice] : undefined;
  const labels = useMemo(() => caseLabels(practice, records), [practice, records]);
  return useMemo(() => ({
    ready,
    labels,
    // One deleted since (or another account's) leaves the list as with none chosen.
    chosen: view === undefined ? null : labels.find((label) => label.id === view) ?? null,
    all: view === ALL_CASES,
    choose: (next) => setCaseView(practice, next),
    put: store.put,
    create: (name, look, ids) => store.save(name, ids, look).id,
    edit: store.edit,
    remove: store.remove,
  }), [ready, labels, view, practice, store]);
}

/**
 * For a list and its Random, as they are opened: a chosen label without a case
 * gives way to every case, for good (on this device), before anything is
 * drawn. Only then, and once the labels are read: one chosen or emptied while
 * the screen is open stays.
 */
export function useOpenedWithCases(practice: Practice): void {
  const { ready, chosen, choose } = useCaseLabels(practice);
  const opened = useRef(false);
  useLayoutEffect(() => {
    if (!ready || opened.current) return;
    opened.current = true;
    if (chosen?.ids.length === 0) choose(ALL_CASES);
  }, [ready, chosen, choose]);
}
