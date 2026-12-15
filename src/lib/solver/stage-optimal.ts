// A solve's stage done in the fewest moves, for the stage's dialog on a
// solve's result: the cross (optimal-cross.ts), one F2L pair
// (optimal-f2l.ts), or OLL or PLL (optimal-ll.ts: the case's presets), from
// the cube as the stage began, each written as the cube is held there (a
// cross after the rotation that puts its colour at the bottom, shown and not
// counted; a pair, OLL and PLL with no rotation before them).
// Worked out in the scramble worker.

import { FACES, type Amount, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { colourFace, CUBE_COLOURS, turnedDown, type CubeColour, type Frame } from '@/lib/smart-cube/holding';
import { crossDistances, optimalCrosses, type OptimalCross } from '@/lib/solver/optimal-cross';
import { optimalPairs } from '@/lib/solver/optimal-f2l';
import { slotPieces } from '@/lib/solve/cfop-split';
import { optimalLastLayer } from '@/lib/solver/optimal-ll';

export type SolveStageOptimalRequest =
  /**
   * The cross: the solve's colour, the shortest crosses of any colour.
   * `ends`: a cross of another colour on the way ends it (a cross solve).
   */
  | { stage: 'cross'; state: CubeState; frame: Frame; colour: CubeColour; ends: boolean }
  /** One pair: the slot it went into and the slots kept, as `slotPieces(cross)` numbers them. */
  | { stage: 'f2l'; state: CubeState; frame: Frame; cross: Face; target: number; keep: number[] }
  /** OLL or PLL: the case the solve met (`id`). */
  | { stage: 'oll' | 'pll'; state: CubeState; frame: Frame; cross: Face; id: string };

/** A solve's stage, or an X-cross (the cross and any one pair) of one colour: the cross drills' (docs/drills.md). */
export type StageOptimalRequest = SolveStageOptimalRequest | { stage: 'xcross'; state: CubeState; frame: Frame; colour: CubeColour };

/** One shortest way through the stage. */
export interface StageSolution {
  /** The rotation before it, quieter and not counted ('' for none; only a cross has one). */
  rotation: string;
  /** How the cube is held after the rotation. */
  frame: Frame;
  /** The moves as written from it. */
  moves: string[];
  /** The same as cube-frame turns. */
  turns: { face: Face; amount: Amount }[];
  /** A cross's colour. */
  colour?: CubeColour;
  /**
   * The cube after each move, when the moves turn more than one face or
   * the cube over (an OLL or PLL algorithm's slices, wide turns and
   * rotations); `turns` is then empty.
   */
  after?: { state: CubeState; frame: Frame }[];
}

export interface StageOptimal {
  /** The best few, shortest first. */
  solutions: StageSolution[];
  /** The fewest moves to the stage's own goal (the cross of the solve's colour, the pair). */
  fewest: number;
}

/** How many are shown. */
export const STAGE_OPTIMAL_SHOWN = 3;

const crossSolution = (cross: OptimalCross, frame: Frame): StageSolution => ({ ...cross, frame: turnedDown(frame, cross.colour).frame });

/** The easiest of the fewest moves among `colours`, as optimalCrosses orders them; with `ends`, ending on no cross of another colour on the way when there is one such. */
function bestCross(state: CubeState, frame: Frame, colours: readonly CubeColour[], ends: boolean): OptimalCross | undefined {
  return optimalCrosses(state, frame, 1, colours, ends)[0] ?? (ends ? optimalCrosses(state, frame, 1, colours, false)[0] : undefined);
}

/**
 * The cross: one row for each of the six colours, each the easiest of its
 * fewest moves: the solve's own colour first, so it reads beside the
 * solve's cross, then the others shortest first (colours of the same count
 * in CUBE_COLOURS' order). The pair: the best few for its slot.
 */
export function stageOptimal(request: StageOptimalRequest): StageOptimal {
  const { state, frame } = request;
  if ('id' in request) {
    const ways = optimalLastLayer(state, frame, request.cross, request.stage, request.id, STAGE_OPTIMAL_SHOWN);
    const solutions = ways.map((way): StageSolution => ({ rotation: '', frame, moves: way.moves, turns: [], after: way.after }));
    return { solutions, fewest: solutions[0]?.moves.length ?? 0 };
  }
  if (request.stage === 'xcross') {
    // Each of the four slots' fewest, written after the rotation that puts the cross at the bottom.
    const down = turnedDown(frame, request.colour);
    const face = colourFace(request.colour);
    const solutions = slotPieces(face).slots.flatMap((_, slot) => optimalPairs(state, down.frame, face, slot, [], 1))
      .map((pair): StageSolution => ({ ...pair, rotation: down.rotation, colour: request.colour }))
      .sort((a, b) => a.moves.length - b.moves.length);
    return { solutions: solutions.slice(0, STAGE_OPTIMAL_SHOWN), fewest: solutions[0]?.moves.length ?? 0 };
  }
  if (request.stage === 'f2l') {
    const solutions = optimalPairs(state, frame, request.cross, request.target, request.keep, STAGE_OPTIMAL_SHOWN);
    return { solutions, fewest: solutions[0]?.moves.length ?? 0 };
  }
  const { colour, ends } = request;
  const solutions = CUBE_COLOURS.flatMap((c) => {
    const cross = bestCross(state, frame, [c], ends);
    return cross ? [crossSolution(cross, frame)] : [];
  }).sort((a, b) => Number(b.colour === colour) - Number(a.colour === colour) || a.moves.length - b.moves.length);
  const fewest = crossDistances(state)[FACES.indexOf(colourFace(colour))];
  return { solutions, fewest };
}
