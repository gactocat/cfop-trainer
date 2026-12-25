// A solve made with Roux, read from its states: the first block (FB, a
// 1x2x3 on one side of the bottom), the second (SB, the same on the other
// side), the last four corners (CMLL) and the last six edges with the
// centres (LSE).
//
// The cube reports against its own centres, and M and wide turns move the
// middle slice's centres in the hands. So a block is looked for turned any
// way about the axis through its side: its five pieces in place but for the
// same quarter turns of that side. Both blocks are made when they are turned
// alike as held (n quarters of the one side, -n of the other), and the
// corners when they sit over the blocks but for a turn of the top (the AUF,
// which LSE takes in). How far the blocks are turned is how the cube is held
// against its centres, so it also gives the frame the turns are read in.
//
// In doubt a solve is CFOP. It is Roux only when
// - both blocks were made, then the four corners;
// - up to the end of the blocks their bottom colour never had its cross;
// - up to the end of the corners no colour had its first two layers.
// CFOP, a layer at a time or pair by pair, always has the first two layers
// before the last corners, on the colour it is built on.
//
// Pure; read on display from the turns, nothing stored.

import { applyTurn, FACES, SOLVED, stateEquals, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { rotateFrame, type Frame } from '@/lib/smart-cube/holding';
import { CORNER_FACES, EDGE_FACES, OPPOSITE, slotPieces } from '@/lib/solve/cfop-split';

export const ROUX_STAGES = ['fb', 'sb', 'cmll', 'lse'] as const;

export interface RouxSplit {
  /** Cube face of the first block's side, held at the left, and of the blocks' bottom colour. */
  left: Face;
  bottom: Face;
  /** For each stage reached, the turn that completed it (-1: before the first). */
  ends: number[];
  /** Quarter turns of `left` the blocks were off the centres by when each of the first three ended. */
  offsets: number[];
}

type Spot = readonly [at: number, piece: number, turn: number];
interface Spots { edges: Spot[]; corners: Spot[] }

const spots = (s: CubeState, edges: readonly number[], corners: readonly number[]): Spots => ({
  edges: edges.map((piece) => { const at = s.ep.indexOf(piece); return [at, piece, s.eo[at]]; }),
  corners: corners.map((piece) => { const at = s.cp.indexOf(piece); return [at, piece, s.co[at]]; }),
});
const holds = (s: CubeState, { edges, corners }: Spots) => {
  for (const [at, piece, turn] of edges) if (s.ep[at] !== piece || s.eo[at] !== turn) return false;
  for (const [at, piece, turn] of corners) if (s.cp[at] !== piece || s.co[at] !== turn) return false;
  return true;
};
const pieces = (all: readonly Face[][], fits: (faces: readonly Face[]) => boolean) => all.flatMap((faces, i) => (fits(faces) ? [i] : []));

interface Side { side: Face; bottom: Face; turned: Spots[] }
const sideOf = (side: Face, bottom: Face): Side => {
  const top = OPPOSITE[bottom];
  const edges = pieces(EDGE_FACES, (f) => f.includes(side) && !f.includes(top));
  const corners = pieces(CORNER_FACES, (f) => f.includes(side) && f.includes(bottom));
  return { side, bottom, turned: [0, 1, 2, 3].map((n) => spots(applyTurn(SOLVED, side, n), edges, corners)) };
};

/** The face the blocks' `face` is at when they are turned `n` quarters of `left`. */
function turnedFace(face: Face, left: Face, n: number): Face {
  const s = applyTurn(SOLVED, left, n);
  // The edge between them, with its sticker of the left colour still on that side.
  const piece = EDGE_FACES.findIndex((f) => f.includes(left) && f.includes(face));
  return EDGE_FACES[s.ep.indexOf(piece)].find((f) => f !== left)!;
}

interface Pair { a: Side; b: Side; tops: Spots[][] }
let pairs: Pair[] | null = null;
/** The 12 pairs of blocks: an axis and a bottom colour. `tops`, by quarters off, the top corners at each of four turns. */
const everyPair = () => (pairs ??= (['L', 'F', 'D'] as const).flatMap((a) => FACES.filter((f) => f !== a && f !== OPPOSITE[a]).map((bottom): Pair => {
  const b = OPPOSITE[a];
  const top = OPPOSITE[bottom];
  const corners = pieces(CORNER_FACES, (f) => f.includes(top));
  return {
    a: sideOf(a, bottom), b: sideOf(b, bottom),
    tops: [0, 1, 2, 3].map((n) => {
      const s = applyTurn(applyTurn(SOLVED, a, n), b, 4 - n);
      return [0, 1, 2, 3].map((turn) => spots(applyTurn(s, turnedFace(top, a, n), turn), [], corners));
    }),
  };
})));

const turnedBy = (s: CubeState, side: Side) => side.turned.findIndex((block) => holds(s, block));

const crossDone = (s: CubeState, face: Face) => slotPieces(face).crossEdges.every((e) => s.ep[e] === e && s.eo[e] === 0);
const twoLayersDone = (s: CubeState, face: Face) => crossDone(s, face)
  && slotPieces(face).slots.every(({ corner, edge }) => s.cp[corner] === corner && s.co[corner] === 0 && s.ep[edge] === edge && s.eo[edge] === 0);

/** The solve as Roux, or null when it is not one. `states` are the states after each turn, `start` the one before the first. */
export function readRoux(start: CubeState, states: readonly CubeState[]): RouxSplit | null {
  const at = (i: number) => (i < 0 ? start : states[i]);
  let best: RouxSplit | null = null;
  for (const { a, b, tops } of everyPair()) {
    // The blocks: when each was first made, then both turned alike.
    const made: { side: Side; end: number; offset: number }[] = [];
    let end = -1;
    let offset = -1;
    const most = best ? best.ends[2] : states.length - 1;
    for (; end <= most; end++) {
      const s = at(end);
      if (crossDone(s, a.bottom)) { end = Infinity; break; }
      const n = turnedBy(s, a);
      if (n < 0 && made[0]?.side === a) continue;
      const m = turnedBy(s, b);
      if (!made.length && n >= 0) made.push({ side: a, end, offset: n });
      if (!made.length && m >= 0) made.push({ side: b, end, offset: m });
      if (n >= 0 && m === (4 - n) % 4) { offset = n; break; }
    }
    const [first] = made;
    if (offset < 0 || !first) continue;
    // The corners, both blocks where they were as held.
    let corners = end;
    let last = -1;
    for (; corners <= most; corners++) {
      const s = at(corners);
      const n = turnedBy(s, a);
      if (n < 0 || turnedBy(s, b) !== (4 - n) % 4) continue;
      if (tops[n].some((top) => holds(s, top))) { last = n; break; }
    }
    if (last < 0 || (best && corners >= best.ends[2])) continue;
    const own = (n: number) => (first.side === a ? n : (4 - n) % 4);
    best = { left: first.side.side, bottom: a.bottom, ends: [first.end, end, corners], offsets: [first.offset, own(offset), own(last)] };
  }
  if (!best) return null;
  for (let i = -1; i <= best.ends[2]; i++) if (FACES.some((face) => twoLayersDone(at(i), face))) return null;
  for (let i = best.ends[2]; i < states.length; i++) {
    if (stateEquals(at(i), SOLVED)) { best.ends.push(i); break; }
  }
  return best;
}

/** How the cube is held with the blocks `offset` quarters of `left` off the centres: the first at the left, both at the bottom. */
export function rouxFrame({ left, bottom }: Pick<RouxSplit, 'left' | 'bottom'>, offset: number): Frame {
  const down = turnedFace(bottom, left, offset);
  const home: Frame = { U: 'U', R: 'R', F: 'F', D: 'D', L: 'L', B: 'B' };
  for (const axis of ['x', 'z'] as const) {
    for (let n = 0; n < 4; n++) {
      for (let y = 0; y < 4; y++) {
        const frame = rotateFrame(rotateFrame(home, axis, n), 'y', y);
        if (frame.D === down && frame.L === left) return frame;
      }
    }
  }
  return home;
}
