// Which cube is in front of the camera, whatever it is: nothing is known of it
// but that it is one. The centres name the faces, so every face seen says how
// likely each colour is on nine facelets; that is gathered over the frames,
// and the cube told once the likeliest that can exist (likeliest-cube.ts)
// leads every other clearly.
//
// The cube may be turned meanwhile. What was gathered is then moved with the
// turn: each way it may have been turned is followed, by how well what is seen
// fits what was seen before, as the states are in state-beam.ts. Pure.

import { CELL_FACELET, CELLS, COLOURS, COMPOSE, FACELETS, STANDINGS, TURN_FROM, turnFacelets, TURNS } from '@/lib/video-reader/cube-tables';
import { MOST_SEEN } from '@/lib/video-reader/face-pose';
import { createLikeliest, PIECES } from '@/lib/video-reader/likeliest-cube';
import { createRedOrange, tellAnew, type RedOrange } from '@/lib/video-reader/red-orange';
import { STANDING_COST } from '@/lib/video-reader/state-beam';

/** Ways followed: what was seen, moved by some turns, in one standing. */
const KEPT = 60;
/** Ways further behind than this are not followed. */
const RANGE = 25;
/** A facelet's colour is the mean of its last looks, counted as this many: more would add nothing, one mistaken being so on every frame. */
const LOOKS = 12;
/** What a centre is, in the likelihoods' unit. */
const CENTRE = 4;
/**
 * The cube is told when it is this far above any other for this many frames,
 * and hardly a sticker was clearly seen in another colour. More is asked for
 * once more turns than these are thought to have been made meanwhile: some
 * may be a finger's doing. Found on thousands of shows of cubes, made of real
 * frames a fifth of whose stickers are read wrong (docs/camera-solve.md).
 */
const TOLD = { lead: 5.5, frames: 5 };
const FEW_TURNS = 2;
const TOLD_TURNED = { lead: 7, frames: 6 };
/** The cube told so soon explains what was seen this well besides: how far it is below what the pieces, each by itself, would. A turn there was none of, or a red taken for orange, leaves stickers over. */
const LEFT_OVER = 3;
const LEFT_OVER_TURNED = 1.5;
/** What was seen fits the pieces badly from here on: colours are being mistaken, and a cube has to be that part of what is over it further above any other. */
const POOR = 12;
const POOR_PART = 0.3;
/** Not told so soon after a turn (frames): which way it went is clear once it is over. */
const RESTED = 6;
/** Sides of which something must have been seen for that to be possible. */
const LEAST_SIDES = 4;
/** A facelet's colour is taken for known, to be shown, from here. */
const SHOWN = 0.8;
/** Facelets the likeliest cube may have in another colour than the one seen there clearly; no centre. */
const MOST_WRONG = 3;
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
const TRUST = 0.4;
/** The likeliest colour of those from `at` on. */
const topOf = (values: Float32Array, at: number): number => {
  let top = 0;
  for (let c = 1; c < COLOURS; c++) if (values[at + c] > values[at + top]) top = c;
  return top;
};
/** What a cell read as `logs` says of each colour being there, in the likelihoods' unit. */
function evidenceOf(logs: Float32Array, at: number, out: Float32Array, to: number) {
  const top = topOf(logs, at), sure = Math.exp(logs[at + top]), table = WRONG_OF[top];
  let i = 1;
  while (i < SURE.length - 1 && SURE[i] < sure) i++;
  const part = Math.max(0, Math.min(1, (sure - SURE[i - 1]) / (SURE[i] - SURE[i - 1]))), wrong = table[i - 1] + (table[i] - table[i - 1]) * part;
  // Which other one it is, the network says only half as well.
  for (let c = 0; c < COLOURS; c++) out[to + c] = TRUST * Math.log(c === top ? 1 - wrong : wrong * (0.5 * Math.exp(logs[at + c]) / Math.max(1e-6, 1 - sure) + 0.5 / (COLOURS - 1)));
}

const UNSEEN_FRAMES = 3;
const HELD_AFRESH = 2;
/** What a turn costs: more than while it is known to be scrambled or solved, as a cube is held still to be seen. */
const TURN = 7;

/** However often a facelet was looked at, it may have been a finger all along: less so once it looked the same with the cube held another way, and another. */
const MISTAKEN = [0.2, 0.05, 0.02];
/** Ways whose likeliest cubes are worked out on one frame (2 ms each); with a lead below `FAR`, every third frame. */
const MOST_WORKED = 6;
const FAR = 2;
const FAR_FRAMES = 3;

const VALUES = FACELETS * COLOURS;

interface Way {
  /** The logs of each colour on each facelet, up to a constant, and how often each was looked at. */
  logs: Float32Array;
  looks: Float32Array;
  /** How the cube was held when each was last looked at, and in how many ways each was seen in the colour it is likeliest to have. */
  held: Float32Array;
  ways: Float32Array;
  /** The same as shares. */
  shares: Float32Array;
  /** The logs of the shares. */
  own: Float32Array;
  standing: number;
  /** How well each look fitted those before it, in the likelihoods' unit. */
  score: number;
  /** How well the colours fit the pieces there are, each place by itself: no cube's own is above it. The centres' part of it, which is every cube's: they alone tell a cube from the same one tipped over. */
  fit: number;
  centres: number;
  /** Turns since the reading began, and frames since the last. */
  turned: number;
  rested: number;
}

function share({ logs, shares, own, ways }: Way, facelet: number) {
  const at = facelet * COLOURS, mistaken = MISTAKEN[Math.max(0, Math.min(MISTAKEN.length, ways[facelet]) - 1)];
  let most = -Infinity, sum = 0;
  for (let c = 0; c < COLOURS; c++) most = Math.max(most, logs[at + c]);
  for (let c = 0; c < COLOURS; c++) sum += shares[at + c] = Math.exp(logs[at + c] - most);
  for (let c = 0; c < COLOURS; c++) {
    shares[at + c] = (shares[at + c] / sum) * (1 - mistaken) + mistaken / COLOURS;
    own[at + c] = Math.log(shares[at + c]);
  }
}

/** Nothing seen yet; all that is known of it are its centres. */
function begin(standing: number): Way {
  const way: Way = { logs: new Float32Array(VALUES), looks: new Float32Array(FACELETS), held: new Float32Array(FACELETS).fill(-1), ways: new Float32Array(FACELETS), shares: new Float32Array(VALUES), own: new Float32Array(VALUES), standing, score: 0, fit: 0, centres: 0, turned: 0, rested: RESTED };
  for (let face = 0; face < COLOURS; face++) way.logs[(face * CELLS + 4) * COLOURS + face] = CENTRE;
  for (let i = 0; i < FACELETS; i++) share(way, i);
  fitOf(way);
  return way;
}

/** For each piece's place, the facelets there, and the colours of every piece in every way it can lie there. */
const LYING = PIECES.map((place) => ({
  place,
  colours: PIECES.filter(({ length }) => length === place.length).flatMap((piece) => piece.map((_, way) => piece.map((__, i) => Math.floor(piece[(i + way) % piece.length] / CELLS)))),
}));
function fitOf(way: Way): void {
  const { own } = way;
  way.centres = 0;
  for (let face = 0; face < COLOURS; face++) way.centres += own[(face * CELLS + 4) * COLOURS + face];
  let sum = way.centres;
  for (const { place, colours } of LYING) {
    let best = -Infinity;
    for (const piece of colours) {
      let its = 0;
      for (let i = 0; i < place.length; i++) its += own[place[i] * COLOURS + piece[i]];
      if (its > best) best = its;
    }
    sum += best;
  }
  way.fit = sum;
}

/** How well one cube fits, and what no other can be above: at least two pieces of any other lie otherwise. */
function beside(own: Float32Array, cube: Uint8Array): { its: number; another: number } {
  let all = 0, sum = 0, least = Infinity, next = Infinity;
  for (const { place, colours } of LYING) {
    let its = 0, other = -Infinity;
    for (const i of place) its += own[i * COLOURS + cube[i]];
    for (const piece of colours) {
      let same = true, score = 0;
      for (let i = 0; i < place.length; i++) {
        score += own[place[i] * COLOURS + piece[i]];
        if (piece[i] !== cube[place[i]]) same = false;
      }
      if (!same && score > other) other = score;
    }
    all += its;
    sum += Math.max(its, other);
    const gap = Math.max(0, its - other);
    if (gap < least) [least, next] = [gap, least];
    else if (gap < next) next = gap;
  }
  return { its: all, another: sum - least - next };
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
/** How many sides were read, most of each. */
export const sidesRead = (seen: Uint8Array): number => Array.from({ length: COLOURS }, (_, face) => seen.subarray(face * CELLS, (face + 1) * CELLS)).filter((cells) => cells.filter((colour) => colour !== UNKNOWN).length > CELLS / 2).length;

export interface StateReading {
  /** The cube, once it is certain. */
  facelets: Uint8Array | null;
  /** The colours seen so far, `UNKNOWN` where none. */
  seen: Uint8Array;
  /** The likeliest cube, how far it is above any other, and how well the pieces there are fit what was seen. */
  likeliest: Uint8Array | null;
  lead: number;
  fit: number;
  /** What it goes by. */
  way: Way;
  /** Where red ends and orange begins, when they had to be told anew for this. */
  border: RedOrange | null;
}

function createReader() {
  const likeliest = createLikeliest(), needed = TOLD_TURNED.lead;
  let ways = Array.from({ length: STANDINGS }, (_, standing) => begin(standing));
  let certain = { few: 0, many: 0 }, unseen = 0;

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
      const way: Way = { logs: moved(from.logs, COLOURS), looks: moved(from.looks, 1), held: moved(from.held, 1), ways: moved(from.ways, 1), shares: moved(from.shares, COLOURS), own: moved(from.own, COLOURS), standing, score, fit: 0, centres: 0, turned: from.turned + Number(turn >= 0), rested: turn >= 0 ? 0 : from.rested + 1 };
      const at = standing * MOST_SEEN * CELLS;
      for (let k = 0; k < seen; k++) {
        const i = facelet[at + k];
        const looks = way.looks[i], keep = looks >= LOOKS ? (LOOKS - 1) / LOOKS : 1;
        for (let c = 0; c < COLOURS; c++) way.logs[i * COLOURS + c] = way.logs[i * COLOURS + c] * keep + own[k * COLOURS + c];
        way.looks[i] = looks + 1;
        if (way.held[i] !== standing) {
          const now = topOf(own, k * COLOURS), before = topOf(way.logs, i * COLOURS);
          if (way.held[i] < 0) way.ways[i] = 1;
          else if (now === before) way.ways[i]++;
          way.held[i] = standing;
        }
        share(way, i);
      }
      const key = keyOf(way);
      if (known.has(key)) continue;
      known.add(key);
      fitOf(way);
      next.push(way);
    }
    ways = next.sort((a, b) => b.score + b.fit - a.score - a.fit);
    const top = ways[0].score + ways[0].fit;
    for (const way of ways) way.score -= top;
  };

  const sidesOf = ({ looks }: Way) => Array.from({ length: COLOURS }, (_, face) => looks.subarray(face * CELLS, (face + 1) * CELLS).some((n, i) => i !== 4 && n >= 2)).filter(Boolean).length;

  interface Likeliest { facelets: Uint8Array; lead: number; wrong: number; left: number; way: Way }
  let last: Likeliest | null = null, since = 0;
  /** The likeliest cube over every way followed, and how far it is above another. */
  const decide = (): Likeliest | null => {
    if (sidesOf(ways[0]) < LEAST_SIDES) return null;
    // Far from being told, it is not looked at on every frame.
    if (last && last.lead < FAR && ++since < FAR_FRAMES) return last;
    since = 0;
    const found = new Map<string, { facelets: Uint8Array; score: number; way: Way }>();
    let likely = last && last.facelets, worked = 0, best = -Infinity, second = -Infinity, bound = -Infinity;
    const add = (facelets: Uint8Array, score: number, way: Way) => {
      const key = String.fromCharCode(...facelets), was = found.get(key);
      if (!was || was.score < score) found.set(key, { facelets, score, way });
      [best, second = -Infinity] = [...found.values()].map((one) => one.score).sort((a, b) => b - a);
    };
    for (const way of ways) {
      if (way.score + way.fit < best - needed) break;
      if (likely) {
        const { its, another } = beside(way.own, likely), so = way.score + way.centres;
        if (so + another < Math.max(best, so + its) - needed) {
          add(likely, so + its, way);
          bound = Math.max(bound, so + another);
          continue;
        }
      }
      if (++worked > MOST_WORKED) {
        bound = Math.max(bound, way.score + way.fit);
        break;
      }
      for (const { facelets, score } of likeliest(way.own)) add(facelets, way.score + way.centres + score, way);
      if (best - second < needed) break;
      likely = [...found.values()].reduce((a, b) => (b.score > a.score ? b : a)).facelets;
    }
    const { facelets, way, score } = [...found.values()].reduce((a, b) => (b.score > a.score ? b : a));
    let wrong = 0;
    for (let i = 0; i < FACELETS; i++) {
      const own = way.own.subarray(i * COLOURS, (i + 1) * COLOURS);
      if (Math.max(...own) - own[facelets[i]] > CLEARLY) wrong += i % CELLS === 4 ? FACELETS : 1;
    }
    return last = { facelets, lead: best - Math.max(second, bound), wrong, left: way.score + way.fit - score, way };
  };

  return {
    next(facing: Int8Array, logs: Float32Array): StateReading {
      step(facing, logs);
      const answer = decide(), [way] = ways;
      const seen = Uint8Array.from({ length: FACELETS }, (_, i) => {
        const shares = way.shares.subarray(i * COLOURS, (i + 1) * COLOURS), top = shares.indexOf(Math.max(...shares));
        return shares[top] >= SHOWN ? top : UNKNOWN;
      });
      // Nothing new is learnt where no face is seen.
      if (unseen) certain = { few: 0, many: 0 };
      else {
        const good = answer !== null && answer.wrong <= MOST_WRONG && answer.way.rested >= RESTED ? answer.lead - POOR_PART * Math.max(0, -answer.way.fit - POOR) : -1;
        certain = { few: good >= TOLD.lead && answer!.way.turned <= FEW_TURNS && answer!.left <= (answer!.way.turned ? LEFT_OVER_TURNED : LEFT_OVER) ? certain.few + 1 : 0, many: good >= needed ? certain.many + 1 : 0 };
      }
      const told = certain.few >= TOLD.frames || certain.many >= TOLD_TURNED.frames;
      return { facelets: told ? answer!.facelets : null, seen, likeliest: answer?.facelets ?? null, lead: answer?.lead ?? 0, fit: way.fit, way, border: null };
    },
  };
}

/** The cube last known is told again when this much of it was seen: sides, stickers clearly in its colours, and hardly one in another. */
const KNOWN_SIDES = 3;
const KNOWN_CELLS = 18;
const KNOWN_WRONG = 2;
/** What was seen may speak against it by no more than this in all: a cube some turns on differs on a few stickers of a corner, some of them not seen clearly. */
const KNOWN_AGAINST = 5.5;
/** So far above the same cube a turn or two on, which may show on a few stickers only; for this many frames. */
const KNOWN_LEAD = 6;
const KNOWN_FRAMES = 5;
/** Where each facelet comes to when the whole cube is tipped over, each of the 24 ways. */
const TIPPED = Array.from({ length: STANDINGS }, (_, tipped) => {
  const to = new Uint8Array(FACELETS);
  for (let i = 0; i < STANDINGS * CELLS; i++) to[CELL_FACELET[i]] = CELL_FACELET[COMPOSE[tipped * STANDINGS + Math.floor(i / CELLS)] * CELLS + (i % CELLS)];
  return to;
});

/**
 * Whether what was seen is a cube already known. That is known on every side,
 * so one look at a corner is enough, and how it stands is told by all of its
 * stickers and not by the centres alone.
 */
function createRecogniser(known: Uint8Array) {
  const lying = (state: Uint8Array) => TIPPED.map((to) => {
    const out = new Uint8Array(FACELETS);
    for (let i = 0; i < FACELETS; i++) out[to[i]] = state[i];
    return out;
  });
  const turns = Array.from({ length: TURNS }, (_, turn) => turn), once = turns.map((turn) => turnFacelets(known, turn));
  // Two turns of one face are one; those of opposite faces come twice.
  const twice = once.flatMap((state, first) => turns.filter((turn) => Math.floor(turn / 3) !== Math.floor(first / 3)).map((turn) => turnFacelets(state, turn)));
  const same = lying(known), turned = [...once, ...twice].flatMap(lying);
  let frames = 0;
  return ({ own, looks }: Way): boolean => {
    const seen = Array.from({ length: FACELETS }, (_, i) => i).filter((i) => i % CELLS !== 4 && looks[i] >= 2);
    const fits = (state: Uint8Array) => seen.reduce((sum, i) => sum + own[i * COLOURS + state[i]], 0);
    const best = same.reduce((a, b) => (fits(b) > fits(a) ? b : a)), its = fits(best);
    let right = 0, wrong = 0, against = 0;
    for (const i of seen) {
      const most = Math.max(...own.subarray(i * COLOURS, (i + 1) * COLOURS)), off = most - own[i * COLOURS + best[i]];
      against += off;
      if (off > CLEARLY) wrong++;
      else if (!off && most > Math.log(SHOWN)) right++;
    }
    const sides = new Set(seen.map((i) => Math.floor(i / CELLS))).size;
    const may = sides >= KNOWN_SIDES && right >= KNOWN_CELLS && wrong <= KNOWN_WRONG && against <= KNOWN_AGAINST;
    frames = may && turned.every((state) => its - fits(state) >= KNOWN_LEAD) ? frames + 1 : 0;
    return frames >= KNOWN_FRAMES;
  };
}

/** Frames kept to be read again with red and orange told anew, and how many of them beside each new one. */
const FRAMES_KEPT = 90;
const FRAMES_AGAIN = 4;
/** A border this much further on, of the way between the two, is another one: what was told by the old one is told anew. */
const MOVED = 0.2;
/** Where the two readings differ, the one that fits better is not told while the other is this sure; the other one never. */
const DOUBTED = 3;

/**
 * The reader: once the picture's own red and orange are known apart, a second
 * one reads with them told anew beside the first, and the better is taken.
 * `known`: the cube as it was last known, which one look at a corner of it
 * tells again; any other is read as if nothing were known.
 */
export function createStateReader(known: Uint8Array | null = null) {
  const first = createReader(), redOrange = createRedOrange();
  let second: ReturnType<typeof createReader> | null = null, border: RedOrange | null = null;
  let waiting: { facing: Int8Array; logs: Float32Array; hues: Float32Array }[] = [];
  const kept: typeof waiting = [];
  let other: StateReading | null = null;
  const recognises = known && createRecogniser(known);
  const read = (facing: Int8Array, logs: Float32Array, hues: Float32Array): StateReading => {
    const one = first.next(facing, logs), frame = { facing: facing.slice(), logs: logs.slice(), hues: hues.slice() };
    kept.push(frame);
    if (kept.length > FRAMES_KEPT) kept.shift();
    waiting.push(frame);
    redOrange.look(facing, logs, hues);
    const now = redOrange.border();
    if (now && (!border || Math.abs(now.border - border.border) > border.apart * MOVED)) {
      border = now;
      second = createReader();
      other = null;
      waiting = kept.slice();
    }
    if (!second || !border) {
      waiting = [];
      return one;
    }
    for (const again of waiting.splice(0, FRAMES_AGAIN)) other = { ...second.next(again.facing, tellAnew(again, border)), border };
    if (waiting.length || !other) return one;
    const better = other.fit > one.fit ? other : one, worse = better === one ? other : one;
    const told = better.facelets ? better : worse.facelets ? worse : null, doubt = told === better ? worse : better;
    if (!told || (doubt.likeliest && (doubt === better || doubt.lead >= DOUBTED) && String(doubt.likeliest) !== String(told.facelets))) return { ...better, facelets: null };
    return told;
  };
  return {
    next(facing: Int8Array, logs: Float32Array, hues: Float32Array): StateReading {
      const answer = read(facing, logs, hues);
      if (answer.facelets || !recognises || facing.every((face) => face < 0)) return answer;
      return recognises(answer.way) ? { ...answer, facelets: known } : answer;
    },
  };
}
