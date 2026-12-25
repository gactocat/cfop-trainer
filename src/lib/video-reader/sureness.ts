// Whether the turns read are told to be those made. One rule for a solve in
// front of the camera, one kept and read again, and a video's. It decides
// what is said of the turns, never whether a solve counts. Pure.
//
// The limits are from the few solves at hand whose turns are known, wrong
// readings among them only of solves read too coarsely or in odd light:
// they are no more than the line between those (docs/video-solve.md, "How
// sure the turns are").

import type { ReadSolve } from '@/lib/video-reader/reader';

/** Another reading this far behind (search-between.ts), more than three turns' worth. */
const CLEAR_LEAD = 15;
/** The colours fit at least so well (colour-fit.ts). */
const LEAST_FIT = -0.75;
/** Quicker than this, the frames are too few to tell the turns apart. */
const LEAST_PACE = 1.25;
/** The quarter turns a pace is taken over. */
const PACE_TURNS = 10;

/** Frames for each quarter turn where ten of them were made quickest. */
export function paceOf(turns: readonly { t: number }[], second: number): number {
  let least = Infinity;
  for (let i = PACE_TURNS; i < turns.length; i++) least = Math.min(least, turns[i].t - turns[i - PACE_TURNS].t);
  return (least * second) / 1000 / PACE_TURNS;
}

/** `lead` is there only where the turns join the scramble shown to the solved cube: without a scramble nothing is sure. */
export const sureOfTurns = ({ lead, fit, pace }: Pick<ReadSolve, 'lead' | 'fit' | 'pace'>): boolean => lead !== undefined && lead >= CLEAR_LEAD && fit >= LEAST_FIT && pace >= LEAST_PACE;
