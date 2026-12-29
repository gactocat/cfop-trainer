'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import { selectionHaptic } from '@/lib/haptics';
import { shownMs } from '@/lib/shown-time';
import type { StageStats } from '@/lib/solve/solve-analysis';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import { movesSpread, timeSpread, type Spread } from '@/lib/solve/spread';
import { niceTicks, useWidth } from './StatsCharts';
import { axisMetric } from './StatsPage';
import { GUIDE, Segmented } from './ui';

// Mock-up: how the cross's moves and times are spread, under the Cross
// card's figures, in four forms to choose from (note 31bd821b):
//   a  a histogram of the moves and one of the times, side by side where the card has the room
//   b  one histogram, of the moves or of the times
//   c  a dot for each solve, its moves across and its time up
//   d  a's two side by side in a narrow card too, with no scale of counts
// All of them are of the crosses the card's means are of (StageStats.cross.made),
// and the green line is at those means. The strong bars are what the line of
// words over them says: at first the fewest side by side with half of the
// solves or more, then the bar pressed (or under the pointer), whose solves
// are the strong part of the other histogram's bars too.

export type SpreadPlan = 'a' | 'b' | 'c' | 'd';
type Cross = NonNullable<StageStats['cross']>;

/** From this many crosses there is a chart. */
export const SPREAD_FROM = 5;
/** Up to this many, a bar is a stack of blocks, one for each solve. */
const BLOCKS_UP_TO = 30;

const STRONG = 'fill-zinc-500 dark:fill-zinc-400';
const SOFT = 'fill-zinc-300 dark:fill-zinc-700';
const GRID = 'stroke-zinc-200 dark:stroke-zinc-800';
const MEAN = 'stroke-emerald-600 dark:stroke-[#43bd89]';
const AXIS_TEXT = 'fill-faint text-note';
const AXIS_FIGURE = `${AXIS_TEXT} font-mono tabular-nums`;
const PAD = { top: 6, right: 2, bottom: 20, left: 30 };

/** The words, in the mock-up's two languages (messages.<locale>.ts once one is chosen). */
function useWords() {
  const { locale } = useT();
  return locale === 'ja' ? {
    moves: (range: string) => `${range} 手`,
    time: (range: string) => `${range} 秒`,
    share: (what: string, share: string) => `${what}が ${share}`,
    solves: (count: number) => `${count} 回`,
    dot: '点 1 つが 1 回',
    few: (count: number) => `Cross が ${SPREAD_FROM} 回になると、ばらつきのグラフが出ます。今は ${count} 回です。`,
    metric: '値',
  } : {
    moves: (range: string) => `${range} ${range === '1' ? 'move' : 'moves'}`,
    time: (range: string) => `${range} s`,
    share: (what: string, share: string) => `${what}: ${share}`,
    solves: (count: number) => `${count} ${count === 1 ? 'solve' : 'solves'}`,
    dot: 'One dot, one solve',
    few: (count: number) => `A chart of how they are spread comes with ${SPREAD_FROM} crosses. You have ${count}.`,
    metric: 'Figure',
  };
}

const pct = (share: number) => (share > 0 && share < 0.005 ? '<1%' : `${Math.round(share * 100)}%`);

type Kind = 'moves' | 'time';
interface Picked { kind: Kind; bar: number }

/** A figure's values, one for each cross in the same order, their bars and mean. */
interface Figure { kind: Kind; values: readonly number[]; spread: Spread; mean: number }

const barOf = (spread: Spread, value: number) => {
  const at = spread.bars.findIndex((bar) => value < bar.to - 1e-6);
  return at < 0 ? spread.bars.length - 1 : at;
};

/** An edge of a bar as written: moves whole, seconds with as many decimals as the bars' step has. */
const edge = (kind: Kind, value: number, step: number) => (kind === 'moves' ? String(value) : axisMetric('time', value, step));

/** The values bars `first` to `last` hold: "7", "6–8", "4–6" (seconds), "12+". */
function rangeOf({ kind, spread: { bars, step } }: Figure, first: number, last: number): string {
  const from = edge(kind, bars[first].from, step);
  if (bars[last].to === Infinity) return `${from}+`;
  if (kind === 'moves') return first === last ? from : `${from}–${bars[last].from}`;
  return `${from}–${edge(kind, bars[last].to, step)}`;
}

function useFigures(cross: Cross, bars?: number): { moves: Figure; time: Figure } | null {
  const { scales } = useT();
  return useMemo(() => {
    const { made, means } = cross;
    if (made.length < SPREAD_FROM || means.moves === null || means.ms === null) return null;
    const moves = made.map((s) => s.moves);
    // As shown, so the bars' edges are round in the times shown (`scales`: again as those change).
    const times = made.map((s) => (scales ? shownMs(s.ms) : s.ms));
    return {
      moves: { kind: 'moves', values: moves, spread: movesSpread(moves), mean: means.moves },
      time: { kind: 'time', values: times, spread: timeSpread(times, bars), mean: scales ? shownMs(means.ms) : means.ms },
    };
  }, [cross, scales, bars]);
}

/** The line of words over a chart: what it is of, and what its strong bars or dots are, in a line kept for it. */
function Lead({ title, small = false, children }: { title?: ReactNode; small?: boolean; children: ReactNode }) {
  return (
    <p className={`flex justify-between text-note text-faint ${small ? 'h-8 flex-col @min-[30rem]:h-5 @min-[30rem]:flex-row @min-[30rem]:items-center @min-[30rem]:gap-item' : 'h-5 items-center gap-item'}`} aria-live="polite">
      {title && <span lang="en" className="font-medium text-body">{title}</span>}
      <span className={`inline-flex min-w-0 items-center gap-pair whitespace-nowrap tabular-nums ${small ? '@min-[30rem]:ml-auto' : 'ml-auto'}`}>{children}</span>
    </p>
  );
}

const StrongMark = ({ dot = false }: { dot?: boolean }) => <span aria-hidden className={`size-2 shrink-0 bg-zinc-500 dark:bg-zinc-400 ${dot ? 'rounded-full' : 'rounded-mark'}`} />;

function MeanKey() {
  const { t } = useT();
  return (
    <p className="mt-item flex items-center justify-center gap-pair text-note text-faint">
      <span aria-hidden className="h-3 w-0.5 rounded-full bg-emerald-600 dark:bg-[#43bd89]" />{t('stats.mean')}
    </p>
  );
}

/** A bar's drawing: its top corners rounded, or a block for each solve. */
function BarShape({ x, width, base, height, blocks, className }: { x: number; width: number; base: number; height: number; blocks: number; className: string }) {
  if (height <= 0) return null;
  if (blocks > 0) {
    const h = height / blocks;
    return <>{Array.from({ length: blocks }, (_, i) => <rect key={i} x={x} y={base - (i + 1) * h + 1} width={width} height={Math.max(1, h - 2)} rx={Math.min(2, width / 3)} className={className} />)}</>;
  }
  const h = Math.max(1.5, height);
  const r = Math.min(3, width / 3, h);
  return <path className={className} d={`M${x},${base}v${-(h - r)}q0,${-r} ${r},${-r}h${width - 2 * r}q${r},0 ${r},${r}v${h - r}z`} />;
}

/** Every which bar has its value under it, so the values stand clear of each other. */
const everyFor = (slot: number, widest: number) => [1, 2, 5, 10, 20].find((n) => n * slot >= widest * 7 + 5) ?? 20;

/**
 * How many solves had each number of moves, or a time in each range of
 * them. `also`: the solves of the other histogram's bar picked, the strong
 * part of each bar here.
 */
function Histogram({ figure, picked, also, onPick, height, title, small = false }: {
  figure: Figure;
  picked: number | null;
  also: { values: readonly number[]; lead: string } | null;
  onPick: (bar: number | null) => void;
  height: number;
  title?: string;
  /** For a place half a phone's width: no scale of counts, the line of words under the title. */
  small?: boolean;
}) {
  const words = useWords();
  const [ref, width] = useWidth<HTMLDivElement>();
  const { kind, spread, mean, values } = figure;
  const { bars, step, most } = spread;
  const name = (first: number, last: number) => words[kind](rangeOf(figure, first, last));
  const lead = also ? also.lead
    : picked !== null ? `${words.share(name(picked, picked), pct(bars[picked].count / values.length))} · ${words.solves(bars[picked].count)}`
      : words.share(name(most.first, most.last), pct(most.share));
  const strong = (i: number) => (picked !== null ? i === picked : i >= most.first && i <= most.last);
  const alsoIn = useMemo(() => also && also.values.reduce((counts, value) => { counts[barOf(spread, value)]++; return counts; }, spread.bars.map(() => 0)), [also, spread]);

  const padLeft = small ? PAD.right : PAD.left;
  const top = Math.max(...bars.map((bar) => bar.count));
  const base = height - PAD.bottom;
  const slot = (width - padLeft - PAD.right) / bars.length;
  // No bar wider than 56 px where there are few.
  const drawn = Math.min(slot, 56);
  const left = padLeft + (slot - drawn) * bars.length / 2;
  const gap = Math.min(3, drawn * 0.15);
  const at = (i: number) => left + i * drawn;
  const tall = (count: number) => (count / top) * (base - PAD.top);
  const blocks = values.length <= BLOCKS_UP_TO;
  const ticks = niceTicks(0, top).ticks.filter((v) => Number.isInteger(v) && v > 0);
  const gathers = bars[bars.length - 1].to === Infinity;
  // Where the mean falls: moves stand at a bar's middle, times run from edge to edge.
  const along = Math.min(kind === 'moves' ? (mean - bars[0].from) / step + 0.5 : (mean - bars[0].from) / step, bars.length - (gathers ? 0.5 : 0));
  const labels = bars.map((bar) => edge(kind, bar.from, step));
  /** Where a value stands under `x`, whole within the drawing. */
  const inside = (x: number, text: string) => Math.max(text.length * 3.6, Math.min(width - text.length * 3.6, x));
  const every = everyFor(drawn, Math.max(...labels.map((l) => l.length)));

  return (
    <div data-ui={`CrossSpread.${kind}`} className="min-w-0">
      <Lead title={title} small={small}><StrongMark />{lead}</Lead>
      <div ref={ref} className="mt-pair w-full" style={{ height }}>
        {width > 0 && (
          <svg role="img" aria-label={`${title ?? kind}: ${lead}`} width={width} height={height} className="block touch-pan-y select-none"
            onPointerLeave={(event) => { if (event.pointerType === 'mouse') onPick(null); }}>
            {!small && ticks.map((v) => (
              <g key={v}>
                <line x1={padLeft} x2={width - PAD.right} y1={base - tall(v)} y2={base - tall(v)} strokeWidth={1} className={GRID} />
                <text x={padLeft - 6} y={base - tall(v)} dy="0.32em" textAnchor="end" className={AXIS_FIGURE}>{v}</text>
              </g>
            ))}
            {bars.map((bar, i) => {
              const box = { x: at(i) + gap / 2, width: drawn - gap, base };
              const part = alsoIn?.[i] ?? 0;
              return (
                <g key={i} data-bar={bar.count}>
                  <BarShape {...box} height={tall(bar.count)} blocks={blocks ? bar.count : 0} className={!alsoIn && strong(i) ? STRONG : SOFT} />
                  {part > 0 && <BarShape {...box} height={tall(part)} blocks={blocks ? part : 0} className={STRONG} />}
                </g>
              );
            })}
            <line x1={padLeft} x2={width - PAD.right} y1={base} y2={base} strokeWidth={1} className="stroke-zinc-300 dark:stroke-zinc-700" />
            <line data-mean x1={left + along * drawn} x2={left + along * drawn} y1={0} y2={base} strokeWidth={2} strokeLinecap="round" className={MEAN} />
            {/* Moves under their bars; times under the bars' edges, the last bar's own under its middle where it gathers the rest. */}
            {bars.map((bar, i) => {
              const last = i === bars.length - 1;
              if (last && gathers) return <text key={i} x={inside(at(i) + drawn / 2, `${labels[i]}+`)} y={height - 5} textAnchor="middle" className={AXIS_FIGURE}>{labels[i]}+</text>;
              const phase = Math.round(bar.from / step) % every;
              if (phase !== 0 || (gathers && (bars.length - 0.5 - i) * drawn < 28)) return null;
              return <text key={i} x={inside(at(i) + (kind === 'moves' ? drawn / 2 : 0), labels[i])} y={height - 5} textAnchor="middle" className={AXIS_FIGURE}>{labels[i]}</text>;
            })}
            {kind === 'time' && !gathers && Math.round(bars[bars.length - 1].to / step) % every === 0 && (
              <text x={inside(at(bars.length), edge(kind, bars[bars.length - 1].to, step))} y={height - 5} textAnchor="middle" className={AXIS_FIGURE}>{edge(kind, bars[bars.length - 1].to, step)}</text>
            )}
            {/* Each bar's press, as tall as the chart. */}
            {bars.map((_, i) => (
              <rect key={i} data-press={i} x={at(i)} y={0} width={drawn} height={height} fill="transparent"
                onPointerEnter={(event) => { if (event.pointerType === 'mouse') onPick(i); }}
                onClick={() => { selectionHaptic(); onPick(picked === i ? null : i); }} />
            ))}
          </svg>
        )}
      </div>
    </div>
  );
}

const TITLE: Record<Kind, 'solve.moves' | 'solve.time'> = { moves: 'solve.moves', time: 'solve.time' };
/** How a mean is written, as the card's own figures are. */
const meanOf = (kind: Kind, values: readonly number[]) => {
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  return kind === 'moves' ? mean.toFixed(1) : formatSolveTime(Math.round(mean), { asIs: true });
};

function PlanA({ figures, small = false }: { figures: { moves: Figure; time: Figure }; small?: boolean }) {
  const { t } = useT();
  const words = useWords();
  const [picked, setPicked] = useState<Picked | null>(null);
  const alsoFor = (kind: Kind) => {
    if (!picked || picked.kind === kind) return null;
    const other = figures[picked.kind];
    const values = figures[kind].values.filter((_, i) => barOf(other.spread, other.values[i]) === picked.bar);
    if (values.length === 0) return null;
    return { values, lead: `${words[picked.kind](rangeOf(other, picked.bar, picked.bar))}: ${t('stats.mean')} ${meanOf(kind, values)}` };
  };
  return (
    <div className="@container">
      <div className={`grid gap-area @min-[30rem]:gap-x-group ${small ? 'grid-cols-2' : '@min-[30rem]:grid-cols-2'}`}>
        {(['moves', 'time'] as const).map((kind) => (
          <Histogram key={kind} figure={figures[kind]} title={t(TITLE[kind])} small={small} height={small ? 112 : 128} picked={picked?.kind === kind ? picked.bar : null} also={alsoFor(kind)}
            onPick={(bar) => setPicked(bar === null ? null : { kind, bar })} />
        ))}
      </div>
      <MeanKey />
    </div>
  );
}

function PlanB({ figures }: { figures: { moves: Figure; time: Figure } }) {
  const { t } = useT();
  const words = useWords();
  const [kind, setKind] = useState<Kind>('moves');
  const [picked, setPicked] = useState<number | null>(null);
  return (
    <div className="@container">
      <Segmented label={words.metric} value={kind} onChange={(next) => { setKind(next); setPicked(null); }} className="mb-item"
        options={(['moves', 'time'] as const).map((value) => ({ value, label: t(TITLE[value]), lang: 'en' }))} />
      <Histogram key={kind} figure={figures[kind]} height={148} picked={picked} also={null} onPick={setPicked} />
      <MeanKey />
    </div>
  );
}

/** Where a column's dots stand: side by side from its middle in rows by time, closer where a row has many, so the column is as wide as it has solves there. */
function placeDots(ys: readonly number[], room: number, size: number, densest: number): { dx: number; y: number }[] {
  const rows = new Map<number, number>();
  const count = new Map<number, number>();
  for (const y of ys) { const row = Math.floor(y / size); count.set(row, (count.get(row) ?? 0) + 1); }
  const apart = Math.min(size, densest > 1 ? (room - size) / (densest - 1) : size);
  return ys.map((y) => {
    const row = Math.floor(y / size);
    const nth = rows.get(row) ?? 0;
    rows.set(row, nth + 1);
    return { dx: (nth - (count.get(row)! - 1) / 2) * apart, y: (row + 0.5) * size };
  });
}

function PlanC({ figures: { moves, time } }: { figures: { moves: Figure; time: Figure } }) {
  const { t } = useT();
  const words = useWords();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [picked, setPicked] = useState<number | null>(null);
  const cols = moves.spread.bars;
  const { bars, step } = time.spread;
  const height = Math.max(200, Math.min(260, Math.round(width * 0.5)));
  const top = 20;
  const bottom = height - 34;
  const count = moves.values.length;
  const size = count <= 30 ? 8 : count <= 300 ? 5 : count <= 2000 ? 3 : 2;
  const gathers = bars[bars.length - 1].to === Infinity;
  const slot = (width - PAD.left - PAD.right) / cols.length;
  const drawn = Math.min(slot, 72);
  const left = PAD.left + (slot - drawn) * cols.length / 2;
  const tall = (bottom - top) / bars.length;
  const y = (ms: number) => bottom - Math.min(bars.length - 0.5, (ms - bars[0].from) / step) * tall;
  const middle = (i: number) => left + (i + 0.5) * drawn;
  const dots = useMemo(() => {
    if (width <= 0) return [];
    const yOf = (ms: number) => {
      const along = (ms - bars[0].from) / step;
      return bottom - (gathers && along >= bars.length - 1 ? bars.length - 0.5 : along) * tall;
    };
    const columns = cols.map(() => [] as number[]);
    moves.values.forEach((value, i) => columns[barOf(moves.spread, value)].push(yOf(time.values[i])));
    let densest = 1;
    for (const ys of columns) {
      const rows = new Map<number, number>();
      for (const at of ys) { const row = Math.floor(at / size); rows.set(row, (rows.get(row) ?? 0) + 1); }
      densest = Math.max(densest, ...rows.values());
    }
    return columns.map((ys) => placeDots(ys, drawn - 4, size, densest));
  }, [width, cols, bars, step, bottom, tall, gathers, moves, time, size, drawn]);
  const own = picked === null ? null : time.values.filter((_, i) => barOf(moves.spread, moves.values[i]) === picked);
  const lead = picked === null || !own ? words.dot
    : own.length === 0 ? words.share(words.moves(rangeOf(moves, picked, picked)), pct(0))
      : `${words.share(words.moves(rangeOf(moves, picked, picked)), pct(own.length / count))} · ${t('stats.mean')} ${meanOf('time', own)}`;
  const every = Math.max(1, Math.ceil(24 / tall));
  const meanX = left + Math.min(cols.length - 0.5, moves.mean - cols[0].from + 0.5) * drawn;
  return (
    <div data-ui="CrossSpread.dots">
      <Lead><StrongMark dot />{lead}</Lead>
      <div ref={ref} className="mt-pair w-full" style={{ height }}>
        {width > 0 && (
          <svg role="img" aria-label={`${t('solve.moves')}, ${t('solve.time')}: ${lead}`} width={width} height={height} className="block touch-pan-y select-none"
            onPointerLeave={(event) => { if (event.pointerType === 'mouse') setPicked(null); }}>
            <text lang="en" x={0} y={10} className={AXIS_TEXT}>↑ {t('solve.time')}</text>
            <text lang="en" x={width - PAD.right} y={height - 3} textAnchor="end" className={AXIS_TEXT}>{t('solve.moves')} →</text>
            {bars.map((bar, i) => {
              const last = i === bars.length - 1 && gathers;
              if (!last && (Math.round(bar.from / step) % every !== 0 || (gathers && (bars.length - 0.5 - i) * tall < 16))) return null;
              const at = bottom - (last ? i + 0.5 : i) * tall;
              return (
                <g key={i}>
                  {!last && <line x1={PAD.left} x2={width - PAD.right} y1={at} y2={at} strokeWidth={1} className={GRID} />}
                  <text x={PAD.left - 6} y={at} dy="0.32em" textAnchor="end" className={AXIS_FIGURE}>{edge('time', bar.from, step)}{last && '+'}</text>
                </g>
              );
            })}
            {dots.map((column, i) => (
              <path key={i} data-dots={column.length} fill="none" strokeWidth={size - 0.75} strokeLinecap="round"
                className={picked === null || picked === i ? 'stroke-zinc-500 dark:stroke-zinc-400' : 'stroke-zinc-300 dark:stroke-zinc-700'}
                d={column.map((dot) => `M${(middle(i) + dot.dx).toFixed(1)},${dot.y.toFixed(1)}h0`).join('')} />
            ))}
            <line x1={meanX} x2={meanX} y1={top - 4} y2={bottom} strokeWidth={1.5} className={MEAN} />
            <line x1={PAD.left} x2={width - PAD.right} y1={y(time.mean)} y2={y(time.mean)} strokeWidth={1.5} className={MEAN} />
            {cols.map((bar, i) => (
              <text key={i} x={middle(i)} y={bottom + 14} textAnchor="middle" className={AXIS_FIGURE}>{bar.from}{bar.to === Infinity && '+'}</text>
            ))}
            {cols.map((_, i) => (
              <rect key={i} data-press={i} x={left + i * drawn} y={0} width={drawn} height={height} fill="transparent"
                onPointerEnter={(event) => { if (event.pointerType === 'mouse') setPicked(i); }}
                onClick={() => { selectionHaptic(); setPicked(picked === i ? null : i); }} />
            ))}
          </svg>
        )}
      </div>
      <MeanKey />
    </div>
  );
}

const PlanD = (props: Parameters<typeof PlanA>[0]) => <PlanA {...props} small />;
const PLANS = { a: PlanA, b: PlanB, c: PlanC, d: PlanD } as const;

export function CrossSpread({ cross, plan }: { cross: Cross; plan: SpreadPlan }) {
  const words = useWords();
  // Half a phone's width has the room for twelve bars.
  const figures = useFigures(cross, plan === 'd' ? 12 : undefined);
  if (!figures) return cross.made.length > 0 ? <p data-ui="CrossSpread.few" className={GUIDE}>{words.few(cross.made.length)}</p> : null;
  const Plan = PLANS[plan];
  return <div data-ui="CrossSpread" className="min-w-0 border-t border-zinc-200 pt-part lg:-mt-group lg:border-t-0 lg:pt-0 dark:border-zinc-800"><Plan key={plan} figures={figures} /></div>;
}

