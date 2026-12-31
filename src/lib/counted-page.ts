// A page's address as page views and the rest of analytics count it: Stats
// under Full Solve (/solve/cfop/stats, also in a language's folder) is the
// page at /stats, and a shared solve's is /s without what names the solve.
// Pure, see scripts/verify-stats-cases.mts.

import { PATH_SEGMENTS } from '@/i18n/path-locales';
import { withoutShareLinkIds } from '@/lib/share-link/share-link';
import { SOLVE_STATS_PATH } from '@/lib/solve/solve-pages';

const UNDER_SOLVE = new RegExp(`^(https?://[^/?#]+)?(?:/(?:${Object.values(PATH_SEGMENTS).join('|')}))?${SOLVE_STATS_PATH}/?(?=[?#]|$)`);

/** `address`: a URL or a path. */
export const countedPage = (address: string) => withoutShareLinkIds(address.replace(UNDER_SOLVE, '$1/stats'));
