import { SOLVE_MODE, SOLVE_MODES } from '@/lib/solve/solve-modes';
import { F2L_IDS } from '@/types/f2l';
import { OLL_IDS } from '@/types/oll';
import { PLL_IDS } from '@/types/pll';

/**
 * The pages to be found by search, for /sitemap.xml: the top page, the three
 * lists, every case, the solves and the public pages. The others hold
 * someone's own data and say noindex (lib/page-metadata.ts).
 */
export function indexedPaths(): string[] {
  const cases = (practice: string, ids: readonly string[]) => ids.map((id) => `/${practice}/${encodeURIComponent(id)}`);
  return [
    '/',
    '/pll', '/oll', '/f2l',
    ...cases('pll', PLL_IDS), ...cases('oll', OLL_IDS), ...cases('f2l', F2L_IDS),
    ...SOLVE_MODES.map((mode) => SOLVE_MODE[mode].href),
    '/privacy', '/support', '/delete-account',
  ];
}
