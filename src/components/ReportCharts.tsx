'use client';

import { useMemo, useState, type PointerEvent, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import type { Better, ReportTrend, Series } from '@/lib/reports/report-content';
import { niceTicks, useWidth } from './StatsCharts';
import { CARD } from './ui';

// The reports' charts (docs/reports.md): a figure's last two weeks as a
// small line or bars, the main figures' trends, the visitors' path as bands,
// a breakdown as bars and a feature's trend. One colour, the app's accent,
// over light grey; one axis; the pointer (or a tap) over a chart gives its
// value. A change from the day before or the average is the one place with
// a judgement: an arrow, green when it went the better way, red when the
// worse, grey when about the same.

/** The accent, as the Stats page's mean line has it, in each theme. */
const ACCENT_STROKE = 'stroke-emerald-600 dark:stroke-[#43bd89]';
const ACCENT_FILL = 'fill-emerald-600 dark:fill-[#43bd89]';
export const ACCENT_BG = 'bg-emerald-600 dark:bg-[#43bd89]';
const GREY_FILL = 'fill-zinc-300 dark:fill-zinc-700';
const GREY_HOVER = 'fill-zinc-400 dark:fill-zinc-500';
const GRID = 'stroke-zinc-200 dark:stroke-zinc-800';
const AXIS_TEXT = 'fill-zinc-500 text-[10px] dark:fill-zinc-400';
const RING = 'stroke-white dark:stroke-zinc-900';

/** A figure as the report gives it: up to one decimal, in the reader's digits. */
export function useFigure() {
  const { intl } = useT();
  return useMemo(() => {
    const format = new Intl.NumberFormat(intl, { maximumFractionDigits: 1 });
    return (value: number, unit = '') => {
      const figure = format.format(value);
      if (!unit) return figure;
      return unit === '%' ? `${figure}%` : `${figure} ${unit}`;
    };
  }, [intl]);
}

/** A report's day as "12/14" (or the reader's own order), not shifted by the time zone. */
export function useShortDate() {
  const { intl } = useT();
  return useMemo(() => {
    const format = new Intl.DateTimeFormat(intl, { month: 'numeric', day: 'numeric', timeZone: 'UTC' });
    return (date: string) => format.format(new Date(`${date}T00:00:00Z`));
  }, [intl]);
}

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86400000;
const dayOf = (day: number) => new Date(day * 86400000).toISOString().slice(0, 10);

/** Within this share of where it came from, a change counts as about the same. */
const FLAT_SHARE = 0.05;

const CHANGE_LOOK = {
  better: 'text-emerald-700 dark:text-emerald-400',
  worse: 'text-rose-600 dark:text-rose-400',
  flat: 'text-zinc-500 dark:text-zinc-400',
} as const;

/** How a figure moved from another: which way, how far, and whether that is better, worse or about the same. */
export function changeOf(value: number | null, from: number | null, better: Better) {
  if (value === null || from === null) return null;
  const diff = Math.round((value - from) * 10) / 10;
  const share = from !== 0 ? (value - from) / Math.abs(from) : null;
  const flat = diff === 0 || (share !== null && Math.abs(share) <= FLAT_SHARE);
  const look: keyof typeof CHANGE_LOOK = flat || better === 'none' ? 'flat' : (diff > 0) === (better === 'up') ? 'better' : 'worse';
  return { diff, share, direction: diff > 0 ? 'up' : diff < 0 ? 'down' : 'same', look } as const;
}

/** A change's arrow: up, down or level (about the same reads as level, whatever its sign). */
function ChangeArrow({ direction }: { direction: 'up' | 'down' | 'same' }) {
  return (
    <svg viewBox="0 0 10 10" aria-hidden className="size-2.5 shrink-0 fill-current">
      {direction === 'up' ? <path d="M5 1.5 9.5 8.5h-9z" /> : direction === 'down' ? <path d="M5 8.5.5 1.5h9z" /> : <rect x="1" y="4.25" width="8" height="1.5" rx="0.75" />}
    </svg>
  );
}

/**
 * A figure's change from the day before or the average: an arrow, the
 * signed difference with the figure's unit (a share's in points), and the
 * colour of better or worse. `share` adds the change as a percentage.
 */
export function Change({ value, from, unit, better, share = false, className = '' }: {
  value: number | null; from: number | null; unit: string; better: Better; share?: boolean; className?: string;
}) {
  const figure = useFigure();
  const change = changeOf(value, from, better);
  if (!change) return <span translate="no" className={`${CHANGE_LOOK.flat} ${className}`}>–</span>;
  const sign = change.diff > 0 ? '+' : change.diff < 0 ? '−' : '±';
  const shownUnit = unit === '%' ? 'pt' : unit;
  const percent = change.share === null ? '' : `${change.share >= 0 ? '+' : '−'}${figure(Math.abs(Math.round(change.share * 1000) / 10))}%`;
  return (
    <span translate="no" title={percent || undefined} data-change={change.look}
      className={`inline-flex items-center gap-1 whitespace-nowrap tabular-nums ${CHANGE_LOOK[change.look]} ${className}`}>
      <ChangeArrow direction={change.direction} />
      <span>{sign}{figure(Math.abs(change.diff))}{shownUnit && <span className="ml-0.5 font-sans text-[0.9em]">{shownUnit}</span>}</span>
      {share && percent && <span className="opacity-75">({percent})</span>}
    </span>
  );
}

/** The value under the pointer, in a small label over the chart (it takes no place of its own). */
function Tip({ x, width, children }: { x: number; width: number; children: ReactNode }) {
  // Kept inside the chart's box: centred on the point unless that would cross an edge.
  const side = x < width * 0.2 ? 'left' : x > width * 0.8 ? 'right' : 'centre';
  return (
    <span translate="no" style={side === 'left' ? { left: 0 } : side === 'right' ? { right: 0 } : { left: x }}
      className={`pointer-events-none absolute -top-6 z-10 whitespace-nowrap rounded-md bg-zinc-900 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-white shadow-sm dark:bg-zinc-100 dark:text-zinc-900 ${side === 'centre' ? '-translate-x-1/2' : ''}`}>
      {children}
    </span>
  );
}

/** Which point is under the pointer, by its x. */
function usePick(xs: number[]) {
  const [picked, setPicked] = useState<number | null>(null);
  const pick = (event: PointerEvent<SVGSVGElement>) => {
    if (xs.length === 0) return;
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < xs.length; i++) if (Math.abs(xs[i] - x) < Math.abs(xs[best] - x)) best = i;
    setPicked(best);
  };
  return {
    picked,
    handlers: {
      onPointerMove: pick,
      onPointerDown: pick,
      onPointerLeave: (event: PointerEvent<SVGSVGElement>) => { if (event.pointerType === 'mouse') setPicked(null); },
    },
  };
}

/** The runs of days in a row, as first and last index: a day without data breaks the line. */
function runsOf(series: Series): [number, number][] {
  const runs: [number, number][] = [];
  series.forEach((point, i) => {
    const run = runs[runs.length - 1];
    if (run && dayNumber(point.date) - dayNumber(series[i - 1].date) === 1) run[1] = i;
    else runs.push([i, i]);
  });
  return runs;
}

/**
 * A figure's last days as a line (a tile's), the latest marked, scaled to
 * its own range: its shape, not its size, is what it shows.
 */
export function Sparkline({ series, unit, label, height = 36 }: { series: Series; unit: string; label: string; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const figure = useFigure();
  const short = useShortDate();
  const chart = useMemo(() => {
    if (width <= 0 || series.length === 0) return null;
    const values = series.map((point) => point.value);
    let lo = Math.min(...values);
    let hi = Math.max(...values);
    if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
    const first = dayNumber(series[0].date);
    const span = Math.max(1, dayNumber(series[series.length - 1].date) - first);
    const pad = 4;
    const xs = series.map((point) => (series.length === 1 ? width / 2 : pad + ((dayNumber(point.date) - first) / span) * (width - pad * 2)));
    const ys = series.map((point) => pad + (1 - (point.value - lo) / (hi - lo)) * (height - pad * 2));
    return { xs, ys };
  }, [width, series, height]);
  const { picked, handlers } = usePick(chart?.xs ?? []);
  const last = series.length - 1;
  const shown = picked ?? last;
  return (
    <div ref={ref} data-ui="Reports.sparkline" className="relative w-full" style={{ height }}>
      {chart && (
        <svg role="img" aria-label={label} width={width} height={height} className="block touch-pan-y select-none overflow-visible" {...handlers}>
          {runsOf(series).map(([from, to]) => to > from && (
            <polyline key={from} fill="none" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" className={ACCENT_STROKE}
              points={chart.xs.slice(from, to + 1).map((x, i) => `${x},${chart.ys[from + i]}`).join(' ')} />
          ))}
          {picked !== null && <line x1={chart.xs[shown]} x2={chart.xs[shown]} y1={0} y2={height} strokeWidth={1} className="stroke-zinc-300 dark:stroke-zinc-600" />}
          <circle cx={chart.xs[shown]} cy={chart.ys[shown]} r={3} strokeWidth={1.5} className={`${ACCENT_FILL} ${RING}`} />
        </svg>
      )}
      {chart && picked !== null && <Tip x={chart.xs[picked]} width={width}>{short(series[picked].date)} · {figure(series[picked].value, unit)}</Tip>}
    </div>
  );
}

/**
 * A figure's last days as bars from zero (a row of the figures'), the day
 * itself (the latest) in the accent and the days before in grey.
 */
export function MiniBars({ series, unit, label, date, height = 22 }: { series: Series; unit: string; label: string; date: string; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const figure = useFigure();
  const short = useShortDate();
  // A slot for each of the 14 days up to the report's, so a missing day leaves a gap.
  const slots = 14;
  const end = dayNumber(date);
  const chart = useMemo(() => {
    if (width <= 0) return null;
    const most = Math.max(0, ...series.map((point) => point.value));
    const slot = width / slots;
    const barW = Math.max(2, Math.min(10, slot * 0.7));
    const bars = series.flatMap((point) => {
      const index = slots - 1 - (end - dayNumber(point.date));
      if (index < 0 || index >= slots) return [];
      const h = most > 0 ? Math.max(point.value > 0 ? 1.5 : 0, (point.value / most) * (height - 1)) : 0;
      return [{ point, x: index * slot + (slot - barW) / 2, centre: index * slot + slot / 2, h, today: point.date === date }];
    });
    return { bars, barW };
  }, [width, series, end, date, height]);
  const { picked, handlers } = usePick(chart?.bars.map((bar) => bar.centre) ?? []);
  return (
    <div ref={ref} data-ui="Reports.bars" className="relative w-full" style={{ height }}>
      {chart && (
        <svg role="img" aria-label={label} width={width} height={height} className="block touch-pan-y select-none" {...handlers}>
          {/* The foot, so a day of 0 still reads as a day. */}
          <line x1={0} x2={width} y1={height - 0.5} y2={height - 0.5} strokeWidth={1} className={GRID} />
          {chart.bars.map((bar, i) => (
            <rect key={bar.point.date} x={bar.x} y={height - bar.h} width={chart.barW} height={bar.h} rx={1}
              className={bar.today ? ACCENT_FILL : i === picked ? GREY_HOVER : GREY_FILL} />
          ))}
        </svg>
      )}
      {chart && picked !== null && chart.bars[picked] && (
        <Tip x={chart.bars[picked].centre} width={width}>{short(chart.bars[picked].point.date)} · {figure(chart.bars[picked].point.value, unit)}</Tip>
      )}
    </div>
  );
}

/** Labelled bars, longest first as given: a breakdown (languages, countries, days since the first visit). */
export function BreakdownBars({ rows, unit }: { rows: { label: string; value: number }[]; unit: string }) {
  const figure = useFigure();
  const most = Math.max(0, ...rows.map((row) => row.value));
  return (
    <dl data-ui="Reports.breakdownBars" className="grid grid-cols-[max-content_minmax(0,1fr)_max-content] items-center gap-x-2.5 gap-y-1.5 text-[13px]">
      {rows.map((row, i) => (
        <div key={i} className="contents">
          <dt className="max-w-40 truncate text-zinc-700 dark:text-zinc-300">{row.label}</dt>
          <dd className="h-2.5 rounded-full bg-zinc-200/70 dark:bg-zinc-800" title={`${row.label}: ${figure(row.value, unit)}`}>
            <div className={`h-full rounded-full ${ACCENT_BG}`} style={{ width: most > 0 ? `${Math.max(row.value > 0 ? 2 : 0, (row.value / most) * 100)}%` : 0 }} />
          </dd>
          <dd translate="no" className="min-w-6 whitespace-nowrap text-right font-mono text-xs tabular-nums text-zinc-600 dark:text-zinc-400">{figure(row.value, unit)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The visitors' path as bands, each as wide as its share of the first, centred like a funnel. */
export function FunnelBands({ steps }: { steps: { label: string; value: number; unit: string }[] }) {
  const figure = useFigure();
  const first = steps[0]?.value ?? 0;
  return (
    <ol data-ui="Reports.funnel" className="space-y-2.5">
      {steps.map((step, i) => {
        const share = first > 0 ? step.value / first : 0;
        return (
          <li key={i}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
              <span className="min-w-0 text-zinc-700 dark:text-zinc-300">{step.label}</span>
              <span translate="no" className="shrink-0 font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                <span className="font-semibold text-zinc-900 dark:text-zinc-50">{figure(step.value, step.unit)}</span>
                {i > 0 && first > 0 && <> · {Math.round(share * 100)}%</>}
              </span>
            </div>
            <div className="flex h-5 justify-center rounded-md bg-zinc-200/70 dark:bg-zinc-800">
              <div className={`h-full rounded-md ${ACCENT_BG}`} style={{ width: `${Math.max(step.value > 0 ? 1 : 0, Math.min(1, share) * 100)}%`, opacity: 1 - i * 0.18 }} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

const PAD = { top: 14, right: 12, bottom: 20, left: 40 };

/**
 * A feature's figure day by day: a line, a dashed line down at the release
 * and a faint line across at the baseline before it; one axis. The day under
 * the pointer (the latest until then) is named in a line kept above it.
 */
export function TrendChart({ series, unit, released, baseline, label }: {
  series: Series;
  unit: string;
  released: string;
  baseline: { label: string; value: number } | null;
  label: string;
}) {
  const { t } = useT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const figure = useFigure();
  const short = useShortDate();
  const height = Math.max(180, Math.min(260, Math.round(width * 0.36)));
  const chart = useMemo(() => {
    if (width <= 0 || series.length === 0) return null;
    const values = [...series.map((point) => point.value), ...(baseline ? [baseline.value] : [])];
    const lo = Math.min(0, ...values);
    let hi = Math.max(...values);
    if (hi - lo < 1e-9) hi = lo + 1;
    hi += (hi - lo) * 0.08;
    const { ticks } = niceTicks(lo, hi);
    hi = Math.max(hi, ticks[ticks.length - 1]);
    const days = series.map((point) => dayNumber(point.date));
    const releaseDay = released ? dayNumber(released) : NaN;
    const first = Math.min(days[0], Number.isFinite(releaseDay) ? releaseDay : days[0]);
    const last = Math.max(days[days.length - 1], Number.isFinite(releaseDay) ? releaseDay : days[0]);
    const plotW = width - PAD.left - PAD.right;
    const plotH = height - PAD.top - PAD.bottom;
    const x = (day: number) => PAD.left + (last === first ? plotW / 2 : ((day - first) / (last - first)) * plotW);
    const y = (value: number) => PAD.top + (1 - (value - lo) / (hi - lo)) * plotH;
    return { x, y, ticks, xs: days.map(x), releaseX: Number.isFinite(releaseDay) ? x(releaseDay) : null };
  }, [width, series, baseline, released, height]);
  const { picked, handlers } = usePick(chart?.xs ?? []);
  const shown = picked ?? series.length - 1;
  const point = series[shown];
  const ends = series.length > 1 ? [0, series.length - 1] : [0];
  return (
    <div data-ui="Reports.trend" className="w-full">
      <p className="flex h-5 items-baseline justify-between gap-3 text-[11px] text-zinc-500 dark:text-zinc-400" aria-live="polite">
        {point && (
          <>
            <span translate="no" className="font-medium tabular-nums text-zinc-700 dark:text-zinc-200">{short(point.date)}</span>
            <span translate="no" className="font-mono text-xs font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">{figure(point.value, unit)}</span>
          </>
        )}
      </p>
      <div ref={ref} className="mt-1 w-full" style={{ height }}>
        {chart && (
          <svg role="img" aria-label={label} width={width} height={height} className="block touch-pan-y select-none" {...handlers}>
            {chart.ticks.map((value) => (
              <g key={value}>
                <line x1={PAD.left} x2={width - PAD.right} y1={chart.y(value)} y2={chart.y(value)} strokeWidth={1} className={GRID} />
                <text x={PAD.left - 6} y={chart.y(value)} dy="0.32em" textAnchor="end" className={`${AXIS_TEXT} font-mono`}>{figure(value)}</text>
              </g>
            ))}
            {baseline && (
              <line x1={PAD.left} x2={width - PAD.right} y1={chart.y(baseline.value)} y2={chart.y(baseline.value)} strokeWidth={1.5} strokeDasharray="5 4" className="stroke-zinc-400/70 dark:stroke-zinc-500/70" />
            )}
            {chart.releaseX !== null && (
              <g>
                <line x1={chart.releaseX} x2={chart.releaseX} y1={PAD.top - 4} y2={height - PAD.bottom} strokeWidth={1} strokeDasharray="3 3" className="stroke-zinc-500 dark:stroke-zinc-400" />
                <text x={chart.releaseX + 4} y={PAD.top - 4} dy="0.32em" className={AXIS_TEXT}>{t('reports.releasedMark')}</text>
              </g>
            )}
            {ends.map((i) => (
              <text key={i} x={chart.xs[i]} y={height - 5} textAnchor={ends.length === 1 ? 'middle' : i === 0 ? 'start' : 'end'} className={AXIS_TEXT}>{short(series[i].date)}</text>
            ))}
            {picked !== null && <line x1={chart.xs[shown]} x2={chart.xs[shown]} y1={PAD.top} y2={height - PAD.bottom} strokeWidth={1} className="stroke-zinc-300 dark:stroke-zinc-600" />}
            {series.length > 1 && (
              <polyline fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className={ACCENT_STROKE}
                points={series.map((p, i) => `${chart.xs[i]},${chart.y(p.value)}`).join(' ')} />
            )}
            {series.map((p, i) => (
              <circle key={p.date} cx={chart.xs[i]} cy={chart.y(p.value)} r={i === shown ? 4.5 : 2.5} strokeWidth={i === shown ? 2 : 0} className={`${ACCENT_FILL} ${RING}`} />
            ))}
          </svg>
        )}
      </div>
      {/* The key: the figure's line, the baseline and the release, named under the chart rather than over the line. */}
      <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400">
        <span className="inline-flex items-center gap-1.5"><span className={`h-0.5 w-3 rounded-full ${ACCENT_BG}`} />{label}</span>
        {baseline && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 border-t-[1.5px] border-dashed border-zinc-400 dark:border-zinc-500" />
            {baseline.label} <span translate="no" className="tabular-nums">{figure(baseline.value, unit)}</span>
          </span>
        )}
        {released && <span className="inline-flex items-center gap-1.5"><span className="h-2.5 border-l border-dashed border-zinc-500 dark:border-zinc-400" />{t('reports.releasedMark')}</span>}
      </div>
    </div>
  );
}

const TREND_PAD = { top: 8, right: 8, bottom: 20, left: 34 };

/**
 * One of the main figures day by day, larger than a tile's line: the last 14
 * days up to the report's (30 when the data goes back that far) on a date
 * axis, values on a scale, a day without data breaking the line. The day
 * under the pointer (the latest until then) is named above it.
 */
function TrendCard({ trend, date }: { trend: ReportTrend; date: string }) {
  const { t } = useT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const figure = useFigure();
  const short = useShortDate();
  const height = 150;
  const end = dayNumber(date);
  const span = trend.series.some((point) => dayNumber(point.date) <= end - 14) ? 30 : 14;
  const start = end - span + 1;
  const series = useMemo(() => trend.series.filter((point) => dayNumber(point.date) >= start && dayNumber(point.date) <= end), [trend.series, start, end]);
  const chart = useMemo(() => {
    if (width <= 0 || series.length === 0) return null;
    const values = series.map((point) => point.value);
    const lo = Math.min(0, ...values);
    let hi = Math.max(...values);
    if (hi - lo < 1e-9) hi = lo + 1;
    const { ticks } = niceTicks(lo, hi * 1.05);
    hi = Math.max(hi, ticks[ticks.length - 1]);
    const plotW = width - TREND_PAD.left - TREND_PAD.right;
    const plotH = height - TREND_PAD.top - TREND_PAD.bottom;
    const x = (day: number) => TREND_PAD.left + ((day - start) / (end - start)) * plotW;
    const y = (value: number) => TREND_PAD.top + (1 - (value - lo) / (hi - lo)) * plotH;
    // A date every few days, back from the report's own, as many as fit.
    const every = [1, 2, 3, 7, 14].find((step) => (span / step) * 38 <= plotW) ?? 14;
    const labels: number[] = [];
    for (let day = end; day >= start; day -= every) labels.push(day);
    return { x, y, ticks, labels, xs: series.map((point) => x(dayNumber(point.date))) };
  }, [width, series, start, end, span]);
  const { picked, handlers } = usePick(chart?.xs ?? []);
  const shown = picked ?? series.length - 1;
  const point = series[shown];
  const label = t('reports.trendOf', { name: trend.label });
  return (
    <section data-ui="Reports.trendCard" className={`${CARD} flex min-w-0 flex-col px-3 pb-2 pt-3 sm:px-4`}>
      <div className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 truncate text-xs font-medium text-zinc-600 dark:text-zinc-300">{trend.label}</h3>
        <Change value={trend.value} from={trend.prev} unit={trend.unit} better={trend.better} className="text-[11px]" />
      </div>
      {/* The day under the pointer, or the latest: a line kept for it, so nothing moves. */}
      <p translate="no" className="mt-0.5 flex h-6 items-baseline gap-1.5 tabular-nums" aria-live="polite">
        {point && (
          <>
            <span className="font-mono text-lg font-semibold leading-none text-zinc-900 dark:text-zinc-50">
              {figure(point.value)}{trend.unit === '%' ? '%' : trend.unit && <span className="ml-1 font-sans text-xs font-medium text-zinc-500 dark:text-zinc-400">{trend.unit}</span>}
            </span>
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">{short(point.date)}</span>
          </>
        )}
      </p>
      <div ref={ref} className="mt-1 w-full" style={{ height }}>
        {chart && (
          <svg role="img" aria-label={label} width={width} height={height} className="block touch-pan-y select-none" {...handlers}>
            {chart.ticks.map((value) => (
              <g key={value}>
                <line x1={TREND_PAD.left} x2={width - TREND_PAD.right} y1={chart.y(value)} y2={chart.y(value)} strokeWidth={1} className={GRID} />
                <text x={TREND_PAD.left - 6} y={chart.y(value)} dy="0.32em" textAnchor="end" className={`${AXIS_TEXT} font-mono`}>{figure(value)}</text>
              </g>
            ))}
            {chart.labels.map((day) => (
              <text key={day} x={chart.x(day)} y={height - 5} textAnchor={day === end ? 'end' : 'middle'} className={AXIS_TEXT}>{short(dayOf(day))}</text>
            ))}
            {picked !== null && <line x1={chart.xs[shown]} x2={chart.xs[shown]} y1={TREND_PAD.top} y2={height - TREND_PAD.bottom} strokeWidth={1} className="stroke-zinc-300 dark:stroke-zinc-600" />}
            {runsOf(series).map(([from, to]) => to > from && (
              <polyline key={from} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className={ACCENT_STROKE}
                points={series.slice(from, to + 1).map((p, i) => `${chart.xs[from + i]},${chart.y(p.value)}`).join(' ')} />
            ))}
            {series.map((p, i) => (
              <circle key={p.date} cx={chart.xs[i]} cy={chart.y(p.value)} r={i === shown ? 4 : 2.25} strokeWidth={i === shown ? 2 : 0} className={`${ACCENT_FILL} ${RING}`} />
            ))}
          </svg>
        )}
      </div>
    </section>
  );
}

/** The main figures' trends, side by side as far as the width allows. */
export function TrendCards({ trends, date }: { trends: ReportTrend[]; date: string }) {
  return (
    <div data-ui="Reports.trends" className="grid gap-2.5 sm:grid-cols-2 sm:gap-3 xl:grid-cols-4">
      {trends.map((trend) => <TrendCard key={`${trend.label}|${trend.unit}`} trend={trend} date={date} />)}
    </div>
  );
}
