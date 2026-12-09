'use client';

// The lists' cases drawn as flat SVG, in a look developer mode can choose
// (cube-look.ts) instead of cubing.js's: no WebGL, so a list draws every case
// at once. Loaded only once such a look is chosen. The body and the ignored
// stickers take the theme's colours from classes, so a theme change needs no
// drawing again.

import { useEffect } from 'react';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import type { CubeLook } from '@/lib/cube-look';
import { apply as applyAlg, faceAxes, projector, roundedSquare, solved, stickerAt, type Face, type Sticker, type Vec } from '@/lib/flat-cube';

type Look = Exclude<CubeLook, 'now'>;

const HOME: Record<Face, string> = {
  U: STICKER_COLOURS.yellow, D: STICKER_COLOURS.white, F: STICKER_COLOURS.blue,
  B: STICKER_COLOURS.green, R: STICKER_COLOURS.red, L: STICKER_COLOURS.orange,
};

interface Style {
  scale: number; // a sticker's size in its cell
  radius: number; // a sticker's corners, share of a cell
  body: 'faces' | 'pieces' | 'outline' | null;
  bodyClass: string;
  ignoredClass: string;
  /** A white sticker's own class, where white needs help to be seen. */
  whiteClass?: string;
}

// The light theme's body is a step darker than a card, so a white sticker
// reads as a shape on it (A, first shown, is kept as it was).
const BODY = 'fill-zinc-300 dark:fill-zinc-700';
const IGNORED = 'fill-zinc-400 dark:fill-zinc-500';
const STYLES: Record<Look, Style> = {
  A: { scale: 0.86, radius: 0.16, body: 'faces', bodyClass: 'fill-zinc-200 dark:fill-zinc-800', ignoredClass: 'fill-zinc-400 dark:fill-zinc-600' },
  A1: { scale: 0.84, radius: 0.16, body: 'pieces', bodyClass: BODY, ignoredClass: IGNORED },
  A2: { scale: 0.9, radius: 0.14, body: 'outline', bodyClass: BODY, ignoredClass: IGNORED },
  // No body: on a light card a white sticker is a step off white with an edge.
  A3: {
    scale: 0.88, radius: 0.18, body: null, bodyClass: '', ignoredClass: IGNORED,
    whiteClass: 'fill-zinc-100 stroke-zinc-400 dark:fill-white dark:stroke-transparent',
  },
};

interface Shape { d: string; fill?: string; className?: string }

/**
 * The case's cube, or null for an algorithm this cube cannot read (a
 * player's own, in notation beyond the presets'): `onFail` is then told,
 * after rendering, so the player draws it with cubing.js instead.
 */
function useCase(setup: string, onFail: () => void): Sticker[] | null {
  let state: Sticker[] | null = null;
  try {
    state = applyAlg(solved(), setup);
  } catch {
    state = null;
  }
  const failed = state === null;
  useEffect(() => { if (failed) onFail(); }, [failed, onFail]);
  return state;
}

const toPath = (pts: [number, number][]) => `M${pts.map(([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`).join('L')}Z`;

function Shapes({ shapes, half, size, className, label }: { shapes: Shape[]; half: number; size?: number; className?: string; label: string }) {
  return (
    <svg viewBox={`${-half} ${-half} ${2 * half} ${2 * half}`} width={size} height={size} className={className}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      {shapes.map((shape, i) => <path key={i} d={shape.d} fill={shape.fill} className={shape.className} strokeWidth={0.035} />)}
    </svg>
  );
}

/** A sticker's fill: its colour, the ignored grey, or white's own class. */
function stickerShape(d: string, style: Style, sticker: Sticker, shown: boolean): Shape {
  if (!shown) return { d, className: style.ignoredClass };
  if (sticker.face === 'D' && style.whiteClass) return { d, className: style.whiteClass };
  return { d, fill: HOME[sticker.face] };
}

/** The cube's outline (the hull of its corners) with its corners rounded. */
function roundedHull(project: (p: Vec) => [number, number], cut = 0.32): string {
  const pts: [number, number][] = [];
  for (const x of [-1.5, 1.5]) for (const y of [-1.5, 1.5]) for (const z of [-1.5, 1.5]) pts.push(project([x, y, z]));
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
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

const VISIBLE: Vec[] = [[0, 1, 0], [0, 0, 1], [1, 0, 0]];

/**
 * An F2L case as the list shows it: three faces from the front right, the
 * last layer grey. `setup` is in the app's orientation (yellow up, blue
 * front), as cubing.js's after its `x2`.
 */
export function FlatF2LCase({ look, setup, className, label, onFail }: {
  look: Look; setup: string; className?: string; label: string; onFail: () => void;
}) {
  const style = STYLES[look];
  const state = useCase(setup, onFail);
  if (!state) return null;
  const project = projector();
  const shapes: Shape[] = [];
  if (style.body === 'outline') shapes.push({ d: roundedHull(project), className: style.bodyClass });
  for (const n of VISIBLE) {
    const [a, b] = faceAxes(n);
    const centre: Vec = [n[0] * 1.5, n[1] * 1.5, n[2] * 1.5];
    if (style.body === 'faces') shapes.push({ d: toPath(roundedSquare(centre, a, b, 1.5, 0.18).map(project)), className: style.bodyClass });
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const local: Vec = [a[0] * i + b[0] * j, a[1] * i + b[1] * j, a[2] * i + b[2] * j];
      const sticker = stickerAt(state, [n[0] + local[0], n[1] + local[1], n[2] + local[2]], n);
      const c: Vec = [centre[0] + local[0], centre[1] + local[1], centre[2] + local[2]];
      if (style.body === 'pieces') shapes.push({ d: toPath(roundedSquare(c, a, b, 0.5, 0.26).map(project)), className: style.bodyClass });
      shapes.push(stickerShape(toPath(roundedSquare(c, a, b, 0.5 * style.scale, style.radius).map(project)), style, sticker, !sticker.ll));
    }
  }
  return <Shapes shapes={shapes} half={3.1} className={className} label={label} />;
}

/**
 * A last layer case from above, the side stickers' top rows round it: PLL
 * shows every colour, OLL the top colour alone.
 */
export function FlatLLCase({ look, practice, setup, className, label, onFail }: {
  look: Look; practice: 'oll' | 'pll'; setup: string; className?: string; label: string; onFail: () => void;
}) {
  const style = STYLES[look];
  const state = useCase(setup, onFail);
  if (!state) return null;
  const shapes: Shape[] = [];
  const rect = (cx: number, cy: number, w: number, h: number, r: number) =>
    toPath(roundedSquare([0, 0, 0], [1, 0, 0], [0, 1, 0], 0.5, Math.min(r, 0.5)).map(([x, y]) => [cx + x * w, cy + y * h] as [number, number]));
  const shown = (s: Sticker) => s.ll && (practice === 'pll' || s.face === 'U');
  if (style.body === 'faces' || style.body === 'outline') {
    shapes.push({ d: rect(0, 0, 3.2, 3.2, style.body === 'outline' ? 0.12 : 0.06), className: style.bodyClass });
  }
  // The top face: x across, front at the bottom.
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const s = stickerAt(state, [i, 1, j], [0, 1, 0]);
    if (style.body === 'pieces') shapes.push({ d: rect(i, j, 1, 1, 0.26), className: style.bodyClass });
    shapes.push(stickerShape(rect(i, j, style.scale, style.scale, style.radius / style.scale), style, s, shown(s)));
  }
  // The side stickers, thinner, just outside it.
  const strip = 0.42;
  const off = 1.62 + strip / 2;
  for (let k = -1; k <= 1; k++) {
    const sides: [Vec, Vec, number, number, boolean][] = [
      [[k, 1, 1], [0, 0, 1], k, off, false],
      [[k, 1, -1], [0, 0, -1], k, -off, false],
      [[1, 1, k], [1, 0, 0], off, k, true],
      [[-1, 1, k], [-1, 0, 0], -off, k, true],
    ];
    for (const [pos, n, cx, cy, vertical] of sides) {
      const s = stickerAt(state, pos, n);
      const w = vertical ? strip : style.scale;
      const h = vertical ? style.scale : strip;
      shapes.push(stickerShape(rect(cx, cy, w, h, (style.radius / Math.max(w, h)) * 0.9), style, s, shown(s)));
    }
  }
  return <Shapes shapes={shapes} half={2.4} className={className} label={label} />;
}
