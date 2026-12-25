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

export interface RouxSplit {
  /** Cube face of the first block's side, held at the left, and of the blocks' bottom colour. */
  left: Face;
  bottom: Face;
  /** For each of ROUX_STAGES reached, the turn that completed it (-1: before the first). */
  ends: number[];
  /** Quarter turns of `left` the blocks were off the centres by when each of the first three ended. */
  offsets: number[];
}

// Where each piece is, as one number: an edge at place p turned o is p * 2 + o, a corner p * 3 + o.

const edgeCodes = (s: CubeState, out: Uint8Array, from: number) => { for (let p = 0; p < 12; p++) out[from + s.ep[p]] = p * 2 + s.eo[p]; };
const cornerCodes = (s: CubeState, out: Uint8Array, from: number) => { for (let p = 0; p < 8; p++) out[from + s.cp[p]] = p * 3 + s.co[p]; };

/** The pieces' places in the state before the first turn and after each: 12 edges and 8 corners a state. */
interface Places { edges: Uint8Array; corners: Uint8Array }
function placesOf(start: CubeState, states: readonly CubeState[], count: number): Places {
  const places = { edges: new Uint8Array(12 * count), corners: new Uint8Array(8 * count) };
  for (let i = 0; i < count; i++) {
    const s = i === 0 ? start : states[i - 1];
    edgeCodes(s, places.edges, i * 12);
    cornerCodes(s, places.corners, i * 8);
  }
  return places;
}

const pieces = (all: readonly Face[][], fits: (faces: readonly Face[]) => boolean) => all.flatMap((faces, i) => (fits(faces) ? [i] : []));

/** A block: its pieces, and where they are with it turned 0 to 3 quarters of its side. */
interface Side {
  side: Face;
  edges: number[];
  corners: number[];
  wantEdges: number[][];
  wantCorners: number[][];
  /** By where its first edge is, how far the block is turned if it is made at all; -1 for nowhere it can be. */
  turnOf: Int8Array;
}
function sideOf(side: Face, bottom: Face): Side {
  const top = OPPOSITE[bottom];
  const edges = pieces(EDGE_FACES, (f) => f.includes(side) && !f.includes(top));
  const corners = pieces(CORNER_FACES, (f) => f.includes(side) && f.includes(bottom));
  const turned = [0, 1, 2, 3].map((n) => placesOf(applyTurn(SOLVED, side, n), [], 1));
  const turnOf = new Int8Array(24).fill(-1);
  turned.forEach((places, n) => { turnOf[places.edges[edges[0]]] = n; });
  return {
    side, edges, corners, turnOf,
    wantEdges: turned.map((places) => edges.map((e) => places.edges[e])),
    wantCorners: turned.map((places) => corners.map((c) => places.corners[c])),
  };
}

/** The face the blocks' `face` is at when they are turned `n` quarters of `left`. */
function turnedFace(face: Face, left: Face, n: number): Face {
  const s = applyTurn(SOLVED, left, n);
  const piece = EDGE_FACES.findIndex((f) => f.includes(left) && f.includes(face));
  return EDGE_FACES[s.ep.indexOf(piece)].find((f) => f !== left)!;
}

interface Pair {
  bottom: Face;
  a: Side;
  b: Side;
  /** The top's corners, and where they are over the blocks `n` quarters of `a` off, at each of four turns of the top. */
  corners: number[];
  tops: number[][][];
}
let pairs: Pair[] | null = null;
/** The 12 pairs of blocks: an axis and a bottom colour. */
const everyPair = () => (pairs ??= (['L', 'F', 'D'] as const).flatMap((a) => FACES.filter((f) => f !== a && f !== OPPOSITE[a]).map((bottom): Pair => {
  const b = OPPOSITE[a];
  const top = OPPOSITE[bottom];
  const corners = pieces(CORNER_FACES, (f) => f.includes(top));
  return {
    bottom, a: sideOf(a, bottom), b: sideOf(b, bottom), corners,
    tops: [0, 1, 2, 3].map((n) => {
      const s = applyTurn(applyTurn(SOLVED, a, n), b, 4 - n);
      return [0, 1, 2, 3].map((turn) => {
        const places = placesOf(applyTurn(s, turnedFace(top, a, n), turn), [], 1);
        return corners.map((c) => places.corners[c]);
      });
    }),
  };
})));

/** How many quarters the block is turned in state `i`; -1 when it is not made. */
function turnedBy({ edges, corners }: Places, i: number, side: Side): number {
  const n = side.turnOf[edges[i * 12 + side.edges[0]]];
  if (n < 0) return -1;
  for (let k = 1; k < 3; k++) if (edges[i * 12 + side.edges[k]] !== side.wantEdges[n][k]) return -1;
  for (let k = 0; k < 2; k++) if (corners[i * 8 + side.corners[k]] !== side.wantCorners[n][k]) return -1;
  return n;
}

const crossDone = ({ edges }: Places, i: number, face: Face) => {
  for (const e of slotPieces(face).crossEdges) if (edges[i * 12 + e] !== e * 2) return false;
  return true;
};
const twoLayersDone = (places: Places, i: number, face: Face) => crossDone(places, i, face)
  && slotPieces(face).slots.every(({ corner, edge }) => places.corners[i * 8 + corner] === corner * 3 && places.edges[i * 12 + edge] === edge * 2);

/**
 * The solve as Roux, or null when it is not one. `states` are the states
 * after each turn, `start` the one before the first; `twoLayers`, when
 * known, the turn after which some colour had its first two layers (a
 * CFOP reading's), which the corners must come before.
 */
export function readRoux(start: CubeState, states: readonly CubeState[], twoLayers = states.length): RouxSplit | null {
  // States are counted from the one before the first turn here, turns from the first.
  const count = Math.min(states.length, twoLayers) + 1;
  const places = placesOf(start, states, count);
  let best: { pair: Pair; first: Side; at: number[]; offsets: number[] } | null = null;
  for (const pair of everyPair()) {
    const { a, b, bottom } = pair;
    const most: number = best ? best.at[2] : count;
    // The blocks: when the first was made, then both turned alike.
    let first: { side: Side; at: number; offset: number } | null = null;
    let both = 0;
    let offset = -1;
    for (; both < most; both++) {
      if (crossDone(places, both, bottom)) break;
      const n = turnedBy(places, both, a);
      const m = turnedBy(places, both, b);
      if (n < 0 && m < 0) continue;
      first ??= n >= 0 ? { side: a, at: both, offset: n } : { side: b, at: both, offset: m };
      if (n >= 0 && m === (4 - n) % 4) {
        offset = n;
        break;
      }
    }
    if (offset < 0 || !first) continue;
    // The corners, both blocks where they were as held.
    for (let i = both; i < most; i++) {
      const n = turnedBy(places, i, a);
      if (n < 0 || turnedBy(places, i, b) !== (4 - n) % 4) continue;
      if (!pair.tops[n].some((top) => top.every((code, k) => places.corners[i * 8 + pair.corners[k]] === code))) continue;
      const own = (k: number) => (first.side === a ? k : (4 - k) % 4);
      best = { pair, first: first.side, at: [first.at, both, i], offsets: [first.offset, own(offset), own(n)] };
      break;
    }
  }
  if (!best) return null;
  for (let i = 0; i <= best.at[2]; i++) for (const face of FACES) if (twoLayersDone(places, i, face)) return null;
  const ends = best.at.map((i) => i - 1);
  for (let i = best.at[2]; i <= states.length; i++) {
    if (!stateEquals(i === 0 ? start : states[i - 1], SOLVED)) continue;
    ends.push(i - 1);
    break;
  }
  return { left: best.first.side, bottom: best.pair.bottom, ends, offsets: best.offsets };
}

/** How the cube is held with the blocks `offset` quarters of `left` off the centres: the first at the left, both at the bottom. */
export function rouxFrame({ left, bottom }: Pick<RouxSplit, 'left' | 'bottom'>, offset: number): Frame {
  const id = `${left}${bottom}${offset}`;
  let frame = frames.get(id);
  if (!frame) frames.set(id, frame = frameOf(left, bottom, offset));
  return frame;
}
const frames = new Map<string, Frame>();
function frameOf(left: Face, bottom: Face, offset: number): Frame {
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
