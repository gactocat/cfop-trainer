// Step 8: how well the solve found explains the colours seen. Pure.

import { CELL_FACELET, CELLS, COLOURS, compose } from '@/lib/video-reader/cube-tables';
import type { Evidence } from '@/lib/video-reader/drop-turns';
import { MOST_SEEN } from '@/lib/video-reader/face-pose';
import { FRAME_COLOURS } from '@/lib/video-reader/read-colours';

/** One cell counts no worse than this. */
const WORST = Math.log(0.01);
/**
 * Below this a solve may have been read wrong. Not a sharp line: a video in
 * odd light can be read right and fall below it, and one wrong turn does not
 * show at all.
 */
export const DOUBTFUL_FIT = -0.62;

/** The mean log-likelihood of the colours the solve says each frame should show; null when no face was seen. */
export function colourFit({ facing, logs, standings, states }: Evidence): number | null {
  let sum = 0, frames = 0;
  states.forEach((state, frame) => {
    let here = 0, cells = 0;
    for (let place = 0; place < MOST_SEEN; place++) {
      const pointing = facing[frame * MOST_SEEN + place];
      if (pointing < 0) continue;
      const seen = compose(standings[frame], pointing) * CELLS;
      for (let cell = 0; cell < CELLS; cell++, cells++) {
        here += Math.max(WORST, logs[frame * FRAME_COLOURS + (place * CELLS + cell) * COLOURS + state[CELL_FACELET[seen + cell]]]);
      }
    }
    if (!cells) return;
    sum += here / cells;
    frames++;
  });
  return frames ? sum / frames : null;
}
