// A CFOP solve asked of the scramble worker: the cube's state and how to
// solve it, with the user's starred OLL and PLL algorithms (the worker cannot
// read the stores), tried before the app's presets for each case.

import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import type { CubeState, Face } from '@/lib/smart-cube/cube-state';
import type { Frame } from '@/lib/smart-cube/holding';
import { solveRoux, type RouxSolution } from '@/lib/solver/roux-solver';
import { solveCfop, type CfopSolution, type HumanLevel, type TwoLayerMethod } from '@/lib/solver/cfop-solver';
import { OLL_IDS, type OLLId } from '@/types/oll';
import { PLL_IDS, type PllId } from '@/types/pll';

export interface CfopRequest {
  state: CubeState;
  /** Cube face of the cross. */
  cross: Face;
  /** How the cube is held to solve: the cross at the bottom. */
  frame: Frame;
  until: 'cross' | 'f2l' | 'oll' | 'pll' | 'solved';
  /** Each case's starred algorithm, tried first. */
  starred: { oll: Partial<Record<OLLId, string>>; pll: Partial<Record<PllId, string>> };
  /** Mix in a person's wasted moves. */
  human?: HumanLevel;
  /** Pairs (F2L), or a layer at a time (LBL, M2L). */
  method?: TwoLayerMethod;
}

/** Each case's algorithms: the starred one, then the presets, once each. */
function cases<Id extends string>(ids: readonly Id[], starred: Partial<Record<Id, string>>, presets: Readonly<Record<Id, readonly string[]>>): string[][] {
  return ids.map((id) => [...new Set([starred[id], ...(presets[id] ?? [])].filter((alg): alg is string => !!alg && alg.trim() !== ''))]);
}

/** A Roux solve asked of the worker: the cube's state and the bottom colour's face, the first block on whichever side is shortest. */
export interface RouxRequest {
  state: CubeState;
  bottom: Face;
}

/** Its corners by the app's OLL and PLL presets, which keep both blocks. */
export function solveRouxRequest({ state, bottom }: RouxRequest): RouxSolution | null {
  return solveRoux(state, { bottom, algorithms: [...Object.values(OLL_PRESET_ALGORITHMS), ...Object.values(PRESET_ALGORITHMS)].flat() });
}

export function solveCfopRequest(request: CfopRequest): CfopSolution | null {
  return solveCfop(request.state, {
    cross: request.cross,
    frame: request.frame,
    until: request.until,
    oll: cases(OLL_IDS, request.starred.oll, OLL_PRESET_ALGORITHMS),
    pll: cases(PLL_IDS, request.starred.pll, PRESET_ALGORITHMS),
    human: request.human,
    method: request.method,
  });
}
