'use client';

import Link from '@/components/LocaleLink';
import { useEffect, useRef, type ReactNode } from 'react';
import { getF2LDefinition } from '@/data/f2l-definitions';
import { getOLLDefinition } from '@/data/oll-definitions';
import { getPllDefinition } from '@/data/pll-definitions';
import { useRouter } from '@/hooks/useAppNavigation';
import { useT } from '@/hooks/useT';
import { caseNeighbours } from '@/lib/case-order';
import type { F2LId } from '@/types/f2l';
import type { OLLId } from '@/types/oll';
import type { PllId } from '@/types/pll';
import type { Practice } from '@/types/practice';
import { NEIGHBOUR_LINK, NeighbourIcon } from './ui';

// A case's figure: small, as the row is thin, but big enough to tell one
// case from another (an F2L case's cube takes less of its box than a last
// layer), kept the same size before it is drawn (the last layer is drawn
// after hydration).
const FIGURE = { f2l: 'size-11 shrink-0', oll: 'size-9 shrink-0', pll: 'size-9 shrink-0' } as const;
/** How far out of sight Next.js already fetches a link's page. */
const LINKS_AHEAD = '200px';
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
  const router = useRouter();
  const nav = useRef<HTMLElement>(null);
  const known = selected !== null;
  // Next.js fetches the pages of all links in sight ahead, a few requests at a
  // time, the last to ask first: the neighbours, pressed most here, came after
  // the practice's and the header's, some ten round trips on. Asked for by
  // name they are first, their routes now and the rest once every link is in
  // line: Next.js puts a link there as it comes into sight, so once this row
  // has (and all told of it in the same frame). The same requests in another order.
  useEffect(() => {
    if (!known || !nav.current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = () => { for (const id of [previous, next]) if (id) router.prefetch(`/${practice}/${id}`); };
    ask();
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      seen.disconnect();
      timer = setTimeout(ask);
    }, { rootMargin: LINKS_AHEAD });
    seen.observe(nav.current);
    return () => { seen.disconnect(); clearTimeout(timer); };
  }, [known, practice, previous, next, router]);
  if (!previous && !next) return null;
  const name = (id: string) => practice === 'pll' ? getPllDefinition(id as PllId)?.name ?? id
    : practice === 'oll' ? getOLLDefinition(id as OLLId)?.name ?? id
    : t('common.f2lCase', { number: getF2LDefinition(id as F2LId)?.number ?? id });
  const link = (id: string, side: 'previous' | 'next') => (
    <Link href={`/${practice}/${id}`} data-nav={side === 'previous' ? 'back' : undefined}
      aria-label={t(side === 'previous' ? 'caseNav.previous' : 'caseNav.next', { name: name(id) })}
      className={`${NEIGHBOUR_LINK} ${side === 'next' ? 'flex-row-reverse' : ''}`}>
      <NeighbourIcon side={side} />
      <span aria-hidden className={FIGURE[practice]}>{figure(id, FIGURE_PX)}</span>
      <span translate="no">{name(id)}</span>
    </Link>
  );
  return (
    <nav ref={nav} data-ui="CaseNeighbours" aria-label={t('caseNav.label')}
      className={`flex items-center justify-between gap-pair px-pair text-read ${selected ? '' : 'invisible'}`}>
      {previous ? link(previous, 'previous') : <span />}
      {next ? link(next, 'next') : <span />}
    </nav>
  );
}
