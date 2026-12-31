// Which case a recorded cube solve met at its F2L pairs, OLL and PLL (a Roux
// solve's at its CMLL: cmll-case.ts; a cross made with pairs and a last
// layer made at once are named so, x-cross.ts and zbll.ts), read
// from the cube as each stage began, so a case is named as the app's lists
// name it (F2L 37, OLL 27, H Perm). A stage begun already done is a skip
// (stage-skips.ts): the four pairs in for F2L4, the last layer oriented for
// OLL, the cube solved but for an AUF for PLL. Pure, see
// scripts/verify-cfop-solver.mts.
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
import { cfopLevel, CORNER_FACES, EDGE_FACES, facelets, layerFacelets, OPPOSITE, slotPieces, type SolveStage } from '@/lib/solve/cfop-split';
import { cmllCaseOf, cmllShortNames, type CmllId } from '@/lib/solve/cmll-case';
import { measuredRecord } from '@/lib/solve/measured-record';
import { readModeRecord, recordStageStarts } from '@/lib/solve/mode-record';
import { begunDone } from '@/lib/solve/stage-skips';
import { F2L_STAGES, recordStageSlots, type F2LStage } from '@/lib/solve/stage-colours';
import { replayRecord, type SolveRecord } from '@/lib/solve/solve-record';
import { recordXCross, type XCross } from '@/lib/solve/x-cross';
import { isZbll, zbllOf, type ZbllId } from '@/lib/solve/zbll';
import { caseByAlgorithm, planForCases, solvedButFor } from '@/lib/solver/cfop-solver';
import { F2L_IDS, type F2LId } from '@/types/f2l';
import { OLL_IDS, type OLLId } from '@/types/oll';
import { PLL_IDS, type PllId } from '@/types/pll';

export type StageCase =
  | { stage: F2LStage; id: F2LId }
  | { stage: 'oll'; id: OLLId }
  | { stage: 'pll'; id: PllId }
  | { stage: 'cmll'; id: CmllId }
  | { stage: 'cross'; id: XCross }
  | { stage: 'oll'; id: ZbllId }
  | { stage: 'f2l4' | 'oll' | 'pll' | 'cmll'; skip: true };
/** A case met, not a skip. */
export type NamedCase = Exclude<StageCase, { skip: true }>;
/** One with no page in the app: a CMLL case, an XCross, a ZBLL. */
export type PlainCase = Extract<NamedCase, { stage: 'cmll' | 'cross' } | { id: ZbllId }>;
/** One with a page in the app. */
export type PagedCase = Exclude<NamedCase, PlainCase>;
export const isPlainCase = (met: NamedCase): met is PlainCase => met.stage === 'cmll' || met.stage === 'cross' || isZbll(met.id);

/** The stages a case is named for. */
export type CaseStage = StageCase['stage'];
export const isCaseStage = (stage: string): stage is CaseStage => /^f2l[1-4]$/.test(stage) || stage === 'oll' || stage === 'pll' || stage === 'cmll' || stage === 'cross';

/** A case's name as the app's lists give it (F2L 37, OLL 27, H Perm; a CMLL's set and name, XCross, ZBLL T), the same in every language. */
export function stageCaseName(met: NamedCase): string {
  if (isPlainCase(met)) return met.id;
  if (met.stage === 'oll') return getOLLDefinition(met.id)?.name ?? met.id;
  return met.stage === 'pll' ? PLL_DEFINITIONS[met.id].name : `F2L ${F2L_DEFINITIONS[met.id].number}`;
}

/**
 * A case with no page's shorter names, for where the whole one has no room,
 * in the order they are tried (cmllShortNames' steps): a ZBLL without its
 * type, an XCross only at the last, by its X's alone.
 */
export function plainShortNames({ stage, id }: { stage: string; id: string }): { lettered: string; set: string; letter: string } {
  if (stage === 'cmll') return cmllShortNames(id);
  if (isZbll(id)) return { lettered: id, set: 'ZBLL', letter: 'ZBLL' };
  return { lettered: id, set: id, letter: id.replace('Cross', '') };
}

/** A case's page in the app. */
export const stageCaseHref = (met: PagedCase) => `/${met.stage === 'oll' || met.stage === 'pll' ? met.stage : 'f2l'}/${met.id}`;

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
  if (begunDone('f2l4', state, cross)) return { stage: 'f2l4', skip: true };
  const level = cfopLevel(state, cross);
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
  const frame = slotFrame(cross, slot.corner);
  if (!frame) return null;
  const spots = spotsFor(frame, slot.corner, slot.edge);
  for (let n = 0; n < 4; n++) {
    const s = n ? applyTurn(state, top, n) : state;
    const id = spots.get(spotKey(cornerSpot(s, slot.corner), edgeSpot(s, slot.edge)));
    if (id) return id;
  }
  return null;
}

/** The way of holding it (cross down) that puts the slot of `corner` at front-right: its corner at DFR. */
const slotFrame = (cross: Face, corner: number): Frame | undefined =>
  SIDES.filter((f) => f !== cross && f !== OPPOSITE[cross]).map((f) => crossDown(cross, f)).find((fr) => cornerIn(corner, [cross, fr.F, fr.R]));

/** What naming a solve's cases reads, by its cross: its pairs', or its OLL's and PLL's. */
export type CaseKind = 'f2l' | 'll';
const listed = new Set<string>();
/** Whether prepareCases has gone through all of them. */
export const casesPrepared = (cross: Face, kind: CaseKind) => listed.has(`${kind}${cross}`);

/**
 * Make ahead what naming the cases of a solve with its cross on `cross` looks
 * up (once for each cross while the app is open), a small step at a time:
 * one algorithm, or one slot's setups. Left off anywhere, naming a case makes
 * what is missing itself and keeps what is there. Nothing once it is all made.
 */
export function* prepareCases(cross: Face, kind: CaseKind): Generator<void> {
  if (casesPrepared(cross, kind)) return;
  if (kind === 'f2l') {
    for (const { corner, edge } of slotPieces(cross).slots) {
      spotsFor(slotFrame(cross, corner)!, corner, edge);
      yield;
    }
  } else {
    const frame = crossDownFrame(cross);
    for (const alg of [...OLL_CASES, ...PLL_CASES].flat()) {
      planForCases(alg, frame);
      yield;
    }
  }
  listed.add(`${kind}${cross}`);
}

/** A stuck pair's chip, the same word in every language as a case's name is. */
export const STUCK = 'Stuck';

/**
 * The F2L stages whose pair stood as no case: its corner or its edge in
 * another slot as the stage began (pairCaseOf), shown as STUCK in place of
 * a case. The last pair's pieces have no other slot to be in, so F2L4 is
 * here only when the stages were read oddly.
 */
export function recordStuckPairs(record: SolveRecord): ReadonlySet<SolveStage> {
  const read = recordStageSlots(record);
  const out = new Set<SolveStage>();
  if (!read) return out;
  for (const stage of F2L_STAGES) {
    const slot = read.slots[stage];
    if (slot && !pairCaseOf(slot.start, read.cross, slot)) out.add(stage);
  }
  return out;
}

const cornerIn = (corner: number, faces: readonly Face[]) => faces.every((f) => CORNER_FACES[corner].includes(f));

/** The OLL case of a cube whose first two layers are done around `cross`; null when none fits. */
export function ollCaseOf(state: CubeState, cross: Face): StageCase | null {
  const oriented = (s: CubeState) => cfopLevel(s, cross) >= 6;
  if (begunDone('oll', state, cross)) return { stage: 'oll', skip: true };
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
  if (begunDone('pll', state, cross)) return { stage: 'pll', skip: true };
  if (cfopLevel(state, cross) < 5) return null;
  return remembered(`p${cross}${lastLayerKey(state, cross, (f) => f)}`, () => {
    const i = caseByAlgorithm(state, PLL_CASES, crossDownFrame(cross), solved);
    return i === null ? null : { stage: 'pll', id: PLL_IDS[i] };
  });
}

/** A Roux solve's CMLL case from the cube as it began; null for none. */
function recordCmllCase(record: SolveRecord, start: CubeState): StageCase | null {
  const roux = readModeRecord(record)?.roux;
  const id = roux && cmllCaseOf(start, roux, roux.offsets[1]);
  return !id ? null : id === 'skip' ? { stage: 'cmll', skip: true } : { stage: 'cmll', id };
}

/** A stage made as another kind of it than usual: what it is called. */
export interface StageKinds {
  cross?: XCross;
  oll?: ZbllId;
}
const kindsOf = new WeakMap<object, StageKinds>();

/**
 * The stages of a recorded cube solve that were more than their name says:
 * a cross with pairs in it, an OLL that was a whole last layer. Their
 * figures are compared with their own kind's only (solve-evaluation.ts,
 * solve-analysis.ts). Read once per record measured.
 */
export function recordStageKinds(shown: SolveRecord): StageKinds {
  const record = measuredRecord(shown);
  const known = kindsOf.get(record);
  if (known) return known;
  const cross = recordXCross(record);
  const oll = recordZbll(record);
  const kinds: StageKinds = { ...(cross ? { cross } : {}), ...(oll ? { oll } : {}) };
  kindsOf.set(record, kinds);
  return kinds;
}

/** The ZBLL a recorded solve's last layer was; null for none, or two layers made a layer at a time. */
function recordZbll(record: SolveRecord): ZbllId | null {
  const reading = readModeRecord(record);
  if (!reading || reading.roux || reading.layers || !record.turns) return null;
  const { cross, ends } = reading.split;
  const [from, to] = [ends[4], ends[5]];
  if (to === undefined || to <= from) return null;
  // Cheapest first: most last layers have a PLL.
  const starts = recordStageStarts(record)?.starts;
  if (!starts?.oll || !starts.pll || !begunDone('pll', starts.pll, cross)) return null;
  const met = ollCaseOf(starts.oll, cross);
  const replay = replayRecord(record);
  if (met?.stage !== 'oll' || 'skip' in met || isZbll(met.id) || !replay) return null;
  return zbllOf(met.id, record.turns.slice(from + 1, to + 1), replay.states.slice(from + 1, to + 1), cross, crossDownFrame(cross));
}

/**
 * The F2L pairs', OLL and PLL cases of a recorded cube solve, or a Roux
 * solve's CMLL case, for the stages it has; none for a solve that cannot be replayed. F2L1 to F2L3 have one
 * only when their pair stood as a case (pairCaseOf), the cross only when
 * pairs went in with it (an XCross); a ZBLL is named in place of its OLL.
 */
export function recordStageCases(record: SolveRecord): Partial<Record<CaseStage, StageCase>> {
  const read = recordStageStarts(record);
  if (!read) return {};
  const { cross, starts } = read;
  if (starts.cmll) {
    const cmll = recordCmllCase(record, starts.cmll);
    return cmll ? { cmll } : {};
  }
  const out: Partial<Record<CaseStage, StageCase>> = {};
  const slots = recordStageSlots(record)?.slots ?? {};
  for (const stage of ['f2l1', 'f2l2', 'f2l3'] as const) {
    const slot = slots[stage];
    const id = slot && pairCaseOf(slot.start, cross, slot);
    if (id) out[stage] = { stage, id };
  }
  const f2l4 = starts.f2l4 && lastSlotCaseOf(starts.f2l4, cross);
  const kinds = recordStageKinds(record);
  const oll: StageCase | null | undefined = kinds.oll ? { stage: 'oll', id: kinds.oll } : starts.oll && ollCaseOf(starts.oll, cross);
  const pll = starts.pll && pllCaseOf(starts.pll, cross);
  return { ...(kinds.cross ? { cross: { stage: 'cross', id: kinds.cross } } : {}), ...out, ...(f2l4 ? { f2l4 } : {}), ...(oll ? { oll } : {}), ...(pll ? { pll } : {}) };
}
