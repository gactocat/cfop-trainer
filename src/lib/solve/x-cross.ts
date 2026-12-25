// An XCross: the cross ended on the same turn as one F2L pair or more, so
// that turn put them all in (XX and XXX for two and three). Told only
// for a Full Solve whose first two layers went pair by pair: a solve made a
// layer at a time or with Roux has no pair to have made with its cross. All
// four at once is not told: it is a Roux solve that had its first two layers
// before its last corners by chance, and so is read as CFOP (roux-method.ts;
// all seven such of 1500 were so).
// Whether it was planned the turns cannot say: a pair falls in with the
// cross by luck about once in a hundred solves, and it is an XCross then
// too, as a skip is a skip.
//
// Pure and light, so the top page's advice can read it; read on display
// from the turns, nothing stored. See scripts/verify-x-cross-zbll.mts.

import { readModeRecord } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';

/** By how many pairs went in with the cross, as shown and the same in every language (the cross drill's name for one). */
export const X_CROSSES = ['XCross', 'XXCross', 'XXXCross'] as const;
export type XCross = (typeof X_CROSSES)[number];

/** The XCross a recorded cube solve began with; null for a cross alone. */
export function recordXCross(record: SolveRecord): XCross | null {
  if (record.event !== 'cfop') return null;
  const reading = readModeRecord(record);
  if (!reading || reading.roux || reading.layers) return null;
  // Of a solve stopped before its last pair nothing says how the pairs were made.
  const [cross, ...pairs] = reading.split.ends.slice(0, 5);
  if (pairs.length < 4 || cross < 0) return null;
  const made = pairs.filter((end) => end === cross).length;
  return X_CROSSES[made - 1] ?? null;
}
