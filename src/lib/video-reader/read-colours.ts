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

/** The natural logs of each colour's likelihood on each cell, the faces in their order; 0 where there is no face. */
export async function readColours(networks: Pick<Networks, 'colours'>, picture: AnyPicture, faces: readonly SeenFace[]): Promise<Float32Array> {
  const out = new Float32Array(FRAME_COLOURS);
  if (!faces.length) return out;
  const size = 3 * FACE_SIDE * FACE_SIDE;
  const squares = new Float32Array(faces.length * size);
  faces.forEach(({ corners }, i) => {
    const map = fourPointMap(SQUARE, corners);
    if (map) cutMapped(picture, map, FACE_SIDE, 'bgr', squares, i * size);
  });
  const values = await networks.colours(squares, faces.length);
  for (let cell = 0; cell < faces.length * CELLS; cell++) out.set(logLikelihoods(values.subarray(cell * COLOURS, (cell + 1) * COLOURS)), cell * COLOURS);
  return out;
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
