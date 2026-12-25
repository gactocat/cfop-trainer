// A ZBLL: the last layer, its edges already up, solved by one algorithm in
// place of OLL and PLL. Read from the OLL stage (which then ends solved but
// for an AUF), and named by how the corners were turned ("ZBLL T"), not by
// which of the 472 cases it was.
//
// An OLL followed by a PLL skip ends the same way, so a last layer is a
// ZBLL only when
// - the case had every edge up and some corner not (OLL 21 to 27);
// - the PLL was a skip;
// - it was made in one go: the first two layers were not whole again on the
//   way. A beginner's last layer with the corners twisted last always ends
//   without a PLL, and two Sunes in a row can: both put the two layers back
//   between their algorithms;
// - its turns were none of the case's OLL algorithms, nor a COLL's (which
//   skips the edges left to it once in twelve).
// In doubt it is an OLL: about a quarter of the ZBLL algorithms listed on
// SpeedCubeDB are read as one by the last two.
//
// Pure, see scripts/verify-x-cross-zbll.mts.

import { COLL_ALGORITHMS, EDGES_UP_SETS, type EdgesUpSet } from '@/data/coll-algorithms';
import type { CubeState, Face } from '@/lib/smart-cube/cube-state';
import type { Frame } from '@/lib/smart-cube/holding';
import { cfopLevel, OPPOSITE } from '@/lib/solve/cfop-split';
import { matchedAlgorithm, matchedOf } from '@/lib/solve/known-algorithm';
import { begunDone } from '@/lib/solve/stage-skips';
import type { OLLId } from '@/types/oll';

/** A ZBLL's name, as shown and the same in every language. */
export type ZbllId = `ZBLL ${EdgesUpSet}`;
export const isZbll = (id: string): id is ZbllId => id.startsWith('ZBLL ');

const SETS = new Map<OLLId, EdgesUpSet>(EDGES_UP_SETS.map((set, i) => [`OLL-${21 + i}` as OLLId, set]));

/** The OLL case a ZBLL began as. */
export const zbllOll = (zbll: ZbllId): OLLId => `OLL-${21 + EDGES_UP_SETS.indexOf(zbll.slice(5) as EdgesUpSet)}` as OLLId;

/**
 * The ZBLL an OLL stage was: `id` the OLL case it began as, `turns` its
 * turns and `states` the cube after each, with the cross on cube face
 * `cross` (`frame`, any way of holding the cube); null for an OLL.
 */
export function zbllOf(id: OLLId, turns: readonly { face: Face; amount: 1 | 3 }[], states: readonly CubeState[], cross: Face, frame: Frame): ZbllId | null {
  const set = SETS.get(id);
  if (!set || turns.length === 0 || !begunDone('pll', states[states.length - 1], cross)) return null;
  const top = OPPOSITE[cross];
  const first = turns.findIndex((t) => t.face !== top);
  const last = turns.findLastIndex((t) => t.face !== top);
  if (states.slice(first, last).some((s) => cfopLevel(s, cross) >= 5)) return null;
  if (matchedAlgorithm(turns, frame, cross, 'oll', id) || matchedOf(turns, frame, cross, COLL_ALGORITHMS[set])) return null;
  return `ZBLL ${set}`;
}
