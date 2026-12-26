'use client';

import { useEffect, useRef, useState } from 'react';
import type { CaseSelection } from '@/hooks/useCaseSelection';
import { getCaseViews, setCaseView } from '@/lib/case-view-store';
import type { Practice } from '@/types/practice';

interface Before { view: string | null; picked: ReadonlySet<string>; shown: ReadonlySet<string> }
const same = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((id) => b.has(id));

/**
 * A list's Select mode. It starts with the cases shown ticked (a chosen
 * set's, as they are then: the set does not follow the ticks). Left, the list
 * shows what was ticked, unless nothing was changed, or the last thing done
 * with the ticks was to put them in a set or take them out (`filed`): they
 * were ticked for that, so the list goes back to what it showed.
 */
export function useSelectMode<Id extends string>(practice: Practice, selection: CaseSelection<Id>) {
  const [before, setBefore] = useState<Before | null>(null);
  const filed = useRef<ReadonlySet<string> | null>(null);
  const { selected, picked, replace } = selection;
  const leave = (from: Before) => {
    if (filed.current !== selected && !same(selected, from.shown)) return;
    replace(from.picked as ReadonlySet<Id>);
    setCaseView(practice, from.view);
  };
  // Left by a move to another page: the same.
  const last = useRef<() => void>(() => {});
  useEffect(() => { last.current = () => { if (before) leave(before); }; });
  useEffect(() => () => last.current(), []);
  return {
    selecting: before !== null,
    setSelecting: (on: boolean) => {
      if (on === (before !== null)) return;
      if (before) { leave(before); setBefore(null); return; }
      setBefore({ view: getCaseViews()[practice] ?? null, picked, shown: selected });
      filed.current = null;
      replace(selected);
    },
    onFiled: () => { filed.current = selected; },
  };
}
