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
/** `margin` above this on SOLVED_FRAMES frames in a row: the cube is solved. At 10 some solves never stop. */
export const SOLVED_MARGIN = 2;
export const SOLVED_FRAMES = 2;

/** Frames left out in a row that a turn each is allowed for. */
const MOST_MISSED = 4;
const UNSEEN = new Int8Array(MOST_SEEN).fill(-1);

/** `looksSolved` below this on every face seen: the solved cube, or one that looks like it from there. */
const LIKE_SOLVED = 0.17;

/**
 * Whether one frame, by itself, shows a solved cube: how far a cell the
 * solved cube is below the likeliest colours. For a cube the tracker has
 * lost, which it does not find again.
 */
function looksSolved(facing: Int8Array, likelihoods: Float32Array): boolean {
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
  let best = -Infinity;
  for (let standing = 0; standing < STANDINGS; standing++) {
    let sum = 0;
    facelets.forEach((facelet, i) => {
      const face = COMPOSE[standing * STANDINGS + Math.floor(facelet / CELLS)];
      sum += likelihoods[cells[i] + SOLVED_FACELETS[CELL_FACELET[face * CELLS + (facelet % CELLS)]]];
    });
    best = Math.max(best, sum);
  }
  return cells.length > 0 && (most - best) / cells.length < LIKE_SOLVED;
}

/** Faces that must look solved, a frame after another, for a cube lost on the way: 8 frames of three. */
const SOLVED_FACES = 24;

/** Says when the cube was solved (s), once it is: by the tracker's margin, or by its looks when the tracker has lost it. */
export function createStopWatch() {
  let frames = 0, faces = 0, since = 0;
  return (margin: number, facing: Int8Array, likelihoods: Float32Array, time: number): number | null => {
    frames = margin > SOLVED_MARGIN ? frames + 1 : 0;
    if (frames >= SOLVED_FRAMES) return time;
    const seen = facing.reduce((count, face) => count + (face < 0 ? 0 : 1), 0);
    if (seen >= 2) {
      if (!looksSolved(facing, likelihoods)) faces = 0;
      else {
        if (!faces) since = time;
        faces += seen;
      }
    }
    return faces >= SOLVED_FACES ? since : null;
  };
}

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
    /**
     * The next frame: its faces (3 places) and softened likelihoods
     * (read-colours.ts). `missed` frames before it were not read: the cube
     * may have been turned on each of them too.
     */
    next(facing: Int8Array, likelihoods: Float32Array, missed = 0): TrackedCube {
      for (let i = Math.min(missed, MOST_MISSED); i > 0; i--) beam.step(UNSEEN, likelihoods, 0, true);
      beam.step(facing, likelihoods, 0, true);
      return { best: beam.kept().states.slice(0, FACELETS), margin: against(SOLVED_FACELETS), moved: -against(start) };
    },
    /** From the scramble again. */
    restart: beam.restart,
  };
}
