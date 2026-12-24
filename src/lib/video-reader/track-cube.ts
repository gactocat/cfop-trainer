// The cube followed while it is being solved, one frame at a time, from a
// known scramble: which state it is most likely in now, whether it has been
// turned yet and whether it is solved. Only the clock goes by this; the turns
// and their times come from the search afterwards (search-turns.ts), which
// knows how it ends.
//
// From Cube Researcher's track.mjs (written for this app); what it does about
// frames left out, and `looksSolved`, are this app's. Pure.

import { CELL_FACELET, CELLS, COLOURS, COMPOSE, FACELETS, SOLVED_FACELETS, STANDINGS } from '@/lib/video-reader/cube-tables';
import { MOST_SEEN } from '@/lib/video-reader/face-pose';
import { createBeam } from '@/lib/video-reader/state-beam';

/** `moved` above this: the first turn has been made. At 6 it starts too early. */
export const MOVED = 8;
/** `margin` above this: the tracker takes the cube for solved. At 10 some solves never stop. */
export const SOLVED_MARGIN = 2;

/** Frames left out in a row that a turn each is allowed for. */
const MOST_MISSED = 4;
const UNSEEN = new Int8Array(MOST_SEEN).fill(-1);

/** `looksSolved` below this on every face seen: the solved cube, or one that looks like it from there. */
const LIKE_SOLVED = 0.17;

/** One frame against the solved cube: how it would stand, and how far a cell of it is below the likeliest colours. Null without a face. */
function asSolved(facing: Int8Array, likelihoods: Float32Array): { standing: number; error: number } | null {
  const cells: number[] = [], facelets: number[] = [];
  let most = 0;
  for (let place = 0; place < MOST_SEEN; place++) {
    if (facing[place] < 0) continue;
    for (let cell = 0; cell < CELLS; cell++) {
      const at = (place * CELLS + cell) * COLOURS;
      cells.push(at);
      facelets.push(facing[place] * CELLS + cell);
      most += Math.max(...likelihoods.subarray(at, at + COLOURS));
    }
  }
  if (!cells.length) return null;
  let best = -Infinity, stands = 0;
  for (let standing = 0; standing < STANDINGS; standing++) {
    let sum = 0;
    facelets.forEach((facelet, i) => {
      const face = COMPOSE[standing * STANDINGS + Math.floor(facelet / CELLS)];
      sum += likelihoods[cells[i] + SOLVED_FACELETS[CELL_FACELET[face * CELLS + (facelet % CELLS)]]];
    });
    if (sum > best) [best, stands] = [sum, standing];
  }
  return { standing: stands, error: (most - best) / cells.length };
}

/**
 * Whether one frame, by itself, looks like a solved cube. One with a corner
 * wrong can: only more frames tell that from a finger.
 */
export function looksSolved(facing: Int8Array, likelihoods: Float32Array): boolean {
  const as = asSolved(facing, likelihoods);
  return as !== null && as.error < LIKE_SOLVED;
}

/** Faces that must look solved for a cube to be taken for it by its looks. */
export const SOLVED_FACES = 24;
/** Seconds the cube must go on looking solved before the clock is stopped, and longer where the tracker does not agree. */
export const STOP_AFTER = 1;
const STOP_AFTER_LOOKS = 1.5;
/** Faces with that, at the least: a few frames a second still do. */
const STOP_FACES = 12;
/** By its looks alone, this many of its sides: with two, a last layer half done can look solved. */
const STOP_SIDES = 3;
/** Frames that look unsolved, a frame after another: it is not solved. One is a blur. */
const NOT_SOLVED = 2;
/** A sticker this far below its likeliest colour, on the mean of its last looks, is another colour: 1.8 where one is, 0.5 to 0.9 under a finger. */
const WRONG = 0.8;
const WRONG_LOOKS = 15;

/** What the stop went by. */
export interface Stop {
  /** When the cube was first seen solved (s). */
  time: number;
  /** The tracker took it for solved too. */
  tracked: boolean;
  margin: number;
  /** Faces that looked solved since then, and of how many sides of the cube. */
  faces: number;
  sides: number;
  /** The sticker that looked least like its colour. */
  worst: number;
}

/** It looked solved for `lasted` s from `time` on and was not, or not certainly. */
export interface Refused { time: number; lasted: number; worst: number; sides: number }
/** Shorter ones are not worth telling. */
const REFUSED_AFTER = 0.5;

/**
 * Says that the cube is solved, once that is certain: the frames themselves
 * look solved for a second, on two faces or more, no sticker keeps looking
 * like another colour, and the tracker agrees or three sides were seen. Until
 * then the solve goes on, so the tracker may be wrong for a moment after
 * frames left out or a hand over the cube.
 */
export function createStopWatch() {
  let since: number | null = null, trackedSince: number | null = null, faces = 0, unsolved = 0;
  const looks = new Uint16Array(FACELETS), off = new Float32Array(FACELETS), sides = new Set<number>(), refused: Refused[] = [];
  let last = 0;
  const next = (margin: number, facing: Int8Array, likelihoods: Float32Array, time: number): Stop | null => {
    const tracked = margin > SOLVED_MARGIN;
    trackedSince = tracked ? trackedSince ?? time : null;
    const seen = facing.reduce((count, face) => count + (face < 0 ? 0 : 1), 0);
    if (seen < 2) return null;
    const as = asSolved(facing, likelihoods)!;
    if (as.error >= LIKE_SOLVED) {
      if (++unsolved >= NOT_SOLVED) {
        if (since !== null && last - since >= REFUSED_AFTER) refused.push({ time: since, lasted: last - since, worst: Math.max(...off), sides: sides.size });
        since = null;
        faces = 0;
        sides.clear();
        looks.fill(0);
        off.fill(0);
      }
      return null;
    }
    since ??= time;
    last = time;
    unsolved = 0;
    faces += seen;
    for (let place = 0; place < MOST_SEEN; place++) {
      if (facing[place] < 0) continue;
      const face = COMPOSE[as.standing * STANDINGS + facing[place]] * CELLS;
      for (let cell = 0; cell < CELLS; cell++) {
        const facelet = CELL_FACELET[face + cell], colours = likelihoods.subarray((place * CELLS + cell) * COLOURS, (place * CELLS + cell + 1) * COLOURS);
        off[facelet] += (Math.max(...colours) - colours[SOLVED_FACELETS[facelet]] - off[facelet]) / Math.min(WRONG_LOOKS, ++looks[facelet]);
        sides.add(Math.floor(facelet / CELLS));
      }
    }
    const worst = Math.max(...off);
    const enough = tracked ? time - since >= STOP_AFTER && faces >= STOP_FACES
      : time - since >= STOP_AFTER_LOOKS && faces >= SOLVED_FACES && sides.size >= STOP_SIDES;
    return enough && worst < WRONG ? { time: Math.min(since, trackedSince ?? since), tracked, margin, faces, sides: sides.size, worst } : null;
  };
  return { next, refused };
}

export interface TrackedCube {
  /** The likeliest facelets. */
  best: Uint8Array;
  /** How far the solved cube is above the likeliest state that is not. */
  margin: number;
  /** How far the likeliest state but the scramble is above the scramble. */
  moved: number;
  /** How the likeliest stands, and how far it is above any other state. */
  standing: number;
  ahead: number;
}

/** Of a state that is not among those kept. */
const NOWHERE = -99;

export function createCubeTracker(start: Uint8Array) {
  const beam = createBeam(start);
  /** The best scores of one state, however it stands, and of any other. */
  const against = (state: Uint8Array): number => {
    const { states, score, count } = beam.kept();
    let its = NOWHERE, others = NOWHERE;
    for (let i = 0; i < count && (its === NOWHERE || others === NOWHERE); i++) {
      let k = 0;
      while (k < FACELETS && states[i * FACELETS + k] === state[k]) k++;
      if (k < FACELETS) {
        if (others === NOWHERE) others = score[i];
      } else if (its === NOWHERE) its = score[i];
    }
    return its - others;
  };
  return {
    /**
     * The next frame: its faces (3 places) and softened likelihoods
     * (read-colours.ts). `missed` frames before it were not read: the cube
     * may have been turned on each of them too.
     */
    next(facing: Int8Array, likelihoods: Float32Array, missed = 0): TrackedCube {
      for (let i = Math.min(missed, MOST_MISSED); i > 0; i--) beam.step(UNSEEN, likelihoods, 0, { relative: true });
      beam.step(facing, likelihoods, 0, { relative: true });
      const kept = beam.kept(), best = kept.states.slice(0, FACELETS);
      return { best, margin: against(SOLVED_FACELETS), moved: -against(start), standing: kept.standing[0], ahead: against(best) };
    },
    /** From the scramble again. */
    restart: beam.restart,
  };
}
