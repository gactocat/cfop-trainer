// Several solves in one video: where the cube rests solved, which ends one
// and bounds the next, and where each begins, among the turns read back from
// its end: after the longest pause that can be the inspection's. A person can
// put either right (docs/video-solve.md, "Several solves in one video").
//
// The way is Cube Researcher's ytsolves.py (written for this app). Pure.

import { CELLS, COLOURS, turnFacelets } from '@/lib/video-reader/cube-tables';
import type { FrameTurn } from '@/lib/video-reader/drop-turns';
import { MOST_SEEN } from '@/lib/video-reader/face-pose';
import { crossOn } from '@/lib/video-reader/how-held';
import { FRAME_COLOURS } from '@/lib/video-reader/read-colours';

/**
 * Of a face's cells, how likely it is that all have one colour (a mean log):
 * near 0 on a solved cube, below -1.5 on a mixed face. Seen nearly from above
 * the sides are narrow and blurred: then the clearest face has to be sure.
 */
export const ONE_COLOUR = -1;
const SURE_COLOUR = -0.1;
const BLURRED_COLOUR = -1.3;

/** That of each face seen on a frame. */
export function oneColour(facing: Int8Array, logs: Float32Array, frame: number): number[] {
  const faces: number[] = [];
  for (let place = 0; place < MOST_SEEN; place++) {
    if (facing[frame * MOST_SEEN + place] < 0) continue;
    const sums = new Array<number>(COLOURS).fill(0);
    for (let i = 0; i < CELLS * COLOURS; i++) sums[i % COLOURS] += logs[frame * FRAME_COLOURS + place * CELLS * COLOURS + i];
    faces.push(Math.max(...sums) / CELLS);
  }
  return faces;
}

/** Seconds a frame's neighbours are looked at with it, the part of them that must look solved, and how long that must last. */
const AROUND = 0.3;
const MOST_OF = 0.6;
const LASTS = 0.2;
/** Solved again within this many seconds, it was solved all along. */
const SAME_REST = 3;
/** Unless the faces were so much less of one colour at first: that was a last algorithm made in a blur, and the later is the solved cube. */
const CLEARER = 0.5;

/** The cube lying solved, in frames: `solved` is the end of the first stretch of it, `to` that of the last. */
export interface SolvedRest { from: number; solved: number; to: number }

/** Where a video shows the cube solved, two faces of it or more. `second`: frames in one. */
export function solvedRests(facing: Int8Array, logs: Float32Array, second: number): SolvedRest[] {
  const frames = facing.length / MOST_SEEN, around = Math.max(3, Math.round(AROUND * second));
  const faces = Array.from({ length: frames }, (_, frame) => oneColour(facing, logs, frame));
  const looks = faces.map((faces) => {
    const worst = Math.min(...faces);
    return faces.length >= 2 && (worst > ONE_COLOUR || (worst > BLURRED_COLOUR && Math.max(...faces) > SURE_COLOUR));
  });
  /** The least of two faces or more on each frame, in the mean. */
  const clearness = (from: number, to: number) => {
    const worst = faces.slice(from, to).filter(({ length }) => length >= 2).map((faces) => Math.min(...faces));
    return worst.reduce((sum, value) => sum + value, 0) / worst.length;
  };
  const rests: SolvedRest[] = [];
  for (let frame = 0, from = -1; frame <= frames; frame++) {
    let count = 0;
    for (let i = frame - (around >> 1); i < frame - (around >> 1) + around; i++) if (looks[i]) count++;
    const solved = frame < frames && count > MOST_OF * around;
    if (solved && from < 0) from = frame;
    if (solved || from < 0) continue;
    const last = rests.at(-1);
    if (frame - from >= LASTS * second) {
      if (last && from - last.to < SAME_REST * second) {
        if (last.to === last.solved && clearness(from, frame) - clearness(last.from, last.solved) > CLEARER) Object.assign(last, { from, solved: frame });
        last.to = frame;
      } else rests.push({ from, solved: frame, to: frame });
    }
    from = -1;
  }
  return rests;
}

/** A pause that can be the inspection's (seconds): long, or shorter with a scramble's turns before it. */
const LONG_PAUSE = 5;
const SHORT_PAUSE = 2;
const SCRAMBLE_TURNS = 10;

/**
 * Which turn a solve begins with, of all read between one solved cube and the
 * next: the one after the longest pause that no cross is made in, as one
 * within a solve can be longer. The first when there is none.
 */
export function firstOfSolve(start: Uint8Array, turns: readonly FrameTurn[], second: number): number {
  let state = start, best = { pause: 0, turn: 0 };
  turns.forEach(({ frame, turn }, i) => {
    const pause = (frame - (turns[i - 1]?.frame ?? 0)) / second;
    if ((pause >= LONG_PAUSE || (pause >= SHORT_PAUSE && i >= SCRAMBLE_TURNS)) && pause >= best.pause && crossOn(state) < 0) best = { pause, turn: i };
    state = turnFacelets(state, turn);
  });
  return best.turn;
}
