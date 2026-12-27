'use client';

import { useEffect } from 'react';
import { ALL_F2LS, F2L_CATEGORY_ORDER } from '@/data/f2l-definitions';
import { useF2LAlgorithms } from '@/hooks/useF2LAlgorithms';
import { useF2LRandomSelection } from '@/hooks/useF2LRandomSelection';
import { useMounted } from '@/hooks/useMounted';
import { useCaseLabels } from '@/hooks/useCaseLabels';
import { useLabelPicking } from '@/hooks/useLabelPicking';
import { useT } from '@/hooks/useT';
import { F2L_PRESET_ALGORITHMS } from '@/data/f2l-preset-algorithms';
import { splitF2LAuf } from '@/lib/f2l-auf';
import { presetsUnlisted } from '@/lib/f2l-storage';
import type { MessageKey } from '@/i18n/messages';
import { warmLitCube } from '@/lib/lit-cube';
import { averageOfN, bestSeconds } from '@/lib/stats';
import { ListHeaderActions } from './ListHeaderActions';
import { ListTools } from './ListTools';
import { NoCases } from './CaseLabelMarks';
import { CaseCard } from './CaseCard';
import { F2L3DPlayer } from './F2L3DPlayer';
import { CaseMorph } from './PageTransition';
import { caseMorphName } from '@/lib/page-motion';
import { F2L_IDS, type F2LCategory, type F2LId } from '@/types/f2l';
import type { Auf } from '@/types/pll';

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
  const { labels } = useCaseLabels('f2l');
  const { t } = useT();
  const mounted = useMounted();
  // A case's page draws its card's picture in the light at once (F2L3DPlayer's flatUntilDrawn).
  useEffect(warmLitCube, []);
  const picking = useLabelPicking('f2l', selection, F2L_IDS);
  // While the cases of a label are chosen, every case is shown, with a box.
  const choosing = mounted && picking.target !== null;
  // Else the ones the list shows; before mount every case, as prerendered.
  const visibleFor = (items: typeof ALL_F2LS) =>
    mounted && !choosing ? items.filter((d) => selection.isSelected(d.id)) : items;

  const grouped = F2L_CATEGORY_ORDER.map((cat) => ({
    category: cat,
    items: ALL_F2LS.filter((d) => d.category === cat),
  }));

  const totalVisible = mounted && !choosing ? selection.count : ALL_F2LS.length;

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
      {/* The page title is in the header. */}
      <h1 className="sr-only">{t('f2l.grid.title')}</h1>
      <ListHeaderActions
        practice="f2l"
        info="list.f2l"
        picking={picking}
      />
      <ListTools practice="f2l" total={F2L_IDS.length} picking={picking} />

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
            {visible.map((f2l) => {
              const shown = shownFor(f2l.id);
              const algForDisplay = shown?.algorithm ?? f2l.primaryAlg;
              const { best, ao5 } = statsFor(f2l.id);
              return (
                <CaseCard key={f2l.id} ui="F2LGrid.case" caseId={f2l.id} name={t('common.f2lCase', { number: f2l.number })} href={`/f2l/${f2l.id}`}
                  labels={mounted ? labels : null} choosing={choosing} picked={picking.checked.has(f2l.id)} onToggle={() => picking.toggle(f2l.id)}
                  best={best} ao5={ao5}
                  // Grows into the case's page when the card is opened (CaseMorph).
                  figure={(
                    <CaseMorph name={caseMorphName('f2l', f2l.id)} className="w-[144px] h-[144px]">
                      <F2L3DPlayer
                        algorithm={algForDisplay}
                        setupAlg={f2l.setupAlg}
                        auf={shown?.auf ?? 'U0'}
                        flat
                        className="w-full h-full"
                      />
                    </CaseMorph>
                  )} />
              );
            })}
          </ul>
        </section>
        );
      })}
    </div>
  );
}
