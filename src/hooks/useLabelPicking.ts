'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CaseSelection } from '@/hooks/useCaseSelection';
import { useCaseLabels, useOpenedWithCases, type CaseLabels } from '@/hooks/useCaseLabels';
import { track } from '@/lib/analytics';
import { labelSort, type LabelSort } from '@/lib/case-labels';
import { ALL_CASES } from '@/lib/case-view-store';
import { putInSamples } from '@/lib/prototype-label-samples';
import type { Practice } from '@/types/practice';

/** The cases selected without a label, where a label's id would be. */
export const SELECTED = 'selected';
/** How picking was opened: the button beside the label menu, the button in a list with no cases, or a new label. */
export type PickingFrom = 'menu' | 'empty' | 'new';

/** Select all or Deselect all, as it is taken back: only the cases it changed, so later presses stay. */
interface Bulk { target: string; ids: readonly string[]; within: boolean }

export interface LabelPicking {
  labels: CaseLabels;
  /** The label whose cases are being chosen, by its id, or SELECTED; null: the list as it is. */
  target: string | null;
  /** The target's cases. */
  checked: ReadonlySet<string>;
  /** The cases selected without a label. */
  selected: ReadonlySet<string>;
  /** There are some, but not all, or they are being chosen: they have a row in the menu. */
  hasSelected: boolean;
  /** The list shows the selected cases. */
  showsSelected: boolean;
  start: (target: string, from: PickingFrom) => void;
  stop: () => void;
  /** Chosen in the menu above the list: a label's id, ALL_CASES or SELECTED. */
  show: (view: string) => void;
  /** An own label deleted: a list showing it shows every case. */
  removed: (labelId: string) => void;
  toggle: (id: string) => void;
  all: () => void;
  none: () => void;
  undo: (() => void) | null;
}

const cards = () => [...document.querySelectorAll<HTMLElement>('[data-case]')];
/** Where the list comes into sight: under the header and, while cases are chosen, the bar stuck to it. */
const headerEnd = () => (document.querySelector('[data-ui="AppHeader"]')?.getBoundingClientRect().bottom ?? 0)
  + (document.querySelector<HTMLElement>('[data-ui="LabelPickingBar"]')?.offsetHeight ?? 0);
/** A card kept in place stands at least this far under them. */
const CLEAR = 8;

/**
 * The list keeps its place while the row above it grows or shrinks and cards
 * come and go: of the cards on screen, the first still there (and clear of the
 * header) stays where it was, or as little lower as clears the bar that came
 * over the list. At the page's top it stays at the top, unless other cards
 * came in above.
 */
function useListPlace() {
  const before = useRef<{ clear: number; top: number; first: string | undefined; seen: { id: string; at: number }[] } | null>(null);
  useLayoutEffect(() => {
    const was = before.current;
    if (!was) return;
    before.current = null;
    const now = new Map(cards().map((card) => [card.dataset.case!, card]));
    if (was.top <= 0 && now.keys().next().value === was.first) return;
    const clear = headerEnd();
    const kept = was.seen.filter(({ id }) => now.has(id));
    const by = kept.find(({ at }) => at >= was.clear) ?? kept[0];
    if (by) window.scrollBy({ top: now.get(by.id)!.getBoundingClientRect().top - (by.at >= was.clear ? Math.max(by.at, clear + CLEAR) : by.at), behavior: 'instant' });
  });
  return () => {
    const all = cards();
    const clear = headerEnd();
    before.current = {
      clear,
      top: window.scrollY,
      first: all[0]?.dataset.case,
      seen: all.map((card) => ({ id: card.dataset.case!, box: card.getBoundingClientRect() }))
        .filter(({ box }) => box.bottom > clear && box.top < window.innerHeight).map(({ id, box }) => ({ id, at: box.top })),
    };
  };
}

/**
 * Choosing which cases have a label: the list shows every case with a box,
 * ticked for the label's, and each press is saved. The label is also what the
 * list shows, so it is what stays once this is done. The same for the cases
 * selected without a label; left with none, the list shows what it did before
 * (every case, if that was those selected).
 */
export function useLabelPicking<Id extends string>(practice: Practice, selection: CaseSelection<Id>, ids: readonly Id[]): LabelPicking {
  useOpenedWithCases(practice);
  const labels = useCaseLabels(practice);
  // Prototype only.
  useEffect(() => { if (labels.ready) putInSamples(practice, labels); }, [practice, labels]);
  const [session, setSession] = useState<{ target: string; view: string | null; bulk: Bulk[] } | null>(null);
  const keepPlace = useListPlace();
  const { chosen } = labels;
  // Over once the list shows something else, chosen in another tab (or All, as one opens it on a label still empty).
  const target = session && session.target === (chosen?.id ?? (labels.all ? ALL_CASES : SELECTED)) ? session.target : null;
  const selected: ReadonlySet<string> = selection.picked;
  // While they are chosen, none are none; else the list then shows every case.
  const checked: ReadonlySet<string> = target === SELECTED ? selected : selection.selected;
  // None and all are the same: nothing is selected. As prerendered, too.
  const some = selection.ready && selected.size > 0 && selected.size < ids.length;
  const hasSelected = some || target === SELECTED;

  const leave = () => { if (session && target === SELECTED && checked.size === 0) labels.choose(session.view); };
  // Left by a move to another page: the same.
  const last = useRef<() => void>(() => {});
  useEffect(() => { last.current = leave; });
  useEffect(() => () => last.current(), []);

  const put = (cases: readonly string[], within: boolean) => {
    if (!chosen) {
      const next = new Set(selection.picked);
      for (const id of cases as readonly Id[]) { if (within) next.add(id); else next.delete(id); }
      selection.replace(next);
      return;
    }
    labels.put(chosen.id, cases, within);
    track('case_label_changed', { practice, label: labelSort(chosen) as Exclude<LabelSort, '2look'>, change: within ? 'added' : 'removed', cases: cases.length, from: 'list' });
  };
  const many = (cases: readonly string[], within: boolean) => {
    if (!target || cases.length === 0) return;
    put(cases, within);
    setSession((now) => now && { ...now, bulk: [...now.bulk, { target, ids: cases, within }] });
  };
  const undoable = session?.bulk.findLast((bulk) => bulk.target === target) ?? null;
  return {
    labels, target, checked, selected, hasSelected, showsSelected: hasSelected && !chosen && !labels.all,
    start: (next, from) => {
      if (next === target) return;
      keepPlace();
      setSession((now) => ({ ...(target && now ? now : { view: chosen?.id ?? (labels.all || !some ? ALL_CASES : null), bulk: [] }), target: next }));
      labels.choose(next === SELECTED ? null : next);
      const label = labels.labels.find((one) => one.id === next);
      track('case_label_picking_opened', { practice, label: next === SELECTED ? 'selected' : label ? labelSort(label) as Exclude<LabelSort, '2look'> : 'own', from });
    },
    stop: () => { keepPlace(); leave(); setSession(null); },
    show: (view) => {
      keepPlace();
      setSession(null);
      labels.choose(view === SELECTED ? null : view);
    },
    removed: (labelId) => { if (chosen?.id === labelId) { keepPlace(); setSession(null); labels.choose(ALL_CASES); } },
    toggle: (id) => { if (target) put([id], !checked.has(id)); },
    all: () => many(ids.filter((id) => !checked.has(id)), true),
    none: () => many([...checked], false),
    undo: undoable && (() => {
      put(undoable.ids, !undoable.within);
      setSession((now) => now && { ...now, bulk: now.bulk.filter((bulk) => bulk !== undoable) });
    }),
  };
}
