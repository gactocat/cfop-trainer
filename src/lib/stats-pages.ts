// The Stats page: /stats?mode=cfop, one kind of solve's figures. Opened
// from a kind's records it carries from=records, so the header's back leads
// there (else to the top page).

import type { SolveMode } from '@/lib/solve/solve-modes';

/** The query key naming the kind of solve shown, and where the page was opened from. */
export const STATS_MODE_PARAM = 'mode';
export const STATS_FROM_PARAM = 'from';

export const statsPath = (mode: SolveMode, from?: 'records') =>
  `/stats?${STATS_MODE_PARAM}=${mode}${from ? `&${STATS_FROM_PARAM}=${from}` : ''}`;
