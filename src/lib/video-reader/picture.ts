// Squares cut out of a frame for the two networks: every output pixel read
// between the four around its place in the frame, with no smoothing, as the
// networks were trained. Pure.

import { solveLinear, type Mat3 } from '@/lib/video-reader/linear';

export interface Picture {
  width: number;
  height: number;
  /** RGBA. */
  data: Uint8ClampedArray | Uint8Array;
}

/** A square of a frame: its centre and side, in the frame's pixels. */
export interface Box {
  x: number;
  y: number;
  side: number;
}

/** The colour planes' order in a network's input. The two networks differ. */
export type PlaneOrder = 'rgb' | 'bgr';
const PLANES: Record<PlaneOrder, readonly number[]> = { rgb: [0, 1, 2], bgr: [2, 1, 0] };

/** The value every colour has outside the frame, for each network. */
const OUTSIDE: Record<PlaneOrder, number> = { rgb: 110, bgr: 0 };

/**
 * Reads the frame at (x, y) into three planes of `out`, 0 to 1. Pixel
 * centres are whole numbers. Written flat: it runs 60 million times a video.
 */
function sample({ width, height, data }: Picture, x: number, y: number, planes: readonly number[], outside: number, out: Float32Array, at: number, size: number) {
  const x0 = Math.floor(x), y0 = Math.floor(y), a = x - x0, b = y - y0;
  const wTL = (1 - a) * (1 - b), wTR = a * (1 - b), wBL = (1 - a) * b, wBR = a * b;
  const i = (y0 * width + x0) * 4;
  if (x0 >= 0 && y0 >= 0 && x0 + 1 < width && y0 + 1 < height) {
    const below = i + width * 4;
    for (let p = 0; p < 3; p++) {
      const c = planes[p];
      out[at + p * size] = (data[i + c] * wTL + data[i + 4 + c] * wTR + data[below + c] * wBL + data[below + 4 + c] * wBR) / 255;
    }
    return;
  }
  const value = (px: number, py: number, c: number) => (px >= 0 && py >= 0 && px < width && py < height ? data[(py * width + px) * 4 + c] : outside);
  for (let p = 0; p < 3; p++) {
    const c = planes[p];
    out[at + p * size] = (value(x0, y0, c) * wTL + value(x0 + 1, y0, c) * wTR + value(x0, y0 + 1, c) * wBL + value(x0 + 1, y0 + 1, c) * wBR) / 255;
  }
}

/** A box of the frame as `side` x `side` pixels, into `out` from `offset`. */
export function cutBox(picture: Picture, box: Box, side: number, order: PlaneOrder, out: Float32Array, offset = 0): void {
  const step = box.side / side, left = box.x - box.side / 2, top = box.y - box.side / 2;
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) sample(picture, left + x * step, top + y * step, PLANES[order], OUTSIDE[order], out, offset + y * side + x, side * side);
  }
}

/** The projective map that takes each of four points to its partner; null when they do not make one. */
export function fourPointMap(from: ArrayLike<number>, to: ArrayLike<number>): Mat3 | null {
  const rows: number[][] = [], values: number[] = [];
  for (let i = 0; i < 4; i++) {
    const x = from[i * 2], y = from[i * 2 + 1], u = to[i * 2], v = to[i * 2 + 1];
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]);
    values.push(u, v);
  }
  const m = solveLinear(rows, values);
  return m && [...m, 1];
}

/** The part of the frame `map` leads to from a `side` x `side` square, as that square. */
export function cutMapped(picture: Picture, map: Mat3, side: number, order: PlaneOrder, out: Float32Array, offset = 0): void {
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const w = map[6] * x + map[7] * y + map[8];
      sample(picture, (map[0] * x + map[1] * y + map[2]) / w, (map[3] * x + map[4] * y + map[5]) / w, PLANES[order], OUTSIDE[order], out, offset + y * side + x, side * side);
    }
  }
}
