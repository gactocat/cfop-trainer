'use client';

import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { usePastSolves, useSampleData } from '@/hooks/usePastSolves';
import { useSolves } from '@/hooks/useSolves';
import { useT } from '@/hooks/useT';
import { track } from '@/lib/analytics';
import * as f2lStore from '@/lib/f2l-storage';
import * as ollStore from '@/lib/oll-storage';
import * as pllStore from '@/lib/storage';
import {
  activityByDay, BETTER, progressOf, recordRows, streaks, summaryOf, topSolves,
  type Metric, type Period, type Solve,
} from '@/lib/solve/solve-analysis';
import { factsOf, getFactsServerVersion, getFactsVersion, levelRead, requestFacts, subscribeFacts } from '@/lib/solve/stats-client';
import { solveRecordPath } from '@/lib/solve/solve-pages';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import { Figure, FIGURE_LABEL, Figures } from './Figure';
import { HeaderPageLink } from './HeaderPageLink';
import { InfoTip } from './InfoTip';
import { SolveRow } from './SolveRecords';
import { ActivityGrid, ProgressChart, usePeriodOptions, windowed } from './StatsCharts';
import { SampleSwitch } from './SampleSwitch';
import { StatsIcon } from './StatsIcon';
import { StatsStages } from './StatsStages';
import { CARD, Icon, LABEL, LoaderArea, Panel, Segmented } from './ui';
import { TimerDigits } from './TimerDigits';
import { formatTps, shownMs, shownTps } from '@/lib/shown-time';
import { measuredRecord } from '@/lib/solve/measured-record';
import { shownFacts } from '@/lib/solve/shown-solve';

const SUMMARY_ICON = <Icon><circle cx="12" cy="12" r="8" /><path d="M12 8v4l2.5 2.5" /></Icon>;
const ACTIVITY_ICON = <Icon><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><rect x="14" y="14" width="6" height="6" rx="1" /></Icon>;
const RECORDS_ICON = <Icon><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" /></Icon>;
const PROGRESS_ICON = <Icon><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></Icon>;
const TOP_ICON = <Icon><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" /></Icon>;

/**
 * A metric's value as the page writes it: a time to the thousandth, moves to
 * the tenth, TPS to the hundredth. Shown as developer mode scales times
 * (shown-time.ts); `asIs` for a value already shown (shownMetric).
 */
export function formatMetric(metric: Metric, value: number, { average = false, asIs = false } = {}): string {
  if (metric === 'time') return formatSolveTime(value, { average, asIs });
  if (metric === 'moves') return average ? value.toFixed(1) : String(Math.round(value));
  return asIs ? value.toFixed(2) : formatTps(value);
}

/** A metric's value as shown (shown-time.ts), for a chart drawn from it: its scale's ticks fall on round values shown. */
const shownMetric = (metric: Metric, value: number) => (metric === 'time' ? shownMs(value) : metric === 'tps' ? shownTps(value) : value);

/** A tick on a metric's scale: seconds, moves or TPS, with as many decimals as the ticks' spacing needs. */
export function axisMetric(metric: Metric, value: number, step: number): string {
  // As many decimals as the spacing has (2.5 s apart: one).
  const decimals = (unit: number) => {
    let d = 0;
    while (d < 3 && Math.abs((step / unit) * 10 ** d - Math.round((step / unit) * 10 ** d)) > 1e-6) d++;
    return d;
  };
  if (metric === 'time') return (value / 1000).toFixed(decimals(1000));
  return value.toFixed(decimals(1));
}

/** Time spent, as "3h 12m", "12m 05s" or "45s". */
function useDuration() {
  const { t } = useT();
  return (ms: number) => {
    const seconds = Math.floor(shownMs(ms) / 1000);
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (h > 0) return t('stats.hoursMinutes', { h, m });
    if (m > 0) return t('stats.minutesSeconds', { m, s: String(s).padStart(2, '0') });
    return t('stats.seconds', { s });
  };
}

/** Every practice attempt's time, from the three algorithm lists' times. */
function usePracticeTimes(): string[] {
  const pll = useSyncExternalStore(pllStore.subscribe, pllStore.getSnapshot, pllStore.getServerSnapshot);
  const f2l = useSyncExternalStore(f2lStore.subscribe, f2lStore.getSnapshot, f2lStore.getServerSnapshot);
  const oll = useSyncExternalStore(ollStore.subscribe, ollStore.getSnapshot, ollStore.getServerSnapshot);
  return useMemo(() => [pll, f2l, oll].flatMap((records) => records.flatMap((r) => r.times.map((time) => time.recordedAt))), [pll, f2l, oll]);
}

/** Every kind's solves, for the activity: null until all are loaded. */
function useAllSolveTimes(): string[] | null {
  const cfop = useSolves('cfop');
  const cross = useSolves('cross');
  const f2l = useSolves('f2l');
  const ll = useSolves('ll');
  return useMemo(() => {
    const all = [cfop, cross, f2l, ll];
    if (all.some((s) => s.status === 'loading')) return null;
    return all.flatMap((s) => s.solves.map((r) => r.recordedAt));
  }, [cfop, cross, f2l, ll]);
}

// --- Sections

function Section({ area, ...props }: { area: string } & Parameters<typeof Panel>[0]) {
  return <Panel {...props} className={`min-w-0 ${area} ${props.className ?? ''}`} />;
}

function Summary({ solves }: { solves: readonly Solve[] }) {
  const { t } = useT();
  const duration = useDuration();
  const summary = useMemo(() => summaryOf(solves), [solves]);
  const { best, mean } = summary;
  const pairs = [
    best.moves && <Figure key="moves" size="lg" label={t('stats.bestMoves')} value={String(best.moves.value)} />,
    best.tps && <Figure key="tps" size="lg" label={t('stats.bestTps')} value={formatTps(best.tps.value)} />,
  ].filter(Boolean);
  const means = [
    mean.time !== null && <Figure key="time" size="sm" label={t('stats.meanTime')} value={formatSolveTime(mean.time, { average: true })} />,
    mean.moves !== null && <Figure key="moves" size="sm" label={t('stats.meanMoves')} value={mean.moves.toFixed(1)} />,
    mean.tps !== null && <Figure key="tps" size="sm" label={t('stats.meanTps')} value={formatTps(mean.tps)} />,
  ].filter(Boolean);
  return (
    <Section area="lg:[grid-area:summary] flex flex-col" title={t('stats.summary')} icon={SUMMARY_ICON}>
      {/* The personal bests on a card of their own, Best Time largest in the timer's digits, Best Moves and TPS
          under it; then Solves and Total Time, and the means: spread over a panel as tall as Records beside it. */}
      <div data-ui="StatsSummary" className="flex flex-1 flex-col justify-evenly gap-5 py-1">
        {best.time && (
          <div data-ui="StatsSummary.best" className={`${CARD} px-3 pb-3 pt-2.5`}>
            <h3 className={`mb-2 text-center ${LABEL}`}>{t('stats.personalBest')}</h3>
            <div data-ui="StatsSummary.bestTime" className="flex flex-col items-center">
              <span className={`w-44 max-w-full ${FIGURE_LABEL}`}>{t('stats.bestTime')}</span>
              <span className="pt-2">
                <TimerDigits figure={formatSolveTime(best.time.value)} size="sm" />
              </span>
            </div>
            {pairs.length > 0 && <Figures fill className="mt-3">{pairs}</Figures>}
          </div>
        )}
        <Figures fill>
          <Figure size="sm" label={t('stats.solves')} value={String(summary.count)} />
          <Figure size="sm" label={t('stats.totalTime')} value={duration(summary.totalMs)} />
          {summary.totalMoves !== null && <Figure size="sm" label={t('stats.totalMoves')} value={summary.totalMoves.toLocaleString('en-US')} />}
        </Figures>
        {means.length > 0 && <Figures fill>{means}</Figures>}
      </div>
    </Section>
  );
}

const NO_TIMES: readonly string[] = [];

function Activity() {
  const { t, tn } = useT();
  const ownSolveTimes = useAllSolveTimes();
  const ownPracticeTimes = usePracticeTimes();
  // Developer mode's sample, in place of both (usePastSolves).
  const sample = useSampleData();
  const set = sample?.set;
  const sampleTimes = useMemo(() => set?.solves.map((s) => s.recordedAt) ?? null, [set]);
  const solveTimes = sample ? sampleTimes : ownSolveTimes;
  const practiceTimes = sample ? set?.practiceTimes ?? NO_TIMES : ownPracticeTimes;
  const [today] = useState(() => new Date());
  const days = useMemo(() => (solveTimes ? activityByDay(solveTimes, practiceTimes) : null), [solveTimes, practiceTimes]);
  const streak = useMemo(() => days && streaks(new Set(days.keys()), today), [days, today]);
  return (
    <Section area="lg:[grid-area:activity]" title={t('stats.activity')} info="stats.activity" icon={ACTIVITY_ICON}>
      {days && streak ? (
        <>
          <ActivityGrid days={days} today={today} />
          <p data-ui="StatsActivity.streak" className="mt-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
            {t('stats.activity.streak', { current: tn('stats.days', streak.current), longest: tn('stats.days', streak.longest) })}
          </p>
        </>
      ) : <LoaderArea className="h-[10.5rem]" loader="size-6 text-[#43bd89]" delayed />}
    </Section>
  );
}

function Records({ records }: { records: readonly SolveRecord[] }) {
  const { t } = useT();
  // Only the averages there are solves enough for; a DNF average is one of them.
  const rows = useMemo(() => recordRows(records), [records]);
  // On a wide screen the rows share the height of the panel beside this one: closer when many, and larger figures when few.
  const pad = 'px-2 py-2 lg:py-1';
  const cell = `${pad} text-right font-mono text-base tabular-nums ${rows.length <= 3 ? 'lg:text-xl' : ''}`;
  // A space where there is no value (Best with nothing but DNFs), so the row is as tall as one with figures.
  const value = (n: number, ms: number | null) => (ms === null ? '\u00a0' : formatSolveTime(ms, { average: n > 1 }));
  return (
    <Section area="lg:[grid-area:records] flex flex-col" title={t('stats.records')} info="stats.records" icon={RECORDS_ICON}>
      <div className="flex-1">
        <table data-ui="StatsRecords" className="w-full table-fixed lg:h-full">
          <thead>
            <tr className="h-5 border-b border-zinc-200 text-[11px] font-medium text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
              <th className="w-1/3 px-2 pb-1 text-left font-medium"><span className="sr-only">{t('stats.records')}</span></th>
              <th className="px-2 pb-1 text-right font-medium">{t('solve.records.best')}</th>
              <th className="px-2 pb-1 text-right font-medium">{t('stats.last')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {rows.map((row) => (
              <tr key={row.n}>
                <th scope="row" className={`${pad} text-left text-sm font-medium text-zinc-700 dark:text-zinc-200`}>{row.n === 1 ? 'Single' : `ao${row.n}`}</th>
                <td className={`${cell} font-semibold text-zinc-900 dark:text-zinc-50`}>{value(row.n, row.best)}</td>
                <td className={`${cell} font-medium text-zinc-600 dark:text-zinc-300`}>{value(row.n, row.last)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

/** The metrics there are values of: time always, moves and TPS with a smart cube's solves. */
function useMetrics(solves: readonly Solve[]) {
  const { t } = useT();
  const cube = solves.some((s) => s.facts?.moves !== undefined && s.record.penalty !== 'dnf');
  return [
    { value: 'time' as const, label: t('solve.time') },
    ...(cube ? [{ value: 'moves' as const, label: t('solve.moves') }, { value: 'tps' as const, label: 'TPS' }] : []),
  ];
}

function Progress({ solves }: { solves: readonly Solve[] }) {
  const { t } = useT();
  const metrics = useMetrics(solves);
  const periods = usePeriodOptions();
  const [chosen, setMetric] = useState<Metric>('time');
  const metric = metrics.some((m) => m.value === chosen) ? chosen : 'time';
  const [period, setPeriod] = useState<Period>('week');
  const [today] = useState(() => new Date());
  const measured = useMemo(() => windowed(progressOf(solves, metric, period), period, today), [solves, metric, period, today]);
  // Drawn as shown, so its ticks are round in the times shown.
  const points = measured.map((p) => ({ ...p, mean: shownMetric(metric, p.mean), best: shownMetric(metric, p.best) }));
  // The title on one line: a title of two words (Tiến bộ) is not broken for the switch beside it, which wraps instead.
  return (
    <Section area="lg:[grid-area:progress]" title={<span className="whitespace-nowrap">{t('stats.progress')}</span>} info="stats.progress" icon={PROGRESS_ICON}
      action={metrics.length > 1 && <Segmented label={t('stats.metric')} value={metric} onChange={setMetric} options={metrics} />}>
      <Segmented label={t('stats.period')} value={period} onChange={setPeriod} options={periods} className="mb-3" />
      {points.length > 0 ? (
        <ProgressChart key={`${metric}-${period}`} points={points} better={BETTER[metric]} period={period}
          label={metrics.find((m) => m.value === metric)!.label}
          format={(v) => formatMetric(metric, v, { average: true, asIs: true })} axis={(v, step) => axisMetric(metric, v, step)} />
      ) : (
        <p className="flex h-[13.5rem] items-center justify-center text-xs text-zinc-500 dark:text-zinc-400">{t('stats.progress.none')}</p>
      )}
    </Section>
  );
}

function Top({ solves }: { solves: readonly Solve[] }) {
  const { t } = useT();
  const metrics = useMetrics(solves);
  const [chosen, setMetric] = useState<Metric>('time');
  const metric = metrics.some((m) => m.value === chosen) ? chosen : 'time';
  const top = useMemo(() => topSolves(solves, metric), [solves, metric]);
  return (
    <Section area="lg:[grid-area:top]" title={<span className="whitespace-nowrap">{t('stats.top')}</span>} icon={TOP_ICON}
      action={metrics.length > 1 && <Segmented label={t('stats.metric')} value={metric} onChange={setMetric} options={metrics} />}>
      <ol data-ui="StatsTop" className="divide-y divide-zinc-200 dark:divide-zinc-800">
        {top.map((s) => <SolveRow key={s.record.id} record={s.record} href={solveRecordPath('cfop', s.record.id)} />)}
      </ol>
    </Section>
  );
}

// --- The page

function Empty() {
  const { t } = useT();
  return (
    <div data-ui="StatsEmpty" className="flex flex-col items-center gap-3 py-16 text-zinc-400 dark:text-zinc-500">
      <StatsIcon className="size-8" />
      <p className="text-sm text-zinc-500 dark:text-zinc-400">{t('stats.empty')}</p>
    </div>
  );
}

// The Stats page (/stats): Full Solve's figures, in panels: the summary,
// the practice by day (every kind of solve and the algorithms' practice),
// single and averages, the figures over time, the five best, and the stages
// of the solves a smart cube timed. Two columns on a wide screen. Nothing
// that cannot be worked out is shown, its place included: a solver timing
// by hand sees no moves, TPS or stages. What is read of each solve's turns
// is read in a worker (stats-client.ts); the page waits for the figures,
// and its parts for the cases and the fewest moves.
export function StatsPage() {
  const snapshot = usePastSolves('cfop');
  const records = snapshot.solves;
  const version = useSyncExternalStore(subscribeFacts, getFactsVersion, getFactsServerVersion);
  // Read from the records measured; shown as developer mode scales them (shown-solve.ts).
  useEffect(() => { requestFacts(records.map(measuredRecord)); }, [records]);
  const level = useMemo(() => (version >= 0 ? levelRead(records) : -1), [records, version]);
  const solves = useMemo<Solve[]>(() => (version >= 0 ? records.map((record) => ({ record, facts: shownFacts(factsOf(record.id)) })) : []), [records, version]);
  useEffect(() => { track('stats_opened', {}); }, []);

  const loading = snapshot.status === 'loading' || level < 0;
  let body: ReactNode;
  if (loading) body = <LoaderArea page loader="size-6 text-[#43bd89]" delayed />;
  else if (records.length === 0) body = <Empty />;
  else {
    body = (
      <div data-ui="StatsPage.grid" className="grid gap-4 sm:gap-5 lg:grid-cols-2 lg:[grid-template-areas:'summary_records'_'activity_activity'_'progress_top'_'stages_stages']">
        <Summary solves={solves} />
        <Activity />
        <Records records={records} />
        <Progress solves={solves} />
        <Top solves={solves} />
        <StatsStages solves={solves} level={level} className="lg:[grid-area:stages]" />
      </div>
    );
  }
  return (
    <div data-ui="StatsPage" className="mx-auto w-full max-w-2xl lg:max-w-6xl">
      <HeaderPageLink label="" icon={null} href="/" show={false} lead={<><InfoTip help="stats.screen" className="shrink-0" /><SampleSwitch /></>} />
      {body}
    </div>
  );
}
