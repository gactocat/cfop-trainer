'use client';

import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import type { DayCount, Period, PeriodPoint } from '@/lib/solve/solve-analysis';
import { activityLevels, activityWeeks, dayKey, DAYS_SHOWN } from '@/lib/solve/solve-analysis';
import { Loader } from './ui';
import { selectionHaptic } from '@/lib/haptics';

/**
 * The width of a box, followed as it changes (0 before it is measured).
 * Read once before the first paint too: a ResizeObserver's first report
 * waits for a frame, which a tab in the background (or a page captured as
 * it is drawn) may not give, leaving a chart unmeasured.
 */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = (w: number) => { if (w > 0) setWidth(Math.floor(w)); };
    measure(el.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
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

const COUNT_H = 22;
/** Over the plot, room for the line that says which way is better. */
const PAD = { top: 16, right: 10, bottom: 18, left: 44 };
/** The mean's line and the best's dots: the app's green and the ink, each in its theme. */
const MEAN = 'stroke-emerald-600 dark:stroke-[#43bd89]';
const BEST = 'fill-zinc-700 dark:fill-zinc-200';
const RING = 'stroke-zinc-50 dark:stroke-[#101012]';
const GRID = 'stroke-zinc-200 dark:stroke-zinc-800';
const AXIS_TEXT = 'fill-faint text-note';

/**
 * A figure's mean (a line) and best (dots) period by period, oldest at the
 * left, each period where it falls in time; under them, how many solves
 * each period had, as short bars. The better way is up: for time and moves
 * the scale runs downwards, so going up is getting faster, which the top
 * left says ("↑ Better"). A press (or the pointer over it) picks a period,
 * whose figures the line above gives; the latest until one is picked, so
 * the line is never empty.
 */
export function ProgressChart({ points, better, format, axis, period, label }: {
  points: readonly PeriodPoint[];
  better: 'low' | 'high';
  format: (value: number) => string;
  /** A tick's value, shorter (`step` the ticks' spacing). */
  axis: (value: number, step: number) => string;
  period: Period;
  /** What it shows, for screen readers. */
  label: string;
}) {
  const { t, tn } = useT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [picked, setPicked] = useState<number | null>(null);
  const name = usePeriodName(period);
  const { intl } = useT();
  const short = useMemo(() => new Intl.DateTimeFormat(intl, period === 'month' ? { year: '2-digit', month: 'short' } : { month: 'short', day: 'numeric' }), [intl, period]);
  const shown = picked !== null && picked < points.length ? picked : points.length - 1;
  const point = points[shown];

  // Taller as it is wider, so a wide column's chart is not a strip.
  const CHART_H = Math.max(150, Math.min(250, Math.round(width * 0.5)));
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
    <div data-ui="ProgressChart" className="w-full">
      {/* The period shown: its name, mean, best and count, in a line kept for it. */}
      <p className="flex h-5 items-baseline justify-between gap-part text-note text-faint" aria-live="polite">
        {point && (
          <>
            <span className="truncate font-medium text-body">{name(point.start)}</span>
            <span className="flex shrink-0 items-baseline gap-item font-mono tabular-nums">
              <span><span className="font-sans">{t('stats.mean')}</span> <span className="font-semibold text-body">{format(point.mean)}</span></span>
              <span><span className="font-sans">{t('stats.bestShort')}</span> <span className="font-semibold text-body">{format(point.best)}</span></span>
              <span className="font-sans">{tn('common.solves', point.count)}</span>
            </span>
          </>
        )}
      </p>
      <div ref={ref} className="mt-pair flex w-full items-center justify-center" style={{ height: (width > 0 ? CHART_H : 150) + COUNT_H }}>
        {!chart && <Loader className="size-6 text-[#43bd89]" delayed />}
        {chart && (
          <svg role="img" aria-label={label} width={width} height={CHART_H + COUNT_H} className="block touch-pan-y select-none"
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

/**
 * Practice day by day over the last year, as GitHub shows contributions: a
 * square a day, a week a column (Sunday at the top), the months over them,
 * each day shaded by how much was practised. On a narrow screen it starts
 * scrolled to the latest weeks, and keeps to them, or to the week scrolled
 * back to, as its width changes (an iPhone Duo folded); a month's name half
 * out of its window is not shown. A press on a day gives its count in the line
 * under it (kept for it); until then, the year's.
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

  const year = useMemo(() => {
    let solves = 0;
    let practice = 0;
    for (const week of weeks) for (const day of week) {
      const c = day && days.get(dayKey(day));
      if (c) { solves += c.solves; practice += c.practice; }
    }
    return { solves, practice };
  }, [weeks, days]);

  const pickedDay = picked && weeks.flat().find((d) => d && dayKey(d) === picked);
  const pickedCount = picked ? days.get(picked) : undefined;
  const counts = (c: DayCount) => [tn('common.solves', c.solves), tn('stats.practiceCount', c.practice)].join(' · ');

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
                  const label = `${dayName.format(day)}: ${c ? counts(c) : t('stats.activity.none')}`;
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
      {/* The day picked, or the year's; and the shades' key. */}
      <div className="mt-item flex flex-wrap items-center justify-between gap-x-area gap-y-item text-note text-faint">
        <span aria-live="polite" className="min-h-4 tabular-nums">
          {pickedDay ? <><span className="font-medium text-body">{dayName.format(pickedDay)}</span> · {pickedCount ? counts(pickedCount) : t('stats.activity.none')}</>
            : t('stats.activity.year', { counts: counts(year) })}
        </span>
        <span className="flex items-center gap-pair">
          {t('stats.activity.less')}
          {SHADE.map((shade, i) => <span key={i} aria-hidden className={`rounded-mark ${shade}`} style={{ width: CELL - 1, height: CELL - 1 }} />)}
          {t('stats.activity.more')}
        </span>
      </div>
    </div>
  );
}

