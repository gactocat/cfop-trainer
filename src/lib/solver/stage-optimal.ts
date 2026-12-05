// A solve's stage done in the fewest moves, for the stage's dialog on a
// solve's result: the cross (optimal-cross.ts) or one F2L pair
// (optimal-f2l.ts), from the cube as the stage began, each written as the
// cube is held there. Worked out in the scramble worker.

import { FACES, type Amount, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { colourFace, turnedDown, type CubeColour, type Frame } from '@/lib/smart-cube/holding';
import { crossDistances, optimalCrosses, type OptimalCross } from '@/lib/solver/optimal-cross';
import { optimalPairs } from '@/lib/solver/optimal-f2l';

export type StageOptimalRequest =
  /**
   * The cross: the solve's colour, the shortest crosses of any colour.
   * `ends`: a cross of another colour on the way ends it (a cross solve).
   */
  | { stage: 'cross'; state: CubeState; frame: Frame; colour: CubeColour; ends: boolean }
  /** One pair: the slot it went into and the slots kept, as `slotPieces(cross)` numbers them. */
  | { stage: 'f2l'; state: CubeState; frame: Frame; cross: Face; target: number; keep: number[] };

/** One shortest way through the stage. */
export interface StageSolution {
  /** The rotation before it, quieter and not counted ('' for none). */
  rotation: string;
  /** How the cube is held after the rotation. */
  frame: Frame;
  /** The moves as written from it. */
  moves: string[];
  /** The same as cube-frame turns. */
  turns: { face: Face; amount: Amount }[];
  /** A cross's colour. */
  colour?: CubeColour;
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

/**
 * The cross: the best few of any colour (as the cross solve's Optimal
 * Cross), the last of them the solve's own colour's best when none of them
 * is its colour. The pair: the best few for its slot.
 */
export function stageOptimal(request: StageOptimalRequest): StageOptimal {
  const { state, frame } = request;
  if (request.stage === 'f2l') {
    const solutions = optimalPairs(state, frame, request.cross, request.target, request.keep, STAGE_OPTIMAL_SHOWN);
    return { solutions, fewest: solutions[0]?.moves.length ?? 0 };
  }
  const { colour, ends } = request;
  let crosses = optimalCrosses(state, frame, STAGE_OPTIMAL_SHOWN, undefined, ends);
  if (!crosses.some((c) => c.colour === colour)) {
    const own = optimalCrosses(state, frame, 1, [colour], ends);
    crosses = [...crosses.slice(0, STAGE_OPTIMAL_SHOWN - own.length), ...own];
  }
  const fewest = crossDistances(state)[FACES.indexOf(colourFace(colour))];
  return { solutions: crosses.map((c) => crossSolution(c, frame)), fewest };
}
