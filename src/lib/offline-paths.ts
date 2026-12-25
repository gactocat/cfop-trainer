import { randomPracticePath } from '@/lib/practice-pages';
import { SOLVE_MODE, SOLVE_MODES } from '@/lib/solve/solve-modes';

/** The pages kept for offline use, the likeliest first (lib/offline-pages.ts): in the reader's language where there is a copy. */
export const OFFLINE_PATHS: readonly string[] = [
  '/', ...SOLVE_MODES.map((mode) => SOLVE_MODE[mode].href), '/pll', '/oll', '/f2l',
  ...(['pll', 'oll', 'f2l'] as const).map(randomPracticePath),
];
