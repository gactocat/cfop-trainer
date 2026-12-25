// The address of a shared link's card image. A card is kept for a year
// (`immutable`), by the CDN, browsers and the sites that show it, so the
// address carries a version of how cards are drawn: a hash next.config.ts
// takes of the drawing's own files at each build. A changed drawing is a
// new address, and nobody is given the old picture for it. A request with
// no version or another (an app's from before) is led to this one
// (handleSolveCard).

import { SOLVE_LINK_PARAM } from '@/lib/solve/solve-link';

export const CARD_VERSION = process.env.SOLVE_CARD_VERSION ?? '';
export const CARD_VERSION_PARAM = 'v';

/** The card image of the solve or attempt in a link's `data`. */
export const solveCardPath = (data: string) => `/api/solve-card?${SOLVE_LINK_PARAM}=${data}&${CARD_VERSION_PARAM}=${CARD_VERSION}`;
