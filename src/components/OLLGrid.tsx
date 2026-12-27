'use client';

import { ALL_OLLS } from '@/data/oll-definitions';
import { useOLLAlgorithms } from '@/hooks/useOLLAlgorithms';
import { useOLLRandomSelection } from '@/hooks/useOLLRandomSelection';
import { useMounted } from '@/hooks/useMounted';
import { useCaseLabels } from '@/hooks/useCaseLabels';
import { useLabelPicking } from '@/hooks/useLabelPicking';
import { useT } from '@/hooks/useT';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { presetsUnlisted } from '@/lib/oll-storage';
import type { MessageKey } from '@/i18n/messages';
import { averageOfN, bestSeconds } from '@/lib/stats';
import { ListHeaderActions } from './ListHeaderActions';
import { ListTools } from './ListTools';
import { NoCases } from './CaseLabelMarks';
import { CaseMorph } from './PageTransition';
import { caseMorphName } from '@/lib/page-motion';
import { CaseCard } from './CaseCard';
import { OLLLLView } from './OLLLLView';
import { OLL_CATEGORY_ORDER } from '@/lib/case-order';
import { OLL_IDS, type OLLCategory, type OLLId } from '@/types/oll';
import type { Auf } from '@/types/pll';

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
  const { labels } = useCaseLabels('oll');
  const { t } = useT();
  const mounted = useMounted();
  const picking = useLabelPicking('oll', selection, OLL_IDS);
  // While the cases of a label are chosen, every case is shown, with a box.
  const choosing = mounted && picking.target !== null;
  // Else the ones the list shows; before mount every case, as prerendered.
  const visibleFor = (items: typeof ALL_OLLS) =>
    mounted && !choosing ? items.filter((p) => selection.isSelected(p.id)) : items;

  const grouped = OLL_CATEGORY_ORDER.map((cat) => ({
    category: cat,
    items: ALL_OLLS.filter((p) => p.category === cat),
  }));

  const totalVisible = mounted && !choosing ? selection.count : ALL_OLLS.length;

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
      {/* The page title is in the header. */}
      <h1 className="sr-only">{t('oll.grid.title')}</h1>
      <ListHeaderActions
        practice="oll"
        info="list.oll"
        picking={picking}
      />
      <ListTools practice="oll" total={OLL_IDS.length} picking={picking} />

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
            {visible.map((oll) => {
              const shown = shownFor(oll.id);
              const { best, ao5 } = statsFor(oll.id);
              const displayAuf = shown?.auf ?? 'U0';
              return (
                <CaseCard key={oll.id} ui="OLLGrid.case" caseId={oll.id} name={oll.name} href={`/oll/${oll.id}`}
                  labels={mounted ? labels : null} choosing={choosing} picked={picking.checked.has(oll.id)} onToggle={() => picking.toggle(oll.id)}
                  best={best} ao5={ao5}
                  // Grows into the case's page when the card is opened (CaseMorph).
                  figure={<CaseMorph name={caseMorphName('oll', oll.id)}><OLLLLView ollId={oll.id} auf={displayAuf} algorithm={shown?.algorithm} size={144} /></CaseMorph>} />
              );
            })}
          </ul>
        </section>
        );
      })}
    </div>
  );
}
