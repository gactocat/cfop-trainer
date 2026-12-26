'use client';

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useCaseSets } from '@/hooks/useCaseSets';
import { useSetsPrototype, useSetWords } from '@/hooks/useSetWords';
import { selectionHaptic } from '@/lib/haptics';
import type { Practice } from '@/types/practice';
import { SetMark } from './CaseSetMarks';
import { ShowSetMenu } from './CaseSetMenus';

const CHIP = 'relative inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-600';
const REST = 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800';
const CHOSEN = 'border-zinc-800 bg-zinc-800 text-white dark:border-zinc-200 dark:bg-zinc-200 dark:text-zinc-900';

/**
 * What a list shows, as a row of chips under the header: every case, the
 * cases picked by hand (once some are left out), Learning, Learned, the
 * 2-look set and the user's own, each with its count. They scroll sideways;
 * the button at the row's end has them all in a menu, where they are edited
 * and made. The row is prerendered empty, as tall as it will be, so the
 * cards do not move when the sets are read.
 */
export function CaseSetBar({ practice, total, picked }: { practice: Practice; total: number; picked: number }) {
  const { t, setName } = useSetWords();
  const { picker } = useSetsPrototype();
  const { ready, sets, chosen, all, choose } = useCaseSets(practice);
  const strip = useRef<HTMLDivElement>(null);
  const view = chosen?.id ?? (all || picked >= total ? 'all' : 'picked');
  // The chosen chip is in sight, also when the page comes back.
  useLayoutEffect(() => {
    const [row, chip] = [strip.current, strip.current?.querySelector<HTMLElement>('[aria-checked="true"]')];
    if (!row || !chip) return;
    const [a, b] = [row.getBoundingClientRect(), chip.getBoundingClientRect()];
    if (b.left < a.left) row.scrollLeft -= a.left - b.left + 8;
    else if (b.right > a.right - 24) row.scrollLeft += b.right - a.right + 32;
  }, [view, ready]);
  if (picker === 'menu') return null;
  const byHand = picked < total;
  const chip = (key: string, mark: ReactNode, name: string, count: number, next: string | null) => {
    const on = key === view;
    return (
      <button key={key} type="button" role="radio" aria-checked={on} data-set={key} title={name}
        onClick={() => { if (!on) selectionHaptic(); choose(next); }} className={`${CHIP} ${on ? CHOSEN : REST}`}>
        {mark}
        <span className="max-w-44 truncate">{name}</span>
        <span className={`text-xs font-normal tabular-nums ${on ? 'opacity-75' : 'text-zinc-500 dark:text-zinc-400'}`}>{count}</span>
      </button>
    );
  };
  return (
    <div data-ui="CaseSetBar" className="mb-5! flex h-8 items-center gap-2 [:root[data-sets-menu]_&]:hidden">
      {ready && (
        <>
          {/* It fades at its end, so a chip cut there is seen to go on. */}
          <div ref={strip} role="radiogroup" aria-label={t('sets.show')} className="-ml-4 flex min-w-0 flex-1 gap-1.5 overflow-x-auto overscroll-x-contain pr-6 pl-4 [mask-image:linear-gradient(to_right,#000_calc(100%-1.5rem),transparent)] [scrollbar-width:none]">
            {chip('all', null, t('sets.all'), total, byHand ? 'all' : null)}
            {byHand && chip('picked', null, t('sets.picked'), picked, null)}
            {sets.map((set) => chip(set.id, <SetMark look={set} onChosen={view === set.id} />, setName(set), set.ids.length, set.id))}
          </div>
          <ShowSetMenu practice={practice} total={total} picked={picked} trigger="chips" />
        </>
      )}
    </div>
  );
}

/** In place of the cards, or of a practice's cube, with the chosen set empty: how cases come into it. */
export function EmptySet({ practice, className = '' }: { practice: Practice; className?: string }) {
  const { t, setName } = useSetWords();
  const { chosen } = useCaseSets(practice);
  if (!chosen) return null;
  return (
    <div data-ui="EmptySet" className={`mx-auto flex max-w-sm flex-col items-center gap-2 text-center ${className}`}>
      <SetMark look={chosen} />
      <p className="max-w-full break-words text-sm font-medium">{t('sets.empty', { name: setName(chosen) })}</p>
      <p className="text-balance text-sm text-zinc-500 dark:text-zinc-400">{t('sets.empty.hint', { add: t('sets.add') })}</p>
    </div>
  );
}

/** Beside a random practice's title: the mark and name of the set it draws from. */
export function PractisedSet({ practice }: { practice: Practice }) {
  const { setName } = useSetWords();
  const { chosen } = useCaseSets(practice);
  if (!chosen) return null;
  const name = setName(chosen);
  return (
    <span data-ui="PractisedSet" title={name} className="flex min-w-0 items-center gap-1 text-sm text-zinc-500 dark:text-zinc-400">
      <SetMark look={chosen} />
      <span className="sr-only sm:not-sr-only sm:max-w-40 sm:truncate">{name}</span>
    </span>
  );
}
