'use client';

import { useMemo, useState } from 'react';
import { SELECTED, type LabelPicking } from '@/hooks/useLabelPicking';
import type { CaseLabels } from '@/hooks/useCaseLabels';
import { ALL_CASES } from '@/lib/case-view-store';
import { PLL_IDS } from '@/types/pll';
import { LABELS } from './sample';

/**
 * The lists' labels as a specimen has them: chosen, picked, made and deleted
 * as in a list, in this component's state and nowhere else. `view` is what is
 * shown at first ('all' or a label's id), `picking` whether its cases are being chosen.
 */
export function usePickingSample(view: string, picking = false): LabelPicking {
  const [labels, setLabels] = useState([...LABELS]);
  const [shown, setShown] = useState(view === 'all' ? ALL_CASES : view);
  const [target, setTarget] = useState<string | null>(picking ? view : null);
  const [before, setBefore] = useState<readonly string[] | null>(null);
  return useMemo(() => {
    const chosen = labels.find((label) => label.id === shown) ?? null;
    const put = (id: string, ids: Iterable<string>, within: boolean) => {
      const cases = new Set(ids);
      setLabels((all) => all.map((label) => (label.id !== id ? label : { ...label, ids: within ? [...new Set([...label.ids, ...cases])] : label.ids.filter((one) => !cases.has(one)) })));
    };
    const its: CaseLabels = {
      ready: true, labels, chosen, all: shown === ALL_CASES, choose: (next) => setShown(next ?? ALL_CASES), put,
      create: (name, look, ids) => {
        const id = `new-${labels.length}`;
        setLabels((all) => [...all, { id, kind: 'own', name, ids: [...ids], ...look } as (typeof all)[number]]);
        return id;
      },
      edit: (id, name, look) => setLabels((all) => all.map((label) => (label.id === id ? { ...label, name, ...look } as typeof label : label))),
      remove: (id) => setLabels((all) => all.filter((label) => label.id !== id)),
    };
    const many = (within: boolean) => {
      if (!chosen) return;
      setBefore(chosen.ids);
      put(chosen.id, PLL_IDS, within);
    };
    return {
      labels: its, target, checked: new Set(chosen?.ids ?? PLL_IDS), selected: new Set<string>(), hasSelected: target === SELECTED, showsSelected: false,
      start: (next) => { setTarget(next); setShown(next); }, stop: () => {}, show: setShown, removed: () => setShown(ALL_CASES),
      toggle: (id) => { if (chosen) put(chosen.id, [id], !chosen.ids.includes(id)); }, all: () => many(true), none: () => many(false),
      undo: before && chosen ? () => { setLabels((all) => all.map((label) => (label.id === chosen.id ? { ...label, ids: before } : label))); setBefore(null); } : null,
    };
  }, [labels, shown, target, before]);
}
