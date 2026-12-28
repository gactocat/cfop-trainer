// What the share image's card stands on: a plain colour with the cube's
// colours washed faintly into it. The App Store's images stand on the same
// one (scripts/store-promo-layout.mts), so both read it from here.
import { STICKER_COLOURS } from '@/lib/cube-colors';
import type { CubeColour } from '@/lib/smart-cube/holding';

/** How strong the washes are, and the colour under them. */
export const BACKDROPS = {
  dark: { wash: 1, backdrop: '#0d0d10' },
  light: { wash: 0.55, backdrop: '#f3f3f5' },
} as const;

/** Each colour's wash: how strong in the middle, dark and light. */
export const WASHES = {
  blue: { dark: 0.32, light: 0.32 }, red: { dark: 0.26, light: 0.26 }, orange: { dark: 0.22, light: 0.22 },
  yellow: { dark: 0.18, light: 0.3 }, green: { dark: 0.3, light: 0.3 },
} as const satisfies Partial<Record<CubeColour, { dark: number; light: number }>>;

/** A sticker's colour as rgba at `a`. */
function sticker(colour: CubeColour, a: number) {
  const hex = STICKER_COLOURS[colour].replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r},${g},${b},${a})`;
}

/** One colour's wash, a circle round `where` that is gone at `reach` (CSS lengths). */
export const washOf = (colour: CubeColour, where: string, a: number, reach: string) =>
  `radial-gradient(circle at ${where}, ${sticker(colour, a)} 0%, ${sticker(colour, 0)} ${reach})`;

/** The share image's own: a colour in each corner and one at the right edge. */
export function backdropWash(theme: keyof typeof BACKDROPS) {
  const at = (colour: keyof typeof WASHES, where: string, reach: number) =>
    washOf(colour, where, WASHES[colour][theme] * BACKDROPS[theme].wash, `${reach}%`);
  return [at('blue', '8% 10%', 42), at('red', '92% 8%', 40), at('orange', '96% 60%', 38), at('yellow', '70% 98%', 40), at('green', '10% 92%', 42)].join(', ');
}
