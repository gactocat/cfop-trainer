'use client';

import { useId, useMemo, useState, type PointerEvent } from 'react';
import { useT } from '@/hooks/useT';
import { selectionHaptic } from '@/lib/haptics';
import { shownMs } from '@/lib/shown-time';
import type { SolveStage } from '@/lib/solve/cfop-split';
import { firstPeriod, type Period, type Solve } from '@/lib/solve/solve-analysis';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import { periodsAfter, pointKey, roundedParts, runsOf, stackTop, stageTrend, type StagePoint } from '@/lib/solve/stage-trend';
import { STAGE_COLOUR, STAGE_LABEL, StageMark } from './SolveStages';
import { AXIS_TEXT, axisMetric, GRID, niceTicks, tickWidth, usePeriodName, usePeriodOptions, useWidth, windowed } from './StatsCharts';
import { CARD, GUIDE, Loader, Segmented } from './ui';

/** Bars, or one area from period to period. Two to choose from: one of them goes when it is settled. */
export type TrendShape = 'bars' | 'area';
/** The height: seconds, or each stage's share of the whole. */
export type TrendUnit = 'time' | 'share';

const PAD = { top: 18, right: 2, bottom: 18 };
/** The most a period takes of the width, and its bar: a few stay together in the middle of a wide card. */
const SLOT = 88;
const BAR = 44;
/** How far over the plot a cut bar reaches, and the room its total takes there. */
const CUT_ROOM = 14;

/** A bar with its top corners rounded, as far as it is wide enough. */
function topRounded(x: number, y: number, w: number, h: number): string {
  const r = Math.min(3, w / 4, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** The letters of five figures that fit side by side at 320 px, with a little to spare for a wider face. */
const MOST_LETTERS = 32;
/** A time rounded to `step` ms, without the places under it. */
const written = (ms: number, step: number) => (step === 1 ? formatSolveTime(ms, { asIs: true }) : formatSolveTime(ms, { asIs: true }).slice(0, -2));

/** A period's figures over the chart, each stage's name with its colour (so it is the key too). */
function Reading({ point, stages, unit, name }: { point: StagePoint; stages: readonly SolveStage[]; unit: TrendUnit; name: string }) {
  const { t, tn } = useT();
  const inShares = () => roundedParts(point.parts.map((part) => (part / point.total) * 100), 0.1).map((share) => `${share.toFixed(1)}%`);
  const inTimes = (step: number) => roundedParts(point.parts.map(shownMs), step).map((ms) => written(ms, step));
  // To the thousandth, but to the tenth where solves over a minute would not fit side by side on the narrowest phone.
  const whole = Math.round(shownMs(point.total));
  const step = [written(whole, 1), ...inTimes(1)].join('').length > MOST_LETTERS ? 100 : 1;
  const figures = unit === 'share' ? inShares() : inTimes(step);
  // A figure under its name on a phone, beside it on a wider card.
  const cell = 'flex min-w-0 flex-col @md:flex-row @md:items-baseline @md:gap-pair';
  return (
    <div data-ui="StageTrend.reading" aria-live="polite" className="text-note text-faint">
      <p className="flex h-5 items-baseline justify-between gap-part whitespace-nowrap">
        <span className="font-medium text-body">{name}</span>
        <span className="tabular-nums">{tn('common.solves', point.count)}</span>
      </p>
      <p className="grid h-9 grid-cols-[repeat(5,auto)] justify-between gap-x-pair whitespace-nowrap @md:h-5">
        <span className={cell}>
          <span lang="en">{t('stats.mean')}</span>
          <span className="font-mono font-semibold tabular-nums text-body">{written(Math.round(whole / step) * step, step)}</span>
        </span>
        {stages.map((stage, i) => (
          <span key={stage} className={cell}>
            <span lang="en" className="inline-flex items-center gap-pair"><StageMark stage={stage} className="!h-2.5" />{i === 1 && stage === 'f2l1' ? 'F2L' : t(STAGE_LABEL[stage])}</span>
            <span className="font-mono tabular-nums text-body">{figures[i]}</span>
          </span>
        ))}
      </p>
    </div>
  );
}

/**
 * The mean solve of each day, week or month as its four stages standing on
 * each other, the cross at the foot: how long the whole takes, and which
 * stage got shorter. From 0 up, so shorter is better (the top left says so:
 * Progress has the better way up). Every period has its place, one without
 * a solve an empty one. A press (or the pointer over it) picks a period,
 * whose figures the lines above give; the latest until one is picked.
 */
function StackChart({ stages, points, period, shape, unit, label }: { stages: readonly SolveStage[]; points: readonly StagePoint[]; period: Period; shape: TrendShape; unit: TrendUnit; label: string }) {
  const { t, intl } = useT();
  const clip = useId();
  const [ref, width, height] = useWidth<HTMLDivElement>();
  const [picked, setPicked] = useState<string | null>(null);
  const name = usePeriodName(period);
  const short = useMemo(() => new Intl.DateTimeFormat(intl, period === 'month' ? { year: '2-digit', month: 'short' } : { month: 'short', day: 'numeric' }), [intl, period]);
  const point = points.find((p) => pointKey(p) === picked) ?? points[points.length - 1];

  const least = Math.max(190, Math.min(290, Math.round(width * 0.5)));
  const H = Math.max(least, height);
  const foot = H - PAD.bottom;
  const chart = useMemo(() => {
    if (width <= 0) return null;
    const whole = (p: StagePoint) => (unit === 'share' ? 100 : shownMs(p.total));
    const top = unit === 'share' ? 100 : stackTop(points.map(whole)) * 1.02;
    const cut = points.some((p) => whole(p) > top);
    const { ticks, step } = niceTicks(0, top);
    const tick = (v: number) => (unit === 'share' ? `${v}%` : axisMetric('time', v, step));
    const left = Math.ceil(Math.max(...ticks.map((v) => tickWidth(tick(v))))) + 8;
    const plot = width - left - PAD.right;
    const slots = periodsAfter(points[0].start, points[points.length - 1].start, period) + 1;
    const slot = Math.min(plot / slots, SLOT);
    const start = left + (plot - slot * slots) / 2;
    const bar = Math.min(BAR, Math.max(1.5, slot < 8 ? slot - 1 : slot * 0.72));
    const roof = PAD.top + (cut ? CUT_ROOM : 0);
    const y = (v: number) => foot - (v / top) * (foot - roof);
    const x = (p: StagePoint) => start + (periodsAfter(points[0].start, p.start, period) + 0.5) * slot;
    // Each part's foot and head, from the chart's foot up.
    const edges = (p: StagePoint) => {
      let sum = 0;
      return [0, ...p.parts.map((ms) => (sum += ms))].map((ms) => y(unit === 'share' ? (ms / p.total) * 100 : shownMs(ms)));
    };
    // Every period's date where each has the room; else the first, one about the middle and the last.
    const all = slot >= 64;
    const middle = (x(points[0]) + x(points[points.length - 1])) / 2;
    const near = points.reduce((a, b) => (Math.abs(x(b) - middle) < Math.abs(x(a) - middle) ? b : a));
    const dates = all ? points.map((p) => ({ p, anchor: 'middle' as const, at: x(p) })) : [
      { p: points[0], anchor: 'start' as const, at: x(points[0]) - bar / 2 },
      ...(points.length > 2 && Math.min(x(near) - x(points[0]), x(points[points.length - 1]) - x(near)) > 90 ? [{ p: near, anchor: 'middle' as const, at: x(near) }] : []),
      ...(points.length > 1 ? [{ p: points[points.length - 1], anchor: 'end' as const, at: x(points[points.length - 1]) + bar / 2 }] : []),
    ];
    return { whole, top, ticks, tick, left, slot, bar, roof, y, x, edges, dates };
  }, [width, points, period, unit, foot]);

  const nearest = (event: PointerEvent<SVGElement> | React.MouseEvent<SVGElement>) => {
    const at = event.clientX - event.currentTarget.getBoundingClientRect().left;
    return pointKey(points.reduce((a, b) => (Math.abs(chart!.x(b) - at) < Math.abs(chart!.x(a) - at) ? b : a)));
  };

  return (
    <div data-ui="StageTrend.chart" data-shape={shape} data-unit={unit} className="@container flex w-full flex-1 flex-col">
      <Reading point={point} stages={stages} unit={unit} name={name(point.start)} />
      {/* The box takes the height there is, and the drawing, laid over it, never holds it open. */}
      <div ref={ref} className="relative mt-item flex w-full flex-1 items-center justify-center" style={{ minHeight: least }}>
        {!chart && <Loader className="size-6 text-[#43bd89]" delayed />}
        {chart && (
          <svg role="img" aria-label={label} width={width} height={H} data-picked={pointKey(point)} className="absolute inset-0 block touch-pan-y select-none"
            onPointerMove={(event) => { if (event.pointerType === 'mouse') setPicked(nearest(event)); }}
            onPointerLeave={(event) => { if (event.pointerType === 'mouse') setPicked(null); }}
            onClick={(event) => {
              const next = nearest(event);
              if (next !== pointKey(point)) selectionHaptic();
              setPicked(next);
            }}>
            <rect width={width} height={H} fill="transparent" />
            <clipPath id={clip}><rect x={0} y={chart.roof - 4} width={width} height={foot - chart.roof + 4} /></clipPath>
            {/* The period picked: a light band behind its bar, or a hairline down to the area, which goes on through it. */}
            {shape === 'bars'
              ? <rect x={chart.x(point) - Math.max(chart.bar + 4, 10) / 2} y={PAD.top} width={Math.max(chart.bar + 4, 10)} height={foot - PAD.top} rx={3} className="fill-zinc-200/70 dark:fill-zinc-700/60" />
              : <line x1={chart.x(point)} x2={chart.x(point)} y1={PAD.top} y2={foot} strokeWidth={1} className="stroke-zinc-300 dark:stroke-zinc-600" />}
            {chart.ticks.map((v) => (
              <g key={v}>
                <line x1={chart.left} x2={width - PAD.right} y1={chart.y(v)} y2={chart.y(v)} strokeWidth={1} className={GRID} />
                <text x={chart.left - 6} y={chart.y(v)} dy="0.32em" textAnchor="end" className={`${AXIS_TEXT} font-mono`}>{chart.tick(v)}</text>
              </g>
            ))}
            {unit === 'time' && <text x={0} y={11} className={AXIS_TEXT}>↓ {t('stats.shorterBetter')}</text>}
            {chart.dates.map(({ p, anchor, at }) => (
              <text key={pointKey(p)} x={at} y={H - 4} textAnchor={anchor} className={AXIS_TEXT}>{short.format(p.start)}</text>
            ))}
            <g clipPath={`url(#${clip})`}>
              {shape === 'bars' ? points.map((p) => <Bar key={pointKey(p)} x={chart.x(p)} width={chart.bar} edges={chart.edges(p)} stages={stages} />)
                : runsOf(points, period).map((run) => (run.length === 1
                  // A period with none beside it has no breadth as an area: a thin bar.
                  ? <Bar key={pointKey(run[0])} x={chart.x(run[0])} width={Math.min(6, chart.bar)} edges={chart.edges(run[0])} stages={stages} />
                  : <Area key={pointKey(run[0])} at={run.map((p) => ({ x: chart.x(p), edges: chart.edges(p) }))} stages={stages} />))}
            </g>
            {shape === 'area' && (
              <line x1={chart.x(point)} x2={chart.x(point)} y1={Math.max(chart.roof - 4, chart.edges(point).at(-1)!)} y2={foot} strokeWidth={1.5} className="stroke-zinc-900 dark:stroke-zinc-50" />
            )}
            {/* One that goes on over the chart: a cut near its top, and its total over it. */}
            {points.filter((p) => chart.whole(p) > chart.top).map((p) => {
              const [x, half] = [chart.x(p), Math.max(chart.bar, 8) / 2 + 2];
              return (
                <g key={pointKey(p)} data-cut={pointKey(p)}>
                  <path d={`M${x - half},${chart.roof + 9}L${x + half},${chart.roof + 4}`} strokeWidth={3} className="stroke-white dark:stroke-zinc-900" />
                  <text x={Math.max(chart.left + 14, Math.min(width - 16, x))} y={chart.roof - 7} textAnchor="middle" className={`${AXIS_TEXT} font-mono`}>{axisMetric('time', Math.round(chart.whole(p) / 1000) * 1000, 1000)}</text>
                </g>
              );
            })}
          </svg>
        )}
      </div>
    </div>
  );
}

/** One period's parts, a hairline apart as a StageBar's. */
function Bar({ x, width, edges, stages }: { x: number; width: number; edges: readonly number[]; stages: readonly SolveStage[] }) {
  const last = edges.findLastIndex((y, i) => i > 0 && edges[i - 1] - y > 0.25);
  return (
    <g data-bar>
      {stages.map((stage, i) => {
        const [low, high] = [edges[i], edges[i + 1]];
        if (low - high <= 0.25) return null;
        const gap = i + 1 < last && low - high > 2 ? 1 : 0;
        const left = x - width / 2;
        return i + 1 === last ? <path key={stage} data-part={stage} d={topRounded(left, high, width, low - high)} fill={STAGE_COLOUR[stage]} />
          : <rect key={stage} data-part={stage} x={left} y={high + gap} width={width} height={low - high - gap} fill={STAGE_COLOUR[stage]} />;
      })}
    </g>
  );
}

/** Periods in a row, each stage a band between them. */
function Area({ at, stages }: { at: readonly { x: number; edges: readonly number[] }[]; stages: readonly SolveStage[] }) {
  return (
    <g data-area>
      {stages.map((stage, i) => (
        <path key={stage} data-part={stage} fill={STAGE_COLOUR[stage]}
          d={`M${at.map(({ x, edges }) => `${x},${edges[i + 1]}`).join('L')}L${at.toReversed().map(({ x, edges }) => `${x},${edges[i]}`).join('L')}Z`} />
      ))}
      {stages.slice(1).map((stage, i) => (
        <polyline key={stage} fill="none" strokeWidth={1} className="stroke-white dark:stroke-zinc-900" points={at.map(({ x, edges }) => `${x},${edges[i + 1]}`).join(' ')} />
      ))}
    </g>
  );
}

/** How the mean solve and its stages went over time, on a card of the stages' panel; it opens with days while the solves go back a short while, as Progress. */
export function StageTrend({ solves, shape = 'bars', unit = 'time' }: { solves: readonly Solve[]; shape?: TrendShape; unit?: TrendUnit }) {
  const { t } = useT();
  const periods = usePeriodOptions();
  const [chosen, setPeriod] = useState<Period | null>(null);
  const [today] = useState(() => new Date());
  const first = useMemo(() => firstPeriod(solves, today), [solves, today]);
  const period = chosen ?? first;
  const trend = useMemo(() => stageTrend(solves, period), [solves, period]);
  const points = useMemo(() => windowed(trend.points, period, today), [trend, period, today]);
  if (trend.points.length === 0) return null;
  return (
    <section data-ui="StageTrend" className={`${CARD} flex flex-col p-surface lg:h-full`}>
      <div className="mb-part flex flex-wrap items-center justify-between gap-item">
        <h3 className="text-read font-semibold text-body">{t('stats.stageTrend')}</h3>
        <Segmented label={t('stats.period')} value={period} onChange={setPeriod} options={periods} />
      </div>
      {points.length > 0 ? <StackChart key={period} stages={trend.parts} points={points} period={period} shape={shape} unit={unit} label={t('stats.stageTrend')} />
        : <p className={`flex min-h-[13.5rem] flex-1 items-center justify-center ${GUIDE}`}>{t('stats.progress.none')}</p>}
    </section>
  );
}
