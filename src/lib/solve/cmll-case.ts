// Which CMLL case a Roux solve met: the cube with both blocks made, named by
// its top four corners alone (data/cmll-cases.ts). The blocks may be turned
// against the centres (roux-method.ts' offsets), so the cube is first turned
// as if the slice were home; the edges are never looked at. Pure, see
// scripts/verify-cmll-case.mts.
//
// A case is the same whatever turn of the top comes before it and after its
// algorithm, so it is the least of the sixteen ways its corners can be
// written with those two turns. That takes in the way the cube is held (which
// block is at the left), and round the top the corners are numbered from no
// face in particular, so every bottom colour reads alike.

import { CMLL_CASES, CMLL_SETS } from '@/data/cmll-cases';
import { invertAlg } from '@/lib/invert-alg';
import { applyTurn, SOLVED, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import { CORNER_FACES, OPPOSITE } from '@/lib/solve/cfop-split';
import type { RouxSplit } from '@/lib/solve/roux-method';

/** A case's set and name ("Pi Right Bar"), as shown and the same in every language. */
export type CmllId = string;
/**
 * A case's shorter names, for where the whole one has no room, in the order
 * they are tried: with Sune or Antisune as the list letters them ("As Right
 * Bar"; the other sets as they are), the set alone ("Antisune", "Pi"), and
 * the set's letter ("As").
 */
export function cmllShortNames(id: CmllId): { lettered: string; set: string; letter: string } {
  const [set, ...name] = id.split(' ');
  const letter = set === 'Sune' ? 'S' : set === 'Antisune' ? 'As' : set;
  return { lettered: [letter, ...name].join(' '), set, letter };
}

const rings = new Map<Face, number[]>();
/** The four corner places round `top`, in the order a turn of it moves them. */
function ringOf(top: Face): number[] {
  let ring = rings.get(top);
  if (!ring) {
    const turned = applyTurn(SOLVED, top, 1).cp;
    ring = [CORNER_FACES.findIndex((faces) => faces.includes(top))];
    while (ring.length < 4) ring.push(turned.indexOf(ring[ring.length - 1]));
    rings.set(top, ring);
  }
  return ring;
}

/** The corners round `top` as one number, the same after any turn of `top` before or after; null when one of them is not there. */
export function topCornersKey(state: CubeState, top: Face): number | null {
  const ring = ringOf(top);
  // Which of the four each is, and how far its top sticker is turned from the top.
  const pieces = ring.map((place) => ring.indexOf(state.cp[place]));
  if (pieces.includes(-1)) return null;
  const twists = ring.map((place) => (CORNER_FACES[state.cp[place]].indexOf(top) + state.co[place] - CORNER_FACES[place].indexOf(top) + 3) % 3);
  let least = Infinity;
  for (let before = 0; before < 4; before++) {
    for (let after = 0; after < 4; after++) {
      let key = 0;
      for (let i = 0; i < 4; i++) key = key * 12 + ((pieces[(i + before) % 4] + after) % 4) * 3 + twists[(i + before) % 4];
      if (key < least) least = key;
    }
  }
  return least;
}

let named: Map<number, CmllId> | null = null;
/** Every case by its corners, from its algorithm undone on a solved cube. */
export function cmllCases(): ReadonlyMap<number, CmllId> {
  return (named ??= new Map(CMLL_SETS.flatMap((set) => Object.entries(CMLL_CASES[set]).map(([name, algorithm]) => {
    const plan = planSetup(invertAlg(algorithm), 'white-green')!;
    return [topCornersKey(applyPlan(SOLVED, plan), plan.finalFrame.U)!, `${set} ${name}`] as const;
  }))));
}

const DONE = topCornersKey(SOLVED, 'U');

/**
 * The case of a cube with both blocks made, `offset` quarters of `left` off
 * the centres (RouxSplit.offsets); 'skip' when its corners are right but for
 * a turn of the top, null when the blocks are not there.
 */
export function cmllCaseOf(state: CubeState, { left, bottom }: Pick<RouxSplit, 'left' | 'bottom'>, offset: number): CmllId | 'skip' | null {
  const home = offset ? applyTurn(applyTurn(state, left, 4 - offset), OPPOSITE[left], offset) : state;
  const key = topCornersKey(home, OPPOSITE[bottom]);
  if (key === null) return null;
  return key === DONE ? 'skip' : cmllCases().get(key) ?? null;
}
