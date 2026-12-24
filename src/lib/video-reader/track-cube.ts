// The cube followed while it is being solved, one frame at a time, from a
// known scramble: which state it is most likely in now, whether it has been
// turned yet and whether it is solved. Only the clock goes by this; the turns
// and their times come from the search afterwards (search-turns.ts), which
// knows how it ends.
//
// From Cube Researcher's track.mjs (written for this app). Pure.

import { FACELETS, SOLVED_FACELETS } from '@/lib/video-reader/cube-tables';
import { createBeam } from '@/lib/video-reader/state-beam';

/** `moved` above this: the first turn has been made. At 6 it starts too early. */
export const MOVED = 8;
/** `margin` above this on SOLVED_FRAMES frames in a row: the cube is solved. At 10 some solves never stop. */
export const SOLVED_MARGIN = 2;
export const SOLVED_FRAMES = 2;

export interface TrackedCube {
  /** The likeliest facelets. */
  best: Uint8Array;
  /** How far the solved cube is above the likeliest state that is not. */
  margin: number;
  /** How far the likeliest state but the scramble is above the scramble. */
  moved: number;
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
    /** The next frame: its faces (3 places) and softened likelihoods (read-colours.ts). */
    next(facing: Int8Array, likelihoods: Float32Array): TrackedCube {
      beam.step(facing, likelihoods, 0, true);
      return { best: beam.kept().states.slice(0, FACELETS), margin: against(SOLVED_FACELETS), moved: -against(start) };
    },
    /** From the scramble again. */
    restart: beam.restart,
  };
}
