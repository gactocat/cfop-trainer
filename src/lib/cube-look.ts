// The 3D cubes' look (the look called e, chosen over A2 on 2026-12-23):
// stickers with rounded corners and a flat top, raised a little on a thin
// rounded rim, on pieces with flat faces and rounded edges, the body a zinc
// grey for the theme instead of cubing.js's 30% black, the stickers an
// ignored case leaves out lighter than the body; stickers and pieces in a
// soft light from the upper left with a gloss and a faint studio
// reflection, so the faces read as a solid cube and a turning layer's rims
// catch the light. The lists draw their cases flat (components/FlatCase.tsx)
// in A2, the look before: a sticker here is 0.98 of one there, so a case's
// card grows into its 3D cube with no jump in size.
//
// Like cube-colors.ts, this reaches into cubing.js's three.js objects, which
// it does not export: the pieces' bodies (a box each, sharing one material),
// the stickers (a square each, the floating hints of hidden stickers too),
// and the ignored stickers' shared material. The sticker size is the player's
// own `experimental-facelet-scale` (set by drawOnPage before the player
// draws), which cubing.js applies across a sticker but not through it (see
// forStickerScale). A body or a sticker is reshaped by giving its mesh a
// geometry built here, with three.js's classes taken from a sticker's; the
// light is a few lines added to cubing.js's own unlit materials' shaders
// (shade), so no three.js light, texture or environment map is added and
// cubes are still drawn only when they change. Recheck all of it after
// upgrading cubing.js (pinned in package.json; scripts/verify-cube-look.mts).
//
// Materials are shared by every player, so a theme change repaints them all,
// each player asked to draw again where it is (no jump to its start).

import { cubeAsked, cubeRenderEnd, cubeRenderStart, gpuClassOf, setRendererReader, type CubeLook, type CubePerf, type GpuClass } from './cube-perf';
import { patchShader, SHADER_MARKER } from './cube-shader-patch';
import { watchDarkTheme } from './theme-scheme';
import { getTimerFocus } from './timer-focus';
import { isRefusal, noteRefusal, webglGone } from './webgl-fallback';

/** A sticker's size in its piece, as `experimental-facelet-scale`. */
export const FACELET_SCALE = 0.9;
/** A sticker's corners and a piece's edges, as shares of a piece. */
const STICKER_RADIUS = 0.14;
const PIECE_RADIUS = 0.06;
/** A sticker's height off its piece, the width of its rounded rim, and its size in its place, as shares of a piece. */
const STICKER = { height: 0.018, rim: 0.03, size: 0.98 } as const;
// In the light theme the body is zinc-500, so a white sticker on the cube's
// outline, where only a thin rim of body shows, still stands off a light
// card; the ignored stickers are lighter than it (between zinc-300 and 400).
export const BODY = { dark: '#3f3f46', light: '#71717b' } as const;
export const IGNORED = { dark: '#71717a', light: '#babac1' } as const;

/** How a material is lit: see the fragment shader's `cubeShade`. */
interface Shade {
  /** Light that reaches every face, and the key light's share. */
  ambient: number;
  diffuse: number;
  /** Specular strength and sharpness (Blinn-Phong exponent), and a broad second lobe for a soft sheen. */
  spec: number;
  shine: number;
  sheen: number;
  sheenShine: number;
  /** Darkening at grazing angles (a sticker's rim, the body's far edges), 0 to 1. */
  edge: number;
  /** The studio reflection (a soft box above and a floor below) and its Fresnel rise. */
  env: number;
  fresnel: number;
}

// The stickers' highlight is low and broad: a flat top meets the key light's
// mirror angle all at once as its layer turns, and a sharper one washed a
// sticker out (red to pink) for a moment; the rim still glints.
const STICKER_SHADE: Shade = { ambient: 0.76, diffuse: 0.3, spec: 0.3, shine: 64, sheen: 0.07, sheenShine: 16, edge: 0.4, env: 0.18, fresnel: 0.5 };
const BODY_SHADE: Shade = { ambient: 0.62, diffuse: 0.46, spec: 0.3, shine: 30, sheen: 0, sheenShine: 8, edge: 0.3, env: 0.2, fresnel: 0.6 };
// The floating hints of hidden stickers (hidden-top-rows.ts) stay flat,
// translucent and unlit: lit, a last layer case's first cube frame took
// 0.3 to 0.4 ms longer (their own shader variant to compile).

/* eslint-disable @typescript-eslint/no-explicit-any -- three.js objects reached through cubing.js, untyped here */
type Obj = any;

// cubing.js's ignored grey (0x666666, as cube-colors.ts leaves it), and its
// ignored hint's light grey before cube-colors.ts makes that the same.
const IGNORED_HEX = 0x666666;
const IGNORED_HINT_HEX = 0xcccccc;
// three.js's BackSide: a hint's material.
const BACK_SIDE = 1;

interface Player extends HTMLElement {
  experimentalCurrentThreeJSPuzzleObject(callback?: () => void): Promise<Obj>;
  experimentalCurrentVantages(): Promise<{ scheduleRender(): void }[]>;
}

const players = new Set<Player>();
const bodies = new Set<Obj>();
const stickers = new Set<Obj>();
const ignoreds = new Set<Obj>();
// Meshes given their geometry (and which shape it is), and materials sorted
// already (most are a sticker's colour, left as they are).
type Shape = 'box' | 'sticker' | 'hint';
const shapes = new WeakMap<Obj, Shape>();
const checked = new WeakSet<Obj>();
let dark = false;
let unwatchTheme: (() => void) | null = null;

const isHex = (color: Obj, hex: number) => color.equals(color.clone().setHex(hex).convertLinearToSRGB());

// A renderer that draws on the CPU (SwiftShader or llvmpipe: Chrome without
// GPU acceleration, some VMs and remote desktops) pays for the light on
// every pixel and for every small triangle of a raised sticker's rim: a live
// cube drew about 30% fewer frames lit than in A2, and still dropped a
// quarter more frames with the raised stickers unlit. There cubes are drawn
// in A2, flat and unlit, so they cost what they did. Every iPhone and iPad
// draws on its GPU. Read as the first cube starts to draw, before any cube
// is shaped or lit (beforeSceneRender).
let softwareGL: boolean | null = null;
let gpuClass: GpuClass = 'unknown';

/**
 * PowerVR phones, compared in the field from 2026-12-24 (cube_perf's `look`):
 * `split` draws half of the page loads in A2 and half in e, picked once per
 * page load and kept in memory only; `e` or `A2` ends the comparison. Every
 * other GPU draws e, and a software renderer A2, whatever this says.
 */
const POWERVR_LOOK: 'split' | CubeLook = 'split';
/** The look this page's cubes are drawn in, known with the first cube's renderer (null before). */
let look: CubeLook | null = null;
const lit = () => look !== 'A2';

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

/** A shaped mesh's geometry, lit or not. */
function geometryOf(shape: Shape): Obj {
  const r = STICKER_RADIUS;
  if (shape === 'box') {
    return lit()
      ? geometryFrom('box', () => crispBox(PIECE_RADIUS))
      // A2's: a grid of 8 by 8 on each face.
      : geometryFrom('box:flat', () => boxFrom(PIECE_RADIUS, Array.from({ length: 9 }, (_, i) => -0.5 + i / 8), false));
  }
  // A hint stays flat: it is seen from behind, and a raised one would be seen from beneath.
  if (shape === 'hint' || !lit()) return geometryFrom('sticker:flat', () => ({ positions: stickerMesh(r, 0, 0, 1).positions }));
  return geometryFrom('sticker', () => forStickerScale(stickerMesh(r, STICKER.height, STICKER.rim, STICKER.size)));
}

/**
 * cubing.js scales a sticker's mesh by FACELET_SCALE across it but not
 * through it, and the light turns normals by the model-view matrix (not the
 * normal matrix, see shade). A normal's x and y divided by the scale
 * squared come out of that turn pointing as the normal matrix would turn them.
 */
function forStickerScale(mesh: { positions: number[]; normals: number[] }) {
  const k = 1 / (FACELET_SCALE * FACELET_SCALE);
  return { positions: mesh.positions, normals: mesh.normals.map((v, i) => (i % 3 === 2 ? v : v * k)) };
}

type Ring = { points: number[][]; ns: number[][] };

/** Copies points (ring, index pairs) and their normals onto the mesh's arrays. */
function put(positions: number[], normals: number[], ...at: (Ring | number)[]) {
  for (let a = 0; a < at.length; a += 2) {
    const ring = at[a] as Ring;
    const i = at[a + 1] as number;
    const p = ring.points[i];
    const n = ring.ns[i];
    positions.push(p[0], p[1], p[2]);
    normals.push(n[0], n[1], n[2]);
  }
}

const normalize = (v: number[]) => {
  const l = Math.hypot(...v);
  return v.map((x) => x / l);
};

/**
 * A unit sticker with corners of radius r, counter-clockwise as cubing.js's,
 * positions and normals as triangles: its top a fan at z = `height`, and
 * when raised, its edge rounded over `rim` (an elliptic quarter round in
 * three steps, from the body up to the top); `size` scales it across.
 * Built on a page's first cube frame, so each ring is built once and its
 * points copied in, not spread.
 */
function stickerMesh(r: number, height: number, rim: number, size: number): { positions: number[]; normals: number[] } {
  const h = 0.5;
  // The outline's corner centres and directions.
  const outline: { c: [number, number]; d: [number, number] }[] = [];
  for (const [cx, cy, from] of [[h - r, h - r, 0], [r - h, h - r, 90], [r - h, r - h, 180], [h - r, r - h, 270]]) {
    for (let i = 0; i <= 6; i++) {
      const t = ((from + 15 * i) * Math.PI) / 180;
      outline.push({ c: [cx, cy], d: [Math.cos(t), Math.sin(t)] });
    }
  }
  const up = [0, 0, 1];
  const ringAt = (inset: number, z: number) => outline.map(({ c, d }) => [c[0] + d[0] * (r - inset), c[1] + d[1] * (r - inset), z]);
  const top: Ring = { points: ringAt(height > 0 ? rim : 0, height), ns: outline.map(() => up) };
  const positions: number[] = [];
  const normals: number[] = [];
  for (let i = 0; i < outline.length; i++) {
    positions.push(0, 0, height);
    normals.push(0, 0, 1);
    put(positions, normals, top, i, top, (i + 1) % outline.length);
  }
  if (height > 0) {
    const steps = 3;
    // The ellipse's normal, outward by height·cos t and up by rim·sin t.
    const rings = Array.from({ length: steps + 1 }, (_, k): Ring => {
      const t = ((k / steps) * Math.PI) / 2;
      return {
        points: ringAt(rim * (1 - Math.cos(t)), height * Math.sin(t)),
        ns: outline.map(({ d }) => normalize([d[0] * height * Math.cos(t), d[1] * height * Math.cos(t), rim * Math.sin(t)])),
      };
    });
    for (let k = 0; k < steps; k++) {
      const lo = rings[k];
      const hi = rings[k + 1];
      for (let i = 0; i < outline.length; i++) {
        const j = (i + 1) % outline.length;
        put(positions, normals, lo, i, lo, j, hi, j, lo, i, hi, j, hi, i);
      }
    }
  }
  if (size !== 1) for (let i = 0; i < positions.length; i += 3) { positions[i] *= size; positions[i + 1] *= size; }
  return { positions, normals };
}

/**
 * A unit box with flat faces and its edges and corners rounded by r: one
 * cell for a face's flat part and two across each side's rounded band, at
 * even angles (each side of an edge turns 45 degrees), so the radius is the
 * radius and not a wider chamfer.
 */
function crispBox(r: number) {
  const inner = 0.5 - r;
  const band = [0, 1, 2].map((j) => inner + r * Math.tan((Math.PI / 4) * (j / 2)));
  return boxFrom(r, [...band.map((x) => -x).reverse(), ...band], true);
}

/**
 * A unit box's faces as a grid on `coords` (each axis, -0.5 to 0.5), each
 * point pulled onto the box rounded by r, as triangles facing out, with
 * normals when `withNormals` (the unlit body needs none).
 */
function boxFrom(r: number, coords: number[], withNormals: boolean): { positions: number[]; normals?: number[] } {
  const h = 0.5;
  const inner = h - r;
  const place = (p: number[]) => {
    const c = p.map((v) => Math.max(-inner, Math.min(inner, v)));
    const d = p.map((v, i) => v - c[i]);
    const len = Math.hypot(...d) || 1;
    return { p: c.map((v, i) => v + (d[i] * r) / len), n: d.map((v) => v / len) };
  };
  // Each face's normal and two axes whose cross product is the normal (so its triangles face out).
  const faces: [number[], number[], number[]][] = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
  ];
  const positions: number[] = [];
  const normals: number[] = [];
  const n = coords.length - 1;
  const add = (q: { p: number[]; n: number[] }) => {
    positions.push(q.p[0], q.p[1], q.p[2]);
    if (withNormals) normals.push(q.n[0], q.n[1], q.n[2]);
  };
  for (const [normal, u, v] of faces) {
    // Each grid point placed once (a cell's six corners share four).
    const grid = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) =>
      place([0, 1, 2].map((k) => normal[k] * h + u[k] * coords[i] + v[k] * coords[j]))));
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const a = grid[i][j], b = grid[i + 1][j], c = grid[i + 1][j + 1], d = grid[i][j + 1];
      add(a); add(b); add(c); add(a); add(c); add(d);
    }
  }
  return withNormals ? { positions, normals } : { positions };
}

// View space: x right, y up, z toward the viewer. The key light from the
// upper left and in front, so U is the brightest face, F next, R darkest.
const KEY = normalize([-0.3, 0.55, 0.78]);

/**
 * Lights a material with `values`. The uniforms are the material's own, so
 * setting them again only changes their values.
 */
function shade(material: Obj, values: Shade) {
  const uniforms: Obj = material.userData.cubeUniforms;
  const s = values;
  const next: Record<string, unknown> = {
    cubeKey: KEY, cubeAmbient: s.ambient, cubeDiffuse: s.diffuse, cubeSpec: s.spec, cubeShine: s.shine,
    cubeSheen: s.sheen, cubeSheenShine: s.sheenShine, cubeEdge: s.edge, cubeEnv: s.env, cubeFresnel: s.fresnel,
  };
  if (uniforms) {
    for (const [name, value] of Object.entries(next)) uniforms[name].value = value;
    return;
  }
  material.userData.cubeUniforms = Object.fromEntries(Object.entries(next).map(([name, value]) => [name, { value }]));
  material.onBeforeCompile = (shader: Obj) => {
    Object.assign(shader.uniforms, material.userData.cubeUniforms);
    patchShader(shader);
  };
  material.customProgramCacheKey = () => 'cube-look';
  // Lit before it is first drawn (beforeSceneRender), so there is no program
  // to let go of; dispose would release one.
  material.dispose();
  material.needsUpdate = true;
}

/**
 * Shapes the meshes not shaped yet and sorts the materials not seen yet:
 * `found` when a material to paint was new.
 */
function restyle(root: Obj): { found: boolean } {
  let found = false;
  // three.js's classes, from a sticker's geometry, before a body is shaped.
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
    // A hint and a sticker are told apart by their material's side, so a mesh
    // hidden by the stickering (cubing.js's invisible material, as most hints
    // start) is shaped once it has a material it is drawn with.
    if (!shapes.has(node) && material.visible) {
      let shape: Shape | null = null;
      if (geometry.type === 'BoxGeometry') shape = 'box';
      else if (geometry.getAttribute('position')?.count === 6) shape = material.side === BACK_SIDE ? 'hint' : 'sticker';
      if (shape) node.geometry = geometryOf(shape) ?? geometry;
      if (shape && node.geometry !== geometry) shapes.set(node, shape);
    }
    const shape = shapes.get(node);
    if (shape) {
      // A mesh's material changes with the stickering (a sticker dimmed or
      // ignored), so each one is sorted as it is first seen on a shaped mesh.
      const kind = shape === 'box' ? bodies : shape === 'sticker' ? stickers : null;
      if (kind && !kind.has(material)) {
        kind.add(material);
        found = true;
      }
    }
    if (bodies.has(material) || checked.has(material) || isHex(material.color, IGNORED_HINT_HEX)) return;
    checked.add(material);
    if (isHex(material.color, IGNORED_HEX)) {
      ignoreds.add(material);
      found = true;
    }
  });
  return { found };
}

/** The shared materials in the theme's colours, lit unless on a software renderer. */
function paint() {
  const theme = dark ? 'dark' : 'light';
  for (const material of bodies) {
    material.color.set(BODY[theme]).convertLinearToSRGB();
    material.opacity = 1;
  }
  for (const material of ignoreds) material.color.set(IGNORED[theme]).convertLinearToSRGB();
  if (!lit()) return;
  for (const material of bodies) shade(material, BODY_SHADE);
  for (const material of stickers) shade(material, STICKER_SHADE);
}

/** Reads whether the first cube's renderer draws on the CPU (softwareGL), once. */
function noteRenderer(renderer: Obj) {
  if (softwareGL !== null) return;
  try {
    const gl = renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    softwareGL = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
    // Only the maker is kept (cube-perf.ts), never the name.
    gpuClass = softwareGL ? 'other' : gpuClassOf(name);
  } catch {
    softwareGL = false;
  }
  look = softwareGL ? 'A2' : gpuClass === 'powervr' ? powerVrLook() : 'e';
  keepUnlit(softwareGL ? 'flat' : gpuClass === 'powervr' ? 'powervr' : null);
}

/**
 * Device-only (never sent, synced or exported, and not earlier use in
 * visitor-type.ts): `flat` where the last page load's first cube was refused
 * WebGL or drawn on the CPU, `powervr` where the look is picked per page
 * load; no entry anywhere else.
 */
const UNLIT_KEY = 'cfop:cube-unlit:v1';
type Unlit = 'flat' | 'powervr';

function keptUnlit(): string | null {
  try {
    return window.localStorage.getItem(UNLIT_KEY);
  } catch {
    return null;
  }
}

function keepUnlit(unlit: Unlit | null) {
  if (keptUnlit() === unlit) return;
  try {
    if (unlit) window.localStorage.setItem(UNLIT_KEY, unlit);
    else window.localStorage.removeItem(UNLIT_KEY);
  } catch {
    // Storage blocked or full: the next page load's first picture is lit, then fades to its flat cube.
  }
}

/**
 * Whether a 3D cube on this page is drawn in the light, for the picture that
 * stands in for one (F2L3DPlayer's flatUntilDrawn). Before the page's first
 * cube it goes by what the device kept from the last page load: WebGL is
 * never asked for ahead of a cube (webgl-fallback.ts).
 */
export function cubesLit(): boolean {
  if (webglGone()) return false;
  if (look) return lit();
  const kept = keptUnlit();
  return kept === 'powervr' ? powerVrLook() === 'e' : kept !== 'flat';
}

/** WebGL was refused (webgl-fallback.ts); kept for the next page load when no cube had been drawn with it. */
function refuse(error: unknown) {
  if (!look) keepUnlit('flat');
  noteRefusal(error);
}

/** POWERVR_LOOK's look for this page load (`split`: either, at even odds). */
function powerVrLook(): CubeLook {
  if (POWERVR_LOOK !== 'split') return POWERVR_LOOK;
  if (powerVrPick) return powerVrPick;
  try {
    powerVrPick = crypto.getRandomValues(new Uint8Array(1))[0] < 128 ? 'A2' : 'e';
  } catch {
    powerVrPick = Math.random() < 0.5 ? 'A2' : 'e';
  }
  return powerVrPick;
}
let powerVrPick: CubeLook | null = null;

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

// Each cube's scene is styled as three.js starts to draw it, on every
// render, before any of its shaders is compiled: cubing.js may draw a new
// cube before experimentalCurrentThreeJSPuzzleObject resolves (the session's
// first cube then compiled cubing.js's own shaders and then the lit ones),
// and a stickering set on a cube on the page (VirtualCube's guide) puts new
// materials on its stickers, which would be drawn unlit for a frame, their
// program compiled mid-turn, if only the player's own callback (at most one
// a frame, and not always before the frame) restyled them. Reached by wrapping the vantage's render (cubing.js
// binds it as each vantage is made, so before any is), which waits for the
// scene it renders anyway.
function beforeSceneRender(renderer: Obj, scene: Obj) {
  noteRenderer(renderer);
  watchTheme();
  recolourScene(scene);
  if (restyle(scene).found) paint();
}

// The field measurement's record for each player on the page (cube-perf.ts),
// found by a vantage on its first render through its shadow roots' hosts.
const perfs = new WeakMap<Element, CubePerf>();

/** Counts `player`'s renders as `perf` (drawOnPage, before the player is on the page). */
export function measureCube(player: Element, perf: CubePerf | null) {
  if (perf) perfs.set(player, perf);
}

/** The host up `vantage`'s shadow roots that `match` takes, if any. */
function hostOf<T>(vantage: Element, match: (host: Element) => T | null | undefined): T | null {
  let node: Node = vantage;
  for (let i = 0; i < 6; i++) {
    const root = node.getRootNode();
    if (!(root instanceof ShadowRoot)) return null;
    const found = match(root.host);
    if (found) return found;
    node = root.host;
  }
  return null;
}

const perfFor = (vantage: Element) => hostOf(vantage, (host) => perfs.get(host));
const playerFor = (vantage: Element) => hostOf(vantage, (host) => (players.has(host as Player) ? (host as Player) : null));

setRendererReader(() => ({ software: softwareGL, gpuClass, look }));

const noop = () => {};

// A cube's first render compiles its programs, and three.js waits on this
// thread for the link. With the shader cache cold (a first visit, a new
// browser) that wait was most of the first frame: 100 to 650 ms in WebKit
// on a Mac, longer on a phone. Where the browser links in the background
// (KHR_parallel_shader_compile), a cube with its own renderer is styled and
// its programs are compiled as soon as it asks to be drawn, and its first
// render is held until they are linked (holdFirst): the page goes on
// meanwhile, and the cube shows when the wait would have let it. Never
// held: a cube made to play (a case's Play) or playing, a smart cube's live
// cube, any cube while a solve or practice is timed (each drawn at once, as
// before), or a cube on the renderer later cubes share (its programs are
// made by then). Held only on a device that has not yet drawn a cube with
// these shaders (SHADER_KEY): once one has, the browser's shader cache has
// them, and a held render would only land after the page's other work.
// Held at most HOLD_LIMIT_MS, and never while the page is hidden or the
// context lost: then it is drawn the usual way.
type FirstCompile = { renderer: Obj; materials: Set<Obj> };

/**
 * Device-only (never sent, synced or exported, and not earlier use in
 * visitor-type.ts): the shaders this device has drawn a cube with, as
 * cube-shader-patch.ts's SHADER_MARKER.
 */
export const SHADER_KEY = 'cfop:cube-shaders:v1';
export const HOLD_LIMIT_MS = 2000;
let shadersKnown: boolean | null = null;

function shadersCompiledBefore(): boolean {
  if (shadersKnown === null) {
    try {
      shadersKnown = window.localStorage.getItem(SHADER_KEY) === SHADER_MARKER;
    } catch {
      shadersKnown = false;
    }
  }
  return shadersKnown;
}

/** After a cube's first frame drawn lit on a GPU with its programs linked. */
function rememberShaders(renderer: Obj) {
  if (shadersCompiledBefore() || look !== 'e' || gpuClass === 'powervr') return;
  try {
    if (renderer.getContext().isContextLost()) return;
    const programs: Obj[] = renderer.info.programs ?? [];
    if (!programs.some((program) => program.cacheKey.includes('cube-look') && program.diagnostics?.runnable !== false)) return;
    if (programs.some((program) => program.diagnostics?.runnable === false)) return;
  } catch {
    return;
  }
  shadersKnown = true;
  setTimeout(() => {
    try {
      window.localStorage.setItem(SHADER_KEY, SHADER_MARKER);
    } catch {
      // Storage blocked or full: held again on the next visit, nothing else.
    }
  }, 0);
}
const firstCompiles = new WeakMap<Obj, FirstCompile | Promise<FirstCompile | null> | null>();
// False once a renderer is found without background links (SwiftShader):
// nothing is compiled ahead or held on this page from then on.
let parallelLinks: boolean | null = null;
const playing = new WeakSet<Player>();

async function compileFirst(vantage: Obj): Promise<FirstCompile | null> {
  try {
    if (vantage.rendererIsShared) return null;
    const [scene, renderer, camera] = await Promise.all([vantage.scene?.scene?.(), vantage.renderer(), vantage.camera()]);
    if (!scene || typeof renderer?.compile !== 'function') return null;
    // PowerVR is left out of the hold and its marker: its cubes are drawn in
    // either look (POWERVR_LOOK), and both go the same way, the usual one.
    noteRenderer(renderer);
    parallelLinks = gpuClass !== 'powervr' && !!renderer.extensions?.has?.('KHR_parallel_shader_compile');
    if (!parallelLinks) return null;
    beforeSceneRender(renderer, scene);
    // The floating hints (BackSide) are left out: a first render draws none
    // of them on most cubes, and compile takes every mesh, seen or not.
    const hints: [Obj, Obj][] = [];
    let meshes = 0;
    scene.traverse((node: Obj) => {
      if (!node.isMesh) return;
      meshes++;
      if (node.material?.side === BACK_SIDE) hints.push([node, node.material]);
    });
    if (!meshes) return null;
    for (const [node] of hints) node.material = null;
    try {
      return { renderer, materials: renderer.compile(scene, camera) };
    } finally {
      for (const [node, material] of hints) node.material = material;
    }
  } catch {
    return null;
  }
}

/** Starts compiling `vantage`'s programs, once its cube is there to compile. */
function startFirstCompile(vantage: Obj) {
  if (parallelLinks === false || firstCompiles.has(vantage)) return;
  const started = compileFirst(vantage);
  firstCompiles.set(vantage, started);
  void started.then((done) => {
    // No cube yet: tried again on its next ask or render.
    if (firstCompiles.get(vantage) === started) {
      if (done) firstCompiles.set(vantage, done);
      else firstCompiles.delete(vantage);
    }
  });
}

function linked({ renderer, materials }: FirstCompile): boolean {
  for (const material of materials) {
    const program = renderer.properties?.get(material)?.currentProgram;
    if (program && program.isReady?.() === false) return false;
  }
  return true;
}

function mayHold(vantage: Obj, compile: FirstCompile): boolean {
  if (getTimerFocus() || perfFor(vantage)?.live || document.visibilityState === 'hidden') return false;
  try {
    if (compile.renderer.getContext().isContextLost()) return false;
  } catch {
    return false;
  }
  const player = playerFor(vantage);
  return !player || (!playing.has(player) && !drawnAtOnce.has(player));
}

// A link from a warm cache takes a few to 20 ms: checked in each task for
// 40 ms, the cube is drawn as soon as a blocking first render would have
// drawn it; after that, once a frame (or 50 ms) up to HOLD_LIMIT_MS.
const FINE_CHECKS_MS = 40;
let yieldChannel: MessageChannel | null = null;
const yielded: (() => void)[] = [];

/** Resolves in a task of its own, at once (no timer's minimum delay). */
function nextTask(): Promise<void> {
  if (!yieldChannel) {
    yieldChannel = new MessageChannel();
    yieldChannel.port1.onmessage = () => yielded.shift()?.();
  }
  return new Promise((resolve) => {
    yielded.push(resolve);
    yieldChannel!.port2.postMessage(null);
  });
}

/** Holds `vantage`'s first render until its programs are linked (see above). */
async function holdFirst(vantage: Obj): Promise<void> {
  // Asked twice: a compile begun before the cube was in the scene finds nothing to compile, and the
  // cube that came while it was waited for would be drawn, and its programs linked, in this frame.
  let compile: FirstCompile | null = null;
  for (let ask = 0; !compile && ask < 2; ask++) {
    startFirstCompile(vantage);
    compile = await firstCompiles.get(vantage) ?? null;
  }
  if (!compile || linked(compile) || !mayHold(vantage, compile)) return;
  const start = performance.now();
  for (;;) {
    const waited = performance.now() - start;
    if (waited >= HOLD_LIMIT_MS) return;
    if (waited < FINE_CHECKS_MS) await nextTask();
    // A frame, or at most 50 ms (a hidden page has no frames).
    else await new Promise((resolve) => { requestAnimationFrame(resolve); setTimeout(resolve, 50); });
    if (linked(compile) || !mayHold(vantage, compile)) return;
  }
}

// Players drawn at once whatever their cache (a case's Play: drawOnPage's `atOnce`).
const drawnAtOnce = new WeakSet<Player>();

/** Never holds `player`'s first frame for its shaders (a cube made to play at once). */
export function drawAtOnce(player: HTMLElement) {
  drawnAtOnce.add(player as Player);
}

// Each player's first drawn frame (drawOnPage's onDrawn waits for it).
const drawnPlayers = new WeakMap<Player, { promise: Promise<void>; resolve: () => void; done: boolean }>();

function drawnEntry(player: Player) {
  let entry = drawnPlayers.get(player);
  if (!entry) {
    let resolve = noop;
    const promise = new Promise<void>((done) => { resolve = done; });
    const made = { promise, done: false, resolve: () => { made.done = true; resolve(); } };
    entry = made;
    drawnPlayers.set(player, entry);
  }
  return entry;
}

/** Resolves once `player`'s cube has drawn a frame. */
export function whenDrawn(player: HTMLElement): Promise<void> {
  return drawnEntry(player as Player).promise;
}

/** Whether `player`'s cube has drawn a frame. */
export const hasDrawn = (player: HTMLElement) => drawnEntry(player as Player).done;

/**
 * Where WebGL is refused, cubing.js asks for it again for each cube and
 * throws at each frame one asks for. Its renderer's refusal is taken here
 * instead (webgl-fallback.ts, which draws the cubes flat): the vantage that
 * asked waits for ever, and the scenes made after it get no vantage and no
 * three.js cube, so neither is loaded nor asked for again.
 */
function hookRefusal(vantage: Obj) {
  const renderer = vantage.renderer;
  if (typeof renderer === 'function') {
    vantage.renderer = function (this: Obj) {
      return renderer.call(this).catch((error: unknown) => {
        if (!isRefusal(error)) throw error;
        dead.add(this);
        refuse(error);
        return new Promise(noop);
      });
    };
  }
  const scene: Obj = customElements.get('twisty-3d-scene-wrapper')?.prototype;
  for (const name of ['addVantage', 'onPuzzle']) {
    const make = scene?.[name];
    if (typeof make !== 'function') continue;
    scene[name] = function (this: Obj, ...args: unknown[]) {
      return webglGone() ? undefined : make.apply(this, args);
    };
  }
}
/** Vantages whose renderer was refused: never rendered. */
const dead = new WeakSet<Obj>();

/** Puts what a scene is about to be drawn with in the stickers' colours (cube-colors.ts's). */
let recolourScene: (scene: Obj) => void = () => {};

/** Hooks every vantage made from now on, and `recolour` before each of their frames (cube-colors.ts calls it as cubing/twisty loads). */
export function hookCubeScenes(recolour: (scene: Obj) => void) {
  recolourScene = recolour;
  const proto: Obj = customElements.get('twisty-3d-vantage')?.prototype;
  if (!proto || typeof proto.render !== 'function' || proto.cubeLookHooked) return;
  const render = proto.render;
  const scheduleRender = proto.scheduleRender;
  const hooked = new WeakSet<Obj>();
  const drawn = new WeakSet<Obj>();
  proto.cubeLookHooked = true;
  hookRefusal(proto);
  if (typeof scheduleRender === 'function') {
    // A canvas that takes a new size is empty until it is drawn again, for one frame as cubing.js has it
    // (#onResize, which clears the canvas and then asks for a render). Drawn at once, it is never seen so.
    const resized = new WeakSet<Obj>();
    const clearCanvas = proto.clearCanvas;
    if (typeof clearCanvas === 'function') {
      proto.clearCanvas = function (this: Obj) {
        if (drawn.has(this)) resized.add(this);
        return clearCanvas.call(this);
      };
    }
    proto.scheduleRender = function (this: Obj) {
      if (resized.delete(this)) {
        void this.render();
        return;
      }
      // A frame's time for cube-perf.ts: from the frame it asks in to the frame it is drawn in.
      const perf: CubePerf | undefined = this.cubePerf;
      if (perf) cubeAsked(perf);
      // Its first frame's programs start compiling before that frame.
      if (!shadersCompiledBefore() && !drawn.has(this)) startFirstCompile(this);
      return scheduleRender.call(this);
    };
  }
  proto.render = async function (this: Obj, ...args: unknown[]) {
    if (dead.has(this)) return;
    if (!hooked.has(this)) {
      hooked.add(this);
      const scene = await this.scene?.scene?.();
      const perf = perfFor(this);
      const player = playerFor(this);
      if (scene) {
        if (perf) this.cubePerf = perf;
        scene.onBeforeRender = perf
          ? (renderer: Obj, shown: Obj) => {
            cubeRenderStart(perf, performance.now());
            beforeSceneRender(renderer, shown);
          }
          : beforeSceneRender;
        let measuring = !!perf;
        scene.onAfterRender = (renderer: Obj) => {
          if (measuring && perf) measuring = cubeRenderEnd(perf, renderer, !lit());
          if (!drawn.has(this) && renderer.info.render.calls > 0) {
            drawn.add(this);
            firstCompiles.delete(this);
            rememberShaders(renderer);
            if (player) drawnEntry(player).resolve();
          }
          if (!measuring && drawn.has(this)) scene.onAfterRender = noop;
        };
      }
    }
    if (!drawn.has(this) && !shadersCompiledBefore()) await holdFirst(this);
    // Its own renderer's refusal never comes here (hookRefusal); the one later cubes share is made in the render.
    if (!this.rendererIsShared || drawn.has(this)) return render.apply(this, args);
    try {
      return await render.apply(this, args);
    } catch (error) {
      if (!isRefusal(error)) throw error;
      dead.add(this);
      refuse(error);
    }
  };
}

/**
 * Draws `player`'s cube in the look (each render styles it first, see
 * beforeSceneRender), and keeps it so through theme changes.
 */
export async function styleCube(player: Player): Promise<void> {
  watchTheme();
  players.add(player);
  // Whether it is playing: a playing cube's first render is never held.
  const model = (player as Player & { experimentalModel?: { playingInfo?: Obj } }).experimentalModel;
  const onPlaying = ({ playing: on }: { playing: boolean }) => { if (on) playing.add(player); else playing.delete(player); };
  model?.playingInfo?.addFreshListener?.(onPlaying);
  unlisten.set(player, () => model?.playingInfo?.removeFreshListener?.(onPlaying));
  await player.experimentalCurrentThreeJSPuzzleObject();
  if (!players.has(player)) return;
  void redraw(player);
}

const unlisten = new WeakMap<Player, () => void>();

/** Forgets a player taken off the page. */
export function forgetCube(player: Player) {
  players.delete(player);
  playing.delete(player);
  unlisten.get(player)?.();
  unlisten.delete(player);
}
