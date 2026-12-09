// OLL or PLL done in the fewest moves, for a solve's stage dialog: not a
// search (an optimal last layer takes up to 18 moves, too deep for the
// worker to answer in a few hundred ms), but the case's preset algorithms
// (src/data), each after an AUF and, for PLL, with the AUF after it that
// solves the cube, counted as the stage's moves are (a slice or a wide turn
// is one move, turns of one face in a row join into one). The case is the
// one the solve met (stage-case.ts). Each is written as the cube was held as
// the stage began, as the solve's own moves are: the rotations an algorithm
// begins or ends with (and the one that would put the cross at the bottom)
// are left out, the moves written as the same turns without them
// (withoutOuterRotations); rotations within it stay.

import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { applyTurn, type Amount, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { withoutOuterRotations } from '@/lib/cube-rotation';
import { FACE_COLOUR, rotationBetween, turnedDown, userNotation, type Frame } from '@/lib/smart-cube/holding';
import { planSetup, type SetupStep } from '@/lib/smart-cube/setup-guide';
import { cfopLevel } from '@/lib/solve/cfop-split';
import type { OLLId } from '@/types/oll';
import type { PllId } from '@/types/pll';

/** One way through OLL or PLL: its moves as written, and the cube after each. */
export interface LastLayerWay {
  moves: string[];
  after: { state: CubeState; frame: Frame }[];
}

const AUFS = ['', 'U', 'U2', "U'"];

/**
 * The case's presets that finish the stage from `state` (held as `frame`,
 * as the stage began), fewest moves first (presets of the same count
 * in their order), each once, at most `count`.
 */
export function optimalLastLayer(state: CubeState, frame: Frame, cross: Face, stage: 'oll' | 'pll', id: string, count: number): LastLayerWay[] {
  const algs = stage === 'oll' ? OLL_PRESET_ALGORITHMS[id as OLLId] ?? [] : PRESET_ALGORITHMS[id as PllId] ?? [];
  const done = (s: CubeState) => cfopLevel(s, cross) >= (stage === 'oll' ? 6 : 7);
  // The presets are written with the cross at the bottom.
  const down = rotationBetween(frame, turnedDown(frame, FACE_COLOUR[cross]).frame);
  const ways: LastLayerWay[] = [];
  const seen = new Set<string>();
  for (const alg of algs) {
    let best: LastLayerWay | null = null;
    for (const before of AUFS) {
      for (const after of stage === 'pll' ? AUFS : ['']) {
        const way = wayOf(state, frame, withoutOuterRotations(`${down} ${before} ${withoutOuterRotations(alg)} ${after}`));
        if (way && done(way.after[way.after.length - 1]?.state ?? state) && (!best || way.moves.length < best.moves.length)) best = way;
      }
    }
    const key = best?.moves.join(' ');
    if (!best || best.moves.length === 0 || seen.has(key!)) continue;
    seen.add(key!);
    ways.push(best);
  }
  return ways.sort((a, b) => a.moves.length - b.moves.length).slice(0, count);
}

/** `alg` made from `frame` a move at a time; null when it cannot be read. */
function wayOf(state: CubeState, frame: Frame, alg: string): LastLayerWay | null {
  const plan = planSetup(alg.trim(), frame);
  if (!plan) return null;
  let s = state;
  const after = plan.steps.map((step, i) => {
    for (const [face, amount] of Object.entries(step.turns) as [Face, Amount][]) s = applyTurn(s, face, amount);
    // How the cube is held after the move: before the next one's rotation, or at the end.
    return { state: s, frame: plan.steps[i + 1]?.leadFrame ?? plan.finalFrame };
  });
  // How the moves written so far leave the cube held.
  let held = frame;
  const moves = plan.steps.map((step, i) => {
    const move = written(step, held);
    held = step.axisTurn ? (plan.steps[i + 1]?.leadFrame ?? plan.finalFrame) : step.frame;
    return move;
  });
  return { moves, after };
}

/**
 * A step as written from the cube held as `held`: the rotation to how it is
 * made (the one the rotations before it add up to, or a wide turn's joined
 * with a turn of the same face: "R' l'" made R2, then x'), then its turn, so
 * an AUF joined with the algorithm's first turn ("U U" made U2) or cancelled
 * by it ("U U'") reads as the turn made.
 */
function written(step: SetupStep, held: Frame): string {
  const faces = Object.keys(step.turns) as Face[];
  const turn = step.axisTurn || faces.length !== 1 ? step.moves.split(/\s+/).at(-1)! : userNotation(step.frame, faces[0], step.turns[faces[0]]!);
  return [rotationBetween(held, step.frame), turn].filter(Boolean).join(' ');
}
