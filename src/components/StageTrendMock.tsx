'use client';

import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { useT } from '@/hooks/useT';
import type { SampleSet } from '@/lib/dev-mode/sample-data';
import { MOCK_SPANS, mockSolves, type MockSpan } from '@/lib/dev-mode/samples/stage-trend';
import type { RecordFacts } from '@/lib/solve/record-facts';
import type { Solve } from '@/lib/solve/solve-analysis';
import { StageTrend, type TrendUnit } from './StageTrend';
import { RecogTrend } from './StatsStages';
import { FLOATING, Segmented } from './ui';

// Mock-up for this branch's preview alone, never for main: /stats with
// made-up solves for everybody, signed in or not, opened at the stages'
// chart, and under the header the forms to compare, changed in place.
// ?plan=now|a|b, ?unit=time|share and ?n=5w|3m|15m open one of them.

const PLANS = ['now', 'a', 'b'] as const;
const UNITS = ['time', 'share'] as const;
interface Choice { plan: (typeof PLANS)[number]; unit: TrendUnit; span: MockSpan }

const FIRST: Choice = { plan: 'a', unit: 'time', span: '5w' };
let choice: Choice | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
function getChoice(): Choice {
  if (choice) return choice;
  const query = new URLSearchParams(window.location.search);
  choice = {
    plan: PLANS.find((p) => p === query.get('plan')) ?? FIRST.plan,
    unit: UNITS.find((u) => u === query.get('unit')) ?? FIRST.unit,
    span: MOCK_SPANS.find((n) => n === query.get('n')) ?? FIRST.span,
  };
  return choice;
}
const choose = (next: Partial<Choice>) => {
  choice = { ...getChoice(), ...next };
  listeners.forEach((listener) => listener());
};
const useChoice = () => useSyncExternalStore(subscribe, getChoice, () => FIRST);

// --- The solves, in place of developer mode's sample (usePastSolves, useStatsSolves)

let made: Record<MockSpan, { set: SampleSet }> | null = null;
const factsById = new Map<string, RecordFacts>();
function getSet(): { set: SampleSet } {
  if (!made) {
    const spans = mockSolves(new Date());
    // ?slow=3: three times as slow, for figures over a minute.
    const slow = Number(new URLSearchParams(window.location.search).get('slow')) || 1;
    for (const { record, facts } of spans['15m']) {
      const stages = facts!.stages?.map((s) => ({ ...s, ms: s.ms * slow, recognitionMs: s.recognitionMs * slow, executionMs: s.executionMs * slow }));
      factsById.set(record.id, stages ? { ...facts!, stages } : facts!);
    }
    const set = (solves: Solve[]) => ({ set: { solves: solves.map((s) => s.record), practiceTimes: [] } });
    made = { '5w': set(spans['5w']), '3m': set(spans['3m']), '15m': set(spans['15m']) };
  }
  return made[getChoice().span];
}
const WAITING = { set: null };
export const useMockSet = (): { set: SampleSet | null } => useSyncExternalStore<{ set: SampleSet | null }>(subscribe, getSet, () => WAITING);
export const mockFacts = (id: string): RecordFacts | undefined => factsById.get(id);

// --- The chart, and the switches

/** The chart chosen, in the stages' panel. */
export function MockTrend({ solves }: { solves: readonly Solve[] }) {
  const { plan, unit } = useChoice();
  return plan === 'now' ? <RecogTrend solves={solves} /> : <StageTrend solves={solves} shape={plan === 'a' ? 'bars' : 'area'} unit={unit} />;
}

const CHART = '[data-ui="StageTrend"], [data-ui="StatsStages.recog"]';
const BAR = '[data-ui="StageTrendMock"]';

export function StageTrendMock() {
  const { locale } = useT();
  const ja = locale === 'ja';
  const { plan, unit, span } = useChoice();
  // The chart stays where it is in the window as what is over it grows or shrinks; at first it is brought there.
  const kept = useRef<number | null>(null);
  const change = (next: Partial<Choice>) => {
    kept.current = document.querySelector(CHART)?.getBoundingClientRect().top ?? null;
    choose(next);
  };
  useLayoutEffect(() => {
    const chart = document.querySelector(CHART);
    if (chart && kept.current !== null) window.scrollBy({ top: chart.getBoundingClientRect().top - kept.current, behavior: 'instant' });
    kept.current = null;
  }, [plan, unit, span]);
  useLayoutEffect(() => {
    let touched = false;
    const stop = () => { touched = true; };
    const show = () => {
      const chart = document.querySelector(CHART);
      const bar = document.querySelector(BAR);
      if (chart && bar && !touched) window.scrollBy({ top: chart.getBoundingClientRect().top - bar.getBoundingClientRect().bottom - 8, behavior: 'instant' });
    };
    show();
    // Again once the charts over it have their size, and the page its place after a load.
    const timers = [100, 400, 900].map((ms) => window.setTimeout(show, ms));
    const events = ['pointerdown', 'wheel', 'touchstart', 'keydown'] as const;
    events.forEach((name) => window.addEventListener(name, stop, { passive: true }));
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      events.forEach((name) => window.removeEventListener(name, stop));
    };
  }, []);

  return (
    <div data-ui="StageTrendMock" className={`${FLOATING} fixed inset-x-0 top-[calc(var(--app-header)+0.25rem)] z-10 mx-auto flex w-fit max-w-[calc(100%-1rem)] flex-wrap items-center justify-center gap-pair p-pair`}>
      <Segmented label={ja ? '案' : 'Plan'} value={plan} onChange={(next) => change({ plan: next })}
        options={PLANS.map((value) => ({ value, label: value === 'now' ? (ja ? '今' : 'Now') : value.toUpperCase() }))} />
      <Segmented label={ja ? '縦' : 'Height'} value={unit} onChange={(next) => change({ unit: next })}
        options={[{ value: 'time' as const, label: ja ? '秒' : 's', disabled: plan === 'now' }, { value: 'share' as const, label: '%', disabled: plan === 'now' }]} />
      <Segmented label={ja ? '記録の量' : 'Solves'} value={span} onChange={(next) => change({ span: next })}
        options={[{ value: '5w' as const, label: ja ? '5 週' : '5 wk' }, { value: '3m' as const, label: ja ? '3 か月' : '3 mo' }, { value: '15m' as const, label: ja ? '15 か月' : '15 mo' }]} />
    </div>
  );
}
