// Study only (branch study/cube-texture): more realistic looks for the 3D
// cube, chosen with localStorage `cfop-study:look` (today, a, b, c, ...), set
// by the look picker (StudyLookPicker) or `?look=c` in a page's URL.
//
// Every sample keeps cubing.js's own unlit MeshBasicMaterials and adds a few
// lines to their shaders (onBeforeCompile): a view-space key and fill light,
// a soft specular highlight and, for the strongest look, an analytic studio
// reflection. No three.js light, texture or environment map is added, so the
// scene, the draw calls and the on-demand rendering stay as they are; only
// the geometry (normals, raised stickers, a rounder body) and a few ALU ops
// per pixel change.

/* eslint-disable @typescript-eslint/no-explicit-any -- three.js objects reached through cubing.js, untyped here */
type Obj = any;

export type StudyLookId = 'today' | 'a' | 'b' | 'c' | 'd' | 'e' | 'f';

export interface StudyShade {
  /** Light that reaches every face, and the key light's share. */
  ambient: number;
  diffuse: number;
  /** The fill light from the lower right (lifts the darkest face a little). */
  fill: number;
  /** Specular strength and sharpness (Blinn-Phong exponent). */
  spec: number;
  shine: number;
  /** A broad second lobe for a soft sheen, as on satin plastic. */
  sheen: number;
  sheenShine: number;
  /** Darkening at grazing angles (a sticker's sides, the body's far edges), 0 to 1. */
  edge: number;
  /** Studio reflection (a soft box above and a floor below) and its Fresnel rise. */
  env: number;
  fresnel: number;
}

export interface StudyLook {
  id: StudyLookId;
  label: string;
  /** Sticker relief: its height and the width of its rounded edge, as shares of a piece (0 = flat). */
  stickerHeight: number;
  stickerBevel: number;
  /** How far the sticker's top tilts toward its edges (a soft dome), as a normal's lean; and the sticker's size in its place. */
  stickerDome: number;
  stickerSize: number;
  /** A piece's edge radius (today 0.06). */
  pieceRadius: number;
  /** Shading for stickers and the body, per theme where it differs; null leaves a material unlit. */
  sticker: { dark: StudyShade; light: StudyShade } | null;
  body: { dark: StudyShade; light: StudyShade } | null;
  /** Geometry detail: 'lite' (default) has fewer rings on the sticker's dome and edge and a coarser body grid. */
  detail?: 'full' | 'lite';
  /**
   * The pieces' mesh: 'grid' (default) a grid packed toward the edges, which
   * draws a small radius as a wider chamfer; 'crisp' flat faces and the
   * rounded edge alone in a few steps, so the radius is the radius.
   */
  pieceMesh?: 'grid' | 'crisp';
  /** The body's colour where it differs from A2's. */
  bodyColour?: { dark: string; light: string };
}

const both = (shade: StudyShade) => ({ dark: shade, light: shade });

// c's sticker shading with a lower, broader highlight: a flat top meets the
// key light's mirror angle all at once, and c's 0.55 then washed a sticker
// out (red to pink) for a moment as its layer turned; the rim still glints.
const FLAT_STICKER = both({ ambient: 0.76, diffuse: 0.3, fill: 0, spec: 0.3, shine: 64, sheen: 0.07, sheenShine: 16, edge: 0.4, env: 0.18, fresnel: 0.5 });

export const STUDY_LOOKS: Record<StudyLookId, StudyLook> = {
  today: { id: 'today', label: 'Today (A2)', stickerHeight: 0, stickerBevel: 0, stickerDome: 0, stickerSize: 1, pieceRadius: 0.06, sticker: null, body: null },
  // a. Soft light only: each face a step darker away from the key light,
  // the rounded body catching it on its edges. The geometry is today's.
  a: {
    id: 'a', label: 'a. Soft light', stickerHeight: 0, stickerBevel: 0, stickerDome: 0, stickerSize: 1, pieceRadius: 0.06,
    sticker: both({ ambient: 0.78, diffuse: 0.26, fill: 0, spec: 0.06, shine: 12, sheen: 0, sheenShine: 8, edge: 0, env: 0, fresnel: 0 }),
    body: both({ ambient: 0.7, diffuse: 0.36, fill: 0, spec: 0.06, shine: 14, sheen: 0, sheenShine: 8, edge: 0, env: 0, fresnel: 0 }),
  },
  // b. Raised, rounded, glossy stickers with a soft dome, as in the owner's reference.
  b: {
    id: 'b', label: 'b. Raised glossy stickers', stickerHeight: 0.03, stickerBevel: 0.06, stickerDome: 0.2, stickerSize: 0.97, pieceRadius: 0.07,
    sticker: both({ ambient: 0.76, diffuse: 0.3, fill: 0, spec: 0.5, shine: 60, sheen: 0.1, sheenShine: 20, edge: 0.35, env: 0, fresnel: 0 }),
    body: both({ ambient: 0.66, diffuse: 0.42, fill: 0, spec: 0.16, shine: 24, sheen: 0, sheenShine: 8, edge: 0, env: 0, fresnel: 0 }),
  },
  // c. Bevelled pieces showing a little more body, domed stickers, and a studio reflection on both.
  c: {
    id: 'c', label: 'c. Bevelled, studio reflection', stickerHeight: 0.032, stickerBevel: 0.065, stickerDome: 0.3, stickerSize: 0.93, pieceRadius: 0.1,
    sticker: both({ ambient: 0.76, diffuse: 0.3, fill: 0, spec: 0.55, shine: 80, sheen: 0.12, sheenShine: 16, edge: 0.4, env: 0.18, fresnel: 0.5 }),
    body: both({ ambient: 0.62, diffuse: 0.46, fill: 0, spec: 0.3, shine: 30, sheen: 0, sheenShine: 8, edge: 0.3, env: 0.2, fresnel: 0.6 }),
  },
  // d. c with the reference's near-black body in both themes (A2's body colours set aside).
  d: {
    id: 'd', label: 'd. c with a dark body', stickerHeight: 0.032, stickerBevel: 0.065, stickerDome: 0.3, stickerSize: 0.93, pieceRadius: 0.1,
    body: both({ ambient: 0.62, diffuse: 0.46, fill: 0, spec: 0.3, shine: 30, sheen: 0, sheenShine: 8, edge: 0.3, env: 0.2, fresnel: 0.6 }),
    sticker: both({ ambient: 0.76, diffuse: 0.3, fill: 0, spec: 0.55, shine: 80, sheen: 0.12, sheenShine: 16, edge: 0.4, env: 0.18, fresnel: 0.5 }),
    bodyColour: { dark: '#202024', light: '#27272a' },
  },
  // e. c's light, gloss and reflection on a flatter cube (the owner, after c):
  // flat sticker tops with a thin rounded rim that catches the light as a
  // layer turns, pieces as rounded as A2's but with crisp flat faces.
  e: {
    id: 'e', label: 'e. Flat, thin rim', stickerHeight: 0.018, stickerBevel: 0.03, stickerDome: 0, stickerSize: 0.98, pieceRadius: 0.06, pieceMesh: 'crisp',
    sticker: FLAT_STICKER,
    body: both({ ambient: 0.62, diffuse: 0.46, fill: 0, spec: 0.3, shine: 30, sheen: 0, sheenShine: 8, edge: 0.3, env: 0.2, fresnel: 0.6 }),
  },
  // f. e a touch rounder: a wider rim and pieces a little more rounded, still flat.
  f: {
    id: 'f', label: 'f. Flat, wider rim', stickerHeight: 0.028, stickerBevel: 0.055, stickerDome: 0, stickerSize: 0.96, pieceRadius: 0.08, pieceMesh: 'crisp',
    sticker: FLAT_STICKER,
    body: both({ ambient: 0.62, diffuse: 0.46, fill: 0, spec: 0.3, shine: 30, sheen: 0, sheenShine: 8, edge: 0.3, env: 0.2, fresnel: 0.6 }),
  },
};

export const STUDY_LOOK_IDS = ['today', 'a', 'b', 'c', 'd', 'e', 'f'] as const satisfies readonly StudyLookId[];
const LOOK_KEY = 'cfop-study:look';
const isLookId = (id: string | null): id is StudyLookId => !!id && id in STUDY_LOOKS;

/** Keeps the chosen look for the next pages and loads. */
export function saveStudyLook(id: StudyLookId) {
  try {
    localStorage.setItem(LOOK_KEY, id);
  } catch { /* no storage */ }
}

// `?look=c` in the URL a page is loaded from chooses the look, and keeps it.
if (typeof location !== 'undefined') {
  const asked = new URLSearchParams(location.search).get('look');
  if (isLookId(asked)) saveStudyLook(asked);
}

export function studyLook(): StudyLook {
  let stored: string | null = null;
  try {
    stored = typeof localStorage === 'undefined' ? null : localStorage.getItem(LOOK_KEY);
  } catch { /* no storage */ }
  // e, the owner's choice, until another is picked (the picker keeps the choice).
  const look = STUDY_LOOKS[isLookId(stored) ? stored : 'e'];
  // Tuning without a build: `cfop-study:override` merges into the look.
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem('cfop-study:override');
    if (raw) return merge(look, JSON.parse(raw)) as StudyLook;
  } catch { /* bad JSON */ }
  return look;
}

function merge(base: unknown, over: unknown): unknown {
  if (!over || typeof over !== 'object' || Array.isArray(over) || !base || typeof base !== 'object') return over ?? base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over)) out[k] = merge(out[k], v);
  return out;
}

// View space: x right, y up, z toward the viewer. The key light from the
// upper left and in front, so U is the brightest face, F next, R darkest.
const KEY = normalize([-0.3, 0.55, 0.78]);
const FILL = normalize([0.7, -0.25, 0.65]);

function normalize(v: number[]) {
  const l = Math.hypot(...v);
  return v.map((x) => x / l);
}

const VERTEX_HEAD = 'varying vec3 vStudyNormal;\nvarying vec3 vStudyView;\n';
const FRAGMENT_HEAD = `varying vec3 vStudyNormal;
varying vec3 vStudyView;
uniform vec3 studyKey;
uniform vec3 studyFill;
uniform float studyAmbient, studyDiffuse, studyFillAmount, studySpec, studyShine, studySheen, studySheenShine, studyEdge, studyEnv, studyFresnel;
vec3 studyShade(vec3 base) {
  vec3 n = normalize(vStudyNormal);
  vec3 v = normalize(vStudyView);
  if (!gl_FrontFacing) n = -n;
  // Wrapped (half-Lambert) key light: soft steps between faces, nothing black.
  float key = 0.5 + 0.5 * dot(n, studyKey);
  float fill = max(dot(n, studyFill), 0.0);
  vec3 colour = base * (studyAmbient + studyDiffuse * key + studyFillAmount * fill);
  vec3 h = normalize(studyKey + v);
  float nh = max(dot(n, h), 0.0);
  float spec = studySpec * pow(nh, studyShine) + studySheen * pow(nh, studySheenShine);
  float nv = clamp(dot(n, v), 0.0, 1.0);
  colour *= mix(1.0 - studyEdge, 1.0, smoothstep(0.0, 0.45, nv));
  float fres = studyFresnel * pow(1.0 - nv, 4.0);
  vec3 r = reflect(-v, n);
  // A soft box above (bright, slightly cool), a dim floor below.
  float box = smoothstep(0.15, 0.75, r.y) * (0.75 + 0.25 * smoothstep(-0.6, 0.4, -r.x));
  float floorGlow = 0.08 * smoothstep(0.0, -0.8, r.y);
  float env = studyEnv * (box + floorGlow) * (0.15 + fres);
  return colour + vec3(spec) + vec3(0.97, 0.98, 1.0) * env;
}
`;

/**
 * Shades a material with `shade` (null: cubing.js's own unlit shader). The
 * uniforms are the material's own, so a theme change or another shaded look
 * only sets their values; going to or from unlit builds its program afresh
 * (dispose: three.js otherwise reuses the program with the uniforms it had).
 */
export function shadeMaterial(material: Obj, kind: 'sticker' | 'body', shade: StudyShade | null) {
  if (!shade) {
    if (!material.userData.studyUniforms) return;
    delete material.userData.studyUniforms;
    delete material.onBeforeCompile;
    delete material.customProgramCacheKey;
    material.dispose();
    material.needsUpdate = true;
    return;
  }
  const s = shade;
  const key = `study-${kind}`;
  const values: Record<string, unknown> = {
    studyKey: { value: KEY }, studyFill: { value: FILL },
    studyAmbient: { value: s.ambient }, studyDiffuse: { value: s.diffuse }, studyFillAmount: { value: s.fill },
    studySpec: { value: s.spec }, studyShine: { value: s.shine }, studySheen: { value: s.sheen }, studySheenShine: { value: s.sheenShine }, studyEdge: { value: s.edge },
    studyEnv: { value: s.env }, studyFresnel: { value: s.fresnel },
  };
  const uniforms: Obj = material.userData.studyUniforms;
  if (uniforms) {
    for (const [name, value] of Object.entries(values)) uniforms[name].value = (value as { value: unknown }).value;
    return;
  }
  material.userData.studyUniforms = values;
  material.onBeforeCompile = (shader: Obj) => {
    Object.assign(shader.uniforms, material.userData.studyUniforms);
    // Normals turn by the model-view matrix itself, not three.js's normalMatrix:
    // a shader that reads normalMatrix has it uploaded for every mesh on every
    // frame (79 more WebGL calls a frame, about 10 % more CPU per render). A
    // body is scaled evenly, and a sticker's normals are made for its uneven
    // scale (forStickerScale in cube-look.ts), so the direction is the same.
    shader.vertexShader = VERTEX_HEAD + shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n\tvStudyNormal = normalize(mat3(modelViewMatrix) * normal);\n\tvStudyView = -mvPosition.xyz;',
    );
    shader.fragmentShader = FRAGMENT_HEAD + shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      'outgoingLight = studyShade(outgoingLight);\n\t#include <opaque_fragment>',
    );
  };
  material.customProgramCacheKey = () => key;
  material.dispose();
  material.needsUpdate = true;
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

/**
 * A unit sticker: a rounded square of corner radius r at z = 0 when flat, or
 * raised by `height` with its edge rounded over `bevel` (an elliptic quarter
 * round from the body up to a flat top), positions and normals as triangles.
 */
export function stickerMesh(r: number, height: number, bevel: number, dome = 0, size = 1, lite = true): { positions: number[]; normals: number[] } {
  const h = 0.5;
  // The outline's corner directions, counter-clockwise.
  const outline: { c: [number, number]; d: [number, number] }[] = [];
  for (const [cx, cy, from] of [[h - r, h - r, 0], [r - h, h - r, 90], [r - h, r - h, 180], [h - r, r - h, 270]]) {
    for (let i = 0; i <= 6; i++) {
      const t = ((from + 15 * i) * Math.PI) / 180;
      outline.push({ c: [cx, cy], d: [Math.cos(t), Math.sin(t)] });
    }
  }
  const positions: number[] = [];
  const normals: number[] = [];
  const ringAt = (inset: number, z: number) => outline.map(({ c, d }) => [c[0] + d[0] * (r - inset), c[1] + d[1] * (r - inset), z]);
  const top = ringAt(height > 0 ? bevel : 0, height);
  // The top as rings from the centre, each a scaled copy of its outline, the
  // normals leaning out by a separable dome, dome·(x/w)³ and dome·(y/w)³ (w the
  // top's half width): flat in the middle, rounding toward the edges, with no
  // crease along the diagonals.
  const shares = dome <= 0 ? [0, 1] : lite ? [0, 0.55, 0.85, 1] : [0, 0.35, 0.6, 0.8, 0.92, 1];
  const w = h - (height > 0 ? bevel : 0);
  const leanAt = (x: number, y: number) => [dome * Math.sign(x) * Math.abs(x / w) ** 3, dome * Math.sign(y) * Math.abs(y / w) ** 3];
  const topRing = (f: number) => ({
    points: top.map(([x, y]) => [x * f, y * f, height]),
    ns: top.map(([x, y]) => normalize([...leanAt(x * f, y * f), 1])),
  });
  // Each ring is built once and its points copied in, not spread: the mesh is
  // built on a page's first cube frame, so its cost is that frame's.
  const topRings = shares.map(topRing);
  for (let k = 0; k + 1 < shares.length; k++) {
    const lo = topRings[k];
    const hi = topRings[k + 1];
    for (let i = 0; i < outline.length; i++) {
      const j = (i + 1) % outline.length;
      if (k === 0) {
        positions.push(0, 0, height);
        normals.push(0, 0, 1);
        put(positions, normals, hi, i, hi, j);
        continue;
      }
      put(positions, normals, lo, i, hi, i, hi, j, lo, i, hi, j, lo, j);
    }
  }
  if (height > 0) {
    const steps = lite ? 3 : 5;
    const ring = (k: number) => {
      const t = ((k / steps) * Math.PI) / 2;
      const inset = bevel * (1 - Math.cos(t));
      const z = height * Math.sin(t);
      const points = ringAt(inset, z);
      // The ellipse's normal, outward by height·cos t and up by bevel·sin t,
      // leaning at the top as the dome's edge does, so the two meet smoothly.
      const ns = outline.map(({ d }, i) => {
        const [lx, ly] = leanAt(top[i][0], top[i][1]);
        const up = bevel * Math.sin(t);
        return normalize([d[0] * height * Math.cos(t) + lx * up, d[1] * height * Math.cos(t) + ly * up, up]);
      });
      return { points, ns };
    };
    const rings = Array.from({ length: steps + 1 }, (_, k) => ring(k));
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

/** A unit box with its edges and corners rounded by r, positions and normals as triangles. */
export function boxMesh(r: number, n = 8): { positions: number[]; normals: number[] } {
  // Grid lines packed toward the edges, where the rounding is.
  const coords = Array.from({ length: n + 1 }, (_, i) => {
    const x = -1 + (2 * i) / n;
    return 0.5 * Math.sign(x) * Math.pow(Math.abs(x), 0.6);
  });
  return boxFrom(r, coords);
}

/**
 * A unit box with flat faces and its edges and corners rounded by r: one
 * cell for a face's flat part, `steps` cells across each side's rounded
 * band, at even angles (each side of an edge turns 45 degrees).
 */
export function crispBoxMesh(r: number, steps = 2): { positions: number[]; normals: number[] } {
  const inner = 0.5 - r;
  const band = Array.from({ length: steps + 1 }, (_, j) => inner + r * Math.tan((Math.PI / 4) * (j / steps)));
  return boxFrom(r, [...band.map((x) => -x).reverse(), ...band]);
}

/** A box's faces as a grid on `coords` (each axis, -0.5 to 0.5), each point pulled onto the box rounded by r. */
function boxFrom(r: number, coords: number[]): { positions: number[]; normals: number[] } {
  const h = 0.5;
  const inner = h - r;
  const place = (p: number[]) => {
    const c = p.map((v) => Math.max(-inner, Math.min(inner, v)));
    const d = p.map((v, i) => v - c[i]);
    const len = Math.hypot(...d) || 1;
    return { p: c.map((v, i) => v + (d[i] * r) / len), n: d.map((v) => v / len) };
  };
  const faces: [number[], number[], number[]][] = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
  ];
  const positions: number[] = [];
  const normals: number[] = [];
  const n = coords.length - 1;
  for (const [normal, u, v] of faces) {
    // Each grid point placed once (a cell's six corners share four), copied in, not spread.
    const grid = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) =>
      place([0, 1, 2].map((k) => normal[k] * h + u[k] * coords[i] + v[k] * coords[j]))));
    const add = (q: { p: number[]; n: number[] }) => {
      positions.push(q.p[0], q.p[1], q.p[2]);
      normals.push(q.n[0], q.n[1], q.n[2]);
    };
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const a = grid[i][j], b = grid[i + 1][j], c = grid[i + 1][j + 1], d = grid[i][j + 1];
      add(a); add(b); add(c); add(a); add(c); add(d);
    }
  }
  return { positions, normals };
}
