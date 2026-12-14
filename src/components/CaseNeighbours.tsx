'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { getF2LDefinition } from '@/data/f2l-definitions';
import { getOLLDefinition } from '@/data/oll-definitions';
import { getPllDefinition } from '@/data/pll-definitions';
import { useT } from '@/hooks/useT';
import { caseNeighbours } from '@/lib/case-order';
import type { F2LId } from '@/types/f2l';
import type { OLLId } from '@/types/oll';
import type { PllId } from '@/types/pll';
import type { Practice } from '@/types/practice';

// A case's figure: big enough to tell one case from another (an F2L case's
// cube takes less of its box than a last layer), kept the same size before
// it is drawn (the last layer is drawn after hydration).
const FIGURE = { f2l: 'size-16 shrink-0', oll: 'size-14 shrink-0', pll: 'size-14 shrink-0' } as const;

/**
 * Links to the cases before and after this one at the foot of its page,
 * each with the case drawn small as its list's card draws it (`figure`).
 * They step through the list's selection (`selected`; see caseNeighbours):
 * one link at either end, none when the selection is this case alone.
 * Centred, so a lone link does not sit in a corner. Until the selection is
 * read (`selected` null: the prerendered page) the links are those of the
 * whole list, kept out of sight so they do not change in view.
 */
export function CaseNeighbours({ practice, caseId, selected, figure }: {
  practice: Practice;
  caseId: string;
  selected: ReadonlySet<string> | null;
  figure: (id: string) => ReactNode;
}) {
  const { t } = useT();
  const { previous, next } = caseNeighbours(practice, caseId, selected);
  if (!previous && !next) return null;
  const name = (id: string) => practice === 'pll' ? getPllDefinition(id as PllId)?.name ?? id
    : practice === 'oll' ? getOLLDefinition(id as OLLId)?.name ?? id
    : t('common.f2lCase', { number: getF2LDefinition(id as F2LId)?.number ?? id });
  const link = (id: string, side: 'previous' | 'next') => (
    <Link href={`/${practice}/${id}`} data-nav={side === 'previous' ? 'back' : undefined}
      aria-label={t(side === 'previous' ? 'caseNav.previous' : 'caseNav.next', { name: name(id) })}
      className={`press-dim inline-flex items-center gap-2 rounded-lg px-1.5 py-1 text-zinc-500 hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-zinc-400 dark:hover:text-zinc-100 ${side === 'next' ? 'flex-row-reverse' : ''}`}>
      <span aria-hidden>{side === 'previous' ? '←' : '→'}</span>
      <span aria-hidden className={FIGURE[practice]}>{figure(id)}</span>
      <span translate="no">{name(id)}</span>
    </Link>
  );
  return (
    <nav data-ui="CaseNeighbours" aria-label={t('caseNav.label')}
      className={`flex items-center justify-center gap-3 pt-2 text-sm ${selected ? '' : 'invisible'}`}>
      {previous && link(previous, 'previous')}
      {previous && next && <span aria-hidden className="h-6 w-px bg-zinc-300 dark:bg-zinc-700" />}
      {next && link(next, 'next')}
    </nav>
  );
}
