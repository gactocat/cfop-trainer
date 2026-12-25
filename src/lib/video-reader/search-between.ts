// The turns between two known states: a search on from the scramble and one
// back from the solved cube, each keeping the likeliest few states of every
// frame, joined where a state kept by both explains all the frames best. What
// a search from one end alone drops at a covered or misread stretch, the one
// from the other end still has. Also how far behind the next other reading
// is, which says how sure this one is.
//
// The idea is Cube Researcher's search-two-ended.mjs (written for this app). Pure.

import { FACELETS, inverseTurn, OPPOSITE, STANDINGS, turnFace, turnFacelets, turnQuarters } from '@/lib/video-reader/cube-tables';
import { statesOf, turnsOf, undoneTurns } from '@/lib/video-reader/drop-turns';
import { MOST_SEEN } from '@/lib/video-reader/face-pose';
import { FRAMES_PER_SECOND } from '@/lib/video-frames/frame-source';
import { FRAME_COLOURS } from '@/lib/video-reader/read-colours';
import { ALWAYS, timeTurns, type FoundTurns, type Turning } from '@/lib/video-reader/search-turns';
import { COST, createBeam, KEPT_STATES, STANDING_COST, type BeamStep } from '@/lib/video-reader/state-beam';

/** One frame of a beam: how its states came to be, and what they are worth. */
interface Marked extends BeamStep {
  score: Float32Array;
  keys: [Uint32Array, Uint32Array];
}
/** A state kept by both on one frame: its place in each, and the best that a way through it scores. */
interface Pair { on: number; back: number; score: number }
interface Joined { on: Marked[]; back: Marked[]; pairs: Pair[][] }

/** What the two passes' tables take. */
export const bytesOfWays = (frames: number, kept = KEPT_STATES) => frames * kept * 2 * (4 + 1 + 1 + 4 + 8);

export interface SearchOptions {
  /** States kept on each frame. */
  kept?: number;
  turning?: Turning;
  onProgress?: (part: number) => void;
}

/** 48 bits of a state's key and, in the five below, how it stands: as many as a number holds. */
const numberOf = ([a, b]: Marked['keys'], i: number, standing: number) => a[i] * 0x200000 + (b[i] & 0xffff) * 32 + standing;

const join = (...given: Parameters<typeof joinInParts>): Joined => allOf(joinInParts(...given));
/** Runs what is done in parts through. */
function allOf<T>(parts: Generator<void, T>): T {
  for (;;) {
    const { done, value } = parts.next();
    if (done) return value;
  }
}
function* joinInParts(facing: Int8Array, likelihoods: Float32Array, start: Uint8Array, end: Uint8Array, { kept = KEPT_STATES, turning = ALWAYS, onProgress }: SearchOptions): Generator<void, Joined> {
  const frames = facing.length / MOST_SEEN;
  const pass = function* (from: Uint8Array, backwards: boolean): Generator<void, Marked[]> {
    const beam = createBeam(from, kept), marked = new Array<Marked>(frames);
    for (let i = 0; i < frames; i++) {
      const frame = backwards ? frames - 1 - i : i;
      // The frame before the turn that is made on the way to this one.
      const turned = backwards ? frame : frame - 1;
      const step = beam.step(facing, likelihoods, frame, { still: i === 0 || turned < turning.from || turned >= turning.to });
      const { score, keys, count } = beam.kept();
      marked[frame] = { ...step, score: score.slice(0, count), keys: [keys[0].slice(0, count), keys[1].slice(0, count)] };
      if (i % 30) continue;
      onProgress?.((i / frames + (backwards ? 1 : 0)) / 2);
      yield;
    }
    return marked;
  };
  const on = yield* pass(start, false), back = yield* pass(end, true);

  /** What a state is worth on its own frame, which both its scores count. */
  const own = (frame: number, i: number) => {
    const { from, turn, standing, score } = on[frame];
    if (!frame) return score[i];
    const before = on[frame - 1], was = before.standing[from[i]];
    const cost = turn[i] >= 0 ? (turn[i] % 3 === 1 ? COST.halfTurn : COST.quarterTurn) : was === standing[i] ? 0 : STANDING_COST[was * STANDINGS + standing[i]];
    return score[i] - before.score[from[i]] + cost;
  };
  const pairs = on.map((here, frame) => {
    const there = back[frame], at = new Map<number, number>(), both: Pair[] = [];
    there.score.forEach((_, i) => at.set(numberOf(there.keys, i, there.standing[i]), i));
    here.score.forEach((score, i) => {
      const j = at.get(numberOf(here.keys, i, here.standing[i]));
      if (j !== undefined) both.push({ on: i, back: j, score: score + there.score[j] - own(frame, i) });
    });
    return both;
  });
  return { on, back, pairs };
}

/** The way through a pair, or through one's state alone on its last frame (the other -1): each frame's turn to the next, and how it stands. */
function wayThrough({ on, back }: Joined, middle: number, pair: Pair): { turns: Int8Array; standings: Uint8Array } {
  const frames = on.length, turns = new Int8Array(frames).fill(-1), standings = new Uint8Array(frames);
  if (pair.on >= 0) for (let frame = middle, i = pair.on; frame >= 0; frame--) {
    const { from, turn, standing } = on[frame];
    standings[frame] = standing[i];
    if (frame && turn[i] >= 0) turns[frame - 1] = turn[i];
    i = from[i];
  }
  if (pair.back >= 0) for (let frame = middle, i = pair.back; frame < frames; frame++) {
    const { from, turn, standing } = back[frame];
    standings[frame] = standing[i];
    // Undone going back, so made the other way in the video.
    if (frame + 1 < frames && turn[i] >= 0) turns[frame] = inverseTurn(turn[i]);
    i = from[i];
  }
  return { turns, standings };
}

/** The likeliest ways: between both ends (null when no state was kept by both), and as if one of the ends were not known, from the start alone and to the end alone. */
export interface Ways { between: FoundTurns | null; fromStart: FoundTurns; toEnd: FoundTurns }

/** The likeliest ways from `start` on the first frame to `end` on the last. */
export function searchBetween(facing: Int8Array, likelihoods: Float32Array, start: Uint8Array, end: Uint8Array, options: SearchOptions = {}): Ways {
  const joined = join(facing, likelihoods, start, end, options), last = joined.on.length - 1;
  let best: Pair | null = null, middle = 0;
  joined.pairs.forEach((pairs, frame) => { for (const pair of pairs) if (!best || pair.score > best.score) [best, middle] = [pair, frame]; });
  // The likeliest state is kept first.
  const alone = (frame: number): FoundTurns => {
    const score = (frame ? joined.on : joined.back)[frame].score[0];
    const way = wayThrough(joined, frame, { on: frame ? 0 : -1, back: frame ? -1 : 0, score });
    if (frame) return { ...way, score, start };
    let state = end;
    for (let i = last; i >= 0; i--) if (way.turns[i] >= 0) state = turnFacelets(state, inverseTurn(way.turns[i]));
    return { ...way, score, start: state.slice(0, FACELETS) };
  };
  return { between: best && { ...wayThrough(joined, middle, best), score: (best as Pair).score, start }, fromStart: alone(last), toEnd: alone(0) };
}

/**
 * How much better the frames must fit with a turn made and undone than
 * without it, in the unit of the likelihoods. In a pause, a cube tilted for a
 * moment can look nearly as if one was made, on one side of 0 or the other by
 * no more than how the pictures were unpacked; one really made gains about
 * this on each frame it stays. At 15 frames a second: twice as many show
 * either twice as long.
 */
const MADE_AND_UNDONE = 10;

/** The reading, each turn on its likeliest frame, without the turns made and undone that the frames do not clearly show. */
export function onlySeen(facing: Int8Array, likelihoods: Float32Array, found: FoundTurns, turning = ALWAYS, second = FRAMES_PER_SECOND): FoundTurns {
  let best = timeTurns(facing, likelihoods, found, turning);
  for (let again = true; again;) {
    again = false;
    for (const stretch of undoneTurns(turnsOf(best.turns))) {
      const turns = best.turns.slice();
      for (const { frame } of stretch) turns[frame] = -1;
      const without = timeTurns(facing, likelihoods, { ...best, turns }, turning);
      if (best.score - without.score >= (MADE_AND_UNDONE * second) / FRAMES_PER_SECOND) continue;
      best = without;
      again = true;
      break;
    }
  }
  return best;
}

/**
 * Another start or end this much better than the known one is what happened:
 * the cube was not scrambled as shown, or not solved at the stop. One turn
 * off with two frames of the cube at rest gives 13. At 15 frames a second.
 */
export const OTHER = 8;

/** How much better the first and the last 5 s fit with the cube beginning, or ending, any other way than known, up to the state the reading has there. */
export function otherEnds(facing: Int8Array, likelihoods: Float32Array, found: FoundTurns, end: Uint8Array, turning = ALWAYS, second = FRAMES_PER_SECOND): { start: number; end: number } {
  const frames = facing.length / MOST_SEEN, states = statesOf(found.start, found.turns), length = Math.min(frames, (STRETCH * second) / 2);
  const part = (from: number, last: Uint8Array) => searchBetween(
    facing.subarray(from * MOST_SEEN, (from + length) * MOST_SEEN), likelihoods.subarray(from * FRAME_COLOURS, (from + length) * FRAME_COLOURS),
    states[from], last, { turning: { from: turning.from - from, to: turning.to - from } },
  );
  const first = part(0, length === frames ? end : states[length - 1]), last = part(frames - length, end);
  return { start: first.toEnd.score - (first.between?.score ?? -Infinity), end: last.fromStart.score - (last.between?.score ?? -Infinity) };
}

/** Turns as what they come to: turned back, they are gone, and the order of opposite faces is one. */
export function netTurns(turns: Iterable<number>): string {
  const out: { face: number; quarters: number }[] = [];
  for (const turn of turns) {
    if (turn < 0) continue;
    const face = turnFace(turn);
    let at = out.length - 1;
    if (out[at]?.face === OPPOSITE[face]) at--;
    if (out[at]?.face !== face) out.push({ face, quarters: turnQuarters(turn) });
    else {
      out[at].quarters = (out[at].quarters + turnQuarters(turn)) % 4;
      if (!out[at].quarters) out.splice(at, 1);
    }
  }
  for (let i = 1; i < out.length; i++) if (out[i].face === OPPOSITE[out[i - 1].face] && out[i].face < out[i - 1].face) [out[i - 1], out[i]] = [out[i], out[i - 1]];
  return out.map(({ face, quarters }) => `${face}${quarters}`).join(' ');
}

/** The stretches looked at one by one, each from the state the reading has there to the one it has at its end (seconds), half of it shared with the next. */
const STRETCH = 10;
/** Further behind than this is not looked for. */
const MOST_LEAD = 60;

/**
 * How far behind a reading the best one with other turns is, in the unit of
 * the likelihoods (a turn costs 4.5): over the whole of it and over each
 * stretch, which finds what the whole search has no room to keep. Turns made
 * and undone, or two opposite faces the other way round, are no other
 * reading: the frames can hardly tell them. As of 15 frames a second.
 */
export function leadOf(...given: Parameters<typeof leadInParts>): number {
  return allOf(leadInParts(...given));
}

/** The same with a stop every tenth of a second or so, for a thread that may be wanted meanwhile. */
export function* leadInParts(facing: Int8Array, likelihoods: Float32Array, found: FoundTurns, end: Uint8Array, { kept, turning = ALWAYS, onProgress }: SearchOptions = {}, second = FRAMES_PER_SECOND): Generator<void, number> {
  const frames = facing.length / MOST_SEEN, states = statesOf(found.start, found.turns);
  const stretches = [{ from: 0, to: frames }];
  for (let from = 0; stretches.length < 2 || stretches[stretches.length - 1].to < frames; from += (STRETCH * second) / 2) stretches.push({ from, to: Math.min(frames, from + STRETCH * second) });
  const all = stretches.reduce((sum, { from, to }) => sum + to - from, 0);
  const most = (MOST_LEAD * second) / FRAMES_PER_SECOND;
  let lead = most, done = 0;
  for (const { from, to } of stretches) {
    onProgress?.(done / all);
    done += to - from;
    const joined = yield* joinInParts(facing.subarray(from * MOST_SEEN, to * MOST_SEEN), likelihoods.subarray(from * FRAME_COLOURS, to * FRAME_COLOURS), states[from], to === frames ? end : states[to - 1], { kept, turning: { from: turning.from - from, to: turning.to - from } });
    const same = netTurns(found.turns.subarray(from, to - 1));
    const best = joined.pairs.reduce((top, pairs) => pairs.reduce((m, { score }) => Math.max(m, score), top), -Infinity);
    for (const [frame, pairs] of joined.pairs.entries()) {
      for (const pair of pairs) if (best - pair.score < lead && netTurns(wayThrough(joined, frame, pair).turns) !== same) lead = Math.max(0, best - pair.score);
      if (frame % 15 === 0) yield;
    }
  }
  return (lead * FRAMES_PER_SECOND) / second;
}
