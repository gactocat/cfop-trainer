// The cube followed one frame at a time from a known scramble: which state it
// is most likely in now, and whether it has been turned yet. Only what the
// screen shows meanwhile goes by this; the turns and their times come from the
// search afterwards (reader.ts), which knows how it ends.
//
// From Cube Researcher's track.mjs (written for this app); what it does about
// frames left out, and `looksSolved`, are this app's. Pure.

import { CELL_FACELET, CELLS, COLOURS, COMPOSE, FACELETS, SOLVED_FACELETS, STANDINGS } from '@/lib/video-reader/cube-tables';
import { MOST_SEEN } from '@/lib/video-reader/face-pose';
import { createBeam } from '@/lib/video-reader/state-beam';

/** `moved` above this: the first turn has been made. At 6 it starts too early. */
export const MOVED = 8;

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
