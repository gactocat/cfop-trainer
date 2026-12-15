import { ALL_F2LS, F2L_CATEGORY_ORDER } from '@/data/f2l-definitions';
import { ALL_OLLS } from '@/data/oll-definitions';
import { ALL_PLLS } from '@/data/pll-definitions';
import type { OLLCategory } from '@/types/oll';
import type { PllCategory } from '@/types/pll';
import type { Practice } from '@/types/practice';

// The lists' groups, in the order the lists show them (PllGrid, OLLGrid, F2LGrid).
export const PLL_CATEGORY_ORDER: PllCategory[] = ['epll', 'cpll', 'ec-pll'];
export const OLL_CATEGORY_ORDER: OLLCategory[] = ['dot-case', 'square-shapes', 'lightning-shapes', 'fish-shapes', 'knight-move-shapes', 'ocll', 'all-corners-oriented', 'awkward-shapes', 'p-shapes', 't-shapes', 'c-shapes', 'w-shapes', 'l-shapes', 'line-shapes'];

function inListOrder<C extends string>(cases: readonly { id: string; category: C }[], order: readonly C[]): string[] {
  return order.flatMap((category) => cases.filter((c) => c.category === category).map((c) => c.id));
}

/** Every case's id in the order its list shows it, group by group. */
const LIST_ORDER: Record<Practice, string[]> = {
  pll: inListOrder(ALL_PLLS, PLL_CATEGORY_ORDER),
  oll: inListOrder(ALL_OLLS, OLL_CATEGORY_ORDER),
  f2l: inListOrder(ALL_F2LS, F2L_CATEGORY_ORDER),
};

/**
 * The cases before and after this one, in its list's order, among the cases
 * the list shows: its selection (a loaded set is one), when this case is in
 * it; else every case, as with nothing selected. The ends wrap round: the
 * first case's previous is the last, the last's next the first (with two
 * cases both are the other one). Both null when the selection holds this
 * case alone.
 */
export function caseNeighbours(practice: Practice, caseId: string, selected: ReadonlySet<string> | null): { previous: string | null; next: string | null } {
  const all = LIST_ORDER[practice];
  const ids = selected?.has(caseId) ? all.filter((id) => selected.has(id)) : all;
  const i = ids.indexOf(caseId);
  const n = ids.length;
  if (i < 0 || n < 2) return { previous: null, next: null };
  return { previous: ids[(i - 1 + n) % n], next: ids[(i + 1) % n] };
}
