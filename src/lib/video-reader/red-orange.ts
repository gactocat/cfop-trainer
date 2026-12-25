// Red and orange told apart by the cube's own two hues. On some cubes the red
// is so near orange that the colour network takes it for orange most of the
// time, though the two lie well apart beside each other. So the hues of the
// cells that are one of the two are gathered, and where they fall into two
// groups the border between those says which is which; how likely it is one of
// the two at all stays the network's word, and so does a cell paler than the
// cube's own stickers: most of those are a finger, whose hue is an orange's.
//
// The way is Cube Researcher's ytro.py (written for this app), but for the
// pale cells. Pure.

import { CELLS, COLOURS } from '@/lib/video-reader/cube-tables';
import { MOST_SEEN } from '@/lib/video-reader/face-pose';

const RED = 1;
const ORANGE = 4;
/** Hues kept, the oldest going first, and how many there must be. */
const KEPT = 1500;
const LEAST = 100;
/** One of the two, surely enough for its hue to count, and to be told anew. */
const EITHER = 0.8;
const TOLD_ANEW = 0.5;
const LOWEST = -30;
const HIGHEST = 50;
/** Below this of 1 no sticker is red or orange; nor below this part of what a quarter of the cube's own reach. */
const COLOURFUL = 120 / 255;
const AS_STRONG = 0.85;
/** While a cube is being looked at: two groups are two colours when this far apart, neither of them a few cells only, with hardly any between them. */
const APART = 8;
const LEAST_SHARE = 0.12;
const MOST_BETWEEN = 0.12;
/** Never surer than this of one of them. */
const DOUBT = 0.01;

export interface RedOrange {
  /** Where red ends and orange begins. */
  border: number;
  /** How far apart the two are. */
  apart: number;
  /** Below this strength it may be a finger. */
  least: number;
}

const middleOf = (sorted: ArrayLike<number>, from: number, to: number) => (sorted[from + ((to - from - 1) >> 1)] + sorted[from + ((to - from) >> 1)]) / 2;

/** The two groups that cells' hues (each with its strength) fall into; null when there is but one, or hardly any. */
function groupsOf(cells: Float32Array): (RedOrange & { hues: Float32Array; reds: number }) | null {
  const strengths = cells.filter((_, i) => i % 2).sort(), least = Math.max(COLOURFUL, AS_STRONG * strengths[Math.floor(strengths.length * 0.75)]);
  const hues = cells.filter((_, i) => i % 2 === 0 && cells[i + 1] >= least).sort(), n = hues.length;
  if (n < LEAST) return null;
  let low = hues[Math.floor(n * 0.1)], high = hues[Math.floor(n * 0.9)], reds = 0;
  for (let i = 0; i < 50; i++) {
    const border = (low + high) / 2;
    let at = 0;
    while (at < n && hues[at] <= border) at++;
    if (!at || at === n) return null;
    if (at === reds) break;
    reds = at;
    low = middleOf(hues, 0, reds);
    high = middleOf(hues, reds, n);
  }
  return { border: (low + high) / 2, apart: high - low, least, hues, reds };
}

/** The same while they are being gathered: null, too, while the groups may not be the two colours. */
function borderOf(cells: Float32Array): RedOrange | null {
  const groups = groupsOf(cells);
  if (!groups) return null;
  const { border, apart, least, hues, reds } = groups, n = hues.length;
  if (apart < APART || reds < n * LEAST_SHARE || n - reds < n * LEAST_SHARE) return null;
  const between = hues.filter((hue) => Math.abs(hue - border) < apart / 6).length;
  return between <= n * MOST_BETWEEN ? { border, apart, least } : null;
}

/** Colours read of one frame or of many. */
export interface HuedColours { facing: Int8Array; logs: Float32Array; hues: Float32Array }

const eitherOf = (logs: Float32Array, cell: number) => Math.exp(logs[cell * COLOURS + RED]) + Math.exp(logs[cell * COLOURS + ORANGE]);
const isSeen = ({ facing, hues }: HuedColours, cell: number, least = COLOURFUL) => facing[Math.floor(cell / CELLS)] >= 0 && hues[cell * 2 + 1] >= least && hues[cell * 2] > LOWEST && hues[cell * 2] < HIGHEST;

/** Gathers the hues, frame by frame. */
export function createRedOrange() {
  const kept = new Float32Array(KEPT * 2);
  let count = 0, frames = 0, found: RedOrange | null = null;
  return {
    look(frame: HuedColours) {
      for (let cell = 0; cell < MOST_SEEN * CELLS; cell++) if (isSeen(frame, cell) && eitherOf(frame.logs, cell) > EITHER) kept.set(frame.hues.subarray(cell * 2, cell * 2 + 2), (count++ % KEPT) * 2);
      if (frames++ % 5 === 0) found = borderOf(kept.subarray(0, Math.min(count, KEPT) * 2));
    },
    border: () => found,
  };
}

/** The logs with red and orange told by the border between their hues. */
export function tellAnew(colours: HuedColours, { border, apart, least }: RedOrange): Float32Array {
  const out = colours.logs.slice();
  for (let cell = 0; cell < colours.facing.length * CELLS; cell++) {
    if (!isSeen(colours, cell, least)) continue;
    const either = eitherOf(colours.logs, cell);
    if (either <= TOLD_ANEW) continue;
    const orange = DOUBT + (1 - 2 * DOUBT) / (1 + Math.exp((border - colours.hues[cell * 2]) / (apart / 8)));
    out[cell * COLOURS + RED] = Math.log(either * (1 - orange));
    out[cell * COLOURS + ORANGE] = Math.log(either * orange);
  }
  return out;
}

/**
 * A whole solve's logs told anew, by the hues of all its frames, and which
 * share of its reds and oranges that changes: a search with them may take the
 * place of one with the logs as they were, whose scores are of the same kind.
 * Null where the hues are of one group.
 */
export function solveToldAnew(colours: HuedColours): (RedOrange & { logs: Float32Array; changed: number }) | null {
  const { facing, logs, hues } = colours, cells: number[] = [];
  for (let cell = 0; cell < facing.length * CELLS; cell++) if (isSeen(colours, cell) && eitherOf(logs, cell) > EITHER) cells.push(hues[cell * 2], hues[cell * 2 + 1]);
  const groups = groupsOf(Float32Array.from(cells));
  if (!groups) return null;
  const { border, apart, least } = groups, anew = tellAnew(colours, groups), isRed = (of: Float32Array, cell: number) => of[cell * COLOURS + RED] >= of[cell * COLOURS + ORANGE];
  let either = 0, changed = 0;
  for (let cell = 0; cell < facing.length * CELLS; cell++) if (facing[Math.floor(cell / CELLS)] >= 0 && eitherOf(logs, cell) > TOLD_ANEW) {
    either++;
    if (isRed(logs, cell) !== isRed(anew, cell)) changed++;
  }
  return { border, apart, least, logs: anew, changed: changed / either };
}
