'use client';

import Link from '@/components/LocaleLink';
import { ALL_PLLS } from '@/data/pll-definitions';
import { useAlgorithms } from '@/hooks/useAlgorithms';
import { usePllRandomSelection } from '@/hooks/usePllRandomSelection';
import { useMounted } from '@/hooks/useMounted';
import { useCaseSets } from '@/hooks/useCaseSets';
import { useSelectMode } from '@/hooks/useSelectMode';
import { useT } from '@/hooks/useT';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { presetsUnlisted } from '@/lib/storage';
import type { MessageKey } from '@/i18n/messages';
import { averageOfN, bestSeconds } from '@/lib/stats';
import { ListHeaderActions } from './ListHeaderActions';
import { CaseSetBar, EmptySet } from './CaseSetBar';
import { CaseSetMarks } from './CaseSetMarks';
import { CaseMorph } from './PageTransition';
import { caseMorphName } from '@/lib/page-motion';
import { CaseCardStats } from './CaseCardStats';
import { PllLLView } from './PllLLView';
import { PLL_CATEGORY_ORDER } from '@/lib/case-order';
import { PLL_IDS, type Auf, type PllCategory, type PllId } from '@/types/pll';
import { selectionHaptic } from '@/lib/haptics';

const CARD_CLASS =
  'press-shrink group flex flex-col h-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-surface p-2 sm:p-3 hover:border-zinc-400 dark:hover:border-zinc-600 transition-colors';

// Cards at least 10rem wide fill each row: two across on a phone held
// upright (360 to 500 px), more on wider screens. The case view inside is
// 144 px, which fits the narrowest card.
const GRID_CLASS = 'grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2 sm:gap-3';

const CATEGORY_KEYS: Record<PllCategory, MessageKey> = {
  epll: 'pll.category.epll',
  cpll: 'pll.category.cpll',
  'ec-pll': 'pll.category.ec-pll',
};


export function PllGrid() {
  const { ready: algReady, all, starredFor } = useAlgorithms();
  // Before a new list's presets are listed (the prerendered page, and while
  // the session is checked: AccountBoundary's preview), a card shows the
  // case as the list will have it, the first preset starred.
  const unlisted = !algReady || (all.length === 0 && presetsUnlisted());
  const shownFor = (id: Parameters<typeof starredFor>[0]): { auf: Auf; algorithm: string } | null => {
    const star = algReady ? starredFor(id) : null;
    if (star || !unlisted) return star;
    const first = splitAuf(PRESET_ALGORITHMS[id][0]);
    return { auf: first.auf, algorithm: first.rest };
  };
  const selection = usePllRandomSelection();
  const { sets, chosen } = useCaseSets('pll');
  const { t } = useT();
  const mounted = useMounted();
  const { selecting: selectionMode, setSelecting: setSelectionMode, onFiled } = useSelectMode('pll', selection);
  // Checkboxes only render in selection mode (and after mount so SSR/hydration
  // markup matches — the store returns "all selected" only on the client).
  const showSelect = mounted && selectionMode;
  // Normal mode hides deselected cases; selection mode (and pre-mount) shows
  // every case.
  const visibleFor = (items: typeof ALL_PLLS) =>
    mounted && !selectionMode ? items.filter((p) => selection.isSelected(p.id)) : items;

  const grouped = PLL_CATEGORY_ORDER.map((cat) => ({
    category: cat,
    items: ALL_PLLS.filter((p) => p.category === cat),
  }));

  const totalVisible = mounted && !selectionMode ? selection.count : ALL_PLLS.length;

  // Card stats come from the starred algorithm's recorded times.
  const statsFor = (pllId: PllId) => {
    const star = algReady ? starredFor(pllId) : null;
    const times = star?.times ?? [];
    return {
      best: bestSeconds(times),
      ao5: averageOfN(times, 5),
    };
  };

  return (
    <div data-ui="PllGrid" className="space-y-8">
      {/* The page title is in the header; Select and random practice sit beside it. */}
      <h1 className="sr-only">{t('pll.grid.title')}</h1>
      <ListHeaderActions
        practice="pll"
        info="list.pll"
        total={PLL_IDS.length}
        selection={selection}
        selectionMode={selectionMode}
        onSelectionModeChange={setSelectionMode}
        onFiled={onFiled}
      />
      {!selectionMode && <CaseSetBar practice="pll" total={PLL_IDS.length} picked={selection.picked.size} />}

      {mounted && !selectionMode && totalVisible === 0 && (chosen ? <EmptySet practice="pll" className="py-6" /> : (
        <p className="text-sm text-zinc-500 py-6 text-center">{t('pll.grid.noneSelected')}</p>
      ))}

      {grouped.map(({ category, items }) => {
        const visible = visibleFor(items);
        if (visible.length === 0) return null;
        return (
        <section key={category}>
          <h2 className="text-sm font-medium text-zinc-600 dark:text-zinc-400 mb-3">
            {t(CATEGORY_KEYS[category])}
          </h2>
          <ul className={GRID_CLASS}>
            {visible.map((pll) => {
              const shown = shownFor(pll.id);
              const { best, ao5 } = statsFor(pll.id);
              const displayAuf = shown?.auf ?? 'U0';
              const isSelected = selection.isSelected(pll.id);
              // In selection mode the whole card is the toggle (a checkbox
              // alone is too small a target on a phone), so it stops being a
              // link to the detail page until selection is done.
              const card = (
                <>
                    <div className="flex h-5 items-center justify-between gap-1 mb-2">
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
                        <span className="font-medium text-sm">{pll.name}</span>
                      </span>
                      {mounted && <CaseSetMarks sets={sets} caseId={pll.id} />}
                    </div>
                    <div className="flex justify-center mb-2">
                      {/* Grows into the case's page when the card is opened (CaseMorph). */}
                      <CaseMorph name={caseMorphName('pll', pll.id)}><PllLLView pllId={pll.id} auf={displayAuf} algorithm={shown?.algorithm} size={144} /></CaseMorph>
                    </div>
                    <CaseCardStats best={best} ao5={ao5} />
                </>
              );
              return (
                <li key={pll.id} data-ui="PllGrid.case">
                  {showSelect ? (
                    <div
                      role="checkbox"
                      aria-checked={isSelected}
                      aria-label={t('pll.grid.includeInRandom', { name: pll.name })}
                      tabIndex={0}
                      onClick={() => { selectionHaptic(); selection.toggle(pll.id); }}
                      onKeyDown={(e) => {
                        if (e.key === ' ' || e.key === 'Enter') {
                          e.preventDefault();
                          selectionHaptic();
                          selection.toggle(pll.id);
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
                    <Link href={`/pll/${pll.id}`} className={CARD_CLASS}>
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
