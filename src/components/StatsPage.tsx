'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import Link from '@/components/LocaleLink';
import { useSampleData } from '@/hooks/usePastSolves';
import { useSolves } from '@/hooks/useSolves';
import { useStatsMerged } from '@/hooks/useStatsMerged';
import { useStatsSolves } from '@/hooks/useStatsSolves';
import { useT } from '@/hooks/useT';
import { useWideWindow } from '@/hooks/useWideWindow';
import { track } from '@/lib/analytics';
import * as f2lStore from '@/lib/f2l-storage';
import * as ollStore from '@/lib/oll-storage';
import * as pllStore from '@/lib/storage';
import {
  activityByDay, BETTER, firstPeriod, progressOf, recordRows, summaryOf, topSolves,
  type Metric, type Period, type Solve,
} from '@/lib/solve/solve-analysis';
import { solveRecordPath, solveRecordsPath } from '@/lib/solve/solve-pages';
import { fromStats, orderIn, statsPathWith } from '@/lib/stats-pages';
import { renamePage } from '@/lib/page-motion';
import type { SolveRecordsOrder } from '@/lib/solve-records-view-store';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import { Figure, FIGURE_LABEL, Figures } from './Figure';
import { HeaderPageLink } from './HeaderPageLink';
import { InfoTip } from './InfoTip';
import { ImportOffer, LoadFailed, openFromStats, SolveRow } from './SolveRecords';
import { ActivityGrid, axisMetric, ProgressChart, usePeriodOptions, windowed } from './StatsCharts';
import { SampleSwitch } from './SampleSwitch';
import { StatsIcon } from './StatsIcon';
import { StatsDemoButton, StatsSampleSwitch } from './StatsSampleSwitch';
import { StatsStages } from './StatsStages';
import { buttonClass, CARD, GUIDE, Icon, LoaderArea, Panel, Segmented } from './ui';
import { TimerDigits } from './TimerDigits';
import { formatTps, shownMs, shownTps } from '@/lib/shown-time';

const SUMMARY_ICON = <Icon><circle cx="12" cy="12" r="8" /><path d="M12 8v4l2.5 2.5" /></Icon>;
const ACTIVITY_ICON = <Icon><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><rect x="14" y="14" width="6" height="6" rx="1" /></Icon>;
const RECORDS_ICON = <Icon><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" /></Icon>;
const PROGRESS_ICON = <Icon><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></Icon>;
const TOP_ICON = <Icon><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" /></Icon>;
/** A list, a row for each solve. */
const SOLVES_ICON = <Icon><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" strokeWidth="3" /></Icon>;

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
    best.moves && <Figure key="moves" label={t('stats.bestMoves')} value={String(best.moves.value)} />,
    best.tps && <Figure key="tps" label={t('stats.bestTps')} value={formatTps(best.tps.value)} />,
  ].filter(Boolean);
  const means = [
    mean.time !== null && <Figure key="time" label={t('stats.meanTime')} value={formatSolveTime(mean.time, { average: true })} />,
    mean.moves !== null && <Figure key="moves" label={t('stats.meanMoves')} value={mean.moves.toFixed(1)} />,
    mean.tps !== null && <Figure key="tps" label={t('stats.meanTps')} value={formatTps(mean.tps)} />,
  ].filter(Boolean);
  return (
    <Section area="lg:[grid-area:summary] flex flex-col" title={t('stats.summary')} icon={SUMMARY_ICON}>
      {/* The personal bests on a card of their own, Best Time largest in the timer's digits, Best Moves and TPS
          under it; then Solves and Total Time, and the means: spread over a panel as tall as Records beside it. */}
      <div data-ui="StatsSummary" className="flex flex-1 flex-col justify-evenly gap-area py-pair">
        {best.time && (
          <div data-ui="StatsSummary.best" className={`${CARD} px-surface pb-surface pt-surface`}>
            <div data-ui="StatsSummary.bestTime" className="flex flex-col items-center">
              <span className={`w-44 max-w-full ${FIGURE_LABEL}`}>{t('stats.bestTime')}</span>
              <span className="pt-item">
                <TimerDigits figure={formatSolveTime(best.time.value)} size="sm" />
              </span>
            </div>
            {pairs.length > 0 && <Figures fill className="mt-part">{pairs}</Figures>}
          </div>
        )}
        <Figures fill>
          <Figure label={t('stats.solves')} value={String(summary.count)} />
          <Figure label={t('stats.totalTime')} value={duration(summary.totalMs)} />
          {summary.totalMoves !== null && <Figure label={t('stats.totalMoves')} value={summary.totalMoves.toLocaleString('en-US')} />}
        </Figures>
        {means.length > 0 && <Figures fill>{means}</Figures>}
      </div>
    </Section>
  );
}

const NO_TIMES: readonly string[] = [];

function Activity() {
  const { t } = useT();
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
  return (
    <Section area="lg:[grid-area:activity]" title={t('stats.activity')} info="stats.activity" icon={ACTIVITY_ICON}>
      {days ? <ActivityGrid days={days} today={today} />
        : <LoaderArea className="h-[10.5rem]" loader="size-6 text-[#43bd89]" delayed />}
    </Section>
  );
}

function Records({ records }: { records: readonly SolveRecord[] }) {
  const { t } = useT();
  // Only the averages there are solves enough for; a DNF average is one of them.
  const rows = useMemo(() => recordRows(records), [records]);
  // On a wide screen the rows share the height of the panel beside this one: closer when many, and larger figures when few.
  const pad = 'px-item py-item lg:py-pair';
  const cell = `${pad} text-right font-mono text-lead tabular-nums`;
  // A space where there is no value (Best with nothing but DNFs), so the row is as tall as one with figures.
  const value = (n: number, ms: number | null) => (ms === null ? '\u00a0' : formatSolveTime(ms, { average: n > 1 }));
  return (
    <Section area="lg:[grid-area:records] flex flex-col" title={t('stats.records')} info="stats.records" icon={RECORDS_ICON}>
      <div className="flex-1">
        <table data-ui="StatsRecords" className="w-full table-fixed lg:h-full">
          <thead>
            <tr className="h-5 border-b border-zinc-200 text-note font-medium text-faint dark:border-zinc-800">
              <th className="w-1/3 px-item pb-pair text-left font-medium"><span className="sr-only">{t('stats.records')}</span></th>
              <th className="px-item pb-pair text-right font-medium">{t('solve.records.best')}</th>
              <th className="px-item pb-pair text-right font-medium">{t('stats.last')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {rows.map((row) => (
              <tr key={row.n}>
                <th scope="row" className={`${pad} text-left text-read font-medium text-body`}>{row.n === 1 ? 'Single' : `ao${row.n}`}</th>
                <td className={`${cell} font-semibold text-body`}>{value(row.n, row.best)}</td>
                <td className={`${cell} font-medium text-faint`}>{value(row.n, row.last)}</td>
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

/** `chosen`: the period chosen by hand, null until one is; `fill`: the chart takes the height the solves beside it leave. */
function Progress({ solves, chosen: chosenPeriod, onChoose: setPeriod, fill = false }: { solves: readonly Solve[]; chosen: Period | null; onChoose: (period: Period) => void; fill?: boolean }) {
  const { t } = useT();
  const metrics = useMetrics(solves);
  const periods = usePeriodOptions();
  const [chosen, setMetric] = useState<Metric>('time');
  const metric = metrics.some((m) => m.value === chosen) ? chosen : 'time';
  const [today] = useState(() => new Date());
  // By how far the solves go back, until one is chosen.
  const first = useMemo(() => firstPeriod(solves, today), [solves, today]);
  const period = chosenPeriod ?? first;
  const measured = useMemo(() => windowed(progressOf(solves, metric, period), period, today), [solves, metric, period, today]);
  // Drawn as shown, so its ticks are round in the times shown.
  const points = measured.map((p) => ({ ...p, mean: shownMetric(metric, p.mean), best: shownMetric(metric, p.best) }));
  // The title on one line: a title of two words (Tiến bộ) is not broken for the switch beside it, which wraps instead.
  return (
    <Section area={`lg:[grid-area:progress] ${fill ? 'flex flex-col' : ''}`} title={<span className="whitespace-nowrap">{t('stats.progress')}</span>} info="stats.progress" icon={PROGRESS_ICON}
      // With nothing to choose, a head as tall as the solves' beside it, so the two titles are in line.
      action={metrics.length > 1 ? <Segmented label={t('stats.metric')} value={metric} onChange={setMetric} options={metrics} /> : fill && <span />}>
      <Segmented label={t('stats.period')} value={period} onChange={setPeriod} options={periods} className="mb-part self-start" />
      {points.length > 0 ? (
        <ProgressChart key={`${metric}-${period}`} fill={fill} points={points} better={BETTER[metric]} period={period}
          label={metrics.find((m) => m.value === metric)!.label}
          format={(v) => formatMetric(metric, v, { average: true, asIs: true })} axis={(v, step) => axisMetric(metric, v, step)} />
      ) : (
        <p className={`flex min-h-[13.5rem] flex-1 items-center justify-center ${GUIDE}`}>{t('stats.progress.none')}</p>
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

/** How many of the solves the card shows; the rest are in the list its button opens. */
const LISTED = 5;

/**
 * The newest solves, or the five best by a figure, and the way to every one
 * of them (Full Solve's records), which open in the order chosen here. The
 * order is in the query, so a step back to Stats finds it.
 */
function Solves({ records, solves }: { records: readonly SolveRecord[]; solves: readonly Solve[] }) {
  const { t } = useT();
  const query = useSearchParams();
  const orders = [{ value: 'date' as const, label: t('solve.records.sortDate') }, ...useMetrics(solves)];
  const asked = orderIn(query);
  const order: SolveRecordsOrder = orders.some((o) => o.value === asked) ? asked : 'date';
  const shown = useMemo(() => (order === 'date' ? records.slice(0, LISTED) : topSolves(solves, order, LISTED).map((s) => s.record)), [records, solves, order]);
  return (
    <Section area="lg:[grid-area:top]" title={<span className="whitespace-nowrap">{t('stats.list')}</span>} icon={SOLVES_ICON} wrapAction
      action={<Segmented label={t('solve.records.sort')} value={order} onChange={(next) => renamePage(statsPathWith(query, { order: next }))} options={orders}
        // As the list's own switch on the narrowest phones.
        className="max-[359px]:[&_button]:px-pair" />}>
      <ol data-ui="StatsSolves" className="divide-y divide-zinc-200 dark:divide-zinc-800">
        {shown.map((record) => <SolveRow key={record.id} record={record} href={fromStats(solveRecordPath('cfop', record.id), order)} />)}
      </ol>
      {records.length > LISTED && (
        <Link data-ui="StatsSolves.all" href={solveRecordsPath('cfop')} onClick={() => openFromStats(order)} className={`${buttonClass('secondary', 'row')} mt-item w-full`}>
          {t('stats.list.all', { count: records.length })}
        </Link>
      )}
    </Section>
  );
}

// --- The page

function Empty() {
  const { t } = useT();
  return (
    <div data-ui="StatsEmpty" className="flex flex-col items-center gap-part py-group text-faint">
      <StatsIcon className="size-8" />
      <p className={GUIDE}>{t('stats.empty')}</p>
      <StatsDemoButton />
    </div>
  );
}

const GRID = "grid gap-area lg:grid-cols-2 lg:[grid-template-areas:'summary_records'_'activity_activity'_'progress_top'_'stages_stages']";

// The Stats page (/stats): Full Solve's figures, in panels: the summary,
// the practice by day (every kind of solve and the algorithms' practice),
// single and averages, the figures over time, the solves (the newest or the
// best, and the way to all of them), and the stages
// of the solves a smart cube timed. Two columns on a wide screen. Nothing
// that cannot be worked out is shown, its place included: a solver timing
// by hand sees no moves, TPS or stages. What is read of each solve's turns
// is read in a worker (stats-client.ts); the page waits for the figures,
// and its parts for the cases and the fewest moves.
export function StatsPage() {
  const { records, solves, level, loading, status, offer } = useStatsSolves();
  const merged = useStatsMerged();
  const wide = useWideWindow();
  // Kept here, as the panels are put away for the loader while solves that come in are read.
  const [period, setPeriod] = useState<Period | null>(null);
  useEffect(() => { track('stats_opened', {}); }, []);

  let body: ReactNode;
  if (loading) body = <LoaderArea page loader="size-6 text-[#43bd89]" delayed />;
  else if (records.length === 0) body = <Empty />;
  else if (merged) {
    const part = {
      summary: <Summary key="summary" solves={solves} />,
      solves: <Solves key="solves" records={records} solves={solves} />,
      activity: <Activity key="activity" />,
      records: <Records key="records" records={records} />,
      progress: <Progress key="progress" solves={solves} chosen={period} onChoose={setPeriod} fill={wide} />,
      stages: <StatsStages key="stages" solves={solves} level={level} className="lg:[grid-area:stages]" />,
    };
    // In the page as they are seen, for screen readers and Tab: one column has the solves second, two have them beside Progress.
    body = (
      <div data-ui="StatsPage.grid" className={GRID}>
        {wide ? [part.summary, part.records, part.activity, part.progress, part.solves, part.stages]
          : [part.summary, part.solves, part.activity, part.records, part.progress, part.stages]}
      </div>
    );
  } else {
    body = (
      <div data-ui="StatsPage.grid" className={GRID}>
        <Summary solves={solves} />
        <Activity />
        <Records records={records} />
        <Progress solves={solves} chosen={period} onChoose={setPeriod} />
        <Top solves={solves} />
        <StatsStages solves={solves} level={level} className="lg:[grid-area:stages]" />
      </div>
    );
  }
  return (
    <div data-ui="StatsPage" className="mx-auto w-full max-w-2xl lg:max-w-6xl">
      <HeaderPageLink label="" icon={null} href="/" show={false} lead={<><InfoTip help="stats.screen" className="shrink-0" /><SampleSwitch /></>} action={<StatsSampleSwitch />} />
      {/* What the records' list says over its solves, as this is where the links to them lead now. */}
      {merged && offer > 0 && <ImportOffer event="cfop" count={offer} className="mb-area" />}
      {merged && status === 'error' && <LoadFailed event="cfop" className="mb-area" />}
      {body}
    </div>
  );
}
