// Red and orange told apart by the cube's own two hues. On some cubes the red
// is so near orange that the colour network takes it for orange most of the
// time, though the two lie well apart beside each other. So the hues of the
// cells that are one of the two are gathered, and where they fall into two
// groups the border between those says which is which; how likely it is one of
// the two at all stays the network's word.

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
/** Two groups are two colours when this far apart, neither of them a few cells only, with hardly any between them. */
const APART = 8;
const LEAST_SHARE = 0.12;
const MOST_BETWEEN = 0.12;
/** Never surer than this of one of them. */
const DOUBT = 0.01;

const middleOf = (sorted: ArrayLike<number>, from: number, to: number) => (sorted[from + ((to - from - 1) >> 1)] + sorted[from + ((to - from) >> 1)]) / 2;

/** Where red ends and orange begins, or null while the hues are not two groups. */
export function borderOf(hues: Float32Array): RedOrange | null {
  const n = hues.length;
  if (n < LEAST) return null;
  const sorted = hues.slice().sort();
  let low = sorted[Math.floor(n * 0.1)], high = sorted[Math.floor(n * 0.9)], cut = 0;
  for (let i = 0; i < 30; i++) {
    const border = (low + high) / 2;
    let at = 0;
    while (at < n && sorted[at] < border) at++;
    if (!at || at === n) return null;
    if (at === cut) break;
    cut = at;
    low = middleOf(sorted, 0, cut);
    high = middleOf(sorted, cut, n);
  }
  const border = (low + high) / 2, apart = high - low;
  if (apart < APART || cut < n * LEAST_SHARE || n - cut < n * LEAST_SHARE) return null;
  const between = sorted.filter((hue) => Math.abs(hue - border) < apart / 6).length;
  return between <= n * MOST_BETWEEN ? { border, apart } : null;
}

export interface RedOrange {
  border: number;
  /** How far apart the two are. */
  apart: number;
}

const eitherOf = (logs: Float32Array, cell: number) => Math.exp(logs[cell * COLOURS + RED]) + Math.exp(logs[cell * COLOURS + ORANGE]);
const isSeen = (facing: Int8Array, hues: Float32Array, cell: number) => facing[Math.floor(cell / CELLS)] >= 0 && hues[cell] > LOWEST && hues[cell] < HIGHEST;

/** Gathers the hues, frame by frame. */
export function createRedOrange() {
  const kept = new Float32Array(KEPT);
  let count = 0, frames = 0, found: RedOrange | null = null;
  return {
    look(facing: Int8Array, logs: Float32Array, hues: Float32Array) {
      for (let cell = 0; cell < MOST_SEEN * CELLS; cell++) if (isSeen(facing, hues, cell) && eitherOf(logs, cell) > EITHER) kept[count++ % KEPT] = hues[cell];
      if (frames++ % 5 === 0) found = borderOf(kept.subarray(0, Math.min(count, KEPT)));
    },
    border: () => found,
  };
}

/** A frame's logs with red and orange told by the border between their hues. */
export function tellAnew({ facing, logs, hues }: { facing: Int8Array; logs: Float32Array; hues: Float32Array }, { border, apart }: RedOrange): Float32Array {
  const out = logs.slice();
  for (let cell = 0; cell < MOST_SEEN * CELLS; cell++) {
    if (!isSeen(facing, hues, cell)) continue;
    const either = eitherOf(logs, cell);
    if (either <= TOLD_ANEW) continue;
    const orange = DOUBT + (1 - 2 * DOUBT) / (1 + Math.exp((border - hues[cell]) / (apart / 8)));
    out[cell * COLOURS + RED] = Math.log(either * (1 - orange));
    out[cell * COLOURS + ORANGE] = Math.log(either * orange);
  }
  return out;
}
