// The cubes' look, chosen in developer mode to try other drawings in the app
// (developer note 7aad804a): `now` is cubing.js's own, as everyone sees it;
// the others draw the lists' cases as flat SVG (components/FlatCase.tsx) and
// restyle the 3D cubes (cube-look-3d.ts), both loaded only once one is chosen.
//
// A: rounded stickers on a pale body. A1: each piece a rounded box. A2: pieces
// a little rounded, thin gaps. A3: no body, the stickers alone.
export const CUBE_LOOKS = ['now', 'A', 'A1', 'A2', 'A3'] as const;
export type CubeLook = (typeof CUBE_LOOKS)[number];

export const isCubeLook = (value: unknown): value is CubeLook => typeof value === 'string' && (CUBE_LOOKS as readonly string[]).includes(value);

// The look shown now: the chosen one while developer mode is on (set by
// DevMode), else `now`.
let shown: CubeLook = 'now';
const listeners = new Set<() => void>();

export const getShownCubeLook = (): CubeLook => shown;
export const getShownCubeLookServer = (): CubeLook => 'now';

export function subscribeShownCubeLook(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setShownCubeLook(next: CubeLook) {
  if (next === shown) return;
  shown = next;
  listeners.forEach((listener) => listener());
}
