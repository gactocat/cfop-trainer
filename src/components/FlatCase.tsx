'use client';

// The lists' cases drawn as flat SVG in the app's colours and shapes (the 3D
// cubes' look, cube-look.ts, without its light and raised stickers, read at
// a glance at a small size): the cube's outline rounded, rounded stickers
// with thin gaps, a zinc body. No WebGL, so a list draws every case at once. The
// body and the ignored stickers take the theme's colours from classes, so a
// theme change needs no drawing again; in the light theme the body is zinc-500
// and the ignored stickers lighter than it, so a white sticker reads as a
// shape on a card.

import { useEffect } from 'react';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import {
  apply as applyAlg, faceAxes, FLAT_HALF, FLAT_STICKER, playerProjector, roundedHull, roundedSquare, solved, stickerAt, toPath,
  type Face, type Sticker, type Vec,
} from '@/lib/flat-cube';
import { DEFAULT_HOLDING, FACE_COLOUR, holdingFrame, type CubeHolding } from '@/lib/smart-cube/holding';
import { LIT_BODY, LIT_EDGE, LIT_FACES, LIT_IGNORED, LIT_SEAM, litColour, litGeometry } from '@/lib/lit-cube';
import { LEDGE_RIM_OF_GAP, roundedRect, stripLedge } from '@/lib/ll-strip-ledge';

/**
 * Each face's colour, the cube held this way: the case is worked out in the
 * app's orientation (yellow up, blue front), whose faces then take the
 * holding's colours (yellow-blue draws them as they are).
 */
function palette(holding: CubeHolding): Record<Face, string> {
  const frame = holdingFrame(holding);
  return Object.fromEntries((['U', 'D', 'F', 'B', 'R', 'L'] as const).map((face) => [face, STICKER_COLOURS[FACE_COLOUR[frame[face]]]])) as Record<Face, string>;
}

const { size: SCALE, radius: RADIUS } = FLAT_STICKER;
const BODY = 'fill-zinc-500 dark:fill-zinc-700';
const IGNORED = 'fill-[#babac1] dark:fill-zinc-500';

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

const VISIBLE: Vec[] = [[0, 1, 0], [0, 0, 1], [1, 0, 0]];

const F2L_HALF = FLAT_HALF;
/** The cube's corners. */
const CORNERS: Vec[] = [-1.5, 1.5].flatMap((x) => [-1.5, 1.5].flatMap((y) => [-1.5, 1.5].map((z): Vec => [x, y, z])));

/**
 * An F2L case as the list shows it: three faces from the front right, the
 * last layer grey. `setup` is in the app's orientation (yellow up, blue
 * front), as cubing.js's after its `x2`; the cube is drawn held `holding`,
 * in the 3D player's view (playerProjector).
 */
export function FlatF2LCase({ setup, holding = DEFAULT_HOLDING, className, label, onFail, lit = false }: {
  setup: string; holding?: CubeHolding; className?: string; label: string; onFail: () => void;
  /** In the 3D cubes' light (lib/lit-cube.ts), as a case's page shows it until its 3D cube is drawn. */
  lit?: boolean;
}) {
  const state = useCase(setup, onFail);
  if (!state) return null;
  const colours = palette(holding);
  if (lit) return <LitF2L state={state} colours={colours} className={className} label={label} />;
  const project = playerProjector(F2L_HALF);
  // The player's pieces are rounded a little (cube-look.ts), its outline as well.
  const shapes: Shape[] = [{ d: roundedHull(CORNERS.map(project), 0.07), className: BODY }];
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
  return <Shapes shapes={shapes} half={F2L_HALF} className={className} label={label} />;
}

/** The same case in the 3D cubes' light. */
function LitF2L({ state, colours, className, label }: { state: Sticker[]; colours: Record<Face, string>; className?: string; label: string }) {
  const { outline, body, edges, stickers, rims } = litGeometry();
  return (
    <svg viewBox={`${-F2L_HALF} ${-F2L_HALF} ${2 * F2L_HALF} ${2 * F2L_HALF}`} className={className} data-lit=""
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      <path d={outline} className={LIT_SEAM} />
      {LIT_FACES.map(([face]) => <path key={face} d={body[face]} className={LIT_BODY[face]} />)}
      <path d={edges} fill="none" strokeWidth={0.024} strokeLinecap="round" className={LIT_EDGE} />
      {stickers.map(({ face, pos, normal, d }, i) => {
        const sticker = stickerAt(state, pos, normal);
        return sticker.ll ? <path key={i} d={d} className={LIT_IGNORED[face]} /> : <path key={i} d={d} fill={litColour(face, colours[sticker.face])} />;
      })}
      {rims.map(({ d, stroke, opacity }, i) => <path key={`rim${i}`} d={d} fill="none" stroke={stroke} strokeOpacity={opacity} strokeWidth={0.018} strokeLinecap="round" />)}
    </svg>
  );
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
  // The side stickers are thinner and just outside the top face. In the dark
  // theme they float beside the body; in the light theme they sit on a cross
  // of body whose rim is one width all round (lib/ll-strip-ledge.ts), so a
  // white one shows its edge.
  const strip = 0.42;
  const ledge = stripLedge({ length: 1 + SCALE / 2, rim: (1 - SCALE) * LEDGE_RIM_OF_GAP, strip, stripRadius: 0.12 });
  const shapes: Shape[] = [
    { d: rect(0, 0, 3.2, 3.2, 0.12), className: `${BODY} hidden dark:inline` },
    { d: ledge.path, className: 'fill-zinc-500 dark:hidden' },
  ];
  // The top face: x across, front at the bottom.
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const s = stickerAt(state, [i, 1, j], [0, 1, 0]);
    shapes.push(stickerShape(rect(i, j, SCALE, SCALE, RADIUS / SCALE), s, shown(s), colours));
  }
  const off = 1.62 + strip / 2;
  const sides = (k: number, off: number): [Vec, Vec, number, number, boolean][] => [
    [[k, 1, 1], [0, 0, 1], k, off, false],
    [[k, 1, -1], [0, 0, -1], k, -off, false],
    [[1, 1, k], [1, 0, 0], off, k, true],
    [[-1, 1, k], [-1, 0, 0], -off, k, true],
  ];
  const lightOff = ledge.inner + strip / 2;
  for (let k = -1; k <= 1; k++) {
    for (const [pos, n, cx, cy, vertical] of sides(k, off)) {
      const s = stickerAt(state, pos, n);
      const w = vertical ? strip : SCALE;
      const h = vertical ? SCALE : strip;
      const shape = stickerShape(rect(cx, cy, w, h, (RADIUS / Math.max(w, h)) * 0.9), s, shown(s), colours);
      shapes.push({ ...shape, className: `${shape.className ?? ''} hidden dark:inline` });
    }
    for (const [pos, n, cx, cy, vertical] of sides(k, lightOff)) {
      const s = stickerAt(state, pos, n);
      const [hw, hh] = vertical ? [strip / 2, SCALE / 2] : [SCALE / 2, strip / 2];
      const shape = stickerShape(roundedRect(cx - hw, cy - hh, cx + hw, cy + hh, 0.12), s, shown(s), colours);
      shapes.push({ ...shape, className: `${shape.className ?? ''} dark:hidden` });
    }
  }
  return <Shapes shapes={shapes} half={2.4} className={className} label={label} />;
}
