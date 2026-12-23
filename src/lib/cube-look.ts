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
import { boxMesh, crispBoxMesh, saveStudyLook, shadeMaterial, STUDY_LOOKS, stickerMesh, studyLook, type StudyLookId } from './cube-look-study';
import { noteCubeFrame } from './cube-frame-meter';

// Study only: the look is chosen on the page (StudyLookPicker) and changes
// every cube in place.
let LOOK = studyLook();
/** The look cubes are drawn in: the one chosen, or today's on a software renderer (noteRenderer). */
const drawnLook = () => (softwareGL ? STUDY_LOOKS.today : LOOK);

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

/** The geometry kept for `key`, built (`build`) the first time it is asked for. */
function geometryFrom(key: string, build: () => { positions: number[]; normals?: number[] }): Obj {
  let geometry = geometryCache.get(key);
  if (!geometry && classes) {
    const { positions, normals } = build();
    geometry = new classes.geometry();
    geometry.setAttribute('position', new classes.attribute(new Float32Array(positions), 3));
    if (normals) geometry.setAttribute('normal', new classes.attribute(new Float32Array(normals), 3));
    geometryCache.set(key, geometry);
  }
  return geometry;
}

/** A unit square sticker with corners of radius r, as a fan of triangles (counter-clockwise, as cubing.js's). */
function flatSticker(r: number): Obj {
  return geometryFrom(`study-flat:${r}`, () => stickerMesh(r, 0, 0));
}

function roundedSticker(r: number): Obj {
  const look = drawnLook();
  if (look.id !== 'today') {
    const { stickerHeight, stickerBevel, stickerDome, stickerSize, detail } = look;
    return geometryFrom(`study-sticker:${r}:${stickerHeight}:${stickerBevel}:${stickerDome}:${stickerSize}:${detail}`,
      () => forStickerScale(stickerMesh(r, stickerHeight, stickerBevel, stickerDome, stickerSize, detail !== 'full')));
  }
  return geometryFrom(`sticker:${r}`, () => todaySticker(r));
}

/**
 * cubing.js scales a sticker's mesh by FACELET_SCALE across it but not
 * through it, and the shading turns normals by the model-view matrix (not the
 * normal matrix, see shadeMaterial). A normal's x and y divided by the scale
 * squared come out of that turn pointing as the normal matrix would turn them.
 */
function forStickerScale(mesh: { positions: number[]; normals: number[] }) {
  const k = 1 / (FACELET_SCALE * FACELET_SCALE);
  return { positions: mesh.positions, normals: mesh.normals.map((v, i) => (i % 3 === 2 ? v : v * k)) };
}

function todaySticker(r: number) {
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
  return { positions };
}

/** A unit box with its edges and corners rounded by r: each face a grid, each point pulled onto the rounded box. */
function roundedBox(r: number): Obj {
  const look = drawnLook();
  if (look.id !== 'today') {
    const { pieceRadius, detail, pieceMesh } = look;
    if (pieceMesh === 'crisp') return geometryFrom(`study-crisp-box:${pieceRadius}`, () => crispBoxMesh(pieceRadius));
    return geometryFrom(`study-box:${pieceRadius}:${detail}`, () => boxMesh(pieceRadius, detail === 'full' ? 8 : 6));
  }
  return geometryFrom(`box:${r}`, () => todayBox(r));
}

function todayBox(r: number) {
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
  return { positions };
}

type Shape = 'box' | 'sticker' | 'hint';
const shapes = new WeakMap<Obj, Shape>();

/** A shaped mesh's geometry in the current look. */
function geometryOf(shape: Shape): Obj {
  if (shape === 'box') return roundedBox(PIECE_RADIUS);
  // A floating hint (BackSide) stays a flat sticker: a raised one would be seen from beneath.
  return shape === 'hint' ? flatSticker(STICKER_RADIUS) : roundedSticker(STICKER_RADIUS);
}

/**
 * Rounds the meshes not rounded yet and sorts the materials not seen yet:
 * `found` when a material to paint was new, `pieces` when there were meshes
 * of a cube at all.
 */
function restyle(root: Obj): { found: boolean; pieces: boolean } {
  let found = false;
  let pieces = false;
  // three.js's classes, from a sticker's geometry, before a body is rounded.
  if (!classes) {
    root.traverse((node: Obj) => {
      if (!classes && node.geometry?.type === 'BufferGeometry' && node.geometry.getAttribute('position')) {
        classes = { geometry: node.geometry.constructor, attribute: node.geometry.getAttribute('position').constructor };
      }
    });
  }
  root.traverse((node: Obj) => {
    const { geometry, material } = node;
    if (!geometry || !material || Array.isArray(material) || !material.color) return;
    if (!shaped.has(node)) {
      let shape: Shape | null = null;
      if (geometry.type === 'BoxGeometry') {
        shape = 'box';
        if (!bodies.has(material)) found = true;
        bodies.add(material);
      } else if (geometry.getAttribute('position')?.count === 6) {
        shape = material.side === 1 ? 'hint' : 'sticker';
      }
      if (shape) node.geometry = geometryOf(shape) ?? geometry;
      if (shape && node.geometry !== geometry) {
        shaped.add(node);
        shapes.set(node, shape);
      }
    }
    if (shaped.has(node)) pieces = true;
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
  return { found, pieces };
}

/** The shared materials in the theme's colours. */
function paint() {
  const theme = dark ? 'dark' : 'light';
  const look = drawnLook();
  for (const material of bodies) {
    material.color.set((look.bodyColour ?? BODY)[theme]).convertLinearToSRGB();
    material.opacity = 1;
  }
  for (const material of ignoreds) material.color.set(IGNORED[theme]).convertLinearToSRGB();
  for (const material of bodies) shadeMaterial(material, 'body', look.body?.[theme] ?? null);
  for (const material of stickerMaterials) shadeMaterial(material, 'sticker', look.sticker?.[theme] ?? null);
}

// A renderer that draws on the CPU (SwiftShader or llvmpipe: Chrome without
// GPU acceleration, some VMs and remote desktops) pays for the lighting on
// every pixel and for every small triangle of a raised sticker's rim: a live
// cube drew about 30 % fewer frames in e than in today's look, and still
// dropped a quarter more frames with e's shape drawn unlit. There cubes are
// drawn in today's look, so they cost what they do today. Every iPhone and
// iPad draws on its GPU.
let softwareGL: boolean | null = null;
function noteRenderer(renderer: Obj) {
  if (softwareGL !== null) return;
  try {
    const gl = renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    softwareGL = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
  } catch {
    softwareGL = false;
  }
  // A cube styled as it was made, before its first render, is in the chosen
  // look: put it in today's now, still before that render compiles anything.
  if (softwareGL) {
    reshape();
    paint();
  }
}

async function redraw(player: Player) {
  for (const vantage of await player.experimentalCurrentVantages()) vantage.scheduleRender();
}

function watchTheme() {
  unwatchTheme ??= watchDarkTheme((isDark) => {
    dark = isDark;
    paint();
    for (const each of players) void redraw(each);
  });
}

// Each cube's scene is styled as three.js starts to draw it, before any of
// its shaders is compiled: cubing.js may draw a new cube before
// experimentalCurrentThreeJSPuzzleObject resolves, and the session's first
// cube then compiled cubing.js's own shaders and then the shaded ones. Once
// its cube is styled, a scene's draw only counts the frame (the look
// picker's readout). Reached by wrapping the vantage's render (cubing.js
// binds it as each vantage is made, so before any is), which waits for
// the scene it renders anyway.
const styledScenes = new WeakSet<Obj>();

function beforeSceneRender(renderer: Obj, scene: Obj) {
  noteCubeFrame();
  noteRenderer(renderer);
  if (styledScenes.has(scene)) return;
  watchTheme();
  const { found, pieces } = restyle(scene);
  if (found) paint();
  if (pieces) styledScenes.add(scene);
}

/** Hooks every vantage made from now on (cube-colors.ts calls it as cubing/twisty loads). */
export function hookCubeScenes() {
  const proto: Obj = customElements.get('twisty-3d-vantage')?.prototype;
  if (!proto || typeof proto.render !== 'function' || proto.studyHooked) return;
  const render = proto.render;
  const hooked = new WeakSet<Obj>();
  proto.studyHooked = true;
  proto.render = async function (this: Obj, ...args: unknown[]) {
    if (!hooked.has(this)) {
      hooked.add(this);
      const scene = await this.scene?.scene?.();
      if (scene) scene.onBeforeRender = beforeSceneRender;
    }
    return render.apply(this, args);
  };
}

const roots = new Map<Player, Obj>();
const cubeListeners = new Set<() => void>();
const tellCubes = () => { for (const listener of cubeListeners) listener(); };

/** How many 3D cubes are on the page, and the look they are in (the look picker's). */
export const getCubeCount = () => roots.size;
export const getCubeLook = (): StudyLookId => LOOK.id;
export function subscribeCubes(listener: () => void) {
  cubeListeners.add(listener);
  return () => { cubeListeners.delete(listener); };
}

/** Gives every shaped mesh on the page its geometry in the look drawn. */
function reshape() {
  for (const root of roots.values()) {
    root.traverse((node: Obj) => {
      const shape = shapes.get(node);
      if (shape) node.geometry = geometryOf(shape) ?? node.geometry;
    });
  }
}

/** Sets every cube on the page, and the ones to come, in another look. */
export function setCubeLook(id: StudyLookId) {
  saveStudyLook(id);
  LOOK = studyLook();
  reshape();
  paint();
  for (const player of players) void redraw(player);
  tellCubes();
}

/**
 * Draws `player`'s cube in the look, and keeps it so: a mesh or material
 * that appears later (a stickering's ignored grey) is restyled before the
 * frame it is drawn in.
 */
export async function styleCube(player: Player): Promise<void> {
  watchTheme();
  players.add(player);
  let root: Obj = null;
  root = await player.experimentalCurrentThreeJSPuzzleObject(() => {
    if (root && restyle(root).found) paint();
  });
  if (!players.has(player)) return;
  // Before any cube is drawn, the renderer (noteRenderer) and so the look to
  // draw are not known: the first render styles the cube, before it compiles
  // anything, and nothing is built twice.
  if (softwareGL !== null) {
    restyle(root);
    paint();
  }
  void redraw(player);
  roots.set(player, root);
  tellCubes();
}

/** Forgets a player taken off the page. */
export function forgetCube(player: Player) {
  players.delete(player);
  if (roots.delete(player)) tellCubes();
}
