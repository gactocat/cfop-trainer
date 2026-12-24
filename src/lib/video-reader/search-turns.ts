// Step 4: the turns of a filmed solve. The cube is solved on the last frame;
// from there the search goes back in time, one frame at a time, over the
// states a cube can be in, and keeps the likeliest few by the colours seen.
// The scramble need not be known: it is where the search ends.
//
// From Cube Researcher's search.mjs (written for this app). Pure.

import { CELL_FACELET, CELLS, COLOURS, COMPOSE, FACELETS, inverseTurn, SOLVED_FACELETS, STANDINGS, turnFacelets } from '@/lib/video-reader/cube-tables';
import { MOST_SEEN } from '@/lib/video-reader/face-pose';
import { FRAME_COLOURS } from '@/lib/video-reader/read-colours';
import { COST, createBeam, KEPT_STATES, STANDING_COST, type BeamStep } from '@/lib/video-reader/state-beam';

export interface FoundTurns {
  /** Per frame: the turn made between it and the next (cube-tables.ts), -1 for none. */
  turns: Int8Array;
  /** Per frame: how the tracked frame stands in the cube's own (white U, green F). */
  standings: Uint8Array;
  score: number;
  /** The facelets on the first frame. */
  start: Uint8Array;
}

/** Turns are made only from a frame to the next with `from` <= frame < `to`: before the clock was started and after it was stopped there are none. */
export interface Turning { from: number; to: number }
export const ALWAYS: Turning = { from: 0, to: Infinity };

/**
 * @param facing per frame and place, how the face there points in the tracked frame; -1 for none
 * @param likelihoods per frame, place, cell and colour: read-colours.ts' `soften`
 */
export function searchTurns(facing: Int8Array, likelihoods: Float32Array, kept = KEPT_STATES, onProgress?: (part: number) => void, turning = ALWAYS): FoundTurns {
  const frames = facing.length / MOST_SEEN;
  const beam = createBeam(SOLVED_FACELETS, kept);
  const back: BeamStep[] = [];
  for (let frame = frames - 1; frame >= 0; frame--) {
    back.push(beam.step(facing, likelihoods, frame, { still: frame < turning.from || frame >= turning.to }));
    if (onProgress && frame % 30 === 0) onProgress(1 - frame / frames);
  }

  // The likeliest state on the first frame, followed forward to the solved cube.
  const turns = new Int8Array(frames).fill(-1);
  const standings = new Uint8Array(frames);
  for (let frame = 0, i = 0; frame < frames; frame++) {
    const step = back[frames - 1 - frame];
    // Undone going back, so made the other way in the video.
    if (step.turn[i] >= 0) turns[frame] = inverseTurn(step.turn[i]);
    standings[frame] = step.standing[i];
    i = step.from[i];
  }
  const now = beam.kept();
  return { turns, standings, score: now.score[0], start: now.states.slice(0, FACELETS) };
}

/**
 * The same turns, each on its likeliest frame, with the likeliest standings:
 * the search drops all but a few states, and with them now and then the
 * right moment of a turn or a standing. With the turns known there are few
 * enough ways left to try them all, so this gives what a search that kept
 * every state would have, for a fraction of its time.
 */
export function timeTurns(facing: Int8Array, likelihoods: Float32Array, found: FoundTurns, turning = ALWAYS): FoundTurns {
  const frames = facing.length / MOST_SEEN;
  const made = found.turns.filter((turn) => turn >= 0);
  const states = [found.start];
  for (const turn of made) states.push(turnFacelets(states[states.length - 1], turn));
  // best[made * 24 + standing]: the likelihood of the frames after this one,
  // with that many turns made before it. After the last frame, all of them.
  const size = states.length * STANDINGS;
  let after = new Float64Array(size).fill(-Infinity).fill(0, size - STANDINGS);
  let here = new Float64Array(size);
  /** Per frame, what came next: a turn, or the standing changed to (or kept). */
  const TURNED = STANDINGS;
  const back = new Uint8Array(frames * size);
  const cells = new Int32Array(MOST_SEEN * CELLS), facelet = new Uint8Array(MOST_SEEN * CELLS);
  for (let frame = frames - 1; frame >= 0; frame--) {
    for (let standing = 0; standing < STANDINGS; standing++) {
      let seen = 0;
      for (let place = 0; place < MOST_SEEN; place++) {
        const face = facing[frame * MOST_SEEN + place];
        if (face < 0) continue;
        for (let cell = 0; cell < CELLS; cell++) {
          cells[seen] = frame * FRAME_COLOURS + (place * CELLS + cell) * COLOURS;
          facelet[seen++] = CELL_FACELET[COMPOSE[standing * STANDINGS + face] * CELLS + cell];
        }
      }
      for (let turn = 0; turn < states.length; turn++) {
        const at = turn * STANDINGS + standing;
        let best = after[at], next = standing;
        if (turn < made.length && frame >= turning.from && frame < turning.to) {
          const turned = after[at + STANDINGS] - (made[turn] % 3 === 1 ? COST.halfTurn : COST.quarterTurn);
          if (turned > best) [best, next] = [turned, TURNED];
        }
        for (let other = 0; seen && other < STANDINGS; other++) {
          const changed = after[turn * STANDINGS + other] - STANDING_COST[standing * STANDINGS + other];
          if (changed > best && other !== standing) [best, next] = [changed, other];
        }
        if (best > -Infinity) for (let k = 0; k < seen; k++) best += likelihoods[cells[k] + states[turn][facelet[k]]];
        here[at] = best;
        back[frame * size + at] = next;
      }
    }
    [after, here] = [here, after];
  }
  const turns = new Int8Array(frames).fill(-1), standings = new Uint8Array(frames);
  const score = Math.max(...after.subarray(0, STANDINGS));
  let turn = 0, standing = after.indexOf(score);
  for (let frame = 0; frame < frames; frame++) {
    standings[frame] = standing;
    const next = back[frame * size + turn * STANDINGS + standing];
    if (next === TURNED) turns[frame] = made[turn++];
    else standing = next;
  }
  return { turns, standings, score, start: found.start };
}
