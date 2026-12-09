// Which case a recorded cube solve met at its F2L pairs, OLL and PLL, read
// from the cube as each stage began, so a case is named as the app's lists
// name it (F2L 37, OLL 27, H Perm). A stage begun already done is a skip:
// the four pairs in for F2L4, the last layer oriented for OLL, the cube
// solved but for an AUF for PLL. Pure, see scripts/verify-cfop-solver.mts.
//
// OLL and PLL are matched against the app's algorithms for every case (each
// after an AUF, as the developer cube's solver picks them). A pair is
// matched by where its pieces are: when its corner and edge are each in the
// top layer or its own slot, turned about the vertical to put the slot at
// front-right and with an AUF, they stand as one of the 41 cases' setups
// leaves them. The last pair's always are (the other slots are full); an
// earlier pair's only sometimes, and with a piece anywhere else (another
// open slot) it has no case.

import { F2L_DEFINITIONS } from '@/data/f2l-definitions';
import { getOLLDefinition } from '@/data/oll-definitions';
import { PLL_DEFINITIONS } from '@/data/pll-definitions';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { rotationNeutral } from '@/lib/cube-rotation';
import { applyTurn, SOLVED, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { colourFrame, FACE_COLOUR, type Frame } from '@/lib/smart-cube/holding';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import { cfopLevel, CORNER_FACES, EDGE_FACES, facelets, layerFacelets, OPPOSITE, slotPieces } from '@/lib/solve/cfop-split';
import { recordStageStarts } from '@/lib/solve/mode-record';
import { recordStageSlots, type F2LStage } from '@/lib/solve/stage-colours';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { caseByAlgorithm, solvedButFor } from '@/lib/solver/cfop-solver';
import { F2L_IDS, type F2LId } from '@/types/f2l';
import { OLL_IDS, type OLLId } from '@/types/oll';
import { PLL_IDS, type PllId } from '@/types/pll';

export type StageCase =
  | { stage: F2LStage; id: F2LId }
  | { stage: 'oll'; id: OLLId }
  | { stage: 'pll'; id: PllId }
  | { stage: 'f2l4' | 'oll' | 'pll'; skip: true };

/** The stages a case is named for. */
export type CaseStage = StageCase['stage'];
export const isCaseStage = (stage: string): stage is CaseStage => /^f2l[1-4]$/.test(stage) || stage === 'oll' || stage === 'pll';

/** A case's name as the app's lists give it (F2L 37, OLL 27, H Perm), the same in every language. */
export function stageCaseName(met: Exclude<StageCase, { skip: true }>): string {
  if (met.stage === 'oll') return getOLLDefinition(met.id)?.name ?? met.id;
  return met.stage === 'pll' ? PLL_DEFINITIONS[met.id].name : `F2L ${F2L_DEFINITIONS[met.id].number}`;
}

/** A case's page in the app. */
export const stageCaseHref = (met: Exclude<StageCase, { skip: true }>) => `/${met.stage === 'oll' || met.stage === 'pll' ? met.stage : 'f2l'}/${met.id}`;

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
  const id = open && pairCaseOf(state, cross, open);
  return id ? { stage: 'f2l4', id } : null;
}

/**
 * The F2L case of the pair for `slot` (its corner and edge, numbered by their
 * home places) on a cube with the cross on `cross`: null unless the corner
 * and the edge are each in the top layer or that slot, and not both in place.
 */
export function pairCaseOf(state: CubeState, cross: Face, slot: { corner: number; edge: number }): F2LId | null {
  const top = OPPOSITE[cross];
  const [corner, edge] = [cornerSpot(state, slot.corner), edgeSpot(state, slot.edge)];
  const cornerFits = corner[0] === slot.corner || CORNER_FACES[corner[0]].includes(top);
  const edgeFits = edge[0] === slot.edge || EDGE_FACES[edge[0]].includes(top);
  if (!cornerFits || !edgeFits) return null;
  // The way of holding it (cross down) that puts this slot at front-right: its corner at DFR.
  const frame = SIDES.filter((f) => f !== cross && f !== top).map((f) => crossDown(cross, f))
    .find((fr) => cornerIn(slot.corner, [cross, fr.F, fr.R]));
  if (!frame) return null;
  const spots = spotsFor(frame, slot.corner, slot.edge);
  for (let n = 0; n < 4; n++) {
    const s = n ? applyTurn(state, top, n) : state;
    const id = spots.get(spotKey(cornerSpot(s, slot.corner), edgeSpot(s, slot.edge)));
    if (id) return id;
  }
  return null;
}

/**
 * Sample (developer note 54ff7e31): for a pair with no case, which of its
 * pieces sit outside the top layer and its own slot (in another slot).
 */
export function pairStuck(state: CubeState, cross: Face, slot: { corner: number; edge: number }): { corner: boolean; edge: boolean } {
  const top = OPPOSITE[cross];
  const [corner, edge] = [cornerSpot(state, slot.corner), edgeSpot(state, slot.edge)];
  return {
    corner: !(corner[0] === slot.corner || CORNER_FACES[corner[0]].includes(top)),
    edge: !(edge[0] === slot.edge || EDGE_FACES[edge[0]].includes(top)),
  };
}

/** Sample: each F2L1-3 stage with no case, and which of its pieces were in another slot. */
export function recordStuckPairs(record: SolveRecord): Partial<Record<F2LStage, { corner: boolean; edge: boolean }>> {
  const read = recordStageSlots(record);
  if (!read) return {};
  const out: Partial<Record<F2LStage, { corner: boolean; edge: boolean }>> = {};
  for (const stage of ['f2l1', 'f2l2', 'f2l3'] as const) {
    const slot = read.slots[stage];
    if (slot && !pairCaseOf(slot.start, read.cross, slot)) out[stage] = pairStuck(slot.start, read.cross, slot);
  }
  return out;
}

const cornerIn = (corner: number, faces: readonly Face[]) => faces.every((f) => CORNER_FACES[corner].includes(f));

/** The OLL case of a cube whose first two layers are done around `cross`; null when none fits. */
export function ollCaseOf(state: CubeState, cross: Face): StageCase | null {
  const oriented = (s: CubeState) => cfopLevel(s, cross) >= 6;
  if (oriented(state)) return { stage: 'oll', skip: true };
  // Which stickers of the last layer show its colour decide the case.
  if (cfopLevel(state, cross) < 5) return null;
  const top = OPPOSITE[cross];
  return remembered(`o${cross}${lastLayerKey(state, cross, (f) => (f === top ? '1' : '0'))}`, () => {
    const i = caseByAlgorithm(state, OLL_CASES, crossDownFrame(cross), oriented);
    return i === null ? null : { stage: 'oll', id: OLL_IDS[i] };
  });
}

// Cases already matched, by their last layer's stickers: matching tries
// every algorithm, and the Stats page names the cases of thousands of solves.
const matched = new Map<string, StageCase | null>();
function remembered(key: string, match: () => StageCase | null): StageCase | null {
  if (!matched.has(key)) matched.set(key, match());
  return matched.get(key)!;
}

/**
 * The last layer's 21 stickers (the cross at the bottom), each written by
 * `sticker`, the same whatever turn of the last layer it is seen after
 * (the least of the four), as a case is the same whatever its AUF.
 */
function lastLayerKey(state: CubeState, cross: Face, sticker: (face: Face) => string): string {
  const top = OPPOSITE[cross];
  const places = layerFacelets(top);
  const keys = [0, 1, 2, 3].map((n) => {
    const stickers = facelets(n ? applyTurn(state, top, n) : state);
    return places.map((i) => sticker(stickers[i])).join('');
  });
  return keys.reduce((a, b) => (b < a ? b : a));
}

/** The PLL case of a cube whose last layer is oriented, its cross on `cross`; null when none fits. */
export function pllCaseOf(state: CubeState, cross: Face): StageCase | null {
  const top = OPPOSITE[cross];
  const solved = (s: CubeState) => solvedButFor(s, top);
  if (solved(state)) return { stage: 'pll', skip: true };
  if (cfopLevel(state, cross) < 5) return null;
  return remembered(`p${cross}${lastLayerKey(state, cross, (f) => f)}`, () => {
    const i = caseByAlgorithm(state, PLL_CASES, crossDownFrame(cross), solved);
    return i === null ? null : { stage: 'pll', id: PLL_IDS[i] };
  });
}

/**
 * The F2L pairs', OLL and PLL cases of a recorded cube solve, for the stages
 * it has; none for a solve that cannot be replayed. F2L1 to F2L3 have one
 * only when their pair stood as a case (pairCaseOf).
 */
export function recordStageCases(record: SolveRecord): Partial<Record<CaseStage, StageCase>> {
  const read = recordStageStarts(record);
  if (!read) return {};
  const { cross, starts } = read;
  const out: Partial<Record<CaseStage, StageCase>> = {};
  const slots = recordStageSlots(record)?.slots ?? {};
  for (const stage of ['f2l1', 'f2l2', 'f2l3'] as const) {
    const slot = slots[stage];
    const id = slot && pairCaseOf(slot.start, cross, slot);
    if (id) out[stage] = { stage, id };
  }
  const f2l4 = starts.f2l4 && lastSlotCaseOf(starts.f2l4, cross);
  const oll = starts.oll && ollCaseOf(starts.oll, cross);
  const pll = starts.pll && pllCaseOf(starts.pll, cross);
  return { ...out, ...(f2l4 ? { f2l4 } : {}), ...(oll ? { oll } : {}), ...(pll ? { pll } : {}) };
}
