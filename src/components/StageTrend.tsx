'use client';

import { useId, useMemo, useState, type PointerEvent } from 'react';
import { useT } from '@/hooks/useT';
import { selectionHaptic } from '@/lib/haptics';
import { shownMs } from '@/lib/shown-time';
import type { SolveStage } from '@/lib/solve/cfop-split';
import { firstPeriod, type Period, type Solve } from '@/lib/solve/solve-analysis';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import { periodsAfter, pointKey, roundedParts, stackTop, stageTrend, type StagePoint } from '@/lib/solve/stage-trend';
import { PartMark, recogColour, STAGE_COLOUR, STAGE_LABEL, StageMark } from './SolveStages';
import { AXIS_TEXT, axisMetric, GRID, niceTicks, tickWidth, usePeriodName, usePeriodOptions, useWidth, windowed } from './StatsCharts';
import { CARD, GUIDE, Loader, Segmented } from './ui';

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
function Reading({ point, stages, name }: { point: StagePoint; stages: readonly SolveStage[]; name: string }) {
  const { t, tn } = useT();
  const inTimes = (step: number) => roundedParts(point.parts.map(shownMs), step).map((ms) => written(ms, step));
  // To the thousandth, but to the tenth where solves over a minute would not fit side by side on the narrowest phone.
  const whole = Math.round(shownMs(point.total));
  const step = [written(whole, 1), ...inTimes(1)].join('').length > MOST_LETTERS ? 100 : 1;
  const figures = inTimes(step);
  // A figure under its name on a phone, beside it on a wider card; the names and figures of all five stand on one line (a mark, without words, would set its own).
  const cell = 'flex min-w-0 flex-col @md:flex-row @md:items-baseline @md:gap-pair';
  return (
    <div data-ui="StageTrendChart.reading" aria-live="polite" className="text-note text-faint">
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
            <span lang="en" className="inline-flex items-baseline gap-pair"><StageMark stage={stage} className="!h-2.5 self-center" />{i === 1 && stage === 'f2l1' ? 'F2L' : t(STAGE_LABEL[stage])}</span>
            <span className="font-mono tabular-nums text-body">{figures[i]}</span>
            {/* What the bar shows by its shades. */}
            {point.recognition[i] > 0 && <span className="sr-only">({t('solve.stage.recognition')} {written(Math.round(shownMs(point.recognition[i]) / step) * step, step)})</span>}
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
export function StageTrendChart({ stages, points, period, label }: { stages: readonly SolveStage[]; points: readonly StagePoint[]; period: Period; label: string }) {
  const { t, intl, scales } = useT();
  const clip = useId();
  const [ref, width, height] = useWidth<HTMLDivElement>();
  const [picked, setPicked] = useState<string | null>(null);
  const name = usePeriodName(period);
  const short = useMemo(() => new Intl.DateTimeFormat(intl, period === 'month' ? { year: '2-digit', month: 'short' } : { month: 'short', day: 'numeric' }), [intl, period]);
  const point = points.find((p) => pointKey(p) === picked) ?? points[points.length - 1];

  // The line in its place, where a period has none, is as tall (StageTrend).
  const least = Math.max(190, Math.min(290, Math.round(width * 0.5)));
  const H = Math.max(least, height);
  const foot = H - PAD.bottom;
  const chart = useMemo(() => {
    if (width <= 0) return null;
    // As shown, so the ticks fall on round times shown (`scales`: again as those change).
    const shown = (ms: number) => (scales ? shownMs(ms) : ms);
    const whole = (p: StagePoint) => shown(p.total);
    const top = stackTop(points.map(whole)) * 1.02;
    const cut = points.some((p) => whole(p) > top);
    const { ticks, step } = niceTicks(0, top);
    const tick = (v: number) => axisMetric('time', v, step);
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
      return [0, ...p.parts.map((ms) => (sum += ms))].map((ms) => y(shown(ms)));
    };
    // Where each part's recognition ends, on its way up.
    const cuts = (p: StagePoint) => {
      let sum = 0;
      return p.parts.map((ms, i) => {
        const cut = y(shown(sum + p.recognition[i]));
        sum += ms;
        return cut;
      });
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
    return { whole, top, ticks, tick, left, slot, bar, roof, y, x, edges, cuts, dates };
  }, [width, points, period, foot, scales]);

  const nearest = (event: PointerEvent<SVGElement> | React.MouseEvent<SVGElement>) => {
    const at = event.clientX - event.currentTarget.getBoundingClientRect().left;
    return pointKey(points.reduce((a, b) => (Math.abs(chart!.x(b) - at) < Math.abs(chart!.x(a) - at) ? b : a)));
  };

  return (
    <div data-ui="StageTrendChart" className="@container flex w-full flex-1 flex-col">
      <Reading point={point} stages={stages} name={name(point.start)} />
      {/* The box takes the height there is, and the drawing, laid over it, never holds it open. */}
      <div ref={ref} className="relative mt-item flex w-full flex-1 items-center justify-center" style={{ minHeight: least }}>
        {!chart && <Loader className="size-6 text-[#43bd89]" delayed />}
        {/* What fainter and full mean, in grey as it is so of every stage; the figures above say it to who hears them. */}
        {chart && (
          <p aria-hidden data-ui="StageTrendChart.key" lang="en" className="pointer-events-none absolute right-0 top-px z-1 flex gap-item whitespace-nowrap text-note leading-none text-faint">
            <span><PartMark part="recognition" />{t('solve.stage.recognition')}</span>
            <span><PartMark part="execution" />{t('solve.stage.execution')}</span>
          </p>
        )}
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
            {/* The period picked: a light band behind its bar. */}
            <rect x={chart.x(point) - Math.max(chart.bar + 4, 10) / 2} y={PAD.top} width={Math.max(chart.bar + 4, 10)} height={foot - PAD.top} rx={3} className="fill-zinc-200/70 dark:fill-zinc-700/60" />
            {chart.ticks.map((v) => (
              <g key={v}>
                <line x1={chart.left} x2={width - PAD.right} y1={chart.y(v)} y2={chart.y(v)} strokeWidth={1} className={GRID} />
                <text x={chart.left - 6} y={chart.y(v)} dy="0.32em" textAnchor="end" className={`${AXIS_TEXT} font-mono`}>{chart.tick(v)}</text>
              </g>
            ))}
            <text x={0} y={11} className={AXIS_TEXT}>↓ {t('stats.shorterBetter')}</text>
            {chart.dates.map(({ p, anchor, at }) => (
              <text key={pointKey(p)} x={at} y={H - 4} textAnchor={anchor} className={AXIS_TEXT}>{short.format(p.start)}</text>
            ))}
            <g clipPath={`url(#${clip})`}>
              {points.map((p) => <Bar key={pointKey(p)} name={pointKey(p)} x={chart.x(p)} width={chart.bar} edges={chart.edges(p)} cuts={chart.cuts(p)} stages={stages} />)}
            </g>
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

/** One period's parts, a hairline apart as a StageBar's, each from its recognition at the foot (fainter, left out under a pixel) up to its execution, with nothing between. */
function Bar({ name, x, width, edges, cuts, stages }: { name: string; x: number; width: number; edges: readonly number[]; cuts: readonly number[]; stages: readonly SolveStage[] }) {
  const last = edges.findLastIndex((y, i) => i > 0 && edges[i - 1] - y > 0.25);
  const left = x - width / 2;
  return (
    <g data-bar={name}>
      {stages.map((stage, i) => {
        const [low, high] = [edges[i], edges[i + 1]];
        if (low - high <= 0.25) return null;
        const top = high + (i + 1 < last && low - high > 2 ? 1 : 0);
        const cut = low - cuts[i] < 1 ? low : Math.max(top, cuts[i]);
        // A little under recognition's edge, so nothing shows between the two.
        const foot = Math.min(low, cut + 0.5);
        return (
          <g key={stage} data-part={stage} style={{ fill: STAGE_COLOUR[stage] }}>
            {i + 1 === last ? <path d={topRounded(left, top, width, foot - top)} /> : <rect x={left} y={top} width={width} height={foot - top} />}
            {cut < low && <rect data-recog={stage} x={left} y={cut} width={width} height={low - cut} style={{ fill: recogColour(stage) }} />}
          </g>
        );
      })}
    </g>
  );
}

/** How the mean solve and its stages went over time, on a card of the stages' panel; it opens with days while the solves go back a short while, as Progress. */
export function StageTrend({ solves }: { solves: readonly Solve[] }) {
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
      {points.length > 0 ? <StageTrendChart key={period} stages={trend.parts} points={points} period={period} label={t('stats.stageTrend')} />
        // As tall as the chart with its figures, so what is under the card stays where it is.
        : (
          <div className="@container flex flex-1 flex-col">
            <p className={`flex min-h-[calc(4rem+clamp(190px,50cqw,290px))] flex-1 items-center justify-center @md:min-h-[calc(3rem+clamp(190px,50cqw,290px))] ${GUIDE}`}>{t('stats.progress.none')}</p>
          </div>
        )}
    </section>
  );
}
