'use client';

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { useT } from '@/hooks/useT';
import { MOCK_COUNTS, mockSolves } from '@/lib/dev-mode/samples/cross-spread';
import { CrossSpread, type SpreadPlan } from './CrossSpread';
import { StatsStages } from './StatsStages';
import { FLOATING, LoaderArea, Segmented } from './ui';

// Mock-up for this branch's preview alone, never for main: /stats with made-up
// solves for everybody, signed in or not, opened at the Cross card, and at
// the window's foot the plans and how many solves there are, changed in
// place. ?plan=a|b|c|d|now and ?n=3|12|100|1200 open one of them.

type Shown = SpreadPlan | 'now';
const PLANS: readonly Shown[] = ['now', 'a', 'b', 'c', 'd'];
const CARD_OF = '[data-ui="StatsStages.cross"]';

function Mock() {
  const { locale } = useT();
  const ja = locale === 'ja';
  const [first] = useState(() => {
    const query = new URLSearchParams(window.location.search);
    const plan = PLANS.find((p) => p === query.get('plan')) ?? 'a';
    const count = MOCK_COUNTS.find((n) => String(n) === query.get('n')) ?? 100;
    return { plan, count };
  });
  const [plan, setPlan] = useState<Shown>(first.plan);
  const [count, setCount] = useState<number>(first.count);
  const all = useMemo(() => mockSolves(new Date()), []);
  const solves = useMemo(() => all.slice(0, count), [all, count]);

  // The card stays where it is in the window as what is over it grows or shrinks; at first it is brought there.
  const kept = useRef<number | null>(null);
  const keep = () => { kept.current = document.querySelector(CARD_OF)?.getBoundingClientRect().top ?? null; };
  useLayoutEffect(() => {
    const card = document.querySelector(CARD_OF);
    if (card && kept.current !== null) window.scrollBy(0, card.getBoundingClientRect().top - kept.current);
    kept.current = null;
  }, [plan, count]);
  useLayoutEffect(() => {
    const show = () => {
      const card = document.querySelector(CARD_OF);
      if (card) window.scrollBy({ top: card.getBoundingClientRect().top - 72, behavior: 'instant' });
    };
    show();
    // Again once the charts over it have their size, and the page its place after a load.
    const timers = [100, 400].map((ms) => window.setTimeout(show, ms));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, []);

  return (
    <>
      <div>
        <StatsStages solves={solves} level={2} crossChart={plan === 'now' ? undefined : (cross) => <CrossSpread cross={cross} plan={plan} />} />
        {/* The switches' own room, so the page's end can be read over them. */}
        <div aria-hidden className="h-24" />
      </div>
      <div data-ui="CrossSpreadMock" className={`${FLOATING} fixed inset-x-0 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-40 mx-auto flex w-fit max-w-[calc(100%-1rem)] flex-wrap items-center justify-center gap-item p-item`}>
        <Segmented label={ja ? '案' : 'Plan'} value={plan} onChange={(next) => { keep(); setPlan(next); }}
          options={PLANS.map((value) => ({ value, label: value === 'now' ? (ja ? '今' : 'Now') : value.toUpperCase() }))} />
        <Segmented label={ja ? 'ソルブの数' : 'Solves'} value={String(count)} onChange={(next) => { keep(); setCount(Number(next)); }}
          options={MOCK_COUNTS.map((n) => ({ value: String(n), label: String(n) }))} />
      </div>
    </>
  );
}

export function CrossSpreadMock() {
  // The solves are counted back from today, on the device.
  return useMounted() ? <Mock /> : <LoaderArea page loader="size-6 text-[#43bd89]" delayed />;
}
