// Step 3: the colours on each face seen. Each face is made a square and the
// network says, for each of its 9 cells, how likely each colour is.

import type { SeenFace } from '@/lib/video-reader/face-pose';
import { MOST_SEEN } from '@/lib/video-reader/face-pose';
import { CELLS, COLOURS } from '@/lib/video-reader/cube-tables';
import { FACE_SIDE, type Networks } from '@/lib/video-reader/networks';
import { cutMapped, fourPointMap, type AnyPicture } from '@/lib/video-reader/picture';

/** The edge left round the face, so a corner a little off still shows its stickers. */
const MARGIN = 6;
const FAR = FACE_SIDE - MARGIN;
const SQUARE = [MARGIN, MARGIN, FAR, MARGIN, FAR, FAR, MARGIN, FAR];

/** One frame's faces: 3 places, each 9 cells of 6 colours. */
export const FRAME_COLOURS = MOST_SEEN * CELLS * COLOURS;

/** How far a colour's likelihood is trusted: never sure, as a hand or a glare can be read as a colour. */
const TRUST = 0.4;
const DOUBT = 0.05;

/** The natural logs of each colour's likelihood on each cell, the faces in their order; 0 where there is no face. `hues` gets each cell's own hue. */
export async function readColours(networks: Pick<Networks, 'colours'>, picture: AnyPicture, faces: readonly SeenFace[], hues?: Float32Array): Promise<Float32Array> {
  const out = new Float32Array(FRAME_COLOURS);
  hues?.fill(NO_HUE);
  if (!faces.length) return out;
  const size = 3 * FACE_SIDE * FACE_SIDE;
  const squares = new Float32Array(faces.length * size);
  faces.forEach(({ corners }, i) => {
    const map = fourPointMap(SQUARE, corners);
    if (map) cutMapped(picture, map, FACE_SIDE, 'bgr', squares, i * size);
  });
  if (hues) for (let cell = 0; cell < faces.length * CELLS; cell++) hues[cell] = hueOf(squares.subarray(Math.floor(cell / CELLS) * size), cell % CELLS);
  const values = await networks.colours(squares, faces.length);
  for (let cell = 0; cell < faces.length * CELLS; cell++) out.set(logLikelihoods(values.subarray(cell * COLOURS, (cell + 1) * COLOURS)), cell * COLOURS);
  return out;
}

/** One frame's hues, where they were asked for: 3 places of 9 cells. */
export const FRAME_HUES = MOST_SEEN * CELLS;
/** A cell with hardly a colour. */
export const NO_HUE = -999;
/** Below this of 1 it is no colour of a sticker that is red or orange. */
const COLOURFUL = 120 / 255;
const CELL_SIDE = (FACE_SIDE - 2 * MARGIN) / 3;
/** The hue of the middle of one cell (degrees, reds from below 0 up): the median of each plane, as single pixels are no measure. */
function hueOf(square: Float32Array, cell: number): number {
  const left = MARGIN + (cell % 3) * CELL_SIDE + CELL_SIDE / 4, top = MARGIN + Math.floor(cell / 3) * CELL_SIDE + CELL_SIDE / 4, plane = FACE_SIDE * FACE_SIDE;
  const [b, g, r] = [0, 1, 2].map((p) => {
    const values = new Float32Array((CELL_SIDE / 2) ** 2);
    let n = 0;
    for (let y = top; y < top + CELL_SIDE / 2; y++) for (let x = left; x < left + CELL_SIDE / 2; x++) values[n++] = square[p * plane + y * FACE_SIDE + x];
    values.sort();
    return (values[(n >> 1) - 1] + values[n >> 1]) / 2;
  });
  const most = Math.max(r, g, b), range = most - Math.min(r, g, b);
  if (!most || range / most < COLOURFUL) return NO_HUE;
  const sixth = most === r ? (g - b) / range : most === g ? 2 + (b - r) / range : 4 + (r - g) / range;
  return ((sixth * 60 + 540) % 360) - 180;
}

/** The logs of the shares of e^value (log-softmax). */
export function logLikelihoods(values: ArrayLike<number>): number[] {
  const list = Array.from(values);
  const top = Math.max(...list);
  const total = top + Math.log(list.reduce((sum, v) => sum + Math.exp(v - top), 0));
  return list.map((v) => v - total);
}

/** The likelihoods as the search adds them up: softened, so no one cell decides. */
export const soften = (logs: Float32Array): Float32Array => logs.map((v) => TRUST * Math.log((1 - DOUBT) * Math.exp(v) + DOUBT / COLOURS));
