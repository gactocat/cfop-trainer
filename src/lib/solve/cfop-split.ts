// Where a CFOP solve on a smart cube went from one step to the next: cross,
// the four F2L pairs, OLL and PLL. The cube reports its state after every
// turn; each step ends at the first turn after which the cube is at least
// that far (cross with n pairs, last layer one colour, solved). Steps that
// end on the same turn (an X-cross, an OLL or PLL skip) take no time and no
// moves.
//
// The cross may be of any colour (colour neutral): solvers often start from
// whichever cross is easiest after the scramble and turn the cube over to
// put it at the bottom. The solve is read on each face, and the face it was
// built on is the one it stood furthest along on over the whole solve
// (`crossFace`); the last layer is the face opposite.
//
// States are in the cube's own frame (white U, green F). Rotations of the
// whole cube are not turns, so they never count. Each stage's turns are read
// as moves (slice-moves.ts): a slice is one move, and the stages after it are
// read in the frame it left. A solve with holds (holds.ts) is read with them
// (`held`): its rotations are written among a stage's moves but count none,
// and a stage's recognition still runs to its first turn.

import { FACES, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { holdingFrame, type Frame } from '@/lib/smart-cube/holding';
import type { HoldPlan } from '@/lib/smart-cube/holds';
import { countMoves, readTurns } from '@/lib/smart-cube/slice-moves';
import type { RouxSplit } from '@/lib/solve/roux-method';

export const CFOP_STAGES = ['cross', 'f2l1', 'f2l2', 'f2l3', 'f2l4', 'oll', 'pll'] as const;
export type CfopStage = (typeof CFOP_STAGES)[number];

/**
 * The first two layers a layer at a time (two-layer-method.ts), numbered in
 * the order made: LBL1 the corners round the cross, LBL2 the edges between;
 * M2L1 the edges, M2L2 the corners.
 */
export const LAYER_STAGES = ['lbl1', 'lbl2', 'm2l1', 'm2l2'] as const;
export type LayerStage = (typeof LAYER_STAGES)[number];

/**
 * The stages of a solve made with Roux (roux-method.ts), in place of CFOP's:
 * the first block, the second, the last four corners, the last six edges.
 */
export const ROUX_STAGES = ['fb', 'sb', 'cmll', 'lse'] as const;
export type RouxStage = (typeof ROUX_STAGES)[number];
/** A stage as the screens show it: CFOP's, a layer in place of the four pairs, or Roux's. */
export type SolveStage = CfopStage | LayerStage | RouxStage;
export const isRouxStage = (stage: SolveStage): stage is RouxStage => (ROUX_STAGES as readonly SolveStage[]).includes(stage);
export const isLayerStage = (stage: SolveStage): stage is LayerStage => (LAYER_STAGES as readonly SolveStage[]).includes(stage);
/** The method a layer's stage is of. */
export const layerMethod = (stage: LayerStage): TwoLayers['method'] => (stage === 'lbl1' || stage === 'lbl2' ? 'lbl' : 'm2l');
/** The stages in place of the four pairs: the pairs, or the layers. */
export const isTwoLayerStage = (stage: SolveStage) => stage.startsWith('f2l') || isLayerStage(stage);

/**
 * How the first two layers were made when not pair by pair: LBL, the four
 * corners round the cross then the four edges; M2L, the edges then the
 * corners. `end` is the turn after which the first of the two was done.
 */
export interface TwoLayers {
  method: 'lbl' | 'm2l';
  end: number;
}

/** How a solve was made when not pair by pair: a layer at a time, or with Roux (never both). */
export interface SolveMethod {
  layers?: TwoLayers | null;
  roux?: RouxSplit | null;
}

/** Each stage reached and the turn it ended on: CFOP's, with `layers` the two layers in place of the pairs, with `roux` its own. */
export function stageEnds(split: CfopSplit, { layers, roux }: SolveMethod = {}): { stage: SolveStage; end: number }[] {
  if (roux) return roux.ends.map((end, i) => ({ stage: ROUX_STAGES[i], end }));
  const ends = split.ends.map((end, i) => ({ stage: CFOP_STAGES[i] as SolveStage, end }));
  if (!layers || ends.length < 5) return ends;
  return [ends[0], { stage: `${layers.method}1`, end: layers.end }, { stage: `${layers.method}2`, end: ends[4].end }, ...ends.slice(5)];
}

/** Where each stage ended. */
export interface CfopSplit {
  /** Cube-frame face the cross was built on (in records from before colour-neutral reading, the face set for it). */
  cross: Face;
  /**
   * For each stage reached, in order, the index of the turn that completed
   * it; -1 when it was already complete before the first turn. Shorter than
   * the stages when the solve stopped before the cube was solved.
   */
  ends: number[];
}

export const OPPOSITE: Record<Face, Face> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' };

// Kociemba's facelet numbers: U1-U9 are 0-8, then R, F, D, L, B.
const CORNER_FACELETS = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const EDGE_FACELETS = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
// The faces of each corner and edge, as in cube-state.ts.
export const CORNER_FACES: readonly Face[][] = [['U', 'R', 'F'], ['U', 'F', 'L'], ['U', 'L', 'B'], ['U', 'B', 'R'], ['D', 'F', 'R'], ['D', 'L', 'F'], ['D', 'B', 'L'], ['D', 'R', 'B']];
export const EDGE_FACES: readonly Face[][] = [['U', 'R'], ['U', 'F'], ['U', 'L'], ['U', 'B'], ['D', 'R'], ['D', 'F'], ['D', 'L'], ['D', 'B'], ['F', 'R'], ['F', 'L'], ['B', 'L'], ['B', 'R']];

/** The 54 stickers, each as the face whose colour it has (centres fixed, in Kociemba's order). */
export function facelets(state: CubeState): Face[] {
  const out = new Array<Face>(54);
  FACES.forEach((face, i) => { out[i * 9 + 4] = face; });
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) out[CORNER_FACELETS[i][(n + state.co[i]) % 3]] = CORNER_FACES[state.cp[i]][n];
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) out[EDGE_FACELETS[i][(n + state.eo[i]) % 2]] = EDGE_FACES[state.ep[i]][n];
  }
  return out;
}

/** The stickers of the layer next to `face`: its own nine and the side stickers of its corners and edges (21). */
export function layerFacelets(face: Face): number[] {
  const offset = FACES.indexOf(face) * 9;
  const own = Array.from({ length: 9 }, (_, k) => offset + k);
  const sides = [
    ...CORNER_FACES.flatMap((faces, i) => (faces.includes(face) ? CORNER_FACELETS[i] : [])),
    ...EDGE_FACELETS.filter((_, i) => EDGE_FACES[i].includes(face)).flat(),
  ].filter((f) => f < offset || f >= offset + 9);
  return [...own, ...sides];
}

export interface FaceParts {
  crossEdges: number[];
  /** The F2L pairs around the face: a corner on it and the edge beside it. */
  slots: { corner: number; edge: number }[];
}

const PARTS: Record<Face, FaceParts> = Object.fromEntries(FACES.map((face) => {
  const crossEdges = EDGE_FACES.flatMap((faces, e) => (faces.includes(face) ? [e] : []));
  const slots = CORNER_FACES.flatMap((faces, corner) => {
    if (!faces.includes(face)) return [];
    const sides = faces.filter((f) => f !== face);
    const edge = EDGE_FACES.findIndex((ef) => ef.length === 2 && sides.every((s) => ef.includes(s)));
    return [{ corner, edge }];
  });
  return [face, { crossEdges, slots }];
})) as Record<Face, FaceParts>;

/** The cross edges round `face`, and each F2L slot's corner and edge. */
export const slotPieces = (face: Face): Readonly<FaceParts> => PARTS[face];

const edgeHome = (s: CubeState, e: number) => s.ep[e] === e && s.eo[e] === 0;
const cornerHome = (s: CubeState, c: number) => s.cp[c] === c && s.co[c] === 0;

function isSolved(s: CubeState): boolean {
  for (let c = 0; c < 8; c++) if (!cornerHome(s, c)) return false;
  for (let e = 0; e < 12; e++) if (!edgeHome(s, e)) return false;
  return true;
}

/**
 * How far a CFOP solve with the cross on `cross` has got: 0 no cross, 1 the
 * cross, 2-5 the cross and 1-4 F2L pairs, 6 the last layer one colour, 7 solved.
 */
export function cfopLevel(state: CubeState, cross: Face): number {
  const parts = PARTS[cross];
  if (!parts.crossEdges.every((e) => edgeHome(state, e))) return 0;
  const pairs = parts.slots.filter(({ corner, edge }) => cornerHome(state, corner) && edgeHome(state, edge)).length;
  if (pairs < 4) return 1 + pairs;
  if (isSolved(state)) return 7;
  const top = OPPOSITE[cross];
  const offset = FACES.indexOf(top) * 9;
  const stickers = facelets(state);
  for (let k = 0; k < 9; k++) if (stickers[offset + k] !== top) return 5;
  return 6;
}

/**
 * The F2L slots around `cross` whose pair is in place, each with the two side
 * faces it sits between, left then right as seen from outside with the
 * cross at the bottom (the corner's faces clockwise from the cross's).
 */
export function slotsInPlace(state: CubeState, cross: Face): { corner: number; edge: number; sides: [Face, Face] }[] {
  return PARTS[cross].slots.filter(({ corner, edge }) => cornerHome(state, corner) && edgeHome(state, edge)).map(({ corner, edge }) => {
    const faces = CORNER_FACES[corner];
    const at = faces.indexOf(cross);
    return { corner, edge, sides: [faces[(at + 1) % 3], faces[(at + 2) % 3]] };
  });
}

/**
 * Split a solve into its stages, with the cross on cube face `cross`.
 * `states` are the states after each turn; `start` the state before the first.
 */
export function splitOnFace(start: CubeState, states: readonly CubeState[], cross: Face): CfopSplit {
  const ends: number[] = [];
  [start, ...states].forEach((state, i) => {
    const level = cfopLevel(state, cross);
    while (ends.length < level) ends.push(i - 1);
  });
  return { cross, ends };
}

/** Levels compared, most telling first, when two faces went equally far: F2L, then 3, 2, 1 pairs, then the cross. */
const TELLING_LEVELS = [5, 4, 3, 2, 1];

/**
 * The face a CFOP solve was built on, read from its states: the face on
 * which the solve, read as CFOP, got furthest along soonest (the highest
 * level, 0 to 7, it had reached by each turn, added up). The face built on
 * reaches its cross early, then its pairs one by one; a cross of another
 * colour made along the way stays a cross, and other faces reach their two
 * layers only in the last turns, when the whole cube is nearly solved (one
 * R turn from solved, the left face's two layers are done). The highest
 * level reached, not the level after each turn, because an algorithm that
 * breaks the cross on its way (R2s, D turns) drops the level to 0 for most
 * of the last layer: added up turn by turn, a side face that had its pairs
 * by chance then could outweigh the face built on. So a cross built, broken
 * and built again, an X-cross, skips and a stray cross of another colour
 * all go to the face built on. Two faces that went equally far go to the
 * one whose first two layers were done first, then three pairs, and so on
 * down to the cross; then to `preferred`, then to the faces in their order.
 */
export function crossFace(start: CubeState, states: readonly CubeState[], preferred: Face): Face {
  const all = [start, ...states];
  const reading = (face: Face) => {
    const first = new Array<number>(8).fill(Infinity);
    let total = 0;
    let reached = 0;
    all.forEach((state, i) => {
      const level = cfopLevel(state, face);
      reached = Math.max(reached, level);
      total += reached;
      for (let l = 1; l <= level; l++) if (first[l] === Infinity) first[l] = i;
    });
    return [-total, ...TELLING_LEVELS.map((l) => first[l])];
  };
  const before = (a: number[], b: number[]) => {
    for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] < b[k];
    return false;
  };
  let best = preferred;
  let bestKey = reading(preferred);
  for (const face of FACES) {
    if (face === preferred) continue;
    const key = reading(face);
    if (before(key, bestKey)) {
      best = face;
      bestKey = key;
    }
  }
  return best;
}

/**
 * Split a solve into its stages on the face it was built on (`crossFace`;
 * `preferred` wins a tie). `states` are the states after each turn; `start`
 * the state before the first.
 */
export function splitCfop(start: CubeState, states: readonly CubeState[], preferred: Face): CfopSplit {
  return splitOnFace(start, states, crossFace(start, states, preferred));
}

/** A recorded turn: cube-frame face, a quarter turn either way, ms since the first turn. */
export interface TimedTurn {
  face: Face;
  amount: 1 | 3;
  t: number;
}

export interface StageResult {
  stage: SolveStage;
  /** From the end of the stage before (the first turn, for the first stage) to this stage's end: recognition and execution. */
  ms: number;
  /** From the end of the stage before to this stage's first turn; 0 for the first stage, which starts the timer. */
  recognitionMs: number;
  /** From this stage's first turn to its last. */
  executionMs: number;
  /** Moves as read (consecutive turns of one face merged, a slice or a wide turn one move, a rotation none). */
  moves: number;
  /** Moves per second of execution, as practice counts it; null without execution time. */
  tps: number | null;
  /** Finished on the same turn as the stage before (or before the first turn). */
  skipped: boolean;
  /** The stage's moves in the user's notation, e.g. "R U R' U'" or "M2 U M U2 M' U M2". */
  notation: string;
}

const tpsOf = (moves: number, ms: number) => (ms > 0 ? Math.round((moves / (ms / 1000)) * 100) / 100 : null);

/**
 * Time (recognition and execution apart), moves and TPS of each stage
 * reached (with `method`, the stages it was made in), with its
 * moves read from `frame` (how the cube was held at the first turn; with
 * `held`, the holds'), and the frame after them. Turns after the last stage
 * reached are left out.
 */
function readStages(turns: readonly TimedTurn[], split: CfopSplit, frame: Frame, method?: SolveMethod, held?: HoldPlan | null): { stages: StageResult[]; frame: Frame; last: number } {
  const timeAt = (index: number) => (index < 0 ? 0 : turns[index].t);
  let current = frame;
  const ends = stageEnds(split, method);
  const stages = ends.map(({ stage, end }, i): StageResult => {
    const from = i === 0 ? -1 : ends[i - 1].end;
    const reading = readTurns(turns.slice(from + 1, end + 1), current, { held: held && { plan: held, offset: from + 1 } });
    current = reading.frame;
    const ms = timeAt(end) - timeAt(from);
    const skipped = end === from;
    const recognitionMs = skipped ? 0 : turns[from + 1].t - timeAt(from);
    const executionMs = ms - recognitionMs;
    const moves = countMoves(reading.moves);
    return {
      stage, ms, recognitionMs, executionMs, moves, tps: tpsOf(moves, executionMs), skipped,
      notation: reading.moves.map((m) => m.move).join(' '),
    };
  });
  return { stages, frame: current, last: ends.length > 0 ? ends[ends.length - 1].end : -1 };
}

/** Time, moves and TPS of each stage reached, its moves read from `frame` (or with `held`). Turns after the last stage reached are left out. */
export const cfopStages = (turns: readonly TimedTurn[], split: CfopSplit, frame: Frame, method?: SolveMethod, held?: HoldPlan | null): StageResult[] =>
  readStages(turns, split, frame, method, held).stages;

/**
 * Moves of a whole solve: the stages' moves added up, so the total matches
 * the table (a turn split by a stage boundary counts once in each), plus any
 * turns after the last stage reached. The count does not depend on how the
 * cube was held.
 */
export function cfopMoveCount(turns: readonly TimedTurn[], split: CfopSplit, method?: SolveMethod, held?: HoldPlan | null): number {
  const { stages, frame, last } = readStages(turns, split, holdingFrame('white-green'), method, held);
  return stages.reduce((sum, stage) => sum + stage.moves, 0) + countMoves(readTurns(turns.slice(last + 1), frame, { held: held && { plan: held, offset: last + 1 } }).moves);
}

export const solveTps = tpsOf;
