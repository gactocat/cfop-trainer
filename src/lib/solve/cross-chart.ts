// The Stats page's chart of the crosses (StatsCharts, CrossChart): a dot for
// each, its moves across and its time up. Here is what it is laid out by: the
// two scales, worked out from the values themselves, and where the dots go.
// Both slow ends are long, so a scale ends at twice the middle half's width
// past it, and its last step ("12+") takes every value from there on: one
// solve gone wrong does not press the rest together. Pure, see
// scripts/verify-solve-analysis.mts.

/** From this many crosses there is a chart; fewer have no shape to see. */
export const CROSS_CHART_FROM = 5;

export interface Scale {
  /** The first step's start, in the values' unit. */
  from: number;
  step: number;
  /** How many steps there are. */
  steps: number;
  /** The last step takes every value from its start on. */
  open: boolean;
}

/** The value `q` of the way through (0 to 1), between two where it falls between. */
function quantile(sorted: readonly number[], q: number): number {
  const at = q * (sorted.length - 1);
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (at - low);
}

const ascending = (values: readonly number[]) => [...values].sort((a, b) => a - b);

/** Where a scale ends: twice the middle half's width past it. `least`: the width taken where there is next to none. */
function endOf(sorted: readonly number[], least: number): number {
  const [low, high] = [quantile(sorted, 0.25), quantile(sorted, 0.75)];
  return high + 2 * Math.max(high - low, least);
}

/** Whole steps from the lowest value's; `end` is where the last begins to take the rest, when there is more than its own width past it. */
function scaleOf(sorted: readonly number[], step: number, end: number): Scale {
  const stepOf = (value: number) => Math.floor(value / step + 1e-9);
  const lowest = stepOf(sorted[0]);
  const highest = stepOf(sorted[sorted.length - 1]);
  const last = Math.max(lowest + 1, Math.ceil(end / step - 1e-9));
  return { from: lowest * step, step, steps: Math.min(last, highest) - lowest + 1, open: highest > last };
}

/** More columns than these have no room for a dot each on a phone. */
const MOST_COLUMNS = 40;

/** Moves: a step, and a column of dots, for each number of them. */
export function movesScale(moves: readonly number[]): Scale {
  const sorted = ascending(moves);
  return scaleOf(sorted, 1, Math.min(endOf(sorted, 1), sorted[0] + MOST_COLUMNS - 1));
}

/** Round steps for a scale of times, in ms. */
const TIME_STEPS = [100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000, 200_000, 500_000] as const;

/** Times in ms: the narrowest round step that makes 14 of them or fewer. */
export function timeScale(times: readonly number[]): Scale {
  const sorted = ascending(times);
  const scales = TIME_STEPS.map((step) => scaleOf(sorted, step, endOf(sorted, 100)));
  return scales.find((scale) => scale.steps <= 14) ?? scales[scales.length - 1];
}

/** How many steps along a scale a value is; in the last step's middle where that takes the rest. */
export function along({ from, step, steps, open }: Scale, value: number): number {
  const at = (value - from) / step;
  return open && at >= steps - 1 ? steps - 0.5 : at;
}

/** A number of moves is a column, and stands in its middle: a mean between two of them, between their middles. */
export const alongMoves = (scale: Scale, moves: number): number => Math.min(scale.steps - 0.5, along(scale, moves) + 0.5);

export interface Dots {
  /** Each dot's middle: across from the plot's left edge, up from its foot. `faint`: under half of the solves a dot can stand for. */
  dots: { x: number; y: number; faint: boolean }[];
  /** A dot's room, across and up, its gap to the next included. */
  size: number;
  /** The solves a dot stands for at most: 1, or more where one each has no room. */
  each: number;
}

/** A dot's room in px: 8 for a few solves, less for more. Under 4 only so that a few hundred keep a dot each. */
const sizesFor = (count: number) => (count <= 30 ? [8, 6, 5, 4, 3] : count <= 300 ? [5, 4, 3] : [4]);
/** Round numbers of solves for a dot, at most. */
const EACH = [1, 2, 3, 5, 10, 20, 30, 50, 100, 200, 300, 500, 1000];

/**
 * The dots of crosses of `moves` and `times` (the same crosses, in one
 * order), on a plot whose columns are `column` px wide and whose steps of
 * time are `row` px tall. A column's dots stand in rows by time, side by
 * side from its middle, so it is as wide there as it has solves. No dot lies
 * on another nor leaves its column: where a row has more solves than there
 * is room for, the rows beside it taking a few, each dot of the chart
 * stands for several, and a row with any solve at all still has one, faint
 * where it is far from full: else the few slow ones of thousands would look
 * as many as the rest.
 */
export function placeDots({ moves, times, across, up, column, row }: {
  moves: readonly number[];
  times: readonly number[];
  across: Scale;
  up: Scale;
  column: number;
  row: number;
}): Dots {
  const sizes = sizesFor(moves.length);
  const columnOf = (value: number) => Math.min(across.steps - 1, Math.floor((value - across.from) / across.step + 1e-9));
  /** A little air between two columns. */
  const room = column - Math.min(4, column * 0.15);

  const laid = (size: number) => {
    const last = Math.max(1, Math.floor((up.steps * row) / size)) - 1;
    // The open step's times are any from its start on: spread over all its rows.
    const openFrom = Math.min(last, Math.ceil(((up.steps - 1) * row) / size));
    const past = new Array<number>(across.steps).fill(0);
    const rows = Array.from({ length: across.steps }, () => new Map<number, number>());
    moves.forEach((value, i) => {
      const at = columnOf(value);
      const steps = (times[i] - up.from) / up.step;
      const line = up.open && steps >= up.steps - 1 - 1e-9
        ? openFrom + (past[at]++ % (last - openFrom + 1))
        : Math.min(last, Math.floor((steps * row) / size));
      rows[at].set(line, (rows[at].get(line) ?? 0) + 1);
    });
    const abreast = Math.max(1, Math.floor(room / size));
    // A row with a few too many hands them to the row under or over it, where those have room.
    for (const lines of rows) {
      for (const line of [...lines.keys()].sort((a, b) => a - b)) {
        for (const next of [line - 1, line + 1]) {
          const over = Math.min(lines.get(line)! - abreast, abreast - (lines.get(next) ?? 0));
          if (over <= 0 || next < 0 || next > last) continue;
          lines.set(line, lines.get(line)! - over);
          lines.set(next, (lines.get(next) ?? 0) + over);
        }
      }
    }
    const most = Math.max(...rows.map((lines) => Math.max(0, ...lines.values())));
    return { size, rows, most, abreast };
  };

  let chosen = laid(sizes[0]);
  for (const size of sizes.slice(1)) {
    if (chosen.most <= chosen.abreast) break;
    chosen = laid(size);
  }
  // Not even the smallest has the room for one each: several to a dot, of a size to see.
  if (chosen.most > chosen.abreast && chosen.size < 4) chosen = laid(4);
  const { size, rows, most, abreast } = chosen;
  const each = EACH.find((n) => Math.ceil(most / n) <= abreast) ?? Math.ceil(most / abreast);
  return {
    size,
    each,
    dots: rows.flatMap((lines, i) => [...lines].flatMap(([line, count]) => {
      const beside = Math.ceil(count / each);
      return Array.from({ length: beside }, (_, k) => ({ x: (i + 0.5) * column + (k - (beside - 1) / 2) * size, y: (line + 0.5) * size, faint: Math.min(each, count - k * each) < each / 2 }));
    })),
  };
}
