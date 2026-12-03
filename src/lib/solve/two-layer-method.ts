// How a solve made its first two layers, read from its states: pair by pair
// (F2L), or a layer at a time. Many solvers do not pair up: LBL puts the
// four corners round the cross first, then the four edges between the
// layers; M2L the edges first, then the corners. Such a solve is shown as
// Layer 1 and Layer 2 (in the order made) in place of F2L1 to F2L4.
//
// Between the end of the cross and the end of the first two layers, it
// looks for the first state with the cross and all four corners in place
// (position and twist, the cross at the bottom), and the first with the
// cross and all four edges in place. LBL: the corners came first, before
// the last pair, and when they did at most one edge was in place. M2L: the
// same with corners and edges the other way round. Anything else is F2L:
// pairs put in one by one have their corner and edge go in together, so
// when the last corner goes in, three edges or more are in too.
//
// - One piece of the other kind in by chance (or a pair that fell in) is
//   allowed; two are not, which keeps a solve that made two pairs and then
//   went on a layer at a time as F2L (mixed: neither one).
// - A piece taken out and put back on the way (an edge algorithm lifts a
//   corner out of the first layer) does not matter: only when the first
//   kind was first all in counts.
// - A first layer done with the cross (nothing between) or with the last
//   pair (nothing after) is F2L, as are solves that did not finish F2L.
//
// Pure; read on display from the turns, so it holds for every record and
// shared link, nothing stored.

import type { CubeState, Face } from '@/lib/smart-cube/cube-state';
import { slotPieces, type CfopSplit, type TwoLayers } from '@/lib/solve/cfop-split';

/** The most pieces of the other kind that may be in when the first kind is all in. */
const MOST_OTHER = 1;

const cornerHome = (s: CubeState, c: number) => s.cp[c] === c && s.co[c] === 0;
const edgeHome = (s: CubeState, e: number) => s.ep[e] === e && s.eo[e] === 0;

/** How many of the first layer's corners and the middle layer's edges round `cross` are in place, with the cross whole. Null without the cross. */
export function layerPieces(state: CubeState, cross: Face): { corners: number; edges: number } | null {
  const { crossEdges, slots } = slotPieces(cross);
  if (!crossEdges.every((e) => edgeHome(state, e))) return null;
  return {
    corners: slots.filter(({ corner }) => cornerHome(state, corner)).length,
    edges: slots.filter(({ edge }) => edgeHome(state, edge)).length,
  };
}

/**
 * LBL or M2L, with the turn the first layer made ended on; null for F2L.
 * `states` are the states after each turn, `start` the state before the
 * first; `split` where its stages ended, on its cross.
 */
export function readTwoLayers(start: CubeState, states: readonly CubeState[], split: CfopSplit): TwoLayers | null {
  if (split.ends.length < 5) return null;
  const from = split.ends[0];
  const to = split.ends[4];
  const at = (turn: number) => (turn < 0 ? start : states[turn]);
  for (let turn = from; turn < to; turn++) {
    const pieces = layerPieces(at(turn), split.cross);
    if (!pieces) continue;
    const first = turn > from;
    if (pieces.corners === 4) return first && pieces.edges <= MOST_OTHER ? { method: 'lbl', end: turn } : null;
    if (pieces.edges === 4) return first && pieces.corners <= MOST_OTHER ? { method: 'm2l', end: turn } : null;
  }
  return null;
}
