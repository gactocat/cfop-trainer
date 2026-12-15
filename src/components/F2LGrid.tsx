'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ALL_F2LS, F2L_CATEGORY_ORDER } from '@/data/f2l-definitions';
import { useF2LAlgorithms } from '@/hooks/useF2LAlgorithms';
import { useF2LRandomSelection } from '@/hooks/useF2LRandomSelection';
import { useMounted } from '@/hooks/useMounted';
import { useSelectionPresets } from '@/hooks/useSelectionPresets';
import { useT } from '@/hooks/useT';
import { F2L_PRESET_ALGORITHMS } from '@/data/f2l-preset-algorithms';
import { splitF2LAuf } from '@/lib/f2l-auf';
import { presetsUnlisted } from '@/lib/f2l-storage';
import type { MessageKey } from '@/i18n/messages';
import { f2lSelectionPresets } from '@/lib/f2l-selection-presets-store';
import { averageOfN, bestSeconds, formatSeconds } from '@/lib/stats';
import { ListHeaderActions } from './ListHeaderActions';
import { StopwatchIcon } from './ui';
import { F2L3DPlayer } from './F2L3DPlayer';
import { CaseMorph } from './PageTransition';
import { caseMorphName } from '@/lib/page-motion';
import { F2L_IDS, type F2LCategory, type F2LId } from '@/types/f2l';
import { selectionHaptic } from '@/lib/haptics';
import type { Auf } from '@/types/pll';

const CARD_CLASS =
  'press-shrink group flex flex-col h-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-surface p-2 sm:p-3 hover:border-zinc-400 dark:hover:border-zinc-600 transition-colors';

// Cards at least 10rem wide fill each row: two across on a phone held
// upright (360 to 500 px), more on wider screens. The case view inside is
// 144 px, which fits the narrowest card.
const GRID_CLASS = 'grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2 sm:gap-3';

const CATEGORY_KEYS: Record<F2LCategory, MessageKey> = {
  easy: 'f2l.category.easy',
  disconnected: 'f2l.category.disconnected',
  connected: 'f2l.category.connected',
  'corner-in-slot': 'f2l.category.corner-in-slot',
  'edge-in-slot': 'f2l.category.edge-in-slot',
  'pieces-in-slot': 'f2l.category.pieces-in-slot',
};

export function F2LGrid() {
  const { ready: algReady, all, starredFor } = useF2LAlgorithms();
  // Before a new list's presets are listed (the prerendered page, and while
  // the session is checked: AccountBoundary's preview), a card shows the
  // case as the list will have it, the first preset starred.
  const unlisted = !algReady || (all.length === 0 && presetsUnlisted());
  const shownFor = (id: Parameters<typeof starredFor>[0]): { auf: Auf; algorithm: string } | null => {
    const star = algReady ? starredFor(id) : null;
    if (star || !unlisted) return star;
    const first = splitF2LAuf(F2L_PRESET_ALGORITHMS[id][0]);
    return { auf: first.auf, algorithm: first.rest };
  };
  const selection = useF2LRandomSelection();
  const presets = useSelectionPresets(f2lSelectionPresets);
  const { t } = useT();
  const mounted = useMounted();
  const [selectionMode, setSelectionMode] = useState(false);
  // Checkboxes only render in selection mode (and after mount so SSR/hydration
  // markup matches — the store returns "all selected" only on the client).
  const showSelect = mounted && selectionMode;
  // Normal mode hides deselected cases; selection mode (and pre-mount, so the
  // SSR/hydration output matches) shows every case.
  const visibleFor = (items: typeof ALL_F2LS) =>
    mounted && !selectionMode ? items.filter((d) => selection.isSelected(d.id)) : items;

  const grouped = F2L_CATEGORY_ORDER.map((cat) => ({
    category: cat,
    items: ALL_F2LS.filter((d) => d.category === cat),
  }));

  const totalVisible = mounted && !selectionMode ? selection.count : ALL_F2LS.length;

  const statsFor = (f2lId: F2LId) => {
    const star = algReady ? starredFor(f2lId) : null;
    const times = star?.times ?? [];
    return {
      best: bestSeconds(times),
      ao5: averageOfN(times, 5),
    };
  };

  return (
    <div data-ui="F2LGrid" className="space-y-8">
      {/* The page title is in the header; Select and random practice sit beside it. */}
      <h1 className="sr-only">{t('f2l.grid.title')}</h1>
      <ListHeaderActions
        practice="f2l"
        info="list.f2l"
        total={F2L_IDS.length}
        selection={selection}
        presets={presets}
        selectionMode={selectionMode}
        onSelectionModeChange={setSelectionMode}
      />

      {mounted && !selectionMode && totalVisible === 0 && (
        <p className="text-sm text-zinc-500 py-6 text-center">{t('f2l.grid.noneSelected')}</p>
      )}

      {grouped.map(({ category, items }) => {
        const visible = visibleFor(items);
        if (visible.length === 0) return null;
        return (
        <section key={category}>
          <h2 className="text-sm font-medium text-zinc-600 dark:text-zinc-400 mb-3">
            {t(CATEGORY_KEYS[category])}
          </h2>
          <ul className={GRID_CLASS}>
            {visible.map((f2l) => {
              const shown = shownFor(f2l.id);
              const algForDisplay = shown?.algorithm ?? f2l.primaryAlg;
              const { best, ao5 } = statsFor(f2l.id);
              const isSelected = selection.isSelected(f2l.id);
              // In selection mode the whole card is the toggle (a checkbox
              // alone is too small a target on a phone), so it stops being a
              // link to the detail page until selection is done.
              const card = (
                <>
                    <div className="flex flex-wrap items-start justify-between gap-1 mb-2">
                      <span className="flex items-center gap-1.5 min-w-0">
                        {showSelect && (
                          <span
                            aria-hidden
                            className={`h-5 w-5 shrink-0 rounded border flex items-center justify-center text-xs font-bold ${
                              isSelected
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'border-zinc-400 dark:border-zinc-600'
                            }`}
                          >
                            {isSelected ? '✓' : ''}
                          </span>
                        )}
                        <span className="font-medium text-sm">
                          {t('common.f2lCase', { number: f2l.number })}
                        </span>
                      </span>
                      {/* The best time, as text: no fill, so it does not look like a button. */}
                      {best !== null && (
                        <span title={t('common.best')} className="inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums text-zinc-700 dark:text-zinc-200">
                          <StopwatchIcon className="size-3.5 text-zinc-400 dark:text-zinc-500" />
                          <span className="sr-only">{t('common.best')} </span>
                          {formatSeconds(best)}
                        </span>
                      )}
                    </div>
                    <div className="flex justify-center mb-2">
                      {/* Grows into the case's page when the card is opened (CaseMorph). */}
                      <CaseMorph name={caseMorphName('f2l', f2l.id)} className="w-[144px] h-[144px]">
                        <F2L3DPlayer
                          algorithm={algForDisplay}
                          setupAlg={f2l.setupAlg}
                          auf={shown?.auf ?? 'U0'}
                          flat
                          className="w-full h-full"
                        />
                      </CaseMorph>
                    </div>
                    {/* ao5 once there are five times; no dash before that. */}
                    {ao5 !== null && (
                      <div className="mt-auto pt-2 text-center text-[11px] text-zinc-500 font-mono">
                        ao5{' '}
                        <span className="text-zinc-700 dark:text-zinc-300">{formatSeconds(ao5)}</span>
                      </div>
                    )}
                </>
              );
              return (
                <li key={f2l.id} data-ui="F2LGrid.case">
                  {showSelect ? (
                    <div
                      role="checkbox"
                      aria-checked={isSelected}
                      aria-label={t('f2l.grid.includeInRandom', { number: f2l.number })}
                      tabIndex={0}
                      onClick={() => { selectionHaptic(); selection.toggle(f2l.id); }}
                      onKeyDown={(e) => {
                        if (e.key === ' ' || e.key === 'Enter') {
                          e.preventDefault();
                          selectionHaptic();
                          selection.toggle(f2l.id);
                        }
                      }}
                      className={`${CARD_CLASS} cursor-pointer select-none ${
                        isSelected
                          ? 'border-emerald-500 dark:border-emerald-500 ring-1 ring-emerald-500'
                          : 'opacity-50'
                      }`}
                    >
                      {card}
                    </div>
                  ) : (
                    <Link href={`/f2l/${f2l.id}`} className={CARD_CLASS}>
                      {card}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
        );
      })}
    </div>
  );
}
