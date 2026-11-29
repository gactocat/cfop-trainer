// Which OLL and PLL case a recorded cube solve met: the cube as each stage
// began, matched against the app's algorithms for every case (each after
// an AUF, as the developer cube's solver picks them), so a case is named as
// the app's lists name it (OLL 27, H Perm). A stage begun already done is a
// skip: the last layer oriented for OLL, the cube solved but for an AUF for
// PLL. Pure, see scripts/verify-cfop-solver.mts.

import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import type { CubeState, Face } from '@/lib/smart-cube/cube-state';
import { colourFrame, FACE_COLOUR, type Frame } from '@/lib/smart-cube/holding';
import { cfopLevel, OPPOSITE } from '@/lib/solve/cfop-split';
import { recordStageStarts } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { caseByAlgorithm, solvedButFor } from '@/lib/solver/cfop-solver';
import { OLL_IDS, type OLLId } from '@/types/oll';
import { PLL_IDS, type PllId } from '@/types/pll';

export type LastLayerCase =
  | { stage: 'oll'; id: OLLId }
  | { stage: 'pll'; id: PllId }
  | { stage: 'oll' | 'pll'; skip: true };

const OLL_CASES = OLL_IDS.map((id) => OLL_PRESET_ALGORITHMS[id] ?? []);
const PLL_CASES = PLL_IDS.map((id) => PRESET_ALGORITHMS[id] ?? []);

/** Held with the cross at the bottom (any side in front): the algorithms are read from it. */
function crossDownFrame(cross: Face): Frame {
  const top = OPPOSITE[cross];
  const front = (['F', 'R', 'B', 'L', 'U', 'D'] as const).find((f) => f !== cross && f !== top)!;
  return colourFrame({ top: FACE_COLOUR[top], front: FACE_COLOUR[front] })!;
}

/** The OLL case of a cube whose first two layers are done around `cross`; null when none fits. */
export function ollCaseOf(state: CubeState, cross: Face): LastLayerCase | null {
  const oriented = (s: CubeState) => cfopLevel(s, cross) >= 6;
  if (oriented(state)) return { stage: 'oll', skip: true };
  const i = caseByAlgorithm(state, OLL_CASES, crossDownFrame(cross), oriented);
  return i === null ? null : { stage: 'oll', id: OLL_IDS[i] };
}

/** The PLL case of a cube whose last layer is oriented, its cross on `cross`; null when none fits. */
export function pllCaseOf(state: CubeState, cross: Face): LastLayerCase | null {
  const top = OPPOSITE[cross];
  const solved = (s: CubeState) => solvedButFor(s, top);
  if (solved(state)) return { stage: 'pll', skip: true };
  const i = caseByAlgorithm(state, PLL_CASES, crossDownFrame(cross), solved);
  return i === null ? null : { stage: 'pll', id: PLL_IDS[i] };
}

/** The OLL and PLL cases of a recorded cube solve, for the stages it has; none for a solve that cannot be replayed. */
export function recordLastLayerCases(record: SolveRecord): { oll?: LastLayerCase; pll?: LastLayerCase } {
  const read = recordStageStarts(record);
  if (!read) return {};
  const { cross, starts } = read;
  const oll = starts.oll && ollCaseOf(starts.oll, cross);
  const pll = starts.pll && pllCaseOf(starts.pll, cross);
  return { ...(oll ? { oll } : {}), ...(pll ? { pll } : {}) };
}
