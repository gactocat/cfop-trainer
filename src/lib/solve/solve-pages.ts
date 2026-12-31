// A kind of solve's pages: its solve (/solve/cfop), its records
// (/solve/cfop/records) and one solve of them
// (/solve/cfop/records/detail?id=<record id>). Full Solve has Stats under it
// too (/solve/cfop/stats: the page at /stats, as the solve opens it). All are prerendered (the iOS
// export included), so the solve goes in the query rather than the path.
// The solve page stays on screen behind the others (its layout), so going
// back to it finds the scramble, the result and the cube as left. The
// stages' pages that were under the result and under a solve's page
// (/solve/cfop/stage, /solve/cfop/records/detail/stage) now redirect to the
// solve's page (next.config.ts).
// Pure, see scripts/verify-solve-modes.mts.

import { modeOfSlug, SOLVE_MODE, type SolveMode } from '@/lib/solve/solve-modes';

/** The query key naming the solve shown (its record id). */
export const RECORD_PARAM = 'id';

export const solveRecordsPath = (mode: SolveMode) => `${SOLVE_MODE[mode].href}/records`;
export const solveRecordPath = (mode: SolveMode, id: string) => `${solveRecordsPath(mode)}/detail?${RECORD_PARAM}=${encodeURIComponent(id)}`;

/** Stats as Full Solve opens it. Its own address is /stats. */
export const SOLVE_STATS_PATH = `${SOLVE_MODE.cfop.href}/stats`;

export interface SolvePage {
  mode: SolveMode;
  kind: 'solve' | 'records' | 'record' | 'stats';
}

/** The solve page at `pathname` (the iOS export's trailing slash too), or null for any other page. */
export function solvePageOf(pathname: string): SolvePage | null {
  const [first, slug, ...rest] = pathname.split('/').filter(Boolean);
  const mode = first === 'solve' && slug ? modeOfSlug(slug) : null;
  if (!mode) return null;
  const sub = rest.join('/');
  const kind = sub === '' ? 'solve' : sub === 'records' ? 'records' : sub === 'records/detail' ? 'record' : sub === 'stats' && mode === 'cfop' ? 'stats' : null;
  return kind && { mode, kind };
}
