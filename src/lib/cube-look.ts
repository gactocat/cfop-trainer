// The 3D cubes' look (developer note 7aad804a, the look called A2): stickers
// with rounded corners and thin gaps on pieces a little rounded, the body a
// zinc grey for the theme instead of cubing.js's 30% black, the stickers an
// ignored case leaves out lighter than the body. The lists draw their
// cases flat in the same look (components/FlatCase.tsx).
//
// Like cube-colors.ts, this reaches into cubing.js's three.js objects, which
// it does not export: the pieces' bodies (a box each, sharing one material),
// the stickers (a square each), and the ignored stickers' shared material.
// The sticker size is the player's own `experimental-facelet-scale` (set by
// drawOnPage before the player draws). A body or a sticker is rounded by
// giving its mesh a geometry built here, with three.js's classes taken from
// a sticker's. Recheck all of it after upgrading cubing.js.
//
// Materials are shared by every player, so a theme change repaints them all,
// each player asked to draw again where it is (no jump to its start).

import { watchDarkTheme } from './theme-scheme';
import { boxMesh, shadeMaterial, stickerMesh, studyLook } from './cube-look-study';

const LOOK = studyLook();

/** A sticker's size in its piece, as `experimental-facelet-scale`. */
export const FACELET_SCALE = 0.9;
/** A sticker's corners and a piece's edges, as shares of a piece. */
const STICKER_RADIUS = 0.14;
const PIECE_RADIUS = 0.06;
// In the light theme the body is zinc-500, so a white sticker on the cube's
// outline, where only a thin rim of body shows, still stands off a light
// card; the ignored stickers are lighter than it (between zinc-300 and 400).
const BODY = { dark: '#3f3f46', light: '#71717b' } as const;
const IGNORED = { dark: '#71717a', light: '#babac1' } as const;

/* eslint-disable @typescript-eslint/no-explicit-any -- three.js objects reached through cubing.js, untyped here */
type Obj = any;

// cubing.js's ignored grey (0x666666, as cube-colors.ts leaves it), and its
// ignored hint's light grey before cube-colors.ts makes that the same.
const IGNORED_HEX = 0x666666;
const IGNORED_HINT_HEX = 0xcccccc;

interface Player extends HTMLElement {
  experimentalCurrentThreeJSPuzzleObject(callback?: () => void): Promise<Obj>;
  experimentalCurrentVantages(): Promise<{ scheduleRender(): void }[]>;
}

const players = new Set<Player>();
const bodies = new Set<Obj>();
const ignoreds = new Set<Obj>();
const stickerMaterials = new Set<Obj>();
// Meshes given their rounded geometry, and materials sorted already (most
// are a sticker's colour, left as they are).
const shaped = new WeakSet<Obj>();
const checked = new WeakSet<Obj>();
let dark = false;
let unwatchTheme: (() => void) | null = null;

const isHex = (color: Obj, hex: number) => color.equals(color.clone().setHex(hex).convertLinearToSRGB());

let classes: { geometry: Obj; attribute: Obj } | null = null;
const geometryCache = new Map<string, Obj>();

function geometryFrom(key: string, positions: number[], normals?: number[]): Obj {
  let geometry = geometryCache.get(key);
  if (!geometry && classes) {
    geometry = new classes.geometry();
    geometry.setAttribute('position', new classes.attribute(new Float32Array(positions), 3));
    if (normals) geometry.setAttribute('normal', new classes.attribute(new Float32Array(normals), 3));
    geometryCache.set(key, geometry);
  }
  return geometry;
}

/** A unit square sticker with corners of radius r, as a fan of triangles (counter-clockwise, as cubing.js's). */
function flatSticker(r: number): Obj {
  const { positions, normals } = stickerMesh(r, 0, 0);
  return geometryFrom(`study-flat:${r}`, positions, normals);
}

function roundedSticker(r: number): Obj {
  if (LOOK.id !== 'today') {
    const { positions, normals } = stickerMesh(r, LOOK.stickerHeight, LOOK.stickerBevel, LOOK.stickerDome, LOOK.stickerSize, LOOK.detail !== 'full');
    return geometryFrom(`study-sticker:${r}`, positions, normals);
  }
  const h = 0.5;
  const ring: [number, number][] = [];
  for (const [cx, cy, from] of [[h - r, h - r, 0], [r - h, h - r, 90], [r - h, r - h, 180], [h - r, r - h, 270]]) {
    for (let i = 0; i <= 6; i++) {
      const t = ((from + 15 * i) * Math.PI) / 180;
      ring.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
    }
  }
  const positions: number[] = [];
  ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    positions.push(0, 0, 0, ax, ay, 0, bx, by, 0);
  });
  return geometryFrom(`sticker:${r}`, positions);
}

/** A unit box with its edges and corners rounded by r: each face a grid, each point pulled onto the rounded box. */
function roundedBox(r: number): Obj {
  if (LOOK.id !== 'today') {
    const { positions, normals } = boxMesh(LOOK.pieceRadius, LOOK.detail === 'full' ? 8 : 6);
    return geometryFrom(`study-box:${LOOK.pieceRadius}`, positions, normals);
  }
  const h = 0.5;
  const n = 8;
  const inner = h - r;
  const place = (p: number[]) => {
    const c = p.map((v) => Math.max(-inner, Math.min(inner, v)));
    const d = p.map((v, i) => v - c[i]);
    const len = Math.hypot(...d) || 1;
    return c.map((v, i) => v + (d[i] * r) / len);
  };
  // Each face's normal and two axes whose cross product is the normal (so its triangles face out).
  const faces: [number[], number[], number[]][] = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
  ];
  const positions: number[] = [];
  for (const [normal, u, v] of faces) {
    const at = (i: number, j: number) => place([0, 1, 2].map((k) => normal[k] * h + u[k] * (-h + (2 * h * i) / n) + v[k] * (-h + (2 * h * j) / n)));
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      positions.push(...at(i, j), ...at(i + 1, j), ...at(i + 1, j + 1), ...at(i, j), ...at(i + 1, j + 1), ...at(i, j + 1));
    }
  }
  return geometryFrom(`box:${r}`, positions);
}

/**
 * Rounds the meshes not rounded yet and sorts the materials not seen yet;
 * true when a material to paint was new.
 */
function restyle(root: Obj): boolean {
  let found = false;
  root.traverse((node: Obj) => {
    const { geometry, material } = node;
    if (!geometry || !material || Array.isArray(material) || !material.color) return;
    if (!shaped.has(node)) {
      if (geometry.type === 'BufferGeometry' && !classes) {
        classes = { geometry: geometry.constructor, attribute: geometry.getAttribute('position').constructor };
      }
      if (geometry.type === 'BoxGeometry') {
        node.geometry = roundedBox(PIECE_RADIUS) ?? geometry;
        if (!bodies.has(material)) found = true;
        bodies.add(material);
      } else if (geometry.getAttribute('position')?.count === 6) {
        // A floating hint (BackSide) stays a flat sticker: a raised one would be seen from beneath.
        node.geometry = (material.side === 1 ? flatSticker(STICKER_RADIUS) : roundedSticker(STICKER_RADIUS)) ?? geometry;
      }
      if (node.geometry !== geometry) shaped.add(node);
    }
    if (shaped.has(node) && material.side !== 1 && !bodies.has(material) && !stickerMaterials.has(material)) {
      stickerMaterials.add(material);
      found = true;
    }
    if (bodies.has(material) || checked.has(material) || isHex(material.color, IGNORED_HINT_HEX)) return;
    checked.add(material);
    if (isHex(material.color, IGNORED_HEX)) {
      ignoreds.add(material);
      found = true;
    }
  });
  return found;
}

/** The shared materials in the theme's colours. */
function paint() {
  const theme = dark ? 'dark' : 'light';
  for (const material of bodies) {
    material.color.set((LOOK.bodyColour ?? BODY)[theme]).convertLinearToSRGB();
    material.opacity = 1;
  }
  for (const material of ignoreds) material.color.set(IGNORED[theme]).convertLinearToSRGB();
  for (const material of bodies) shadeMaterial(material, 'body', LOOK.body?.[theme] ?? null);
  for (const material of stickerMaterials) shadeMaterial(material, 'sticker', LOOK.sticker?.[theme] ?? null);
}

async function redraw(player: Player) {
  for (const vantage of await player.experimentalCurrentVantages()) vantage.scheduleRender();
}

/**
 * Draws `player`'s cube in the look, and keeps it so: a mesh or material
 * that appears later (a stickering's ignored grey) is restyled before the
 * frame it is drawn in.
 */
export async function styleCube(player: Player): Promise<void> {
  unwatchTheme ??= watchDarkTheme((isDark) => {
    dark = isDark;
    paint();
    for (const each of players) void redraw(each);
  });
  players.add(player);
  let root: Obj = null;
  root = await player.experimentalCurrentThreeJSPuzzleObject(() => {
    if (root && restyle(root)) paint();
  });
  if (!players.has(player)) return;
  restyle(root);
  paint();
  void redraw(player);
}

/** Forgets a player taken off the page. */
export function forgetCube(player: Player) {
  players.delete(player);
}
