// A timed practice attempt's moves on a line in proportion to time: the
// moves split at their pauses into runs, each run a block on a band, the
// pace (TPS) as an area over it, and each run's moves written over its
// block, placed so they stay on one row. Used by the result's timeline
// (PracticeRuns) and the share image (card.tsx). Pure.

import { shownTps } from '@/lib/shown-time';

/** What the line needs of each move: when it was made (ms from the first) and the time before it. */
export interface RunMove {
  move: string;
  t: number;
  dt: number;
}

/** The usual time a move takes (the median), ms. */
export function usualMove(moves: readonly RunMove[]): number {
  const sorted = moves.slice(1).map((m) => m.dt).sort((a, b) => a - b);
  return Math.max(40, sorted.length ? sorted[Math.floor(sorted.length / 2)] : 100);
}

/**
 * The line's scale: a move is a block ending where it was made, as long as
 * the usual move at most, so a pause before it is a gap. The first move's
 * block starts a usual move before 0.
 */
export function runScale(moves: readonly RunMove[]) {
  const usual = usualMove(moves);
  const start = -usual;
  const end = moves[moves.length - 1].t;
  const span = Math.max(1, end - start);
  const blocks = moves.map((m, i) => ({ from: m.t - (i === 0 ? usual : Math.min(m.dt, usual)), to: m.t }));
  return { usual, start, span, blocks, share: (ms: number) => (ms - start) / span };
}
export type RunScale = ReturnType<typeof runScale>;

/** A pause splits the moves when the time before a move is over twice the usual and 0.15 s over it. */
const runBreak = (dt: number, usual: number) => dt >= Math.max(usual * 2, usual + 150);

/** A run of moves between pauses: its first and last move, and its block (ms). */
export interface Run { from: number; to: number; start: number; end: number }

export function movesInRuns(moves: readonly RunMove[], scale: RunScale): Run[] {
  const runs: Run[] = [];
  moves.forEach((m, i) => {
    if (i === 0 || runBreak(m.dt, scale.usual)) runs.push({ from: i, to: i, start: scale.blocks[i].from, end: m.t });
    else Object.assign(runs[runs.length - 1], { to: i, end: m.t });
  });
  return runs;
}

const erf = (x: number) => {
  // Abramowitz and Stegun 7.1.26.
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
};
const normalCdf = (x: number) => 0.5 * (1 + erf(x / Math.SQRT2));

/**
 * The pace over time, moves per second: each move a bell (0.8 of the
 * usual move wide, 50 ms at least) summed, so a quick pair is smoothed
 * into its run and a pause falls to 0. Near the first and last moves it is
 * divided by the part of the bell inside the attempt, so the ends do not
 * sag; before the first move it holds the first move's pace.
 */
export function paceOverTime(moves: readonly RunMove[], usual: number): (ms: number) => number {
  const sigma = Math.max(50, usual * 0.8);
  const first = moves[0].t;
  const last = moves[moves.length - 1].t;
  return (at: number) => {
    const ms = Math.max(first, at);
    let sum = 0;
    for (const m of moves) sum += Math.exp(-((ms - m.t) ** 2) / (2 * sigma * sigma));
    const inside = Math.max(0.5, normalCdf((last - ms) / sigma) - normalCdf((first - ms) / sigma));
    return (sum / (sigma * Math.sqrt(2 * Math.PI)) / inside) * 1000;
  };
}

/**
 * The pace's line across `width` (y down, 0 to `height`), a point every few
 * px, and its scale's guides: one or two round paces (0.5, 1, 2, 5, 10,
 * ... TPS apart) up to 0.85 of its highest, clear of the top and of each
 * other so each guide's name fits under it, and where each falls (y).
 */
export function paceLine(moves: readonly RunMove[], scale: RunScale, width: number, height: number, step = 3): { points: { x: number; y: number }[]; ticks: { tps: number; y: number }[] } {
  const f = paceOverTime(moves, scale.usual);
  const xs: number[] = [];
  for (let x = 0; x < width; x += step) xs.push(x);
  xs.push(width);
  // As shown (shown-time.ts): the moves over the time shown.
  const values = xs.map((x) => shownTps(f(scale.start + (x / width) * scale.span)));
  const most = Math.max(1, ...values);
  const top = 2;
  const y = (tps: number) => height - (tps / most) * (height - top);
  const room = most * 0.85;
  // Two guides only when there is room for a name between them.
  const apart = [0.5, 1, 2, 5, 10, 20, 50].find((s) => Math.floor(room / s) <= 1 || (Math.floor(room / s) === 2 && (s / most) * (height - top) >= 12)) ?? 100;
  const ticks: { tps: number; y: number }[] = [];
  for (let k = 1; k * apart <= room; k++) ticks.push({ tps: k * apart, y: y(k * apart) });
  return { points: xs.map((x, i) => ({ x, y: y(values[i]) })), ticks };
}

/** A smooth line through points (Catmull-Rom as cubic Béziers), kept between `top` and `bottom`, as an SVG path. */
export function smoothPath(points: readonly { x: number; y: number }[], top: number, bottom: number): string {
  if (points.length === 0) return '';
  const clamp = (y: number) => Math.max(top, Math.min(bottom, y));
  let d = `M${points[0].x.toFixed(1)},${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: clamp(p1.y + (p2.y - p0.y) / 6) };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: clamp(p2.y - (p3.y - p1.y) / 6) };
    d += ` C${c1.x.toFixed(1)},${c1.y.toFixed(1)} ${c2.x.toFixed(1)},${c2.y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

// --- Placing the runs' moves

/** The least room between two runs' words, px. */
export const WORD_GAP = 8;
/** How much of its block a run's words must cover (or the whole block, or the words, when either is narrower), px. */
const COVER = 12;

/** A way to write the runs' moves: the font size (px) and the space between moves (in em, added to a space's own). */
export interface RunText { size: number; spacing: number }

/**
 * The ways to write them, the first that fits wins: the notation's size,
 * then a px smaller, then the moves closer together, then a px smaller
 * again (a narrow phone with a long or crowded attempt).
 */
export const RUN_TEXTS: readonly RunText[] = [
  { size: 12, spacing: 0 },
  { size: 11, spacing: 0 },
  { size: 11, spacing: -0.2 },
  { size: 10, spacing: -0.2 },
];

export interface PlacedRun extends Run {
  left: number;
  width: number;
  /** Under the band: the last resort, when they cannot share the row over it. */
  below: boolean;
}

/**
 * Where a row's words go: each as near its block's middle as it can be
 * (the least squared shift; isotonic regression on the left edges less
 * the widths before them), WORD_GAP apart, inside the line. Null when
 * they do not fit, or one would no longer cover enough of its block.
 */
function placeRow(runs: readonly Run[], widths: readonly number[], width: number, scale: RunScale): number[] | null {
  const n = runs.length;
  if (n === 0) return [];
  const before: number[] = [];
  let sum = 0;
  for (let i = 0; i < n; i++) {
    before.push(sum);
    sum += widths[i] + WORD_GAP;
  }
  const total = sum - WORD_GAP;
  if (total > width) return null;
  const ideal = runs.map((run, i) => ((scale.share(run.start) + scale.share(run.end)) / 2) * width - widths[i] / 2 - before[i]);
  // Pool adjacent violators: blocks of equal values, each its members' mean.
  const pools: { sum: number; count: number }[] = [];
  for (const value of ideal) {
    pools.push({ sum: value, count: 1 });
    while (pools.length > 1 && pools[pools.length - 2].sum / pools[pools.length - 2].count > pools[pools.length - 1].sum / pools[pools.length - 1].count) {
      const last = pools.pop()!;
      pools[pools.length - 1].sum += last.sum;
      pools[pools.length - 1].count += last.count;
    }
  }
  const shifted: number[] = [];
  for (const pool of pools) for (let k = 0; k < pool.count; k++) shifted.push(pool.sum / pool.count);
  // Inside the line: one bound for all, so clipping keeps it the best.
  const lefts = shifted.map((q, i) => Math.max(0, Math.min(width - total, q)) + before[i]);
  for (let i = 0; i < n; i++) {
    const from = scale.share(runs[i].start) * width;
    const to = scale.share(runs[i].end) * width;
    const cover = Math.min(lefts[i] + widths[i], to) - Math.max(lefts[i], from);
    if (cover < Math.min(COVER, Math.max(2, to - from), widths[i]) - 0.5) return null;
  }
  return lefts;
}

/**
 * The runs' words on one row over the band if they can be, in the first
 * of `texts` they fit in; failing all, in the smallest, the runs that
 * keep them from fitting under the band (fewest first, by how far each
 * would have to move), so a few drop and the rest stay over it.
 */
export function placeRuns(runs: readonly Run[], width: number, scale: RunScale, measure: (run: Run, text: RunText) => number, texts = RUN_TEXTS): { text: RunText; placed: PlacedRun[] | null } {
  for (const text of texts) {
    const widths = runs.map((run) => measure(run, text));
    const lefts = placeRow(runs, widths, width, scale);
    if (lefts) return { text, placed: runs.map((run, i) => ({ ...run, left: lefts[i], width: widths[i], below: false })) };
  }
  const text = texts[texts.length - 1];
  const widths = runs.map((run) => measure(run, text));
  // Drop every other run under the band, starting with the one that would fit worst: two rows, each with room.
  const order = runs.map((_, i) => i);
  for (const parity of [1, 0]) {
    const top = order.filter((i) => i % 2 !== parity);
    const bottom = order.filter((i) => i % 2 === parity);
    const over = placeRow(top.map((i) => runs[i]), top.map((i) => widths[i]), width, scale);
    const under = placeRow(bottom.map((i) => runs[i]), bottom.map((i) => widths[i]), width, scale);
    if (over && under) {
      const placed = runs.map((run, i) => {
        const k = top.indexOf(i);
        return { ...run, width: widths[i], below: k < 0, left: k >= 0 ? over[k] : under[bottom.indexOf(i)] };
      });
      // Back over the band, those that fit there between the others.
      return { text, placed: lift(placed, width, scale) };
    }
  }
  // Nothing fits (an attempt longer than the line can write): the caller writes the runs as one wrapped paragraph.
  return { text, placed: null };
}

/** Each run under the band moved back over it when it fits there with those already over it. */
function lift(placed: PlacedRun[], width: number, scale: RunScale): PlacedRun[] {
  let rows = placed;
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i].below) continue;
    const over = rows.filter((r, k) => !r.below || k === i);
    const lefts = placeRow(over, over.map((r) => r.width), width, scale);
    if (!lefts) continue;
    rows = rows.map((r, k) => (k === i ? { ...r, below: false } : r));
    const placedOver = rows.filter((r) => !r.below);
    rows = rows.map((r) => (r.below ? r : { ...r, left: lefts[placedOver.indexOf(r)] }));
  }
  return rows;
}
