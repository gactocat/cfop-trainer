// A sticker-level 3x3x3 for drawing cases as flat SVG without cubing.js
// (components/FlatCase.tsx, the lists' cases).
//
// Axes: x right, y up, z front. The cube starts in the app's CFOP orientation
// (yellow up, blue front, red right), which is where cubing.js's setups start
// after their leading `x2`, so the same setup strings apply.

export type Face = 'U' | 'D' | 'F' | 'B' | 'R' | 'L';
export type Vec = [number, number, number];

export interface Sticker {
  pos: Vec;
  normal: Vec;
  face: Face; // home colour
  /** The piece was in the last layer when solved (greyed, as the app's masks do). */
  ll: boolean;
}

const NORMALS: Record<Face, Vec> = { U: [0, 1, 0], D: [0, -1, 0], F: [0, 0, 1], B: [0, 0, -1], R: [1, 0, 0], L: [-1, 0, 0] };

export function solved(): Sticker[] {
  const out: Sticker[] = [];
  for (const face of Object.keys(NORMALS) as Face[]) {
    const n = NORMALS[face];
    const axis = n.findIndex((v) => v !== 0);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const pos: Vec = [0, 0, 0];
      pos[axis] = n[axis];
      const others = [0, 1, 2].filter((i) => i !== axis);
      pos[others[0]] = a;
      pos[others[1]] = b;
      out.push({ pos, normal: [...n] as Vec, face, ll: pos[1] === 1 });
    }
  }
  return out;
}

// axis index, sign of a clockwise quarter (as seen from the face), layer test
export const MOVES: Record<string, [number, number, (p: Vec) => boolean]> = {
  R: [0, -1, (p) => p[0] === 1], L: [0, 1, (p) => p[0] === -1], M: [0, 1, (p) => p[0] === 0],
  U: [1, -1, (p) => p[1] === 1], D: [1, 1, (p) => p[1] === -1], E: [1, 1, (p) => p[1] === 0],
  F: [2, -1, (p) => p[2] === 1], B: [2, 1, (p) => p[2] === -1], S: [2, -1, (p) => p[2] === 0],
  r: [0, -1, (p) => p[0] >= 0], l: [0, 1, (p) => p[0] <= 0],
  u: [1, -1, (p) => p[1] >= 0], d: [1, 1, (p) => p[1] <= 0],
  f: [2, -1, (p) => p[2] >= 0], b: [2, 1, (p) => p[2] <= 0],
  x: [0, -1, () => true], y: [1, -1, () => true], z: [2, -1, () => true],
};

function rotate(v: Vec, axis: number, s: number): Vec {
  // a quarter turn by s * 90 degrees about the axis (right-handed)
  const [x, y, z] = v;
  if (axis === 0) return [x, -s * z, s * y];
  if (axis === 1) return [s * z, y, -s * x];
  return [-s * y, s * x, z];
}

/** A move: its letter (a wide move as lower case) and quarter turns, clockwise positive. */
export interface Move { letter: string; turns: number }

/**
 * Reads an algorithm as the app writes them (cubing.js's notation): moves
 * with an amount (`R2`, `R3`, `R2'`), wide moves (`r`, `Rw`), slices and
 * rotations, and groups repeated or inverted (`(R U')2`, `(R U)'`), nested.
 * Throws on anything else.
 */
export function parseAlg(alg: string): Move[] {
  let at = 0;
  const text = alg;
  const amount = (): number => {
    const digits = /^\d*/.exec(text.slice(at))![0];
    at += digits.length;
    let n = digits ? Number(digits) : 1;
    if (text[at] === "'") { at++; n = -n; }
    return n;
  };
  const sequence = (closing: boolean): Move[] => {
    const out: Move[] = [];
    for (;;) {
      while (at < text.length && /\s/.test(text[at])) at++;
      if (at >= text.length) {
        if (closing) throw new Error(`unclosed group in ${alg}`);
        return out;
      }
      const c = text[at];
      if (c === ')') {
        if (!closing) throw new Error(`stray ) in ${alg}`);
        at++;
        return out;
      }
      if (c === '(') {
        at++;
        const inner = sequence(true);
        const n = amount();
        const once = n < 0 ? [...inner].reverse().map((m) => ({ ...m, turns: -m.turns })) : inner;
        for (let i = 0; i < Math.abs(n); i++) out.push(...once);
        continue;
      }
      const m = /^([RLUDFBMESrludfbxyz])(w?)/.exec(text.slice(at));
      if (!m) throw new Error(`move at ${text.slice(at)} in ${alg}`);
      at += m[0].length;
      out.push({ letter: m[2] ? m[1].toLowerCase() : m[1], turns: amount() });
    }
  };
  return sequence(false);
}

export function apply(stickers: Sticker[], alg: string): Sticker[] {
  let state = stickers;
  for (const { letter, turns } of parseAlg(alg)) {
    const [axis, sign, inLayer] = MOVES[letter];
    const quarter = ((turns % 4) + 4) % 4;
    // Three clockwise quarters are one the other way.
    const [count, s] = quarter === 3 ? [1, -sign] : [quarter, sign];
    for (let i = 0; i < count; i++) {
      state = state.map((st) => (inLayer(st.pos) ? { ...st, pos: rotate(st.pos, axis, s), normal: rotate(st.normal, axis, s) } : st));
    }
  }
  return state;
}

export function stickerAt(stickers: Sticker[], pos: Vec, normal: Vec): Sticker {
  const hit = stickers.find((s) => s.pos.every((v, i) => v === pos[i]) && s.normal.every((v, i) => v === normal[i]));
  if (!hit) throw new Error('no sticker');
  return hit;
}

/**
 * The view cubing.js's 3D player draws (its camera for a 3x3x3: latitude
 * 35, longitude 30, distance 6 with the cube's side 1, a 20 degree field of
 * view), in perspective: a point at the view's edge is `half` from its
 * centre. Drawn this way a case looks as the player's cube does, which it
 * stands in for until that is drawn (F2L3DPlayer's flatUntilDrawn), and
 * a card's case grows into a case page's cube without a second outline.
 * Another latitude and longitude: that cube turned by dragging (flat-player.ts).
 */
export function playerProjector(half: number, latitude = 35, longitude = 30) {
  const lat = (latitude * Math.PI) / 180;
  const lon = (longitude * Math.PI) / 180;
  const distance = 6;
  const focal = 1 / Math.tan((10 * Math.PI) / 180);
  const eye: Vec = [distance * Math.cos(lat) * Math.sin(lon), distance * Math.sin(lat), distance * Math.cos(lat) * Math.cos(lon)];
  const norm = (v: Vec): Vec => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
  const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const forward = norm([-eye[0], -eye[1], -eye[2]]);
  const right = norm(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  return (p: Vec): [number, number] => {
    // This cube's side is 3.
    const q: Vec = [p[0] / 3 - eye[0], p[1] / 3 - eye[1], p[2] / 3 - eye[2]];
    const depth = dot(q, forward);
    return [(dot(q, right) * focal * half) / depth, (-dot(q, up) * focal * half) / depth];
  };
}

/**
 * The outline of a square of half size `h` with corner radius `r` on a face,
 * centred on `c`, spanned by unit vectors `a` and `b`, as 3D points.
 */
export function roundedSquare(c: Vec, a: Vec, b: Vec, h: number, r: number, steps = 5): Vec[] {
  const pts: Vec[] = [];
  const at = (u: number, v: number): Vec => [c[0] + a[0] * u + b[0] * v, c[1] + a[1] * u + b[1] * v, c[2] + a[2] * u + b[2] * v];
  const corners: [number, number, number][] = [[h - r, h - r, 0], [-(h - r), h - r, 90], [-(h - r), -(h - r), 180], [h - r, -(h - r), 270]];
  for (const [cu, cv, start] of corners) {
    if (r <= 0) { pts.push(at(Math.sign(cu) * h, Math.sign(cv) * h)); continue; }
    for (let i = 0; i <= steps; i++) {
      const t = ((start + (90 * i) / steps) * Math.PI) / 180;
      pts.push(at(cu + r * Math.cos(t), cv + r * Math.sin(t)));
    }
  }
  return pts;
}

/** In-plane unit axes for a face normal. */
export function faceAxes(n: Vec): [Vec, Vec] {
  if (n[1] !== 0) return [[1, 0, 0], [0, 0, -n[1]]];
  if (n[2] !== 0) return [[n[2], 0, 0], [0, 1, 0]];
  return [[0, 0, -n[0]], [0, 1, 0]];
}

/** A flat cube's half width as drawn in the player's view, in a piece's sides. */
export const FLAT_HALF = 3.1;
/** A sticker's size and corners, as shares of a cell. */
export const FLAT_STICKER = { size: 0.9, radius: 0.14 } as const;

export const toPath = (pts: [number, number][]) => `M${pts.map(([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`).join('L')}Z`;

/** The outline (the hull) of a box's corners as drawn, its own corners rounded by `cut`. */
export function roundedHull(corners: [number, number][], cut: number): string {
  const pts = [...corners].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => {
    const out: [number, number][] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 1e-9) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  const hull = [...half(pts), ...half([...pts].reverse())];
  const toward = (p: number[], q: number[], d: number): [number, number] => {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return [p[0] + ((q[0] - p[0]) * d) / len, p[1] + ((q[1] - p[1]) * d) / len];
  };
  let d = '';
  hull.forEach((p, i) => {
    const a = toward(p, hull[(i + hull.length - 1) % hull.length], cut);
    const b = toward(p, hull[(i + 1) % hull.length], cut);
    d += `${i ? 'L' : 'M'}${a[0].toFixed(3)} ${a[1].toFixed(3)}Q${p[0].toFixed(3)} ${p[1].toFixed(3)} ${b[0].toFixed(3)} ${b[1].toFixed(3)}`;
  });
  return `${d}Z`;
}
