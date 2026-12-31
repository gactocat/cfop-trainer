import type { StageRange } from '@/lib/solve/solve-analysis';
import type { SolveRecordsOrder } from '@/lib/solve-records-view-store';
import { solvePageOf } from '@/lib/solve/solve-pages';
import { statsPath } from '@/lib/stats-pages';

// Which Stats Full Solve's list and its solves lead back to: the one under the
// solve while the solve is kept behind them (it was opened from there, and no
// page outside the solve since), else /stats. Known in memory only, as the
// kept solve is: a page loaded anew has neither.
let underSolve = false;

/** The page shown is another one (the header tells). */
export function noteSolvePage(pathname: string) {
  const page = solvePageOf(pathname);
  if (page?.kind === 'stats') underSolve = true;
  else if (page?.mode !== 'cfop') underSolve = false;
}

/** The Stats behind Full Solve's list, or behind a solve opened from Stats' card of solves in `order`. */
export const statsBehind = (order?: SolveRecordsOrder, range?: StageRange) => statsPath(underSolve ? 'solve' : 'home', range, order);
