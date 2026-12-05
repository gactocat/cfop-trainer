// Which case a recorded cube solve met at its last F2L pair, OLL and PLL,
// read from the cube as each stage began, so a case is named as the app's
// lists name it (F2L 37, OLL 27, H Perm). A stage begun already done is a
// skip: the four pairs in for F2L4, the last layer oriented for OLL, the
// cube solved but for an AUF for PLL. Pure, see
// scripts/verify-cfop-solver.mts.
//
// OLL and PLL are matched against the app's algorithms for every case (each
// after an AUF, as the developer cube's solver picks them). The last pair
// is matched by where its pieces are: with the cross and three pairs in,
// its corner and edge are each in the top layer or its own slot, and turned
// about the vertical to put the slot at front-right and with an AUF, they
// stand as one of the 41 cases' setups leaves them (or solved).

import { F2L_DEFINITIONS } from '@/data/f2l-definitions';
import { getOLLDefinition } from '@/data/oll-definitions';
import { PLL_DEFINITIONS } from '@/data/pll-definitions';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { rotationNeutral } from '@/lib/cube-rotation';
import { applyTurn, SOLVED, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { colourFrame, FACE_COLOUR, type Frame } from '@/lib/smart-cube/holding';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import { cfopLevel, OPPOSITE, slotPieces } from '@/lib/solve/cfop-split';
import { recordStageStarts } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { caseByAlgorithm, solvedButFor } from '@/lib/solver/cfop-solver';
import { F2L_IDS, type F2LId } from '@/types/f2l';
import { OLL_IDS, type OLLId } from '@/types/oll';
import { PLL_IDS, type PllId } from '@/types/pll';

export type StageCase =
  | { stage: 'f2l4'; id: F2LId }
  | { stage: 'oll'; id: OLLId }
  | { stage: 'pll'; id: PllId }
  | { stage: 'f2l4' | 'oll' | 'pll'; skip: true };

/** The stages a case is named for. */
export type CaseStage = StageCase['stage'];
export const isCaseStage = (stage: string): stage is CaseStage => stage === 'f2l4' || stage === 'oll' || stage === 'pll';

/** A case's name as the app's lists give it (F2L 37, OLL 27, H Perm), the same in every language. */
export function stageCaseName(met: Exclude<StageCase, { skip: true }>): string {
  if (met.stage === 'f2l4') return `F2L ${F2L_DEFINITIONS[met.id].number}`;
  return met.stage === 'oll' ? getOLLDefinition(met.id)?.name ?? met.id : PLL_DEFINITIONS[met.id].name;
}

/** A case's page in the app. */
export const stageCaseHref = (met: Exclude<StageCase, { skip: true }>) => `/${met.stage === 'f2l4' ? 'f2l' : met.stage}/${met.id}`;

const OLL_CASES = OLL_IDS.map((id) => OLL_PRESET_ALGORITHMS[id] ?? []);
const PLL_CASES = PLL_IDS.map((id) => PRESET_ALGORITHMS[id] ?? []);
const SIDES = ['F', 'R', 'B', 'L', 'U', 'D'] as const;

/** Held with the cross at the bottom and `front` in front. */
const crossDown = (cross: Face, front: Face): Frame => colourFrame({ top: FACE_COLOUR[OPPOSITE[cross]], front: FACE_COLOUR[front] })!;

/** Held with the cross at the bottom (any side in front): the algorithms are read from it. */
function crossDownFrame(cross: Face): Frame {
  const top = OPPOSITE[cross];
  return crossDown(cross, SIDES.find((f) => f !== cross && f !== top)!);
}

/** Where a piece is and how it is turned. */
type Spot = readonly [at: number, twist: number];

const cornerSpot = (s: CubeState, corner: number): Spot => {
  const at = s.cp.indexOf(corner);
  return [at, s.co[at]];
};
const edgeSpot = (s: CubeState, edge: number): Spot => {
  const at = s.ep.indexOf(edge);
  return [at, s.eo[at]];
};
const spotKey = (corner: Spot, edge: Spot) => `${corner.join('.')}/${edge.join('.')}`;

// Per frame (the slot at its front-right), where each case's setup leaves the slot's corner and edge.
const caseSpots = new Map<string, Map<string, F2LId>>();

function spotsFor(frame: Frame, corner: number, edge: number): Map<string, F2LId> {
  const key = `${frame.U}${frame.F}`;
  let spots = caseSpots.get(key);
  if (!spots) {
    spots = new Map();
    for (const id of F2L_IDS) {
      const plan = planSetup(rotationNeutral(F2L_DEFINITIONS[id].setupAlg), frame);
      if (!plan) continue;
      const s = applyPlan(SOLVED, plan);
      spots.set(spotKey(cornerSpot(s, corner), edgeSpot(s, edge)), id);
    }
    caseSpots.set(key, spots);
  }
  return spots;
}

/**
 * The F2L case of the last pair: a cube with the cross on `cross` and three
 * of its pairs in. Null when it has fewer pairs in, or (it would be a bug)
 * when the pair stands as no case does.
 */
export function lastSlotCaseOf(state: CubeState, cross: Face): StageCase | null {
  const level = cfopLevel(state, cross);
  if (level >= 5) return { stage: 'f2l4', skip: true };
  if (level !== 4) return null;
  const open = slotPieces(cross).slots.find(({ corner, edge }) =>
    state.cp[corner] !== corner || state.co[corner] !== 0 || state.ep[edge] !== edge || state.eo[edge] !== 0);
  if (!open) return null;
  // The way of holding it (cross down) that puts this slot at front-right: its corner at DFR.
  const top = OPPOSITE[cross];
  const frame = SIDES.filter((f) => f !== cross && f !== top).map((f) => crossDown(cross, f))
    .find((fr) => cornerIn(open.corner, [cross, fr.F, fr.R]));
  if (!frame) return null;
  const spots = spotsFor(frame, open.corner, open.edge);
  for (let n = 0; n < 4; n++) {
    const s = n ? applyTurn(state, top, n) : state;
    const id = spots.get(spotKey(cornerSpot(s, open.corner), edgeSpot(s, open.edge)));
    if (id) return { stage: 'f2l4', id };
  }
  return null;
}

// The faces of each corner, as in cube-state.ts.
const CORNER_FACES: Face[][] = [['U', 'R', 'F'], ['U', 'F', 'L'], ['U', 'L', 'B'], ['U', 'B', 'R'], ['D', 'F', 'R'], ['D', 'L', 'F'], ['D', 'B', 'L'], ['D', 'R', 'B']];
const cornerIn = (corner: number, faces: readonly Face[]) => faces.every((f) => CORNER_FACES[corner].includes(f));

/** The OLL case of a cube whose first two layers are done around `cross`; null when none fits. */
export function ollCaseOf(state: CubeState, cross: Face): StageCase | null {
  const oriented = (s: CubeState) => cfopLevel(s, cross) >= 6;
  if (oriented(state)) return { stage: 'oll', skip: true };
  const i = caseByAlgorithm(state, OLL_CASES, crossDownFrame(cross), oriented);
  return i === null ? null : { stage: 'oll', id: OLL_IDS[i] };
}

/** The PLL case of a cube whose last layer is oriented, its cross on `cross`; null when none fits. */
export function pllCaseOf(state: CubeState, cross: Face): StageCase | null {
  const top = OPPOSITE[cross];
  const solved = (s: CubeState) => solvedButFor(s, top);
  if (solved(state)) return { stage: 'pll', skip: true };
  const i = caseByAlgorithm(state, PLL_CASES, crossDownFrame(cross), solved);
  return i === null ? null : { stage: 'pll', id: PLL_IDS[i] };
}

/** The last pair's, OLL and PLL cases of a recorded cube solve, for the stages it has; none for a solve that cannot be replayed. */
export function recordStageCases(record: SolveRecord): Partial<Record<CaseStage, StageCase>> {
  const read = recordStageStarts(record);
  if (!read) return {};
  const { cross, starts } = read;
  const f2l4 = starts.f2l4 && lastSlotCaseOf(starts.f2l4, cross);
  const oll = starts.oll && ollCaseOf(starts.oll, cross);
  const pll = starts.pll && pllCaseOf(starts.pll, cross);
  return { ...(f2l4 ? { f2l4 } : {}), ...(oll ? { oll } : {}), ...(pll ? { pll } : {}) };
}
