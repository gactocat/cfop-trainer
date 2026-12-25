// An F2L case's flat drawing in the 3D cubes' light (cube-look.ts, the look
// e), as SVG paths: what a case's page shows until its 3D cube is drawn
// (F2L3DPlayer's flatUntilDrawn). A card of the list, flat, takes the light
// as it grows into the page, and the 3D cube then comes in over the same
// picture. No WebGL, no image: what the shader does to a flat face is one
// factor and one addition for the whole face (it varies by a few levels at
// most), so each colour is worked out once per face and any top and slot
// colours work. The raised rims and the seams between the pieces are the
// same for every case: a handful of paths, projected once.
//
// The numbers are cube-look.ts's STICKER_SHADE and BODY_SHADE at a face's
// centre: work them out again when those change (scripts/verify-cube-look.mts
// compares them with the 3D cube as drawn).

import { faceAxes, FLAT_HALF, FLAT_STICKER, playerProjector, roundedHull, roundedSquare, toPath, type Vec } from '@/lib/flat-cube';

type FaceName = 'U' | 'F' | 'R';
export const LIT_FACES: [FaceName, Vec][] = [['U', [0, 1, 0]], ['F', [0, 0, 1]], ['R', [1, 0, 0]]];

/** A sticker's colour on each face: `base * k + add`. */
const LIGHT: Record<FaceName, { k: number; add: number }> = {
  U: { k: 1.045, add: 0.029 },
  F: { k: 0.974, add: 0.002 },
  R: { k: 0.839, add: 0.001 },
};
/** The body and the ignored stickers on each face, light theme and dark. */
export const LIT_BODY: Record<FaceName, string> = {
  U: 'fill-[#80808a] dark:fill-[#4b4b53]',
  F: 'fill-[#6c6c75] dark:fill-[#3c3c43]',
  R: 'fill-[#595961] dark:fill-[#323237]',
};
export const LIT_IGNORED: Record<FaceName, string> = {
  U: 'fill-[#cacad1] dark:fill-[#7d7d87]',
  F: 'fill-[#b6b6bd] dark:fill-[#6f6f77]',
  R: 'fill-[#9c9ca2] dark:fill-[#5f5f66]',
};
/** Between the pieces, in the shade; and the pieces' edges that catch the light. */
export const LIT_SEAM = 'fill-[#5f5f68] dark:fill-[#34343a]';
export const LIT_EDGE = 'stroke-[#9b9ba6] dark:stroke-[#62626a]';

const shades = new Map<string, string>();
/** `colour` (#rrggbb) in `face`'s light. */
export function litColour(face: FaceName, colour: string): string {
  const key = face + colour;
  let lit = shades.get(key);
  if (!lit) {
    const { k, add } = LIGHT[face];
    lit = `#${[1, 3, 5].map((i) => Math.round(255 * Math.min(1, (parseInt(colour.slice(i, i + 2), 16) / 255) * k + add)).toString(16).padStart(2, '0')).join('')}`;
    shades.set(key, lit);
  }
  return lit;
}

/** cube-look.ts's sticker: its size across, its height off the body as seen, its rim; the pieces' rounded edges. */
const SIZE = FLAT_STICKER.size * 0.98;
const RAISED = 1.5 + 0.007;
const RIM = 0.018;
const PIECE_RADIUS = 0.06;
/** A piece's outline, its rounded edges seen from the corner. */
const EDGE = 0.5 - PIECE_RADIUS * 0.25;

export interface LitGeometry {
  /** The pieces' outlines as one, notched where they meet. */
  outline: string;
  /** Each face of the body, its nine flat parts. */
  body: Record<FaceName, string>;
  /** The pieces' edges in the light (stroked). */
  edges: string;
  /** Each face's stickers, in the order of `at`. */
  stickers: { face: FaceName; pos: Vec; normal: Vec; d: string }[];
  /** The rims that catch the light and those in the shade, by strength (stroked). */
  rims: { d: string; stroke: string; opacity: number }[];
}

let geometry: LitGeometry | null = null;

export function litGeometry(): LitGeometry {
  if (geometry) return geometry;
  const project = playerProjector(FLAT_HALF);
  const line = (...points: Vec[]) => `M${points.map((p) => project(p).map((v) => v.toFixed(3)).join(' ')).join('L')}`;
  const add = (...vs: [Vec, number][]): Vec => [0, 1, 2].map((i) => vs.reduce((sum, [v, k]) => sum + v[i] * k, 0)) as Vec;
  const body = { U: '', F: '', R: '' };
  const stickers: LitGeometry['stickers'] = [];
  let edges = '';
  const bright = { U: '', F: '', R: '' };
  let shade = '';
  for (const [face, n] of LIT_FACES) {
    const [a, b] = faceAxes(n);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const at = add([n, 1], [a, i], [b, j]);
      const flat = add([n, 1.5], [a, i], [b, j]);
      body[face] += toPath(roundedSquare(flat, a, b, 0.5 - PIECE_RADIUS * 0.3, PIECE_RADIUS).map(project));
      const centre = add([n, RAISED], [a, i], [b, j]);
      const h = SIZE / 2;
      stickers.push({ face, pos: at, normal: n, d: toPath(roundedSquare(centre, a, b, h, FLAT_STICKER.radius * 0.88).map(project)) });
      // A sticker's rim along one side (`out`, a unit vector on the face), short of its corners.
      const e = h - RIM / 2;
      const c = h - FLAT_STICKER.radius * 0.6;
      const side = (out: Vec, along: Vec) => line(add([centre, 1], [out, e], [along, -c]), add([centre, 1], [out, e], [along, c]));
      const x: Vec = [1, 0, 0], y: Vec = [0, 1, 0], z: Vec = [0, 0, 1], down: Vec = [0, -1, 0], away: Vec = [0, 0, -1];
      if (face === 'U') { bright.U += side(z, x); shade += side(away, x); }
      if (face === 'F') { bright.F += side(y, x); shade += side(down, x); }
      if (face === 'R') { bright.R += side(y, z) + side(z, y); shade += side(down, z) + side(away, y); }
      // The body's edges toward the light: the top's and the front's, along x.
      const g = 0.5 - PIECE_RADIUS * 0.2;
      if (face === 'U') edges += line(add([flat, 1], [z, g], [x, -0.44]), add([flat, 1], [z, g], [x, 0.44]));
      if (face === 'F' && j < 1) edges += line(add([flat, 1], [y, g], [x, -0.44]), add([flat, 1], [y, g], [x, 0.44]));
    }
  }
  // The pieces in view, each its own rounded outline, filled as one shape.
  let outline = '';
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
    if (x < 1 && y < 1 && z < 1) continue;
    const corners = [-EDGE, EDGE].flatMap((i) => [-EDGE, EDGE].flatMap((j) => [-EDGE, EDGE].map((k): Vec => [x + i, y + j, z + k])));
    outline += roundedHull(corners.map(project), PIECE_RADIUS);
  }
  geometry = {
    outline, body, edges, stickers,
    rims: [
      { d: bright.U, stroke: '#fff', opacity: 0.42 },
      { d: bright.F, stroke: '#fff', opacity: 0.24 },
      { d: bright.R, stroke: '#fff', opacity: 0.12 },
      { d: shade, stroke: '#000', opacity: 0.08 },
    ],
  };
  return geometry;
}

/**
 * Works the paths out while the page is idle, so the press on a card does
 * not wait for them (a few ms on a slow phone).
 */
export function warmLitCube() {
  if (geometry) return;
  const work = () => { litGeometry(); };
  // Safari and the iOS app have no requestIdleCallback.
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(work, { timeout: 5000 });
  else setTimeout(work, 1000);
}
