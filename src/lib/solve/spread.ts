// How a figure of many solves is spread, as the bars of a histogram: a move
// apart for moves, a round step for times, worked out from the values
// themselves. The slow end is long: from twice the middle half's width past
// it, what is left goes into one last bar ("12+"), so a single solve gone
// wrong does not press the rest together. Pure.

export interface Bar {
  /** From this value (itself in)... */
  from: number;
  /** ...to this one (itself out); Infinity for the last bar where it gathers the rest. */
  to: number;
  count: number;
}

export interface Spread {
  bars: Bar[];
  /** A bar's width in the values' unit. */
  step: number;
  /** The fewest bars side by side that hold half of the values or more (the first and the last of them), and the share they hold. */
  most: { first: number; last: number; share: number };
}

/** The value `q` of the way through (0 to 1), between two where it falls between. */
function quantile(sorted: readonly number[], q: number): number {
  const at = q * (sorted.length - 1);
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (at - low);
}

/** Where the bars end: twice the middle half's width past it. `least`: the width taken where there is next to none. */
const endOf = (sorted: readonly number[], least: number) => {
  const [low, high] = [quantile(sorted, 0.25), quantile(sorted, 0.75)];
  return high + 2 * Math.max(high - low, least);
};

function mostOf(bars: readonly Bar[], total: number): Spread['most'] {
  for (let width = 1; width <= bars.length; width++) {
    let best: Spread['most'] | null = null;
    for (let first = 0; first + width <= bars.length; first++) {
      const held = bars.slice(first, first + width).reduce((sum, bar) => sum + bar.count, 0) / total;
      if (held >= 0.5 && (!best || held > best.share)) best = { first, last: first + width - 1, share: held };
    }
    if (best) return best;
  }
  return { first: 0, last: bars.length - 1, share: 1 };
}

/** Bars of `step` from the lowest value's; `end` is where the last bar begins to gather, if more than one bar's worth is past it. */
function spreadOf(values: readonly number[], step: number, end: number): Spread {
  const lowest = Math.floor(Math.min(...values) / step + 1e-9);
  const highest = Math.floor(Math.max(...values) / step + 1e-9);
  const cut = Math.max(lowest + 1, Math.ceil(end / step - 1e-9));
  const last = highest > cut ? cut : highest;
  const bars: Bar[] = Array.from({ length: last - lowest + 1 }, (_, i) => ({
    from: (lowest + i) * step, to: lowest + i === last && highest > cut ? Infinity : (lowest + i + 1) * step, count: 0,
  }));
  for (const value of values) bars[Math.min(bars.length - 1, Math.floor(value / step + 1e-9) - lowest)].count++;
  return { bars, step, most: mostOf(bars, values.length) };
}

/** Moves: a bar for each number of them. */
export function movesSpread(moves: readonly number[]): Spread {
  const sorted = [...moves].sort((a, b) => a - b);
  return spreadOf(moves, 1, endOf(sorted, 1));
}

/** Round widths for a bar of time, in ms. */
const STEPS = [100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000] as const;
/** More bars the more solves there are to fill them: 6 for a dozen, `most` at most. */
const barsFor = (count: number, most: number) => Math.max(6, Math.min(most, Math.round(2.2 * Math.cbrt(count))));

/** Times in ms: the narrowest round step that keeps to the bars there are solves for (14 at most: a phone's width). */
export function timeSpread(times: readonly number[], most = 14): Spread {
  const sorted = [...times].sort((a, b) => a - b);
  const end = Math.min(endOf(sorted, 100), sorted[sorted.length - 1]);
  const step = STEPS.find((s) => Math.ceil(end / s) - Math.floor(sorted[0] / s) <= barsFor(times.length, most)) ?? STEPS[STEPS.length - 1];
  return spreadOf(times, step, endOf(sorted, 100));
}
