'use client';

import { ALL_PLLS } from '@/data/pll-definitions';
import { useAlgorithms } from '@/hooks/useAlgorithms';
import { usePllRandomSelection } from '@/hooks/usePllRandomSelection';
import { useMounted } from '@/hooks/useMounted';
import { useCaseLabels } from '@/hooks/useCaseLabels';
import { useLabelPicking } from '@/hooks/useLabelPicking';
import { useT } from '@/hooks/useT';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { presetsUnlisted } from '@/lib/storage';
import type { MessageKey } from '@/i18n/messages';
import { averageOfN, bestSeconds } from '@/lib/stats';
import { ListHeaderActions } from './ListHeaderActions';
import { ListTools } from './ListTools';
import { NoCases } from './CaseLabelMarks';
import { CaseMorph } from './PageTransition';
import { caseMorphName } from '@/lib/page-motion';
import { CaseCard } from './CaseCard';
import { PllLLView } from './PllLLView';
import { PLL_CATEGORY_ORDER } from '@/lib/case-order';
import { PLL_IDS, type Auf, type PllCategory, type PllId } from '@/types/pll';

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
  const { labels } = useCaseLabels('pll');
  const { t } = useT();
  const mounted = useMounted();
  const picking = useLabelPicking('pll', selection, PLL_IDS);
  // While the cases of a label are chosen, every case is shown, with a box.
  const choosing = mounted && picking.target !== null;
  // Else the ones the list shows; before mount every case, as prerendered.
  const visibleFor = (items: typeof ALL_PLLS) =>
    mounted && !choosing ? items.filter((p) => selection.isSelected(p.id)) : items;

  const grouped = PLL_CATEGORY_ORDER.map((cat) => ({
    category: cat,
    items: ALL_PLLS.filter((p) => p.category === cat),
  }));

  const totalVisible = mounted && !choosing ? selection.count : ALL_PLLS.length;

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
      {/* The page title is in the header. */}
      <h1 className="sr-only">{t('pll.grid.title')}</h1>
      <ListHeaderActions
        practice="pll"
        info="list.pll"
        picking={picking}
      />
      <ListTools practice="pll" total={PLL_IDS.length} picking={picking} />

      {mounted && !choosing && totalVisible === 0 && <NoCases picking={picking} />}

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
              return (
                <CaseCard key={pll.id} ui="PllGrid.case" caseId={pll.id} name={pll.name} href={`/pll/${pll.id}`}
                  labels={mounted ? labels : null} choosing={choosing} picked={picking.checked.has(pll.id)} onToggle={() => picking.toggle(pll.id)}
                  best={best} ao5={ao5}
                  // Grows into the case's page when the card is opened (CaseMorph).
                  figure={<CaseMorph name={caseMorphName('pll', pll.id)}><PllLLView pllId={pll.id} auf={displayAuf} algorithm={shown?.algorithm} size={144} /></CaseMorph>} />
              );
            })}
          </ul>
        </section>
        );
      })}
    </div>
  );
}
