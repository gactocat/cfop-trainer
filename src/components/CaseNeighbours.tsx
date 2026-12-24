'use client';

import Link from '@/components/LocaleLink';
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
import { NeighbourIcon } from './ui';

// A case's figure: small, as the row is thin, but big enough to tell one
// case from another (an F2L case's cube takes less of its box than a last
// layer), kept the same size before it is drawn (the last layer is drawn
// after hydration).
const FIGURE = { f2l: 'size-11 shrink-0', oll: 'size-9 shrink-0', pll: 'size-9 shrink-0' } as const;
/** The last layer's size in pixels, as FIGURE's. */
const FIGURE_PX = 36;

/**
 * Links to the cases before and after this one, in a thin row of their own
 * between the Case and Algorithms panels (above the list, apart from the
 * case's step buttons): the previous at the left, the next at the right,
 * as their icons point, each with the case drawn small as its list's card
 * draws it (`figure`). They step through the list's selection (`selected`;
 * see caseNeighbours): the ends wrap round to the other end, and there are
 * no links when the selection is this case alone. Until the selection is
 * read (`selected` null: the prerendered page) the links are those of the
 * whole list, kept out of sight so they do not change in view.
 */
export function CaseNeighbours({ practice, caseId, selected, figure }: {
  practice: Practice;
  caseId: string;
  selected: ReadonlySet<string> | null;
  figure: (id: string, px: number) => ReactNode;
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
      className={`press-dim inline-flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-zinc-500 hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-zinc-400 dark:hover:text-zinc-100 ${side === 'next' ? 'flex-row-reverse' : ''}`}>
      <NeighbourIcon side={side} />
      <span aria-hidden className={FIGURE[practice]}>{figure(id, FIGURE_PX)}</span>
      <span translate="no">{name(id)}</span>
    </Link>
  );
  return (
    <nav data-ui="CaseNeighbours" aria-label={t('caseNav.label')}
      className={`flex items-center justify-between gap-1 px-1 text-sm ${selected ? '' : 'invisible'}`}>
      {previous ? link(previous, 'previous') : <span />}
      {next ? link(next, 'next') : <span />}
    </nav>
  );
}
