// Squares cut out of a frame for the two networks: every output pixel read
// between the four around its place in the frame, with no smoothing, as the
// networks were trained. Pure.

import { solveLinear, type Mat3 } from '@/lib/video-reader/linear';

export interface Picture {
  width: number;
  height: number;
  /** RGBA. */
  data: Uint8ClampedArray | Uint8Array;
  /** The same picture at half its size, for a part that has more pixels than are wanted of it. */
  half?: Picture;
}

/** One copy of a picture, or of a part of it: its own pixels, how many of the picture's each is wide, and where in the picture its corner is. */
export interface Layer {
  x: number;
  y: number;
  scale: number;
  picture: Picture;
}

/**
 * A picture larger than is worth handing over whole (the app's camera): all
 * of it small, and the part round the cube with more of its pixels. Places
 * and sizes are in the picture's own pixels, whichever copy they are read from.
 */
export interface LayeredPicture {
  width: number;
  height: number;
  layers: readonly Layer[];
}
export type AnyPicture = Picture | LayeredPicture;
export const isLayered = (picture: AnyPicture): picture is LayeredPicture => 'layers' in picture;

/** The short side of a picture from which it is given its half too: the networks learned from pictures of 540. */
const LARGE = 810;

/** A large picture with its half, made when it is first asked for; any other as it is. */
export function withHalf({ width, height, data }: Picture): Picture {
  if (Math.min(width, height) < LARGE) return { width, height, data };
  let half: Picture | undefined;
  return { width, height, data, get half() { return half ??= halved({ width, height, data }); } };
}

function halved({ width, height, data }: Picture): Picture {
  const w = width >> 1, h = height >> 1, out = new Uint8Array(w * h * 4);
  for (let y = 0, o = 0; y < h; y++) {
    for (let x = 0, i = y * 2 * width * 4, j = i + width * 4; x < w; x++, i += 8, j += 8, o += 4) {
      out[o] = (data[i] + data[i + 4] + data[j] + data[j + 4] + 2) >> 2;
      out[o + 1] = (data[i + 1] + data[i + 5] + data[j + 1] + data[j + 5] + 2) >> 2;
      out[o + 2] = (data[i + 2] + data[i + 6] + data[j + 2] + data[j + 6] + 2) >> 2;
    }
  }
  return { width: w, height: h, data: out };
}
/** A place in a picture, in its half: pixel centres are whole numbers in both. */
const inHalf = (v: number) => (v - 0.5) / 2;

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

/** The copies in the order they are looked in: the coarsest that has the detail wanted (`step` of the picture's pixels), coarser ones for want of better. */
function byDetail({ layers }: LayeredPicture, step: number): Layer[] {
  const enough = layers.flatMap((layer): Layer[] => {
    // Read further apart than its pixels are, a copy is halved first.
    if (step < layer.scale * 2) return [layer];
    const half = layer.picture.half ??= halved(layer.picture);
    return [{ x: layer.x, y: layer.y, scale: layer.scale * 2, picture: half }];
  });
  const fine = enough.filter(({ scale }) => scale <= step).sort((a, b) => b.scale - a.scale);
  return [...fine, ...enough.filter(({ scale }) => scale > step).sort((a, b) => a.scale - b.scale)];
}

/** The square whose places `place` gives, each pixel from the first copy that has it. */
function cutLayers(picture: LayeredPicture, step: number, place: (x: number, y: number, at: Float64Array) => void, side: number, order: PlaneOrder, out: Float32Array, offset: number): void {
  const layers = byDetail(picture, step), last = layers.length - 1, at = new Float64Array(2);
  if (last < 0) return;
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      place(x, y, at);
      for (let i = 0; ; i++) {
        const { x: left, y: top, scale, picture: { width, height } } = layers[i];
        const u = (at[0] + 0.5 - left) / scale - 0.5, v = (at[1] + 0.5 - top) / scale - 0.5;
        if (i < last && !(u >= 0 && v >= 0 && u <= width - 1 && v <= height - 1)) continue;
        sample(layers[i].picture, u, v, PLANES[order], OUTSIDE[order], out, offset + y * side + x, side * side);
        break;
      }
    }
  }
}

/** A box of the frame as `side` x `side` pixels, into `out` from `offset`. */
export function cutBox(picture: AnyPicture, box: Box, side: number, order: PlaneOrder, out: Float32Array, offset = 0): void {
  if (isLayered(picture)) {
    const step = box.side / side, left = box.x - box.side / 2, top = box.y - box.side / 2;
    cutLayers(picture, step, (x, y, at) => { at[0] = left + x * step; at[1] = top + y * step; }, side, order, out, offset);
    return;
  }
  if (picture.half && box.side >= side * 2) {
    cutBox(picture.half, { x: inHalf(box.x), y: inHalf(box.y), side: box.side / 2 }, side, order, out, offset);
    return;
  }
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
export function cutMapped(picture: AnyPicture, map: Mat3, side: number, order: PlaneOrder, out: Float32Array, offset = 0): void {
  if (isLayered(picture)) {
    cutLayers(picture, mappedSide(map, side) / side, (x, y, at) => {
      const w = map[6] * x + map[7] * y + map[8];
      at[0] = (map[0] * x + map[1] * y + map[2]) / w;
      at[1] = (map[3] * x + map[4] * y + map[5]) / w;
    }, side, order, out, offset);
    return;
  }
  if (picture.half && mappedSide(map, side) >= side * 2) {
    const [a, b, c, d, e, f, g, h, i] = map;
    cutMapped(picture.half, [(a - g / 2) / 2, (b - h / 2) / 2, (c - i / 2) / 2, (d - g / 2) / 2, (e - h / 2) / 2, (f - i / 2) / 2, g, h, i], side, order, out, offset);
    return;
  }
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const w = map[6] * x + map[7] * y + map[8];
      sample(picture, (map[0] * x + map[1] * y + map[2]) / w, (map[3] * x + map[4] * y + map[5]) / w, PLANES[order], OUTSIDE[order], out, offset + y * side + x, side * side);
    }
  }
}

/** How large the square is in the frame: the side of a square of the same area. */
function mappedSide(map: Mat3, side: number): number {
  let twice = 0;
  const at = [[0, 0], [side, 0], [side, side], [0, side]].map(([x, y]) => {
    const w = map[6] * x + map[7] * y + map[8];
    return [(map[0] * x + map[1] * y + map[2]) / w, (map[3] * x + map[4] * y + map[5]) / w];
  });
  at.forEach(([x, y], i) => { const [u, v] = at[(i + 1) % 4]; twice += x * v - u * y; });
  return Math.sqrt(Math.abs(twice) / 2);
}
