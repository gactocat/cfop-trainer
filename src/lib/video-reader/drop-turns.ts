// Step 5: turns that never were. The search sometimes makes a turn and
// undoes it to explain a hand or a glare; one the picture hardly speaks for
// is taken out. Pure.

import {
  CELL_FACELET, CELLS, COLOURS, compose, OPPOSITE, turnFace, turnFacelets, turnIndex, turnQuarters,
} from '@/lib/video-reader/cube-tables';
import { MOST_SEEN } from '@/lib/video-reader/face-pose';
import { FRAMES_PER_SECOND } from '@/lib/video-frames/frame-source';
import { FRAME_COLOURS } from '@/lib/video-reader/read-colours';

/** A turn made between `frame` and the next one. */
export interface FrameTurn {
  frame: number;
  turn: number;
}

/** What the video shows, frame by frame, beside the search's answer. */
export interface Evidence {
  facing: Int8Array;
  /** readColours' logs, not softened. */
  logs: Float32Array;
  standings: Uint8Array;
  /** The facelets on each frame. */
  states: readonly Uint8Array[];
}

/** Undone within this many frames of 15 a second, a turn cannot be told from a misreading. */
const SHORTEST = 2;
/** The evidence each differing cell must give, as a log of likelihoods' ratio. */
const PER_CELL = 1.5;

export const turnsOf = (turns: Int8Array): FrameTurn[] => Array.from(turns, (turn, frame) => ({ frame, turn })).filter(({ turn }) => turn >= 0);

/** The facelets on every frame, from the first one's. */
export function statesOf(start: Uint8Array, turns: Int8Array): Uint8Array[] {
  let state = start;
  return Array.from(turns, (turn) => {
    const here = state;
    if (turn >= 0) state = turnFacelets(state, turn);
    return here;
  });
}

/** Turns of one face with none but its opposite's in between (which do not touch it). */
function runsOf(turns: readonly FrameTurn[]): { face: number; turns: FrameTurn[] }[] {
  const runs: { face: number; turns: FrameTurn[] }[] = [];
  for (const turn of turns) {
    const face = turnFace(turn.turn);
    let at = runs.length - 1;
    if (runs[at]?.face === OPPOSITE[face]) at--;
    if (runs[at]?.face === face) runs[at].turns.push(turn);
    else runs.push({ face, turns: [turn] });
  }
  return runs;
}

/** The shortest stretches of a run that come to nothing, none sharing a turn. */
function undone({ turns }: { turns: FrameTurn[] }): FrameTurn[][] {
  const out: FrameTurn[][] = [];
  let used = -1;
  for (let to = 0; to < turns.length; to++) {
    let quarters = 0;
    for (let from = to; from > used; from--) {
      quarters += turnQuarters(turns[from].turn);
      if (quarters % 4) continue;
      out.push(turns.slice(from, to + 1));
      used = to;
      break;
    }
  }
  return out;
}

/** How much better the colours fit the cube with the turn than without it, from its frame to the next turn's, and over how many cells. */
function evidenceFor(face: number, quarters: number, from: number, to: number, { facing, logs, standings, states }: Evidence) {
  let gain = 0, cells = 0;
  for (let frame = from; frame < to; frame++) {
    const without = turnFacelets(states[frame], turnIndex(face, 4 - quarters));
    for (let place = 0; place < MOST_SEEN; place++) {
      const pointing = facing[frame * MOST_SEEN + place];
      if (pointing < 0) continue;
      const seen = compose(standings[frame], pointing) * CELLS;
      for (let cell = 0; cell < CELLS; cell++) {
        const facelet = CELL_FACELET[seen + cell];
        const a = states[frame][facelet], b = without[facelet];
        if (a === b) continue;
        const at = frame * FRAME_COLOURS + (place * CELLS + cell) * COLOURS;
        gain += logs[at + a] - logs[at + b];
        cells++;
      }
    }
  }
  return { gain, cells };
}

/** The stretches of turns that come to nothing: a turn made and undone, with no other in between but the opposite face's. */
export const undoneTurns = (turns: readonly FrameTurn[]): FrameTurn[][] => runsOf(turns).flatMap(undone);

/** The turns without those that were undone and hardly seen. `second`: frames in one. */
export function dropUnseenTurns(turns: readonly FrameTurn[], evidence: Evidence, second = FRAMES_PER_SECOND): FrameTurn[] {
  const dropped = new Set<FrameTurn>();
  for (const run of runsOf(turns)) {
    for (const stretch of undone(run)) {
      let gain = 0, cells = 0, quarters = 0;
      for (let i = 0; i + 1 < stretch.length; i++) {
        quarters = (quarters + turnQuarters(stretch[i].turn)) % 4;
        if (!quarters) continue;
        const found = evidenceFor(run.face, quarters, stretch[i].frame, stretch[i + 1].frame, evidence);
        gain += found.gain;
        cells += found.cells;
      }
      if (stretch[stretch.length - 1].frame - stretch[0].frame <= (SHORTEST * second) / FRAMES_PER_SECOND || gain < PER_CELL * cells) stretch.forEach((turn) => dropped.add(turn));
    }
  }
  return turns.filter((turn) => !dropped.has(turn));
}
