'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ALL_OLLS } from '@/data/oll-definitions';
import { useOLLAlgorithms } from '@/hooks/useOLLAlgorithms';
import { useOLLRandomSelection } from '@/hooks/useOLLRandomSelection';
import { useMounted } from '@/hooks/useMounted';
import { useSelectionPresets } from '@/hooks/useSelectionPresets';
import { useT } from '@/hooks/useT';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { presetsUnlisted } from '@/lib/oll-storage';
import type { MessageKey } from '@/i18n/messages';
import { ollSelectionPresets } from '@/lib/oll-selection-presets-store';
import { averageOfN, bestSeconds, formatSeconds } from '@/lib/stats';
import { ListHeaderActions } from './ListHeaderActions';
import { CaseMorph } from './PageTransition';
import { caseMorphName } from '@/lib/page-motion';
import { StopwatchIcon } from './ui';
import { OLLLLView } from './OLLLLView';
import { OLL_CATEGORY_ORDER } from '@/lib/case-order';
import { OLL_IDS, type OLLCategory, type OLLId } from '@/types/oll';
import { selectionHaptic } from '@/lib/haptics';
import type { Auf } from '@/types/pll';

const CARD_CLASS =
  'press-shrink group flex flex-col h-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-surface p-2 sm:p-3 hover:border-zinc-400 dark:hover:border-zinc-600 transition-colors';

// Cards at least 10rem wide fill each row: two across on a phone held
// upright (360 to 500 px), more on wider screens. The case view inside is
// 144 px, which fits the narrowest card.
const GRID_CLASS = 'grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2 sm:gap-3';

const CATEGORY_KEYS: Record<OLLCategory, MessageKey> = {
  'dot-case': 'oll.category.dot-case',
  'square-shapes': 'oll.category.square-shapes',
  'lightning-shapes': 'oll.category.lightning-shapes',
  'fish-shapes': 'oll.category.fish-shapes',
  'knight-move-shapes': 'oll.category.knight-move-shapes',
  'ocll': 'oll.category.ocll',
  'all-corners-oriented': 'oll.category.all-corners-oriented',
  'awkward-shapes': 'oll.category.awkward-shapes',
  'p-shapes': 'oll.category.p-shapes',
  't-shapes': 'oll.category.t-shapes',
  'c-shapes': 'oll.category.c-shapes',
  'w-shapes': 'oll.category.w-shapes',
  'l-shapes': 'oll.category.l-shapes',
  'line-shapes': 'oll.category.line-shapes',
};

export function OLLGrid() {
  const { ready: algReady, all, starredFor } = useOLLAlgorithms();
  // Before a new list's presets are listed (the prerendered page, and while
  // the session is checked: AccountBoundary's preview), a card shows the
  // case as the list will have it, the first preset starred.
  const unlisted = !algReady || (all.length === 0 && presetsUnlisted());
  const shownFor = (id: Parameters<typeof starredFor>[0]): { auf: Auf; algorithm: string } | null => {
    const star = algReady ? starredFor(id) : null;
    if (star || !unlisted) return star;
    const first = splitAuf(OLL_PRESET_ALGORITHMS[id][0]);
    return { auf: first.auf, algorithm: first.rest };
  };
  const selection = useOLLRandomSelection();
  const presets = useSelectionPresets(ollSelectionPresets);
  const { t } = useT();
  const mounted = useMounted();
  const [selectionMode, setSelectionMode] = useState(false);
  // Checkboxes only render in selection mode (and after mount so SSR/hydration
  // markup matches — the store returns "all selected" only on the client).
  const showSelect = mounted && selectionMode;
  // Normal mode hides deselected cases; selection mode (and pre-mount) shows
  // every case.
  const visibleFor = (items: typeof ALL_OLLS) =>
    mounted && !selectionMode ? items.filter((p) => selection.isSelected(p.id)) : items;

  const grouped = OLL_CATEGORY_ORDER.map((cat) => ({
    category: cat,
    items: ALL_OLLS.filter((p) => p.category === cat),
  }));

  const totalVisible = mounted && !selectionMode ? selection.count : ALL_OLLS.length;

  // Card stats come from the starred algorithm's recorded times.
  const statsFor = (ollId: OLLId) => {
    const star = algReady ? starredFor(ollId) : null;
    const times = star?.times ?? [];
    return {
      best: bestSeconds(times),
      ao5: averageOfN(times, 5),
    };
  };

  return (
    <div data-ui="OLLGrid" className="space-y-8">
      {/* The page title is in the header; Select and random practice sit beside it. */}
      <h1 className="sr-only">{t('oll.grid.title')}</h1>
      <ListHeaderActions
        practice="oll"
        info="list.oll"
        total={OLL_IDS.length}
        selection={selection}
        presets={presets}
        selectionMode={selectionMode}
        onSelectionModeChange={setSelectionMode}
      />

      {mounted && !selectionMode && totalVisible === 0 && (
        <p className="text-sm text-zinc-500 py-6 text-center">{t('oll.grid.noneSelected')}</p>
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
            {visible.map((oll) => {
              const shown = shownFor(oll.id);
              const { best, ao5 } = statsFor(oll.id);
              const displayAuf = shown?.auf ?? 'U0';
              const isSelected = selection.isSelected(oll.id);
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
                        <span className="font-medium text-sm">{oll.name}</span>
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
                      <CaseMorph name={caseMorphName('oll', oll.id)}><OLLLLView ollId={oll.id} auf={displayAuf} algorithm={shown?.algorithm} size={144} /></CaseMorph>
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
                <li key={oll.id} data-ui="OLLGrid.case">
                  {showSelect ? (
                    <div
                      role="checkbox"
                      aria-checked={isSelected}
                      aria-label={t('oll.grid.includeInRandom', { name: oll.name })}
                      tabIndex={0}
                      onClick={() => { selectionHaptic(); selection.toggle(oll.id); }}
                      onKeyDown={(e) => {
                        if (e.key === ' ' || e.key === 'Enter') {
                          e.preventDefault();
                          selectionHaptic();
                          selection.toggle(oll.id);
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
                    <Link href={`/oll/${oll.id}`} className={CARD_CLASS}>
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
