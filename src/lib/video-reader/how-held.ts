// Step 6: how the solver held the cube on every frame. The poses say how the
// cube stood to the camera; the solver's own view of it is worked out as the
// one that makes those poses agree with the 24 ways to hold a cube, and the
// likeliest way through the video is the cheapest path over them, where each
// change costs and each frame away from a hold's own pose costs. Pure.

import { ReadError } from '@/lib/video-reader/read-error';
import {
  AXIS_TURN, carriedTo, compose, FACELET_AT, FACELETS, CELLS, INVERSE, OPPOSITE, ROTATION, STANDINGS, turnFacelets,
} from '@/lib/video-reader/cube-tables';
import type { FrameTurn } from '@/lib/video-reader/drop-turns';
import { FRAMES_PER_SECOND } from '@/lib/video-frames/frame-source';
import { angleBetween, multiply3, nearestRotation, rotationAbout, transpose3, type Mat3 } from '@/lib/video-reader/linear';

/**
 * A hold is one of the 24 standings: ROTATION[hold] takes the cube's axes
 * (R, U, F of its centres) to the solver's, so its `carriedTo` says which of
 * the solver's sides a face is on.
 */
export type Hold = number;
export const holdRotation = (from: Hold, to: Hold) => compose(to, INVERSE[from]);
/** The cube's face on the solver's side `side` (facelet order: 0 the top, 2 the front). */
export const faceOnSide = (hold: Hold, side: number) => carriedTo(INVERSE[hold], side);

/** A solver opposite the camera, which looks 40 degrees down: R at its left, F away from it. */
const PITCH = (40 * Math.PI) / 180;
const FIRST_VIEW: Mat3 = multiply3(rotationAbout([1, 0, 0], PITCH), [-1, 0, 0, 0, -1, 0, 0, 0, 1]);

/** Errors past this many degrees say no more. */
const MOST_OFF = 70;
/** Errors are counted in squares of this many degrees. */
const UNIT = 45;

type Costs = Float64Array;

/** For each frame and hold, how far the cube stood from it (squared, in UNITs); 0 where it was not seen. */
function poseCosts(poses: readonly (Mat3 | null)[], view: Mat3): Costs {
  const held = ROTATION.map((rotation) => multiply3(view, rotation));
  const costs = new Float64Array(poses.length * STANDINGS);
  poses.forEach((pose, frame) => {
    if (pose) held.forEach((m, hold) => { costs[frame * STANDINGS + hold] = (Math.min(angleBetween(pose, m), MOST_OFF) / UNIT) ** 2; });
  });
  return costs;
}

/** The cheapest way through the frames, a change of hold costing `change(frame)[from * 24 + to]`. */
function cheapestPath(costs: Costs, change: (frame: number) => Float64Array): Hold[] {
  const frames = costs.length / STANDINGS;
  let total = costs.slice(0, STANDINGS);
  const back = new Uint8Array(frames * STANDINGS);
  for (let frame = 1; frame < frames; frame++) {
    const next = new Float64Array(STANDINGS), changing = change(frame);
    for (let to = 0; to < STANDINGS; to++) {
      let best = to, cost = Infinity;
      for (let from = 0; from < STANDINGS; from++) {
        const c = total[from] + changing[from * STANDINGS + to];
        if (from !== to && c < cost) [best, cost] = [from, c];
      }
      // Of equal ways, the one that changes later.
      if (total[to] < cost) [best, cost] = [to, total[to]];
      back[frame * STANDINGS + to] = best;
      next[to] = cost + costs[frame * STANDINGS + to];
    }
    total = next;
  }
  const path = new Array<Hold>(frames);
  let hold = total.indexOf(Math.min(...total));
  for (let frame = frames - 1; frame >= 0; frame--) {
    path[frame] = hold;
    hold = back[frame * STANDINGS + hold];
  }
  return path;
}

const changeCosts = (cost: (from: Hold, to: Hold) => number) => Float64Array.from({ length: STANDINGS * STANDINGS }, (_, i) => {
  const from = Math.floor(i / STANDINGS), to = i % STANDINGS;
  return from === to ? 0 : cost(from, to);
});

/** What any change of hold costs while the solver's view is worked out, in frames of 15 a second. */
const ROUGH_CHANGE = 6;
const ROUNDS = 8;

/** How the solver saw the cube, as a rotation from their axes to the camera's: settled on the average of the poses. */
export function solverView(poses: readonly (Mat3 | null)[], second = FRAMES_PER_SECOND): Mat3 {
  const change = changeCosts(() => (ROUGH_CHANGE * second) / FRAMES_PER_SECOND);
  let view = FIRST_VIEW;
  for (let round = 0; round < ROUNDS; round++) {
    const path = cheapestPath(poseCosts(poses, view), () => change);
    const sum = new Array<number>(9).fill(0);
    poses.forEach((pose, frame) => { if (pose) multiply3(pose, transpose3(ROTATION[path[frame]])).forEach((v, i) => { sum[i] += v; }); });
    view = nearestRotation(sum);
  }
  return view;
}

/** Each face's edges: their facelets on both sides. */
const EDGE_FACELETS = Array.from({ length: 6 }, (_, face) => {
  const { normal } = FACELET_AT[face * CELLS];
  return Array.from({ length: FACELETS }, (__, i) => i).filter((i) => {
    const { cubie } = FACELET_AT[i];
    return cubie[0] * normal[0] + cubie[1] * normal[1] + cubie[2] * normal[2] === 1 && Math.abs(cubie[0]) + Math.abs(cubie[1]) + Math.abs(cubie[2]) === 2;
  });
});

/** Whether a face has its cross, matching the centres beside it; -1 for none. */
export const crossOn = (state: Uint8Array): number => EDGE_FACELETS.findIndex((edges) => edges.every((i) => state[i] === Math.floor(i / CELLS)));

/** The first face to have its cross, matching the centres beside it, and how many turns that took. */
export function crossMade(start: Uint8Array, turns: readonly FrameTurn[]): { face: number; turns: number } {
  let state = start;
  for (let made = 0; ; made++) {
    const face = crossOn(state);
    if (face >= 0) return { face, turns: made };
    // Turns that never make one are no solve: read from a scramble that was not this one's, say.
    if (made === turns.length) throw new ReadError('no-turns');
    state = turnFacelets(state, turns[made].turn);
  }
}

/** Seconds of a 45 degree error that a change costs: during the cross a y, or any other; after it. */
const CROSS_Y = 0.4;
const CROSS_OTHER = 5;
const LATER = 0.4;
/** A top leaning this far (degrees) costs as much as a side turned 45. */
const LEAN = 90;
/** During the cross the side opposite it stays up, unless the cube leans this far from that for half of it. */
const UPSIDE_DOWN = 135;
const NEVER = 1e4;

/** How a pose differs from a hold: turned about the solver's upright axis, and that axis leaning, degrees. */
function turnAndLean(pose: Mat3, view: Mat3, hold: Hold) {
  const off = multiply3(multiply3(transpose3(view), pose), transpose3(ROTATION[hold]));
  const degrees = 180 / Math.PI;
  const lean = Math.acos(Math.min(1, Math.max(-1, off[4]))) * degrees;
  const turn = Math.abs(2 * Math.atan2(off[2] - off[6], 1 + off[0] + off[4] + off[8]) * degrees);
  return { turn: Math.min(turn, 360 - turn), lean };
}

/**
 * The hold on every frame. During the cross the cube is tipped to look
 * under it, which is no change of hold: until `crossEnd` a new top costs
 * seconds, a lean little, and the side opposite the cross is taken to be up.
 */
export function holdPath(poses: readonly (Mat3 | null)[], view: Mat3, crossEnd: number, crossFace: number, second = FRAMES_PER_SECOND): Hold[] {
  const costs = poseCosts(poses, view);
  const topAsMade = ROTATION.map((_, hold) => faceOnSide(hold, 0) === OPPOSITE[crossFace]);
  const upright = topAsMade.indexOf(true);
  const leans: number[] = [];
  poses.slice(0, crossEnd).forEach((pose, frame) => {
    if (!pose) return;
    for (let hold = 0; hold < STANDINGS; hold++) {
      const { turn, lean } = turnAndLean(pose, view, hold);
      costs[frame * STANDINGS + hold] = Math.min(turn / UNIT, 2) ** 2 + Math.min(lean / LEAN, 3) ** 2;
      if (hold === upright) leans.push(lean);
    }
  });
  if (leans.length && median(leans) < UPSIDE_DOWN) {
    for (let frame = 0; frame < Math.min(crossEnd, poses.length); frame++) topAsMade.forEach((kept, hold) => { if (!kept) costs[frame * STANDINGS + hold] = NEVER; });
  }
  const during = changeCosts((from, to) => (AXIS_TURN[holdRotation(from, to)]?.axis === 1 ? CROSS_Y : CROSS_OTHER) * second);
  const after = changeCosts(() => LATER * second);
  return cheapestPath(costs, (frame) => (frame < crossEnd ? during : after));
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b), middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
