// The share image's cube, put together on the server from pieces of the
// app's own 3D cube (the look of lib/cube-look.ts, seen as the app's icon
// is), so it looks as the page's cube does with no WebGL here. The
// camera and the light never change, so a sticker of one colour in one
// place always looks the same: scripts/make-share-cube.mts draws the cube
// once with real WebGL for each theme (src/images/share-cube), and here
// each of the 27 stickers in view is copied from the cube drawn all in its
// colour. Run that script again when the look, the colours or the angle
// change; scripts/verify-share-cube.mts compares the two.
//
// A solve's cube has its top layer turned a little, as the icon's is; an
// F2L case's has its layers in line, as its pair is read by the slot below
// it. So each has its own sheet in each theme, and an image reads one.
//
// A sheet is nine tiles of one size, three to a row: the body with
// no stickers, the cube in each colour (only the pixels a sticker touches),
// and which sticker each pixel is of (CELL_STEP a sticker, from 1).

import type { SharePayload } from './payload';
import type { Pixels } from './png';

/** Whose cube a sheet draws. */
export type CubeKind = 'solve' | 'f2l';
/** How far each one's top layer is turned, in degrees, the way the icon's is (the start of a U'). */
export const TOP_TURN: Record<CubeKind, number> = { solve: 15, f2l: 0 };
/** The folder of the sheets, from the repository's root. */
export const SHEET_FOLDER = 'src/images/share-cube';
export const sheetName = (kind: CubeKind, theme: SharePayload['theme']) => `${kind}-${theme}.png`;

/** The tiles after the body, by the payload's letters (x: the grey an ignored sticker has). */
export const PIECE_COLOURS = ['w', 'y', 'g', 'b', 'r', 'o', 'x'] as const;
export const SHEET_COLUMNS = 3;
export const CELL_STEP = 9;
export const CELLS_TILE = 1 + PIECE_COLOURS.length;

/** Where a tile starts in the sheet, in bytes, and the bytes of a row. */
function tileAt(sheet: Pixels, tile: number): number {
  const w = sheet.width / SHEET_COLUMNS;
  const h = sheet.height / SHEET_COLUMNS;
  return (Math.floor(tile / SHEET_COLUMNS) * h * sheet.width + (tile % SHEET_COLUMNS) * w) * 4;
}

/** The cube of `stickers` (U, F and R, each row by row as seen, a letter each) at the sheet's own size. */
export function composeCube(sheet: Pixels, stickers: string): Pixels {
  const width = sheet.width / SHEET_COLUMNS;
  const height = sheet.height / SHEET_COLUMNS;
  const stride = sheet.width * 4;
  const data = new Uint8Array(width * height * 4);
  const source = new Uint32Array(sheet.data.buffer, sheet.data.byteOffset, sheet.data.length / 4);
  const out = new Uint32Array(data.buffer);
  const cells = tileAt(sheet, CELLS_TILE);
  // Each sticker's tile; the first is the body, where no sticker is.
  const from = [0, ...[...stickers].map((letter) => tileAt(sheet, 1 + PIECE_COLOURS.indexOf(letter as (typeof PIECE_COLOURS)[number])))];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * stride + x * 4;
      out[y * width + x] = source[(from[sheet.data[cells + at] / CELL_STEP] + at) / 4];
    }
  }
  return { width, height, data };
}

/** Each pixel of `to` along one side as the pixels of `from` under it and how much of each. */
function spans(from: number, to: number): { first: number; weights: number[] }[] {
  const step = from / to;
  return Array.from({ length: to }, (_, i) => {
    const start = i * step;
    const end = Math.min(from, start + step);
    const first = Math.floor(start);
    const weights: number[] = [];
    for (let p = first; p < end - 1e-9; p++) weights.push((Math.min(end, p + 1) - Math.max(start, p)) / step);
    return { first, weights };
  });
}

/** `image` made smaller, each pixel the average of what it covers (the renderer's own scaling is for near sizes). */
export function shrink(image: Pixels, width: number, height: number): Pixels {
  if (width === image.width && height === image.height) return image;
  const across = spans(image.width, width);
  const down = spans(image.height, height);
  // Premultiplied, so an edge does not take the colour of what is clear.
  const rows = new Float32Array(width * image.height * 4);
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < width; x++) {
      const { first, weights } = across[x];
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = 0; k < weights.length; k++) {
        const i = (y * image.width + first + k) * 4;
        const alpha = image.data[i + 3] * weights[k];
        r += image.data[i] * alpha; g += image.data[i + 1] * alpha; b += image.data[i + 2] * alpha; a += alpha;
      }
      rows.set([r, g, b, a], (y * width + x) * 4);
    }
  }
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const { first, weights } = down[y];
    for (let x = 0; x < width; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = 0; k < weights.length; k++) {
        const i = ((first + k) * width + x) * 4;
        r += rows[i] * weights[k]; g += rows[i + 1] * weights[k]; b += rows[i + 2] * weights[k]; a += rows[i + 3] * weights[k];
      }
      if (a > 0) data.set([Math.round(r / a), Math.round(g / a), Math.round(b / a), Math.round(a)], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

/** The cube of `stickers`, `height` pixels high. */
export function cubePicture(sheet: Pixels, stickers: string, height: number): Pixels {
  const cube = composeCube(sheet, stickers);
  return shrink(cube, Math.round((height * cube.width) / cube.height), height);
}
