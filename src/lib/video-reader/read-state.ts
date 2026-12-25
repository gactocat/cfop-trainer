// Which cube is in front of the camera, whatever it is: nothing is known of it
// but that it is one. The centres name the faces, so every face seen says how
// likely each colour is on nine facelets; that is gathered over the frames,
// and the cube told once the likeliest that can exist (likeliest-cube.ts)
// leads every other clearly.
//
// The cube may be turned meanwhile. What was gathered is then moved with the
// turn: each way it may have been turned is followed, by how well what is seen
// fits what was seen before, as the states are in state-beam.ts. Pure.

import { CELL_FACELET, CELLS, COLOURS, COMPOSE, FACELETS, STANDINGS, TURN_FROM, TURNS } from '@/lib/video-reader/cube-tables';
import { MOST_SEEN } from '@/lib/video-reader/face-pose';
import { createLikeliest, PIECES } from '@/lib/video-reader/likeliest-cube';
import { STANDING_COST } from '@/lib/video-reader/state-beam';

/** Ways followed: what was seen, moved by some turns, in one standing. */
const KEPT = Number(process.env.KEPT ?? 60);
/** A facelet's colour is the mean of its last looks, counted as this many: more would add nothing, one mistaken being so on every frame. */
const LOOKS = Number(process.env.LOOKS ?? 12);
/** What a centre is, in the likelihoods' unit. */
const CENTRE = 4;
/** The likeliest cube must be this far above any other, for this many frames. */
export const LEAD = Number(process.env.LEAD ?? 6);
const LEAD_FRAMES = 5;
/** Sides of which something must have been seen for that to be possible. */
const LEAST_SIDES = 4;
/** A facelet's colour is taken for known, to be shown, from here. */
const SHOWN = 0.8;
/** Facelets the likeliest cube may have in another colour than the one seen there clearly. */
const MOST_WRONG = Number(process.env.WRONG ?? 4);
const CLEARLY = 1.5;

/**
 * How often a cell is not the colour the network finds likeliest, by how sure
 * it is of it: measured on videos of three people, near and far, in all kinds
 * of light, and much the same on each. A finger on a sticker is what orange
 * and yellow read without being sure mostly are.
 */
const SURE = [0.35, 0.45, 0.55, 0.65, 0.75, 0.82, 0.87, 0.92, 0.955, 0.978, 0.99, 1];
const WRONG = {
  other: [0.55, 0.42, 0.3, 0.24, 0.17, 0.11, 0.07, 0.05, 0.03, 0.015, 0.01, 0.006],
  yellow: [0.75, 0.65, 0.58, 0.45, 0.35, 0.27, 0.2, 0.09, 0.03, 0.012, 0.008, 0.005],
  orange: [0.85, 0.78, 0.72, 0.65, 0.58, 0.45, 0.28, 0.09, 0.03, 0.012, 0.008, 0.005],
};
const WRONG_OF = [WRONG.other, WRONG.other, WRONG.other, WRONG.yellow, WRONG.orange, WRONG.other];
/** Frames one after the other are much the same picture: each counts for less than it says. As read-colours.ts has it. */
const TRUST = Number(process.env.TRUST ?? 0.4);
/** What a cell read as `logs` says of each colour being there, in the likelihoods' unit. */
function evidenceOf(logs: Float32Array, at: number, out: Float32Array, to: number) {
  let top = 0;
  for (let c = 1; c < COLOURS; c++) if (logs[at + c] > logs[at + top]) top = c;
  const sure = Math.exp(logs[at + top]), table = WRONG_OF[top];
  let i = 1;
  while (i < SURE.length - 1 && SURE[i] < sure) i++;
  const part = Math.max(0, Math.min(1, (sure - SURE[i - 1]) / (SURE[i] - SURE[i - 1]))), wrong = table[i - 1] + (table[i] - table[i - 1]) * part;
  // Which other one it is, the network says only half as well.
  for (let c = 0; c < COLOURS; c++) out[to + c] = TRUST * Math.log(c === top ? 1 - wrong : wrong * (0.5 * Math.exp(logs[at + c]) / Math.max(1e-6, 1 - sure) + 0.5 / (COLOURS - 1)));
}

const UNSEEN_FRAMES = 3;
const HELD_AFRESH = 2;
/** What a turn costs: more than while it is known to be scrambled or solved, as a cube is held still to be seen. */
const TURN = Number(process.env.TURN ?? 4);

/** However often a facelet was looked at, it may have been a finger all along. */
const MISTAKEN = Number(process.env.MIST ?? 0.05);
const MOST_TRIED = Number(process.env.TRIED ?? 60);
const VALUES = FACELETS * COLOURS;

interface Way {
  /** The logs of each colour on each facelet, up to a constant, and how often each was looked at. */
  logs: Float32Array;
  looks: Float32Array;
  /** The same as shares. */
  shares: Float32Array;
  /** The logs of the shares. */
  own: Float32Array;
  standing: number;
  /** How well each look fitted those before it, in the likelihoods' unit. */
  score: number;
  /** How well the colours fit the pieces there are, each place by itself: no cube's own is above it. */
  fit: number;
  /** Turns since the reading began, the newest last. */
  turned: number;
}

function share({ logs, shares, own }: Way, facelet: number) {
  const at = facelet * COLOURS;
  let most = -Infinity, sum = 0;
  for (let c = 0; c < COLOURS; c++) most = Math.max(most, logs[at + c]);
  for (let c = 0; c < COLOURS; c++) sum += shares[at + c] = Math.exp(logs[at + c] - most);
  for (let c = 0; c < COLOURS; c++) {
    shares[at + c] = (shares[at + c] / sum) * (1 - MISTAKEN) + MISTAKEN / COLOURS;
    own[at + c] = Math.log(shares[at + c]);
  }
}

function begin(standing: number): Way {
  const way: Way = { logs: new Float32Array(VALUES), looks: new Float32Array(FACELETS), shares: new Float32Array(VALUES), own: new Float32Array(VALUES), standing, score: 0, fit: 0, turned: 0 };
  for (let face = 0; face < COLOURS; face++) way.logs[(face * CELLS + 4) * COLOURS + face] = CENTRE;
  for (let i = 0; i < FACELETS; i++) share(way, i);
  return way;
}

/** For each piece's place, the facelets there, and the colours of every piece in every way it can lie there. */
const LYING = PIECES.map((place) => ({
  place,
  colours: PIECES.filter(({ length }) => length === place.length).flatMap((piece) => piece.map((_, way) => piece.map((__, i) => Math.floor(piece[(i + way) % piece.length] / CELLS)))),
}));
function fitOf(own: Float32Array): number {
  let sum = 0;
  for (const { place, colours } of LYING) {
    let best = -Infinity;
    for (const piece of colours) {
      let its = 0;
      for (let i = 0; i < place.length; i++) its += own[place[i] * COLOURS + piece[i]];
      if (its > best) best = its;
    }
    sum += best;
  }
  return sum;
}

/** What it looks like: ways that would read the same are one. */
function keyOf({ shares, standing }: Way): string {
  const codes = [standing];
  for (let i = 0; i < FACELETS; i++) {
    let code = COLOURS;
    for (let c = 0; c < COLOURS; c++) if (shares[i * COLOURS + c] > 0.5) code = c;
    codes.push(code);
  }
  return String.fromCharCode(...codes);
}

/** A facelet whose colour is not known. */
export const UNKNOWN = 6;

export interface StateReading {
  /** The cube, once it is certain. */
  facelets: Uint8Array | null;
  /** The colours seen so far, `UNKNOWN` where none. */
  seen: Uint8Array;
  /** How far the likeliest cube is above any other, where that was worked out. */
  lead: number;
}

export function createStateReader() {
  const likeliest = createLikeliest();
  let ways = Array.from({ length: STANDINGS }, (_, standing) => begin(standing));
  let certain = 0, was = '', unseen = 0;

  const cells = new Int32Array(MOST_SEEN * CELLS), facelet = new Int32Array(STANDINGS * MOST_SEEN * CELLS);
  const likely = new Float32Array(MOST_SEEN * CELLS * COLOURS), own = new Float32Array(MOST_SEEN * CELLS * COLOURS);

  const step = (facing: Int8Array, logs: Float32Array) => {
    let seen = 0;
    for (let place = 0; place < MOST_SEEN; place++) {
      if (facing[place] < 0) continue;
      for (let cell = 0; cell < CELLS; cell++) {
        cells[seen] = (place * CELLS + cell) * COLOURS;
        evidenceOf(logs, cells[seen], own, seen * COLOURS);
        for (let c = 0; c < COLOURS; c++) likely[seen * COLOURS + c] = Math.exp(own[seen * COLOURS + c]);
        for (let standing = 0; standing < STANDINGS; standing++) facelet[standing * MOST_SEEN * CELLS + seen] = CELL_FACELET[COMPOSE[standing * STANDINGS + facing[place]] * CELLS + cell];
        seen++;
      }
    }
    if (!seen) {
      unseen++;
      return;
    }
    // Out of sight for a moment, it may be held in any way.
    const afresh = unseen >= UNSEEN_FRAMES;
    unseen = 0;
    const tried: { from: Way; turn: number; standing: number; score: number }[] = [];
    let best = -Infinity;
    const fits = new Float32Array(seen * FACELETS);
    for (const way of ways) {
      // How well a cell fits a facelet, by what is known of that: worked out where it is asked for.
      fits.fill(1);
      const fit = (k: number, i: number): number => {
        const at = k * FACELETS + i;
        if (fits[at] <= 0) return fits[at];
        let sum = 0;
        for (let c = 0; c < COLOURS; c++) sum += way.shares[i * COLOURS + c] * likely[k * COLOURS + c];
        return fits[at] = Math.min(0, Math.log(sum));
      };
      const at = way.standing * MOST_SEEN * CELLS, floor = () => best - RANGE - way.fit;
      const add = (score: number, turn: number, standing: number) => {
        if (score < floor()) return;
        best = Math.max(best, score + way.fit);
        tried.push({ from: way, turn, standing, score });
      };
      let sum = way.score;
      for (let k = 0; k < seen; k++) sum += fit(k, facelet[at + k]);
      add(sum, -1, way.standing);
      for (let turn = 0; turn < TURNS; turn++) {
        let sum = way.score - TURN;
        const least = floor();
        for (let k = 0; k < seen && sum >= least; k++) sum += fit(k, TURN_FROM[turn * FACELETS + facelet[at + k]]);
        add(sum, turn, way.standing);
      }
      for (let other = 0; other < STANDINGS; other++) {
        if (other === way.standing) continue;
        let sum = way.score - (afresh ? HELD_AFRESH : STANDING_COST[way.standing * STANDINGS + other]);
        const least = floor(), otherAt = other * MOST_SEEN * CELLS;
        for (let k = 0; k < seen && sum >= least; k++) sum += fit(k, facelet[otherAt + k]);
        add(sum, -1, other);
      }
    }
    tried.sort((a, b) => b.score + b.from.fit - a.score - a.from.fit);
    const next: Way[] = [], known = new Set<string>();
    for (const { from, turn, standing, score } of tried) {
      if (next.length >= KEPT || score + from.fit < best - RANGE) break;
      const moved = <T extends Float32Array>(values: T, width: number): Float32Array => {
        if (turn < 0) return values.slice();
        const out = new Float32Array(values.length);
        for (let i = 0; i < FACELETS; i++) {
          const old = TURN_FROM[turn * FACELETS + i] * width;
          for (let c = 0; c < width; c++) out[i * width + c] = values[old + c];
        }
        return out;
      };
      const way: Way = { logs: moved(from.logs, COLOURS), looks: moved(from.looks, 1), shares: moved(from.shares, COLOURS), own: moved(from.own, COLOURS), standing, score, fit: 0, turned: from.turned + Number(turn >= 0) };
      const at = standing * MOST_SEEN * CELLS;
      for (let k = 0; k < seen; k++) {
        const i = facelet[at + k];
        const looks = way.looks[i], keep = looks >= LOOKS ? (LOOKS - 1) / LOOKS : 1;
        for (let c = 0; c < COLOURS; c++) way.logs[i * COLOURS + c] = way.logs[i * COLOURS + c] * keep + own[k * COLOURS + c];
        way.looks[i] = looks + 1;
        share(way, i);
      }
      const key = keyOf(way);
      if (known.has(key)) continue;
      known.add(key);
      way.fit = fitOf(way.own);
      next.push(way);
    }
    ways = next.sort((a, b) => b.score + b.fit - a.score - a.fit);
    const top = ways[0].score + ways[0].fit;
    for (const way of ways) way.score -= top;
  };

  const sidesOf = ({ looks }: Way) => Array.from({ length: COLOURS }, (_, face) => looks.subarray(face * CELLS, (face + 1) * CELLS).some((n, i) => i !== 4 && n >= 2)).filter(Boolean).length;

  /** The likeliest cube over every way followed, and how far it is above another. */
  const decide = (): { facelets: Uint8Array; lead: number; wrong: number; way: Way; own: number } | null => {
    if (sidesOf(ways[0]) < LEAST_SIDES) return null;
    const found = new Map<string, { facelets: Uint8Array; score: number; way: Way }>();
    let best = -Infinity, second = -Infinity;
    let tried = 0;
    for (const way of ways) {
      if (way.score + way.fit < best - LEAD) break;
      if (++tried > MOST_TRIED) {
        second = Math.max(second, way.score + way.fit);
        break;
      }
      for (const { facelets, score } of likeliest(way.own)) {
        const key = String.fromCharCode(...facelets), total = score + way.score, is = found.get(key);
        if (!is || is.score < total) found.set(key, { facelets, score: total, way });
      }
      [best, second] = [...found.values()].map(({ score }) => score).sort((a, b) => b - a);
      if (best - second < LEAD) break;
    }
    const top = [...found.values()].reduce((a, b) => (b.score > a.score ? b : a));
    let wrong = 0;
    for (let i = 0; i < FACELETS; i++) {
      const own = top.way.own.subarray(i * COLOURS, (i + 1) * COLOURS);
      if (Math.max(...own) - own[top.facelets[i]] > CLEARLY) wrong++;
    }
    return { facelets: top.facelets, lead: best - second, wrong, way: top.way, own: top.score - top.way.score };
  };

  return {
    next(facing: Int8Array, logs: Float32Array): StateReading {
      step(facing, logs);
      const answer = decide(), [way] = ways;
      const seen = Uint8Array.from({ length: FACELETS }, (_, i) => {
        const shares = way.shares.subarray(i * COLOURS, (i + 1) * COLOURS), top = shares.indexOf(Math.max(...shares));
        return shares[top] >= SHOWN ? top : UNKNOWN;
      });
      const good = answer !== null && answer.lead >= LEAD && answer.wrong <= MOST_WRONG;
      certain = good ? certain + 1 : 0;
      was = good ? String.fromCharCode(...answer.facelets) : was;
      return { facelets: good && certain >= LEAD_FRAMES ? answer.facelets : null, seen, lead: answer?.lead ?? 0, answer } as StateReading;
    },
    debug: () => ({ ways, decide }),
    was: () => was,
  };
}
/** Ways further behind than this are not followed. */
const RANGE = Number(process.env.RANGE ?? 25);
