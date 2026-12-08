// The Stats page: /stats, Full Solve's figures. Opened from Full Solve's
// records it carries from=records, so the header's back leads there (else
// to the top page).

/** The query key naming where the page was opened from. */
export const STATS_FROM_PARAM = 'from';

export const statsPath = (from?: 'records') => `/stats${from ? `?${STATS_FROM_PARAM}=${from}` : ''}`;
