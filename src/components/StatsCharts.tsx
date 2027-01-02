'use client';

import { Fragment, useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import type { DayCount, Metric, Period, PeriodPoint, StageMeans, StageStats } from '@/lib/solve/solve-analysis';
import { along, alongMoves, CROSS_CHART_FROM, movesScale, placeDots, timeScale } from '@/lib/solve/cross-chart';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import { shownMs } from '@/lib/shown-time';
import { activityLevels, activityWeeks, dayKey, DAYS_SHOWN } from '@/lib/solve/solve-analysis';
import { GUIDE, Loader } from './ui';
import { selectionHaptic } from '@/lib/haptics';

/**
 * The width of a box, then its height, followed as they change (0 before they are measured).
 * Read once before the first paint too: a ResizeObserver's first report
 * waits for a frame, which a tab in the background (or a page captured as
 * it is drawn) may not give, leaving a chart unmeasured.
 */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = ({ width: w, height: h }: { width: number; height: number }) => {
      if (w <= 0) return;
      setWidth(Math.floor(w));
      setHeight(Math.floor(h));
    };
    measure(el.getBoundingClientRect());
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width, height] as const;
}

/** How far back each period's chart goes: a month of days, a year of weeks, every month. */
const WINDOW: Record<Period, number | null> = { day: DAYS_SHOWN, week: 52, month: null };

export function usePeriodOptions() {
  const { t } = useT();
  return [
    { value: 'day' as const, label: t('stats.day') },
    { value: 'week' as const, label: t('stats.week') },
    { value: 'month' as const, label: t('stats.month') },
  ];
}

/** Only the points within the period's window back from today. */
export function windowed<P extends { start: Date }>(points: readonly P[], period: Period, today: Date): P[] {
  const back = WINDOW[period];
  if (back === null) return [...points];
  const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (period === 'day' ? back - 1 : back * 7));
  return points.filter((p) => p.start >= from);
}

/** How a period is named: "Dec 6", "Week of Nov 30", "Dec 2026". */
export function usePeriodName(period: Period) {
  const { t, intl } = useT();
  return useMemo(() => {
    const day = new Intl.DateTimeFormat(intl, { month: 'short', day: 'numeric' });
    const month = new Intl.DateTimeFormat(intl, { year: 'numeric', month: 'short' });
    return (start: Date) => (period === 'month' ? month.format(start)
      : period === 'week' ? t('stats.weekOf', { date: day.format(start) }) : day.format(start));
  }, [intl, period, t]);
}

/** Three or four ticks at round values (1, 2, 2.5 or 5 times a power of ten apart) within lo to hi. */
export function niceTicks(lo: number, hi: number): { ticks: number[]; step: number } {
  const span = hi - lo;
  const magnitude = 10 ** Math.floor(Math.log10(span / 3));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => span / s <= 3.5)!;
  const ticks: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) ticks.push(v);
  return { ticks, step };
}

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

const COUNT_H = 22;
/** Over the plot, room for the line that says which way is better. */
const PAD = { top: 16, right: 10, bottom: 18, left: 44 };
/** The mean's line and the best's dots: the app's green and the ink, each in its theme. */
const MEAN = 'stroke-emerald-600 dark:stroke-[#43bd89]';
const BEST = 'fill-zinc-700 dark:fill-zinc-200';
const RING = 'stroke-zinc-50 dark:stroke-[#101012]';
export const GRID = 'stroke-zinc-200 dark:stroke-zinc-800';
export const AXIS_TEXT = 'fill-faint text-note';

/**
 * A figure's mean (a line) and best (dots) period by period, oldest at the
 * left, each period where it falls in time; under them, how many solves
 * each period had, as short bars. The better way is up: for time and moves
 * the scale runs downwards, so going up is getting faster, which the top
 * left says ("↑ Better"). A press (or the pointer over it) picks a period,
 * whose figures the line above gives; the latest until one is picked, so
 * the line is never empty. `fill`: on a wide screen it takes the height its
 * panel has over, beside a taller one.
 */
export function ProgressChart({ points, better, format, axis, period, label, fill = false }: {
  points: readonly PeriodPoint[];
  better: 'low' | 'high';
  format: (value: number) => string;
  /** A tick's value, shorter (`step` the ticks' spacing). */
  axis: (value: number, step: number) => string;
  period: Period;
  /** What it shows, for screen readers. */
  label: string;
  fill?: boolean;
}) {
  const { t, tn } = useT();
  const [ref, width, height] = useWidth<HTMLDivElement>();
  const [picked, setPicked] = useState<number | null>(null);
  const name = usePeriodName(period);
  const { intl } = useT();
  const short = useMemo(() => new Intl.DateTimeFormat(intl, period === 'month' ? { year: '2-digit', month: 'short' } : { month: 'short', day: 'numeric' }), [intl, period]);
  const shown = picked !== null && picked < points.length ? picked : points.length - 1;
  const point = points[shown];

  // Taller as it is wider, so a wide column's chart is not a strip.
  const least = Math.max(150, Math.min(250, Math.round(width * 0.5)));
  const CHART_H = fill ? Math.max(least, height - COUNT_H) : least;
  const chart = useMemo(() => {
    if (width <= 0 || points.length === 0) return null;
    const plotW = width - PAD.left - PAD.right;
    const plotH = CHART_H - PAD.top - PAD.bottom;
    const t0 = points[0].start.getTime();
    const t1 = points[points.length - 1].start.getTime();
    const x = (p: PeriodPoint) => PAD.left + (t1 === t0 ? plotW / 2 : ((p.start.getTime() - t0) / (t1 - t0)) * plotW);
    const values = points.flatMap((p) => [p.mean, p.best]);
    let lo = Math.min(...values);
    let hi = Math.max(...values);
    if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * 0.08;
    lo -= pad;
    hi += pad;
    // Better at the top: the lowest at the top for time and moves.
    const y = (v: number) => PAD.top + (better === 'low' ? (v - lo) / (hi - lo) : (hi - v) / (hi - lo)) * plotH;
    const { ticks, step: tickStep } = niceTicks(lo, hi);
    const step = points.length > 1 ? plotW / (points.length - 1) : plotW;
    const most = Math.max(...points.map((p) => p.count));
    const barW = Math.max(2, Math.min(8, step * 0.6));
    // A few dates along the bottom, evenly spread over the points.
    const labels = points.length === 1 ? [0] : [...new Set([0, Math.round((points.length - 1) / 2), points.length - 1])];
    return { x, y, ticks, tickStep, step, most, barW, labels, plotW };
  }, [width, points, better, CHART_H]);

  return (
    <div data-ui="ProgressChart" className={`@container w-full ${fill ? 'lg:flex lg:flex-1 lg:flex-col' : ''}`}>
      {/* The period shown: its name, mean, best and count, in a line kept for it; in two where they never all fit
          (a phone), the count beside the name. */}
      <p className="flex h-9 flex-wrap content-start items-baseline justify-between gap-x-part text-note text-faint @md:h-5 @md:flex-nowrap" aria-live="polite">
        {point && (
          <>
            <span className="font-medium text-body">{name(point.start)}</span>
            <span className="tabular-nums @md:order-last">{tn('common.solves', point.count)}</span>
            <span className="flex basis-full items-baseline gap-item font-mono tabular-nums @md:ml-auto @md:basis-auto">
              <span><span className="font-sans">{t('stats.mean')}</span> <span className="font-semibold text-body">{format(point.mean)}</span></span>
              <span><span className="font-sans">{t('stats.bestShort')}</span> <span className="font-semibold text-body">{format(point.best)}</span></span>
            </span>
          </>
        )}
      </p>
      {/* To fill, the box is as tall as there is room for and the drawing, laid over it, never holds it open. */}
      <div ref={ref} className={`mt-pair flex w-full items-center justify-center ${fill ? 'relative lg:flex-1' : ''}`} style={{ [fill ? 'minHeight' : 'height']: least + COUNT_H }}>
        {!chart && <Loader className="size-6 text-[#43bd89]" delayed />}
        {chart && (
          <svg role="img" aria-label={label} width={width} height={CHART_H + COUNT_H} className={`block touch-pan-y select-none ${fill ? 'absolute inset-0' : ''}`}
            onPointerLeave={(event) => { if (event.pointerType === 'mouse') setPicked(null); }}>
            {chart.ticks.map((v, i) => (
              <g key={i}>
                <line x1={PAD.left} x2={width - PAD.right} y1={chart.y(v)} y2={chart.y(v)} strokeWidth={1} className={GRID} />
                <text x={PAD.left - 6} y={chart.y(v)} dy="0.32em" textAnchor="end" className={`${AXIS_TEXT} font-mono`}>{axis(v, chart.tickStep)}</text>
              </g>
            ))}
            <text x={PAD.left} y={PAD.top - 2} className={AXIS_TEXT}>↑ {t('stats.better')}</text>
            {chart.labels.map((i) => (
              <text key={i} x={chart.x(points[i])} y={CHART_H - 4} className={AXIS_TEXT}
                textAnchor={chart.labels.length === 1 ? 'middle' : i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}>
                {short.format(points[i].start)}
              </text>
            ))}
            {/* The period picked: a hairline down through it. */}
            {point && <line x1={chart.x(point)} x2={chart.x(point)} y1={PAD.top} y2={CHART_H + COUNT_H} strokeWidth={1} className="stroke-zinc-300 dark:stroke-zinc-600" />}
            {points.length > 1 && (
              <polyline fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className={MEAN}
                points={points.map((p) => `${chart.x(p)},${chart.y(p.mean)}`).join(' ')} />
            )}
            {points.map((p, i) => (
              <circle key={i} cx={chart.x(p)} cy={chart.y(p.best)} r={i === shown ? 5 : 4} strokeWidth={2} className={`${BEST} ${RING}`} />
            ))}
            {points.length === 1 && <circle cx={chart.x(points[0])} cy={chart.y(points[0].mean)} r={4} strokeWidth={2} className={`fill-emerald-600 dark:fill-[#43bd89] ${RING}`} />}
            {/* Solves in each period, as short bars along the foot. */}
            {points.map((p, i) => {
              const h = Math.max(1.5, (p.count / chart.most) * (COUNT_H - 4));
              return <rect key={i} x={chart.x(p) - chart.barW / 2} y={CHART_H + COUNT_H - h} width={chart.barW} height={h} rx={1}
                className={i === shown ? 'fill-zinc-500 dark:fill-zinc-400' : 'fill-zinc-300 dark:fill-zinc-700'} />;
            })}
            {/* Each period's press, wider than its marks. */}
            {points.map((p, i) => {
              const w = Math.max(chart.step, 12);
              return <rect key={i} x={chart.x(p) - w / 2} y={0} width={w} height={CHART_H + COUNT_H} fill="transparent"
                onPointerEnter={(event) => { if (event.pointerType === 'mouse') setPicked(i); }}
                onClick={() => { if (i !== shown) selectionHaptic(); setPicked(i); }} />;
            })}
          </svg>
        )}
      </div>
      {/* The key: the mean's line, the best's dot, the solves' bar. */}
      <div className="mt-item flex flex-wrap items-center justify-center gap-x-area gap-y-pair text-note text-faint">
        <Key mark={<span className="h-0.5 w-3 rounded-full bg-emerald-600 dark:bg-[#43bd89]" />}>{t('stats.mean')}</Key>
        <Key mark={<span className="size-2 rounded-full bg-zinc-700 dark:bg-zinc-200" />}>{t('stats.bestShort')}</Key>
        <Key mark={<span className="h-2 w-1.5 rounded-mark bg-zinc-300 dark:bg-zinc-700" />}>{t('stats.solves')}</Key>
      </div>
    </div>
  );
}

function Key({ mark, children }: { mark: ReactNode; children: ReactNode }) {
  return <span className="inline-flex items-center gap-pair">{mark}{children}</span>;
}

// --- The crosses, by moves and time

/** A plot's room around it: over it the time's name, under it the moves' ticks and name. */
const CROSS_PAD = { top: 26, right: 2, bottom: 34 };
/** With its key, as tall as the card's figures, which stand beside it on a wide screen. */
const CROSS_H = 212;
const CROSS_FOOT = CROSS_H - CROSS_PAD.bottom;
const DOT = { full: 'stroke-zinc-500 dark:stroke-zinc-400', faint: 'stroke-zinc-400 dark:stroke-zinc-600' };
/** A tick's width in px: the note's size (12 px at most) in the monospaced face, and a little for a wider fallback. */
export const tickWidth = (text: string) => text.length * 7.6;
/** How many of a scale's steps apart its ticks are, so that each has `need` px. */
const ticksApart = (step: number, need: number) => [1, 2, 5, 10, 20].find((n) => n * step >= need) ?? 50;

/**
 * Each cross a dot, its moves across and its time up (up is slower), so a
 * few moves that still took long show as dots high at the left; the green
 * lines are the card's own Moves and Time. The crosses are those the card's
 * means are of. Laid out by lib/solve/cross-chart.ts, and drawn as two paths
 * however many there are; where they are too many for a dot each, the key
 * says how many a dot stands for, and what a faint one is. Nothing in it is
 * pressed. With too few to have a shape, a line says when it comes.
 */
export function CrossChart({ made, means }: { made: NonNullable<StageStats['cross']>['made']; means: Pick<StageMeans, 'ms' | 'moves'> }) {
  const { t, scales } = useT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const enough = made.length >= CROSS_CHART_FROM && means.moves !== null && means.ms !== null;
  const values = useMemo(() => {
    if (!enough) return null;
    const moves = made.map((s) => s.moves);
    // As shown, so the ticks fall on round times shown (`scales`: again as those change).
    const times = made.map((s) => (scales ? shownMs(s.ms) : s.ms));
    return { moves, times, across: movesScale(moves), up: timeScale(times) };
  }, [enough, made, scales]);
  const chart = useMemo(() => {
    if (!values || width <= 0) return null;
    const { across, up } = values;
    const name = (i: number) => `${axisMetric('time', up.from + i * up.step, up.step)}${up.open && i === up.steps - 1 ? '+' : ''}`;
    const left = Math.ceil(Math.max(...Array.from({ length: up.steps + 1 }, (_, i) => tickWidth(name(i))))) + 8;
    const plot = width - left - CROSS_PAD.right;
    // A few columns stay together in the middle of a wide card.
    const column = Math.min(plot / across.steps, 72);
    const row = (CROSS_FOOT - CROSS_PAD.top) / up.steps;
    return { name, left, column, row, start: left + (plot - column * across.steps) / 2, ...placeDots({ ...values, column, row }) };
  }, [values, width]);

  if (!values) {
    return (
      <p data-ui="CrossChart.few" className={`flex min-h-12 items-center justify-center lg:h-full ${GUIDE}`}>
        {t('stats.crossChart.few', { from: CROSS_CHART_FROM, count: made.length })}
      </p>
    );
  }
  const { across, up } = values;
  const each = chart?.each ?? 1;
  const moves = means.moves!.toFixed(1);
  const label = t('stats.crossChart', { count: made.length, moves, time: formatSolveTime(means.ms, { average: true }) });
  return (
    <div data-ui="CrossChart" className="w-full min-w-0">
      <div ref={ref} className="w-full" style={{ height: CROSS_H }}>
        {chart && (
          <svg role="img" aria-label={label} width={width} height={CROSS_H} className="block select-none">
            <text lang="en" x={0} y={12} className={AXIS_TEXT}>↑ {t('solve.time')}</text>
            <text lang="en" x={width - CROSS_PAD.right} y={CROSS_H - 3} textAnchor="end" className={AXIS_TEXT}>{t('solve.moves')} →</text>
            {Array.from({ length: up.steps + (up.open ? 0 : 1) }, (_, i) => {
              // The step that takes the rest has its name in its middle and no line; the ticks too close under it are left out.
              const rest = up.open && i === up.steps - 1;
              if (!rest && (Math.round(up.from / up.step + i) % ticksApart(chart.row, 22) !== 0 || (up.open && (up.steps - 0.5 - i) * chart.row < 16))) return null;
              const y = CROSS_FOOT - (rest ? i + 0.5 : i) * chart.row;
              return (
                <g key={i}>
                  {!rest && <line x1={chart.left} x2={width - CROSS_PAD.right} y1={y} y2={y} strokeWidth={1} className={GRID} />}
                  <text x={chart.left - 6} y={y} dy="0.32em" textAnchor="end" className={`${AXIS_TEXT} font-mono`}>{chart.name(i)}</text>
                </g>
              );
            })}
            {[true, false].map((faint) => (
              <path key={String(faint)} data-dots={faint ? 'faint' : 'full'} fill="none" strokeWidth={chart.size - 0.75} strokeLinecap="round" className={faint ? DOT.faint : DOT.full}
                d={chart.dots.filter((dot) => dot.faint === faint).map(({ x, y }) => `M${(chart.start + x).toFixed(1)},${(CROSS_FOOT - y).toFixed(1)}h0`).join('')} />
            ))}
            <line x1={chart.start + alongMoves(across, means.moves!) * chart.column} x2={chart.start + alongMoves(across, means.moves!) * chart.column}
              y1={CROSS_PAD.top - 4} y2={CROSS_FOOT} strokeWidth={1.5} className={MEAN} />
            <line x1={chart.left} x2={width - CROSS_PAD.right} y1={CROSS_FOOT - along(up, shownMs(means.ms!)) * chart.row} y2={CROSS_FOOT - along(up, shownMs(means.ms!)) * chart.row}
              strokeWidth={1.5} className={MEAN} />
            {Array.from({ length: across.steps }, (_, i) => {
              const rest = across.open && i === across.steps - 1;
              const name = `${across.from + i}${rest ? '+' : ''}`;
              const need = tickWidth(String(across.from + across.steps)) + 5;
              if (!rest && ((across.from + i) % ticksApart(chart.column, need) !== 0 || (across.open && (across.steps - 1 - i) * chart.column < need + 4))) return null;
              return <text key={i} x={chart.start + (i + 0.5) * chart.column} y={CROSS_FOOT + 14} textAnchor="middle" className={`${AXIS_TEXT} font-mono`}>{name}</text>;
            })}
          </svg>
        )}
      </div>
      <div className="mt-item flex flex-wrap items-center justify-center gap-x-area gap-y-pair text-note text-faint">
        <Key mark={<span className="size-1.5 rounded-full bg-zinc-500 dark:bg-zinc-400" />}>{each === 1 ? t('stats.crossChart.dot') : t('stats.crossChart.dots', { count: each })}</Key>
        {each > 2 && <Key mark={<span className="size-1.5 rounded-full bg-zinc-400 dark:bg-zinc-600" />}>{t('stats.crossChart.faint')}</Key>}
        <Key mark={<span className="h-3 w-0.5 rounded-full bg-emerald-600 dark:bg-[#43bd89]" />}>{t('stats.mean')}</Key>
      </div>
    </div>
  );
}

// --- Activity

const CELL = 11;
const GAP = 3;
/** The weekday names' column. */
const DAY_NAMES = 30;
/** The shades of a day, none to most: the cube's green (#43bd89), light to deep, each in its theme. */
const SHADE = [
  'bg-zinc-200/70 dark:bg-zinc-800',
  'bg-[#c3ead8] dark:bg-[#1c4a37]',
  'bg-[#86d4b1] dark:bg-[#24714f]',
  'bg-[#43bd89] dark:bg-[#33a273]',
  'bg-[#23845b] dark:bg-[#62d9a4]',
] as const;

/** A day and its counts, in lines that break between them only. */
function DayWords({ words }: { words: readonly string[] }) {
  return words.map((word, i) => (
    <Fragment key={i}>
      {i > 0 && ' '}
      <span className={`whitespace-nowrap ${i === 0 ? 'font-medium text-body' : ''}`}>{word}</span>
      {i < words.length - 1 && '\u00a0·'}
    </Fragment>
  ));
}

/**
 * Practice day by day over the last year, as GitHub shows contributions: a
 * square a day, a week a column (Sunday at the top), the months over them,
 * each day shaded by how much was practised. On a narrow screen it starts
 * scrolled to the latest weeks, and keeps to them, or to the week scrolled
 * back to, as its width changes (an iPhone Duo folded); a month's name half
 * out of its window is not shown. A press on a day gives its count under it, in
 * a place kept for it: empty until then, and as tall as the longest day needs.
 */
export function ActivityGrid({ days, today }: { days: ReadonlyMap<string, DayCount>; today: Date }) {
  const { t, tn, intl } = useT();
  const [box, width] = useWidth<HTMLDivElement>();
  const scroller = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const weeks = useMemo(() => activityWeeks(today), [today]);
  const total = (c: DayCount | undefined) => (c ? c.solves + c.practice : 0);
  const level = useMemo(() => activityLevels([...days.values()].map(total)), [days]);
  // The month as a date writes it, which is shorter in some languages (Vietnamese
  // "thg 7" for "Tháng 7"), unless that is a bare number (Japanese, Chinese).
  const monthName = useMemo(() => {
    const own = new Intl.DateTimeFormat(intl, { month: 'short' });
    const inDate = new Intl.DateTimeFormat(intl, { month: 'short', day: 'numeric' });
    return { format: (date: Date) => {
      const part = inDate.formatToParts(date).find((p) => p.type === 'month')?.value;
      return part && /\D/.test(part) ? part : own.format(date);
    } };
  }, [intl]);
  const dayName = useMemo(() => new Intl.DateTimeFormat(intl, { month: 'short', day: 'numeric', weekday: 'short' }), [intl]);
  const weekday = useMemo(() => new Intl.DateTimeFormat(intl, { weekday: 'short' }), [intl]);
  // As wide as the panel lets the year be (squares of 11 to 16 px), scrolled where it does not fit.
  const cell = Math.max(CELL, Math.min(16, Math.floor((width - DAY_NAMES) / weeks.length) - GAP));
  // Where the person has it: the week at its left edge, or null for the latest weeks. Kept apart from
  // scrollLeft, which the browser cuts short where a wider window has less to scroll; with the width
  // and scrollLeft it was last seen at, to tell the person's scrolling from that.
  const place = useRef<{ week: number | null; width: number; left: number }>({ week: null, width: 0, left: 0 });
  const toPlace = useCallback(() => {
    const el = scroller.current;
    const first = el?.querySelector('button');
    if (!el || !first) return;
    const { week } = place.current;
    if (week === null) el.scrollLeft = el.scrollWidth;
    else el.scrollLeft += first.getBoundingClientRect().left + week * (cell + GAP) - el.getBoundingClientRect().left;
    place.current = { week, width: el.clientWidth, left: el.scrollLeft };
  }, [cell]);
  // Again in another language too, whose days' names beside the squares may be wider.
  useLayoutEffect(toPlace, [toPlace, width, weekday]);
  // Only the months' names that are whole in the scroller's window, as it is scrolled. Set on the
  // elements themselves: a render for each step of a scroll would draw the whole year again.
  const showWholeNames = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const { left, right } = el.getBoundingClientRect();
    const names = [...el.querySelectorAll<HTMLElement>('[data-month]')].map((name) => ({ name, at: name.getBoundingClientRect() }));
    for (const { name, at } of names) name.style.visibility = at.left >= left - 0.5 && at.right <= right + 0.5 ? '' : 'hidden';
  }, []);
  useLayoutEffect(showWholeNames, [showWholeNames, cell, width, weeks, monthName]);
  const onScroll = () => {
    const el = scroller.current;
    const first = el?.querySelector('button');
    if (!el || !first) return;
    if (el.clientWidth !== place.current.width) toPlace();
    else if (el.scrollLeft !== place.current.left) {
      const atEnd = el.scrollLeft >= el.scrollWidth - el.clientWidth - 1;
      const week = (el.getBoundingClientRect().left - first.getBoundingClientRect().left) / (cell + GAP);
      place.current = { week: atEnd ? null : week, width: el.clientWidth, left: el.scrollLeft };
    }
    showWholeNames();
  };

  const pickedDay = picked && weeks.flat().find((d) => d && dayKey(d) === picked);
  const counts = (c: DayCount | undefined) => (c ? [tn('common.solves', c.solves), tn('stats.practiceCount', c.practice)] : [t('stats.activity.none')]);
  // The longest date with the longest counts: takes the lines any day's may (with a little to
  // spare where it is drawn, as one of as many letters may be wider: Wed, Sun).
  const longest = (words: string[]) => words.reduce((a, b) => (b.length > a.length ? b : a), '');
  const active = days.size ? [...days.values()].map(counts) : [counts(undefined)];
  const room = [longest(weeks.flat().map((d) => (d ? dayName.format(d) : ''))), ...active[0].map((_, i) => longest(active.map((words) => words[i])))];

  return (
    <div ref={box} data-ui="ActivityGrid">
      {/* Room above for the marks over Thai letters, which the scroller would cut. */}
      <div ref={scroller} onScroll={onScroll} className="-mx-pair -mt-pair overflow-x-auto overflow-y-hidden px-pair pt-pair pb-pair">
        <div className="mx-auto flex w-max gap-[3px]">
          {/* Mon, Wed and Fri beside their rows. */}
          <div className="mr-pair flex flex-col gap-[3px] pt-[17px] text-note text-faint">
            {weeks[0].map((_, d) => (
              <span key={d} className="flex items-center leading-none" style={{ height: cell }}>
                {d % 2 === 1 ? weekday.format(new Date(2023, 0, 1 + d)) : ''}
              </span>
            ))}
          </div>
          {weeks.map((week, w) => {
            // A month's name over the week its first Sunday is in (the first column's only when it has most of its month to come).
            const start = week[0]!;
            const month = w === 0 ? (start.getDate() <= 21 ? monthName.format(start) : '')
              : start.getMonth() !== weeks[w - 1][0]!.getMonth() ? monthName.format(start) : '';
            return (
              <div key={w} className="flex flex-col gap-[3px]">
                <span className="h-[14px] whitespace-nowrap text-note leading-none text-faint" style={{ width: cell }}>{month && <span data-month>{month}</span>}</span>
                {week.map((day, d) => {
                  if (!day) return <span key={d} style={{ width: cell, height: cell }} />;
                  const key = dayKey(day);
                  const c = days.get(key);
                  const label = `${dayName.format(day)}: ${counts(c).join(' · ')}`;
                  return (
                    <button key={d} type="button" aria-label={label} title={label} aria-pressed={picked === key}
                      onClick={() => { selectionHaptic(); setPicked(picked === key ? null : key); }}
                      className={`rounded-mark ${SHADE[level(total(c))]} ${picked === key ? 'outline-2 outline-offset-1 outline-zinc-700 dark:outline-zinc-200' : ''} focus-visible:outline-2 focus-visible:outline-emerald-600`}
                      style={{ width: cell, height: cell }} />
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
      {/* The day picked, and the shades' key, which stays where it is whatever is picked. */}
      <div className="mt-item flex items-center justify-between gap-item text-note text-faint">
        <div className="grid min-w-0 flex-1 items-center tabular-nums *:[grid-area:1/1]">
          <span aria-hidden className="invisible pr-item"><DayWords words={room} /></span>
          <span aria-live="polite">{pickedDay && <DayWords words={[dayName.format(pickedDay), ...counts(days.get(dayKey(pickedDay)))]} />}</span>
        </div>
        <span className="flex shrink-0 items-center gap-pair">
          {t('stats.activity.less')}
          {SHADE.map((shade, i) => <span key={i} aria-hidden className={`rounded-mark ${shade}`} style={{ width: CELL - 1, height: CELL - 1 }} />)}
          {t('stats.activity.more')}
        </span>
      </div>
    </div>
  );
}

