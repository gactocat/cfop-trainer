// A kind of solve's pages: its solve (/solve/cfop), its records
// (/solve/cfop/records), one solve of them
// (/solve/cfop/records/detail?id=<record id>), and one stage of a cube
// solve, under the result (/solve/cfop/stage?id=<record id>&stage=f2l1) or
// under the solve's page (/solve/cfop/records/detail/stage?id=…&stage=…).
// All are prerendered (the iOS export included), so the solve and the
// stage go in the query rather than the path. The solve page stays on
// screen behind the others (its layout), so going back to it finds the
// scramble, the result and the cube as left.
// Pure, see scripts/verify-solve-modes.mts.

import { CFOP_STAGES, type CfopStage } from '@/lib/solve/cfop-split';
import { modeOfSlug, SOLVE_MODE, type SolveMode } from '@/lib/solve/solve-modes';

/** The query key naming the solve shown (its record id). */
export const RECORD_PARAM = 'id';
/** The query key naming the stage shown. */
export const STAGE_PARAM = 'stage';

export const solveRecordsPath = (mode: SolveMode) => `${SOLVE_MODE[mode].href}/records`;
export const solveRecordPath = (mode: SolveMode, id: string) => `${solveRecordsPath(mode)}/detail?${RECORD_PARAM}=${encodeURIComponent(id)}`;

/** Where a stage's page sits: under the result (the solve page) or under the solve's page in the records. */
export type StageFrom = 'result' | 'record';

/** One stage of a solve, a page under the result or under the solve's page. */
export function solveStagePath(mode: SolveMode, id: string, stage: CfopStage, from: StageFrom): string {
  const base = from === 'result' ? SOLVE_MODE[mode].href : `${solveRecordsPath(mode)}/detail`;
  return `${base}/stage?${RECORD_PARAM}=${encodeURIComponent(id)}&${STAGE_PARAM}=${stage}`;
}

/** The stage named in a query, or null. */
export const stageOf = (value: string | null): CfopStage | null => (CFOP_STAGES as readonly (string | null)[]).includes(value) ? value as CfopStage : null;

export type SolvePage = { mode: SolveMode; kind: 'solve' | 'records' | 'record' } | { mode: SolveMode; kind: 'stage'; from: StageFrom };

/** The solve page at `pathname` (the iOS export's trailing slash too), or null for any other page. */
export function solvePageOf(pathname: string): SolvePage | null {
  const [first, slug, ...rest] = pathname.split('/').filter(Boolean);
  const mode = first === 'solve' && slug ? modeOfSlug(slug) : null;
  if (!mode) return null;
  const sub = rest.join('/');
  if (sub === 'stage') return { mode, kind: 'stage', from: 'result' };
  if (sub === 'records/detail/stage') return { mode, kind: 'stage', from: 'record' };
  const kind = sub === '' ? 'solve' : sub === 'records' ? 'records' : sub === 'records/detail' ? 'record' : null;
  return kind && { mode, kind };
}
