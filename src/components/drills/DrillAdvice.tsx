'use client';

import Link from '@/components/LocaleLink';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { F2L_DEFINITIONS } from '@/data/f2l-definitions';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { adviceHref, drillAdvice, recentCubeSolves, type Advice, type AdviceDrill, type AdviceInput } from '@/lib/drills/weakness';
import { getSnapshot as getOllAlgorithms, getServerSnapshot as getOllServer, subscribe as subscribeOll } from '@/lib/oll-storage';
import { factsOf, getFactsServerVersion, getFactsVersion, requestFacts, subscribeFacts } from '@/lib/solve/stats-client';
import { getSnapshot as getF2LAlgorithms, getServerSnapshot as getF2LServer, subscribe as subscribeF2L } from '@/lib/f2l-storage';
import { getSnapshot as getPllAlgorithms, getServerSnapshot as getPllServer, subscribe as subscribePll } from '@/lib/storage';
import { getSolvesServerSnapshot, getSolvesSnapshot, subscribeSolves } from '@/lib/solve-store';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import type { F2LId } from '@/types/f2l';
import { Icon } from '../ui';

// The Drills group's first line (developer mode only, as the group is): the
// drill the user's own records point to, with the figure behind it, read by
// lib/drills/weakness.ts from this device's or the account's smart cube
// solves and practice times. Its place is kept while they load.

const TITLE: Record<AdviceDrill, MessageKey> = {
  'cross-plan': 'drills.cross.title',
  auf: 'drills.auf.title',
  'alg-repeat': 'drills.reps.title',
  'f2l-lookahead': 'drills.lookahead.title',
  'f2l-slots': 'drills.slots.title',
  'pll-2side': 'drills.twoSide.title',
};

const getCfopSolves = () => getSolvesSnapshot('cfop');

/** Each case's times, its algorithms together. */
function timesByCase<R extends { times: readonly { seconds: number; recordedAt: string }[] }>(records: readonly R[], caseOf: (r: R) => string) {
  const out: Record<string, { seconds: number; recordedAt: string }[]> = {};
  for (const record of records) (out[caseOf(record)] ??= []).push(...record.times);
  return out;
}

/** A mean, rounded to the millisecond as the app writes averages. */
const seconds = (ms: number) => formatSolveTime(ms, { average: true });
const oneDecimal = (n: number) => (Math.round(n * 10) / 10).toFixed(1);

export function DrillAdvice({ drills }: { drills: readonly { id: string; href: string }[] }) {
  const { t } = useT();
  const solves = useSyncExternalStore(subscribeSolves, getCfopSolves, getSolvesServerSnapshot);
  const pll = useSyncExternalStore(subscribePll, getPllAlgorithms, getPllServer);
  const f2l = useSyncExternalStore(subscribeF2L, getF2LAlgorithms, getF2LServer);
  const oll = useSyncExternalStore(subscribeOll, getOllAlgorithms, getOllServer);
  const loading = solves.status === 'loading';
  // The cross's fewest moves are searched for in the Stats page's worker, and come in after the rest.
  const recent = useMemo(() => (loading ? [] : recentCubeSolves(solves.solves, new Date())), [loading, solves.solves]);
  useEffect(() => { if (drills.some((d) => d.id === 'cross-plan')) requestFacts(recent); }, [recent, drills]);
  const factsVersion = useSyncExternalStore(subscribeFacts, getFactsVersion, getFactsServerVersion);
  const result = useMemo(() => {
    if (loading) return null;
    void factsVersion;
    const crossFewest = new Map(recent.flatMap((r) => {
      const fewest = factsOf(r.id)?.crossFewest;
      return fewest === undefined ? [] : [[r.id, fewest] as const];
    }));
    const input: AdviceInput = {
      solves: recent,
      pllTimes: timesByCase(pll, (r) => r.pllId),
      f2lTimes: timesByCase(f2l, (r) => r.f2lId),
      ollTimes: timesByCase(oll, (r) => r.ollId),
      crossFewest,
      available: new Set(drills.map((d) => d.id)),
      now: new Date(),
    };
    return drillAdvice(input);
  }, [loading, recent, pll, f2l, oll, drills, factsVersion]);
  const hrefOf = (drill: AdviceDrill) => drills.find((d) => d.id === drill)?.href ?? '/';

  const reason = (advice: Advice): string => {
    if (advice.drill === 'alg-repeat') {
      return t('drills.advice.repPractice', {
        set: advice.set.toUpperCase(),
        cases: t('drills.advice.caseTime', { name: advice.cases[0].id.replace('-', ' '), seconds: seconds(advice.cases[0].ms) }),
        median: seconds(advice.medianMs),
      });
    }
    if (advice.from === 'practice') {
      const name = (id: string) => (advice.drill === 'f2l-slots' ? `F2L ${F2L_DEFINITIONS[id as F2LId]?.number ?? id}` : id);
      return t(advice.drill === 'pll-2side' ? 'drills.advice.pllPractice' : 'drills.advice.f2lPractice', {
        cases: advice.cases.map((c) => t('drills.advice.caseTime', { name: name(c.id), seconds: seconds(c.ms) })).join(t('drills.advice.separator')),
        median: seconds(advice.medianMs),
      });
    }
    switch (advice.drill) {
      case 'f2l-lookahead':
        return t('drills.advice.lookahead', { count: oneDecimal(advice.stopsPerSolve), seconds: seconds(advice.stopMsPerSolve) });
      case 'pll-2side':
        return t('drills.advice.pllRecog', { seconds: seconds(advice.recogMs), best: seconds(advice.bestQuarterMs) });
      case 'f2l-slots':
        return t('drills.advice.backSlots', { seconds: seconds(advice.backMs - advice.frontMs), back: advice.backPairs, front: advice.frontPairs });
      case 'cross-plan':
        return t('drills.advice.cross', { over: oneDecimal(advice.overMoves), moves: oneDecimal(advice.moves), fewest: oneDecimal(advice.fewest) });
      case 'auf':
        return t('drills.advice.auf', { seconds: seconds(advice.gapMs), best: seconds(advice.bestQuarterMs), count: advice.count });
    }
  };

  // Two lines' room kept while the records load, so the tiles do not move.
  if (!result) return <div data-ui="DrillAdvice" className="min-h-14" aria-hidden />;
  const few = result.solves < 5 ? 5 - result.solves : 0;
  return (
    <div data-ui="DrillAdvice" className="space-y-2">
      {result.kind === 'advice' && result.advice.map((advice) => (
        <Link key={`${advice.drill}-${advice.from}`} data-ui="DrillAdvice.item" data-drill={advice.drill} href={adviceHref(advice, hrefOf)}
          className="press-shrink flex items-center gap-3 rounded-xl border border-emerald-600/30 bg-emerald-50/60 px-3 py-2.5 transition-colors hover:border-emerald-600 dark:border-emerald-400/25 dark:bg-emerald-950/30 dark:hover:border-emerald-500">
          <span className="text-emerald-700 dark:text-emerald-300"><Icon className="size-5"><path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2Z" /></Icon></span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">{t(TITLE[advice.drill])}</span>
            <span data-ui="DrillAdvice.reason" className="text-xs text-zinc-600 dark:text-zinc-300">{reason(advice)}</span>
          </span>
          <span aria-hidden className="text-zinc-400 dark:text-zinc-500"><Icon><path d="m9 6 6 6-6 6" /></Icon></span>
        </Link>
      ))}
      <p data-ui="DrillAdvice.note" className="px-1 text-xs text-zinc-500 dark:text-zinc-400">
        {result.kind === 'none' ? t('drills.advice.none', { solves: result.solves })
          : few > 0 ? t('drills.advice.more', { count: few })
            : t('drills.advice.from', { solves: result.solves })}
      </p>
    </div>
  );
}
