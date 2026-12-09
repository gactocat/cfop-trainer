// The 3D cubes in a look developer mode can choose (cube-look.ts), and back
// to cubing.js's own. Loaded only once such a look is chosen.
//
// Like cube-colors.ts, this reaches into cubing.js's three.js objects, which
// it does not export: the pieces' bodies (a box each, sharing one 30% black
// material), the stickers (a square each), and the shared materials of the
// ignored stickers and of white. The sticker size is the player's own
// `experimental-facelet-scale`. A body is rounded by giving its mesh a
// rounded box built here, with three.js's classes taken from a sticker's
// geometry. Recheck all of it after upgrading cubing.js.
//
// Materials are shared by every player, so a look applies to all the players
// on the page at once, each asked to draw again where it is (no jump to its
// start); every player follows the theme for the body's colour.

import type { CubeLook } from './cube-look';
import { watchDarkTheme } from './theme-scheme';

type Look = Exclude<CubeLook, 'now'>;
type Themed = { dark: string; light: string };

interface Look3D {
  scale: number; // a sticker's size in its piece
  radius: number; // a sticker's corners, share of a piece
  pieceRadius: number; // the piece's rounded edges (0: cubing.js's box)
  body: Themed | null; // null: no body
  ignored: Themed;
  /** White in the light theme, where it needs to be seen without a body. */
  lightWhite?: string;
}

const BODY: Themed = { dark: '#3f3f46', light: '#d4d4d8' };
const IGNORED: Themed = { dark: '#71717a', light: '#a1a1aa' };
const LOOKS: Record<Look, Look3D> = {
  A: { scale: 0.86, radius: 0.16, pieceRadius: 0, body: { dark: '#3f3f46', light: '#e4e4e7' }, ignored: IGNORED },
  A1: { scale: 0.84, radius: 0.16, pieceRadius: 0.16, body: BODY, ignored: IGNORED },
  A2: { scale: 0.9, radius: 0.14, pieceRadius: 0.06, body: BODY, ignored: IGNORED },
  A3: { scale: 0.88, radius: 0.18, pieceRadius: 0, body: null, ignored: IGNORED, lightWhite: '#e4e4e7' },
};

/* eslint-disable @typescript-eslint/no-explicit-any -- three.js objects reached through cubing.js, untyped here */
type Obj = any;

// cubing.js's values, to put back for `now`.
const BODY_OPACITY = 0.3;
const IGNORED_HEX = 0x666666;
const WHITE_HEX = 0xffffff;

interface Player extends HTMLElement {
  experimentalCurrentThreeJSPuzzleObject(callback?: () => void): Promise<Obj>;
  experimentalCurrentVantages(): Promise<{ scheduleRender(): void }[]>;
}

const players = new Map<Player, { look: CubeLook; root: Obj | null }>();
const bodies = new Set<Obj>();
const ignoreds = new Set<Obj>();
const whites = new Set<Obj>();
const originalGeometry = new WeakMap<Obj, Obj>();
// Materials sorted already (most are a sticker's colour, left as they are).
const checked = new WeakSet<Obj>();
let dark = false;
let shared: CubeLook = 'now';
let unwatchTheme: (() => void) | null = null;

const isHex = (color: Obj, hex: number) => color.equals(color.clone().setHex(hex).convertLinearToSRGB());

let classes: { geometry: Obj; attribute: Obj } | null = null;
const geometryCache = new Map<string, Obj>();

function geometryFrom(key: string, positions: number[]): Obj {
  let geometry = geometryCache.get(key);
  if (!geometry && classes) {
    geometry = new classes.geometry();
    geometry.setAttribute('position', new classes.attribute(new Float32Array(positions), 3));
    geometryCache.set(key, geometry);
  }
  return geometry;
}

/** A unit square sticker with corners of radius r, as a fan of triangles (counter-clockwise, as cubing.js's). */
function roundedSticker(r: number): Obj {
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

/** Sorts the meshes' materials and keeps each mesh's own geometry, once; true when a material was new. */
function survey(root: Obj): boolean {
  let found = false;
  root.traverse((node: Obj) => {
    const { geometry, material } = node;
    if (!geometry || !material || Array.isArray(material) || !material.color) return;
    if (!originalGeometry.has(node)) originalGeometry.set(node, geometry);
    const original = originalGeometry.get(node);
    if (original.type === 'BoxGeometry') {
      if (!bodies.has(material)) found = true;
      bodies.add(material);
      return;
    }
    if (original.type === 'BufferGeometry' && !classes) {
      classes = { geometry: original.constructor, attribute: original.getAttribute('position').constructor };
    }
    // An ignored hint is light grey until cube-colors.ts makes it the ignored grey.
    if (checked.has(material) || isHex(material.color, 0xcccccc)) return;
    checked.add(material);
    if (isHex(material.color, IGNORED_HEX)) { ignoreds.add(material); found = true; }
    else if (isHex(material.color, WHITE_HEX)) { whites.add(material); found = true; }
  });
  return found;
}

/** The shared materials in the look, for the theme. */
function paint(look: CubeLook) {
  const style = look === 'now' ? null : LOOKS[look];
  const theme = dark ? 'dark' : 'light';
  for (const material of bodies) {
    if (!style) {
      material.color.setHex(0);
      material.opacity = BODY_OPACITY;
      material.visible = true;
    } else if (style.body) {
      material.color.set(style.body[theme]).convertLinearToSRGB();
      material.opacity = 1;
      material.visible = true;
    } else {
      material.visible = false;
    }
  }
  for (const material of ignoreds) {
    if (style) material.color.set(style.ignored[theme]).convertLinearToSRGB();
    else material.color.setHex(IGNORED_HEX).convertLinearToSRGB();
  }
  for (const material of whites) {
    const white = style && !dark ? style.lightWhite : undefined;
    if (white) material.color.set(white).convertLinearToSRGB();
    else material.color.setHex(WHITE_HEX).convertLinearToSRGB();
  }
}

/** Each mesh's geometry in the look: rounded stickers and bodies, or cubing.js's own. */
function shape(root: Obj, look: CubeLook) {
  const style = look === 'now' ? null : LOOKS[look];
  root.traverse((node: Obj) => {
    const original = originalGeometry.get(node);
    if (!original) return;
    let next = original;
    if (style && original.type === 'BoxGeometry' && style.pieceRadius > 0) next = roundedBox(style.pieceRadius) ?? original;
    else if (style && original.type === 'BufferGeometry' && original.getAttribute('position')?.count === 6) next = roundedSticker(style.radius) ?? original;
    if (node.geometry !== next) node.geometry = next;
  });
}

async function redraw(player: Player) {
  for (const vantage of await player.experimentalCurrentVantages()) vantage.scheduleRender();
}

function redrawAll() {
  for (const player of players.keys()) void redraw(player);
}

/**
 * Draws `player` in `look` (and every other player, whose materials it
 * shares). A material that appears later (a stickering's ignored grey) is
 * found before the frame it is drawn in.
 */
export async function styleCube(player: Player, look: CubeLook): Promise<void> {
  unwatchTheme ??= watchDarkTheme((isDark) => {
    dark = isDark;
    paint(shared);
    redrawAll();
  });
  let entry = players.get(player);
  if (!entry) {
    entry = { look, root: null };
    players.set(player, entry);
    const kept = entry;
    // Before each frame, any material not seen before (a stickering's grey).
    kept.root = await player.experimentalCurrentThreeJSPuzzleObject(() => {
      if (!kept.root || kept.look === 'now') return;
      if (survey(kept.root)) paint(shared);
    });
  }
  entry.look = look;
  if (!players.has(player) || !entry.root) return;
  player.setAttribute('experimental-facelet-scale', look === 'now' ? 'auto' : String(LOOKS[look].scale));
  player.toggleAttribute('data-cube-look', look !== 'now');
  survey(entry.root);
  shape(entry.root, look);
  shared = look;
  paint(look);
  redrawAll();
}

/** Forgets a player taken off the page. */
export function forgetCube(player: Player) {
  players.delete(player);
}
