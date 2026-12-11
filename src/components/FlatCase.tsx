'use client';

// The lists' cases drawn as flat SVG in the app's look (as the 3D cubes are
// drawn, cube-look.ts): the cube's outline rounded, rounded stickers with
// thin gaps, a zinc body. No WebGL, so a list draws every case at once. The
// body and the ignored stickers take the theme's colours from classes, so a
// theme change needs no drawing again; in the light theme the body is zinc-500
// and the ignored stickers lighter than it, so a white sticker reads as a
// shape on a card.

import { useEffect } from 'react';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import { apply as applyAlg, faceAxes, projector, roundedSquare, solved, stickerAt, type Face, type Sticker, type Vec } from '@/lib/flat-cube';
import { DEFAULT_HOLDING, FACE_COLOUR, holdingFrame, type CubeHolding } from '@/lib/smart-cube/holding';

/**
 * Each face's colour, the cube held this way: the case is worked out in the
 * app's orientation (yellow up, blue front), whose faces then take the
 * holding's colours (yellow-blue draws them as they are).
 */
function palette(holding: CubeHolding): Record<Face, string> {
  const frame = holdingFrame(holding);
  return Object.fromEntries((['U', 'D', 'F', 'B', 'R', 'L'] as const).map((face) => [face, STICKER_COLOURS[FACE_COLOUR[frame[face]]]])) as Record<Face, string>;
}

/** A sticker's size and corners, as shares of a cell. */
const SCALE = 0.9;
const RADIUS = 0.14;
const BODY = 'fill-zinc-500 dark:fill-zinc-700';
const IGNORED = 'fill-[#babac1] dark:fill-zinc-500';
/** Body under a last layer's side strips, in the light theme only. */
const TAB = 'fill-zinc-500 dark:fill-transparent';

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
      {shapes.map((shape, i) => <path key={i} d={shape.d} fill={shape.fill} className={shape.className} />)}
    </svg>
  );
}

/** A sticker's fill: its colour, or the ignored grey. */
function stickerShape(d: string, sticker: Sticker, shown: boolean, colours: Record<Face, string>): Shape {
  if (!shown) return { d, className: IGNORED };
  return { d, fill: colours[sticker.face] };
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
 * front), as cubing.js's after its `x2`; the cube is drawn held `holding`.
 */
export function FlatF2LCase({ setup, holding = DEFAULT_HOLDING, className, label, onFail }: {
  setup: string; holding?: CubeHolding; className?: string; label: string; onFail: () => void;
}) {
  const state = useCase(setup, onFail);
  if (!state) return null;
  const colours = palette(holding);
  const project = projector();
  const shapes: Shape[] = [{ d: roundedHull(project), className: BODY }];
  for (const n of VISIBLE) {
    const [a, b] = faceAxes(n);
    const centre: Vec = [n[0] * 1.5, n[1] * 1.5, n[2] * 1.5];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const local: Vec = [a[0] * i + b[0] * j, a[1] * i + b[1] * j, a[2] * i + b[2] * j];
      const sticker = stickerAt(state, [n[0] + local[0], n[1] + local[1], n[2] + local[2]], n);
      const c: Vec = [centre[0] + local[0], centre[1] + local[1], centre[2] + local[2]];
      shapes.push(stickerShape(toPath(roundedSquare(c, a, b, 0.5 * SCALE, RADIUS).map(project)), sticker, !sticker.ll, colours));
    }
  }
  return <Shapes shapes={shapes} half={3.1} className={className} label={label} />;
}

/**
 * A last layer case from above, the side stickers' top rows round it: PLL
 * shows every colour, OLL the top colour alone. The cube is drawn held `holding`.
 */
export function FlatLLCase({ practice, setup, holding = DEFAULT_HOLDING, className, label, onFail }: {
  practice: 'oll' | 'pll'; setup: string; holding?: CubeHolding; className?: string; label: string; onFail: () => void;
}) {
  const state = useCase(setup, onFail);
  if (!state) return null;
  const colours = palette(holding);
  const rect = (cx: number, cy: number, w: number, h: number, r: number) =>
    toPath(roundedSquare([0, 0, 0], [1, 0, 0], [0, 1, 0], 0.5, Math.min(r, 0.5)).map(([x, y]) => [cx + x * w, cy + y * h] as [number, number]));
  const shown = (s: Sticker) => s.ll && (practice === 'pll' || s.face === 'U');
  const shapes: Shape[] = [{ d: rect(0, 0, 3.2, 3.2, 0.12), className: BODY }];
  // The top face: x across, front at the bottom.
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const s = stickerAt(state, [i, 1, j], [0, 1, 0]);
    shapes.push(stickerShape(rect(i, j, SCALE, SCALE, RADIUS / SCALE), s, shown(s), colours));
  }
  // The side stickers, thinner, just outside it. In the light theme a tab
  // of body runs out under each side's row, so a white one shows its edge.
  const strip = 0.42;
  const off = 1.62 + strip / 2;
  const tabFrom = 1.5;
  const tabTo = off + strip / 2 + 0.05;
  const [tabAt, tabLong, tabShort] = [(tabFrom + tabTo) / 2, 3, tabTo - tabFrom];
  for (const [cx, cy, w, h] of [[0, tabAt, tabLong, tabShort], [0, -tabAt, tabLong, tabShort], [tabAt, 0, tabShort, tabLong], [-tabAt, 0, tabShort, tabLong]]) {
    shapes.push({ d: rect(cx, cy, w, h, 0.1 / Math.min(w, h)), className: TAB });
  }
  for (let k = -1; k <= 1; k++) {
    const sides: [Vec, Vec, number, number, boolean][] = [
      [[k, 1, 1], [0, 0, 1], k, off, false],
      [[k, 1, -1], [0, 0, -1], k, -off, false],
      [[1, 1, k], [1, 0, 0], off, k, true],
      [[-1, 1, k], [-1, 0, 0], -off, k, true],
    ];
    for (const [pos, n, cx, cy, vertical] of sides) {
      const s = stickerAt(state, pos, n);
      const w = vertical ? strip : SCALE;
      const h = vertical ? SCALE : strip;
      shapes.push(stickerShape(rect(cx, cy, w, h, (RADIUS / Math.max(w, h)) * 0.9), s, shown(s), colours));
    }
  }
  return <Shapes shapes={shapes} half={2.4} className={className} label={label} />;
}
