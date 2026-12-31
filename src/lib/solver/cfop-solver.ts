// A CFOP solve worked out as a person makes one, for the developer cube:
// the cross, then the F2L pairs one at a time, then OLL and PLL by their
// algorithms. Each stage really solves its part, so a solve read back
// (cfop-split.ts) finds the stages in order where they were made.
//
// - Cross: the shortest (8 moves at most), from a table of the cross edges'
//   distances.
// - F2L: one pair at a time, the shortest that keeps the cross and the pairs
//   already in, as intuitive F2L makes it: turning only the top face and the
//   two faces of the pair's slot (and those of a slot a piece of it is stuck
//   in, to take it out), never the cross face, and never moving the cross
//   further than one turn from whole (a slot opened, the top turned, the slot
//   closed); with every face but the cross face, however the cross is moved
//   on the way, when that finds none within 12 moves. An iterative-deepening search
//   over every pair left takes whichever is shortest first. Its bounds are
//   tables of a pair with two of the cross edges (the two beside it, the two
//   opposite), so a pair takes about a millisecond.
// - OLL and PLL: the algorithms given (the starred ones first, then the
//   app's presets), each after the AUF that makes it fit; PLL then the last
//   AUF. A stage already done (a skip) has no moves.
// - Turns of one face in a row are joined as one move, or none (an
//   algorithm's last U' and the AUF U after it), within a stage and, for the
//   top face, across stages (see "Moves joined" below).
//
// Everything is face turns of the cube's own frame (white U, green F), with
// no rotation: an algorithm's rotations and wide turns are made as the face
// turns they come to, read from `frame` (how the cube is held to solve), so
// the cube's turns are read back as the moves they are; a turn about the
// vertical it starts with is left out (an AUF does the same). Slices stay slices
// (both faces of each quarter together, as a cube reports them).

import { applyTurn, FACES, multiply, SOLVED, stateEquals, type Amount, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { userNotation, type Frame } from '@/lib/smart-cube/holding';
import { planSetup } from '@/lib/smart-cube/setup-guide';
import { stepTurns, type TestCubeTurn } from '@/lib/smart-cube/test-cube';
import { cfopLevel, OPPOSITE } from '@/lib/solve/cfop-split';
import { isSolvable } from '@/lib/solver/two-phase';

export type CfopSolveStage = 'cross' | 'f2l' | 'oll' | 'pll';

export interface CfopSolvedStage {
  stage: CfopSolveStage;
  /** As written from `frame`: the cross and pair moves, or the AUFs and algorithm. */
  moves: string;
  /** Moves as made (a slice is one, a half turn one). */
  moveCount: number;
  /** Cube-frame quarter turns, the second face of a slice quarter marked `together`. */
  turns: TestCubeTurn[];
  /** Where each move ends in `turns` (an index), for timing them as moves. */
  moveEnds: number[];
}

export interface CfopSolution {
  /** Cube face of the cross. */
  cross: Face;
  /** In order; F2L once per pair placed. Stages already done are left out. */
  stages: CfopSolvedStage[];
}

export interface CfopSolveOptions {
  /** Cube face to build the cross on. */
  cross: Face;
  /** How the cube is held to solve (the cross colour at the bottom): algorithms are read from it. */
  frame: Frame;
  /**
   * Solve up to this: the cross, the first two layers, the last layer
   * oriented, solved but for the last AUF (PLL practice's goal), or solved.
   */
  until?: 'cross' | 'f2l' | 'oll' | 'pll' | 'solved';
  /** Algorithms to try for OLL and PLL, each case's in order of preference. */
  oll: readonly (readonly string[])[];
  pll: readonly (readonly string[])[];
  /** Mix in a person's wasted F2L moves (see `humanDetour`); off by default. */
  human?: HumanLevel;
  /**
   * How the first two layers are made: pairs (F2L, the default); LBL, the
   * four corners then the four edges; M2L, the edges then the corners. LBL
   * and M2L put one piece in at a time, the shortest keeping the cross and
   * the pieces in, and waste no moves.
   */
  method?: TwoLayerMethod;
  random?: () => number;
}

/** How a solve makes its first two layers (see `CfopSolveOptions.method`). */
export const TWO_LAYER_METHODS = ['f2l', 'lbl', 'm2l'] as const;
export type TwoLayerMethod = (typeof TWO_LAYER_METHODS)[number];

/** How much a solve strays from the machine's: off, a little, a lot. */
export const HUMAN_LEVELS = ['off', 'mild', 'strong'] as const;
export type HumanLevel = (typeof HUMAN_LEVELS)[number];

// --- Pieces as codes: an edge at position p turned o is p * 2 + o, a corner p * 3 + o (0-23 both)

interface Move { face: Face; amount: Amount }
const MOVES: Move[] = FACES.flatMap((face) => ([1, 2, 3] as Amount[]).map((amount) => ({ face, amount })));
const FACE_INDEX = (m: number) => Math.floor(m / 3);

/** Where an edge or corner code goes under each move. */
const EDGE_MOVE: Uint8Array[] = [];
const CORNER_MOVE: Uint8Array[] = [];
for (const { face, amount } of MOVES) {
  const b = applyTurn(SOLVED, face, amount);
  const edges = new Uint8Array(24);
  const corners = new Uint8Array(24);
  for (let i = 0; i < 12; i++) for (let o = 0; o < 2; o++) edges[b.ep[i] * 2 + o] = i * 2 + ((o + b.eo[i]) % 2);
  for (let i = 0; i < 8; i++) for (let o = 0; o < 3; o++) corners[b.cp[i] * 3 + o] = i * 3 + ((o + b.co[i]) % 3);
  EDGE_MOVE.push(edges);
  CORNER_MOVE.push(corners);
}

const edgeCode = (s: CubeState, piece: number) => {
  const p = s.ep.indexOf(piece);
  return p * 2 + s.eo[p];
};
const cornerCode = (s: CubeState, piece: number) => {
  const p = s.cp.indexOf(piece);
  return p * 3 + s.co[p];
};

/** The positions of the corners and edges a turn of `face` moves. */
function piecesOn(face: Face): { corners: number[]; edges: number[] } {
  const b = applyTurn(SOLVED, face, 1);
  return { corners: b.cp.flatMap((p, i) => (p !== i ? [i] : [])), edges: b.ep.flatMap((p, i) => (p !== i ? [i] : [])) };
}

interface Slot { corner: number; edge: number; near: [number, number]; far: [number, number]; faces: [Face, Face] }

/** The cross edges and the four slots (corner, edge, the cross edges beside it and opposite) around `face`. */
function layout(face: Face): { cross: number[]; slots: Slot[] } {
  const on = Object.fromEntries(FACES.map((f) => [f, piecesOn(f)])) as Record<Face, { corners: number[]; edges: number[] }>;
  const cross = on[face].edges;
  const sides = FACES.filter((f) => f !== face && f !== OPPOSITE[face]);
  const slots = on[face].corners.map((corner): Slot => {
    const [a, b] = sides.filter((f) => on[f].corners.includes(corner));
    const edge = on[a].edges.find((e) => on[b].edges.includes(e))!;
    const near = cross.filter((e) => on[a].edges.includes(e) || on[b].edges.includes(e)) as [number, number];
    const far = cross.filter((e) => !near.includes(e)) as [number, number];
    return { corner, edge, near, far, faces: [a, b] };
  });
  return { cross, slots };
}

// --- Distance tables over four pieces' codes (24^4 entries), by breadth-first search

const SIZE = 24 ** 4;
type Kind = 'e' | 'c';

function buildTable(kinds: readonly Kind[], homes: readonly number[], moves: readonly number[]): Uint8Array {
  const table = new Uint8Array(SIZE).fill(255);
  const queue = new Uint32Array(SIZE);
  const start = homes.reduce((index, home, k) => index * 24 + home * (kinds[k] === 'e' ? 2 : 3), 0);
  table[start] = 0;
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  const maps = moves.map((m) => kinds.map((k) => (k === 'e' ? EDGE_MOVE[m] : CORNER_MOVE[m])));
  while (head < tail) {
    const index = queue[head++];
    const d = table[index] + 1;
    const a = Math.floor(index / 13824);
    const b = Math.floor(index / 576) % 24;
    const c = Math.floor(index / 24) % 24;
    const e = index % 24;
    for (const [ma, mb, mc, me] of maps) {
      const next = ((ma[a] * 24 + mb[b]) * 24 + mc[c]) * 24 + me[e];
      if (table[next] === 255) {
        table[next] = d;
        queue[tail++] = next;
      }
    }
  }
  return table;
}

interface FaceTables {
  layout: ReturnType<typeof layout>;
  /** Every move but the cross face's, for F2L. */
  f2lMoves: number[];
  cross: Uint8Array;
  near: Uint8Array[];
  far: Uint8Array[];
}

const faceTables = new Map<Face, FaceTables>();

/** The tables for a cross on `face`, built on first use (about 0.2 s; they stay for the next solve). */
function tablesFor(face: Face): FaceTables {
  let t = faceTables.get(face);
  if (t) return t;
  const lay = layout(face);
  const all = MOVES.map((_, m) => m);
  const f2lMoves = all.filter((m) => FACES[FACE_INDEX(m)] !== face);
  const pair = (slot: Slot, two: [number, number]) => buildTable(['c', 'e', 'e', 'e'], [slot.corner, slot.edge, ...two], f2lMoves);
  t = {
    layout: lay,
    f2lMoves,
    cross: buildTable(['e', 'e', 'e', 'e'], lay.cross, all),
    near: lay.slots.map((slot) => pair(slot, slot.near)),
    far: lay.slots.map((slot) => pair(slot, slot.far)),
  };
  faceTables.set(face, t);
  return t;
}

/** Build the tables for a cross on `face` now. */
export const prepareCfopSolver = (face: Face) => { tablesFor(face); };

// --- The cross: down the table, a move closer each time

function solveCross(state: CubeState, t: FaceTables): number[] {
  let codes = t.layout.cross.map((e) => edgeCode(state, e));
  const index = (c: number[]) => ((c[0] * 24 + c[1]) * 24 + c[2]) * 24 + c[3];
  const moves: number[] = [];
  let d = t.cross[index(codes)];
  while (d > 0) {
    const last = moves.length ? moves[moves.length - 1] : -1;
    let found = false;
    for (let m = 0; m < MOVES.length; m++) {
      if (last >= 0 && FACE_INDEX(m) === FACE_INDEX(last)) continue;
      const next = codes.map((c) => EDGE_MOVE[m][c]);
      if (t.cross[index(next)] === d - 1) {
        codes = next;
        moves.push(m);
        d--;
        found = true;
        break;
      }
    }
    if (!found) throw new Error('cross table inconsistent');
  }
  return moves;
}

// --- F2L: iterative deepening over the pairs left

const MAX_PAIR_MOVES = 16;
/** Intuitive pairs (the top face and the slots' faces) up to this long; beyond, every face but the cross face. */
const MAX_INTUITIVE_MOVES = 12;

/**
 * The shortest moves that put in one more pair, keeping the cross and the
 * pairs in already (`done`); and which slot. Intuitive moves first (see the
 * top of the file); null when none within 16 moves of any face. `last` is
 * the move made before (-1 for none): the pair does not begin with its face
 * (which would make one move of two), nor with the opposite face where the
 * search would not have them in that order.
 */
function solvePair(state: CubeState, t: FaceTables, done: readonly boolean[], frame: Frame, last: number): { moves: number[]; slot: number } | null {
  const { cross, slots } = t.layout;
  // Tracked codes: the four cross edges, then each slot's corner and edge.
  const start = [
    ...cross.map((e) => edgeCode(state, e)),
    ...slots.flatMap((slot) => [cornerCode(state, slot.corner), edgeCode(state, slot.edge)]),
  ];
  // Each tracked code's position among the cross edges, for the tables' indexes.
  const crossAt = (edge: number) => cross.indexOf(edge);
  const nearAt = slots.map((slot) => slot.near.map(crossAt));
  const farAt = slots.map((slot) => slot.far.map(crossAt));
  const N = start.length;
  const stack = new Uint8Array(N * (MAX_PAIR_MOVES + 1));
  stack.set(start, 0);
  const path: number[] = [];
  // Of the shortest, the first found: try the top face and the sides as held (R, F, L before B) first.
  const order: Face[] = [frame.U, frame.R, frame.F, frame.L, frame.B];
  const all = [...t.f2lMoves].sort((a, b) => order.indexOf(FACES[FACE_INDEX(a)]) - order.indexOf(FACES[FACE_INDEX(b)]));
  // Intuitive moves for a slot: the top face, its faces, and the faces of a slot holding a piece of its pair.
  const intuitive = (target: number) => {
    const faces = new Set<Face>([frame.U, ...slots[target].faces]);
    const corner = Math.floor(start[4 + target * 2] / 3);
    const edge = Math.floor(start[5 + target * 2] / 2);
    for (const other of slots) if (other.corner === corner || other.edge === edge) other.faces.forEach((f) => faces.add(f));
    return all.filter((m) => faces.has(FACES[FACE_INDEX(m)]));
  };

  const pairBound = (base: number, slot: number) => {
    const c = stack[base + 4 + slot * 2];
    const e = stack[base + 5 + slot * 2];
    const [n0, n1] = nearAt[slot];
    const [f0, f1] = farAt[slot];
    return Math.max(
      t.near[slot][((c * 24 + e) * 24 + stack[base + n0]) * 24 + stack[base + n1]],
      t.far[slot][((c * 24 + e) * 24 + stack[base + f0]) * 24 + stack[base + f1]],
    );
  };
  const bound = (base: number, target: number) => {
    let h = t.cross[((stack[base] * 24 + stack[base + 1]) * 24 + stack[base + 2]) * 24 + stack[base + 3]];
    h = Math.max(h, pairBound(base, target));
    for (let s = 0; s < 4; s++) if (done[s]) h = Math.max(h, pairBound(base, s));
    return h;
  };

  let crossSlack = 99;
  const search = (depth: number, togo: number, last: number, target: number, moves: readonly number[]): boolean => {
    const base = depth * N;
    if (t.cross[((stack[base] * 24 + stack[base + 1]) * 24 + stack[base + 2]) * 24 + stack[base + 3]] > crossSlack) return false;
    const h = bound(base, target);
    if (h === 0) return true;
    if (h > togo) return false;
    for (const m of moves) {
      if (last >= 0) {
        const f = FACE_INDEX(m);
        const lf = FACE_INDEX(last);
        // Never one face twice; opposite faces in one order only.
        if (f === lf || (FACES[f] === OPPOSITE[FACES[lf]] && f < lf)) continue;
      }
      const next = base + N;
      for (let k = 0; k < 4; k++) stack[next + k] = EDGE_MOVE[m][stack[base + k]];
      for (let s = 0; s < 4; s++) {
        stack[next + 4 + s * 2] = CORNER_MOVE[m][stack[base + 4 + s * 2]];
        stack[next + 5 + s * 2] = EDGE_MOVE[m][stack[base + 5 + s * 2]];
      }
      path.push(m);
      if (search(depth + 1, togo - 1, m, target, moves)) return true;
      path.pop();
    }
    return false;
  };

  const left = [0, 1, 2, 3].filter((s) => !done[s]);
  const pass = (maxDepth: number, slack: number, movesFor: (slot: number) => readonly number[]) => {
    const sets = left.map(movesFor);
    crossSlack = slack;
    for (let d = 0; d <= maxDepth; d++) {
      for (const [k, slot] of left.entries()) {
        path.length = 0;
        if (bound(0, slot) <= d && search(0, d, last, slot, sets[k])) return { moves: [...path], slot };
      }
    }
    return null;
  };
  return pass(MAX_INTUITIVE_MOVES, 1, intuitive) ?? pass(MAX_PAIR_MOVES, 99, () => all);
}

// --- Layer by layer: one piece at a time (LBL: the corners, then the edges; M2L: the other way round)

interface PieceTables {
  /** Each slot's corner, then its edge, with three of the cross edges (two tables each, all four edges between them). */
  corner: [Uint8Array, Uint8Array][];
  edge: [Uint8Array, Uint8Array][];
}

const pieceTables = new Map<Face, PieceTables>();

/** Distance tables for one slot piece at a time, built on first use (LBL and M2L only). */
function pieceTablesFor(face: Face): PieceTables {
  let p = pieceTables.get(face);
  if (p) return p;
  const t = tablesFor(face);
  const two = (kind: Kind, piece: (slot: Slot) => number) => t.layout.slots.map((slot): [Uint8Array, Uint8Array] => [
    buildTable([kind, 'e', 'e', 'e'], [piece(slot), slot.near[0], slot.near[1], slot.far[0]], t.f2lMoves),
    buildTable([kind, 'e', 'e', 'e'], [piece(slot), slot.far[0], slot.far[1], slot.near[0]], t.f2lMoves),
  ]);
  p = { corner: two('c', (slot) => slot.corner), edge: two('e', (slot) => slot.edge) };
  pieceTables.set(face, p);
  return p;
}

/** The cross edges' positions each piece table is indexed with, as for `pieceTablesFor`. */
const pieceCross = (slot: Slot): [[number, number, number], [number, number, number]] => [[slot.near[0], slot.near[1], slot.far[0]], [slot.far[0], slot.far[1], slot.near[0]]];

/** A slot piece: its slot and whether it is the corner or the edge. */
interface SlotPiece { slot: number; kind: 'c' | 'e' }

/**
 * The shortest moves that put one of `targets` in, keeping the cross and
 * the pieces in `keep`; and which. As solvePair: intuitive moves first (the
 * top face, the piece's slot and a slot it is stuck in, the cross never
 * more than a turn from whole), then every face but the cross face.
 */
function solveSlotPiece(
  state: CubeState, t: FaceTables, p: PieceTables, targets: readonly SlotPiece[], keep: readonly SlotPiece[], frame: Frame, last: number,
): { moves: number[]; piece: SlotPiece } | null {
  const { cross, slots } = t.layout;
  const crossAt = (edge: number) => cross.indexOf(edge);
  const codeOf = (piece: SlotPiece) => (piece.kind === 'c' ? cornerCode(state, slots[piece.slot].corner) : edgeCode(state, slots[piece.slot].edge));
  // Tracked codes: the four cross edges, the kept pieces, then the targets.
  const tracked = [...keep, ...targets];
  const start = [...cross.map((e) => edgeCode(state, e)), ...tracked.map(codeOf)];
  const N = start.length;
  const tablesOf = tracked.map((piece) => {
    const [a, b] = (piece.kind === 'c' ? p.corner : p.edge)[piece.slot];
    const [ca, cb] = pieceCross(slots[piece.slot]).map((edges) => edges.map(crossAt));
    return { a, b, ca, cb };
  });
  const MAX = MAX_PAIR_MOVES;
  const stack = new Uint8Array(N * (MAX + 1));
  stack.set(start, 0);
  const path: number[] = [];
  const order: Face[] = [frame.U, frame.R, frame.F, frame.L, frame.B];
  const all = [...t.f2lMoves].sort((a, b) => order.indexOf(FACES[FACE_INDEX(a)]) - order.indexOf(FACES[FACE_INDEX(b)]));
  const intuitive = (piece: SlotPiece) => {
    const faces = new Set<Face>([frame.U, ...slots[piece.slot].faces]);
    const code = start[4 + keep.length + targets.indexOf(piece)];
    for (const other of slots) {
      if (piece.kind === 'c' ? other.corner === Math.floor(code / 3) : other.edge === Math.floor(code / 2)) other.faces.forEach((f) => faces.add(f));
    }
    // A kept piece of that slot moves too, so its faces may have to turn back: no more faces than these.
    return all.filter((m) => faces.has(FACES[FACE_INDEX(m)]));
  };
  const pieceBound = (base: number, k: number) => {
    const { a, b, ca, cb } = tablesOf[k];
    const c = stack[base + 4 + k];
    return Math.max(
      a[((c * 24 + stack[base + ca[0]]) * 24 + stack[base + ca[1]]) * 24 + stack[base + ca[2]]],
      b[((c * 24 + stack[base + cb[0]]) * 24 + stack[base + cb[1]]) * 24 + stack[base + cb[2]]],
    );
  };
  const crossBound = (base: number) => t.cross[((stack[base] * 24 + stack[base + 1]) * 24 + stack[base + 2]) * 24 + stack[base + 3]];
  const bound = (base: number, target: number) => {
    let h = Math.max(crossBound(base), pieceBound(base, keep.length + target));
    for (let k = 0; k < keep.length; k++) h = Math.max(h, pieceBound(base, k));
    return h;
  };
  let crossSlack = 99;
  const search = (depth: number, togo: number, before: number, target: number, moves: readonly number[]): boolean => {
    const base = depth * N;
    if (crossBound(base) > crossSlack) return false;
    const h = bound(base, target);
    if (h === 0) return true;
    if (h > togo) return false;
    for (const m of moves) {
      if (before >= 0) {
        const f = FACE_INDEX(m);
        const lf = FACE_INDEX(before);
        if (f === lf || (FACES[f] === OPPOSITE[FACES[lf]] && f < lf)) continue;
      }
      const next = base + N;
      for (let k = 0; k < 4; k++) stack[next + k] = EDGE_MOVE[m][stack[base + k]];
      for (let k = 0; k < tracked.length; k++) stack[next + 4 + k] = (tracked[k].kind === 'c' ? CORNER_MOVE : EDGE_MOVE)[m][stack[base + 4 + k]];
      path.push(m);
      if (search(depth + 1, togo - 1, m, target, moves)) return true;
      path.pop();
    }
    return false;
  };
  const pass = (maxDepth: number, slack: number, movesFor: (piece: SlotPiece) => readonly number[]) => {
    const sets = targets.map(movesFor);
    crossSlack = slack;
    for (let d = 0; d <= maxDepth; d++) {
      for (let k = 0; k < targets.length; k++) {
        path.length = 0;
        if (bound(0, k) <= d && search(0, d, last, k, sets[k])) return { moves: [...path], piece: targets[k] };
      }
    }
    return null;
  };
  return pass(MAX_INTUITIVE_MOVES, 1, intuitive) ?? pass(MAX, 99, () => all);
}

// --- Moves joined as a person makes them
//
// Turns of one face in a row are one move (U' then U is none, U then U is
// U2), within a stage and across stages: an algorithm's last U and the AUF
// after it, OLL's last U and PLL's first AUF. Across stages only turns of
// the top face are joined, which leave the earlier stage done (the cross,
// the pairs and the orientation all keep under them), so a solve read back
// still finds each stage where it was made; the merged move goes to the
// later stage. A pair is searched not to begin with its previous move's
// face, and an algorithm that would have to join another face across the
// boundary is passed over for the next (see `byAlgorithm`).

/** One move: its quarter turns, and when it is a turn of one face written as one token, which. */
interface SolveMove {
  turns: TestCubeTurn[];
  plain?: { face: Face; amount: Amount; frame: Frame; token: number };
}

/** A stage as moves, and its notation as tokens (a token emptied by a join is ''). */
interface Piece { stage: CfopSolveStage; tokens: string[]; moves: SolveMove[] }

/** The face a move turns when it turns one face only (a wide turn's too), else null. */
const oneFace = (m: SolveMove): Face | null => (m.turns.every(([f, , together]) => f === m.turns[0][0] && !together) ? m.turns[0][0] : null);

const quarterTurns = (face: Face, amount: Amount) => stepTurns({ [face]: amount });

function plainMove(face: Face, amount: Amount, frame: Frame, token: number): SolveMove {
  return { turns: quarterTurns(face, amount), plain: { face, amount, frame, token } };
}

const applyPiece = (s: CubeState, piece: Piece) =>
  piece.moves.reduce((x, m) => m.turns.reduce((y, [face, amount]) => applyTurn(y, face, amount), x), s);

/**
 * `next` after `pieces`, joining turns of one face in a row; `within` makes
 * it part of the last piece (an algorithm and its AUFs). Null when a join of
 * a face but `top` would cross from an earlier stage, unless `force`.
 */
function join(pieces: readonly Piece[], next: Piece, top: Face, within = false, force = false): Piece[] | null {
  const out = pieces.map((p) => ({ ...p, tokens: [...p.tokens], moves: [...p.moves] }));
  const cur: Piece = { stage: next.stage, tokens: [...next.tokens], moves: [] };
  const lastPiece = out[out.length - 1];
  for (const m of next.moves) {
    const owner = cur.moves.length ? cur : [...out].reverse().find((p) => p.moves.length > 0);
    const a = owner?.moves[owner.moves.length - 1];
    const face = a && oneFace(a);
    if (!owner || !face || face !== oneFace(m)) {
      cur.moves.push(m);
      continue;
    }
    const sameStage = owner === cur || (within && owner === lastPiece);
    const amount = (x: SolveMove) => x.turns.reduce((n, [, q]) => n + q, 0);
    const sum = ((amount(a) + amount(m)) % 4) as Amount | 0;
    if (!a.plain || !m.plain) {
      // Not each one token of its own ("(r D r' U2)5" and the AUF U2, "L' r"):
      // in one stage the turns are joined and the notation kept as written;
      // across stages they are left apart, only when forced.
      if (!sameStage && !force) return null;
      if (!sameStage) {
        cur.moves.push(m);
        continue;
      }
      owner.moves.pop();
      if (sum) cur.moves.push({ turns: quarterTurns(face, sum) });
      continue;
    }
    if (!sameStage && face !== top && !force) return null;
    owner.moves.pop();
    owner.tokens[a.plain.token] = '';
    if (sum) {
      cur.tokens[m.plain.token] = userNotation(m.plain.frame, face, sum);
      cur.moves.push(plainMove(face, sum, m.plain.frame, m.plain.token));
    } else {
      cur.tokens[m.plain.token] = '';
    }
  }
  if (within && lastPiece) {
    const offset = lastPiece.tokens.length;
    lastPiece.tokens.push(...cur.tokens);
    lastPiece.moves.push(...cur.moves.map((m) => (m.plain ? { ...m, plain: { ...m.plain, token: m.plain.token + offset } } : m)));
  } else {
    out.push(cur);
  }
  return out.filter((p) => p.moves.length > 0);
}

/** Cross or pair moves (indexes into MOVES) as a piece. */
function pieceOf(stage: CfopSolveStage, moves: readonly number[], frame: Frame): Piece {
  return {
    stage,
    tokens: moves.map((m) => userNotation(frame, MOVES[m].face, MOVES[m].amount)),
    moves: moves.map((m, i) => plainMove(MOVES[m].face, MOVES[m].amount, frame, i)),
  };
}

/** The last move of `pieces` as an index into MOVES, or -1. */
function lastMoveIndex(pieces: readonly Piece[]): number {
  const piece = pieces[pieces.length - 1];
  const plain = piece?.moves[piece.moves.length - 1]?.plain;
  return plain ? FACES.indexOf(plain.face) * 3 + plain.amount - 1 : -1;
}

// --- OLL and PLL by algorithm

const applyMoveList = (s: CubeState, moves: readonly number[]) => moves.reduce((x, m) => applyTurn(x, MOVES[m].face, MOVES[m].amount), s);

const AUFS = ['', 'U', 'U2', "U'"];

/** A turn of one face as one token, alone in brackets or not ("U'", "(U)"). */
const PLAIN_TOKEN = /^\(?\s*([URFDLB](2'?|'?2?))\s*\)?$/;

/** `alg` made from `frame` as a piece of `stage`. Null when it cannot be read. */
function planAlg(stage: CfopSolveStage, alg: string, frame: Frame): Piece | null {
  const plan = planSetup(alg, frame);
  if (!plan) return null;
  const moves: SolveMove[] = [];
  plan.steps.forEach((step) => {
    const turns = stepTurns(step.turns);
    if (turns.length === 0) return;
    const faces = Object.keys(step.turns) as Face[];
    const token = plan.tokens[step.token];
    // One face, written as one token of its own (no rotation before it, no turn merged into it).
    const plain = faces.length === 1 && !step.axisTurn && step.moves === PLAIN_TOKEN.exec(token)?.[1]
      && plan.steps.filter((x) => x.token === step.token).length === 1;
    moves.push(plain ? plainMove(faces[0], step.turns[faces[0]]!, step.frame, step.token) : { turns });
  });
  return { stage, tokens: [...plan.tokens], moves };
}

/** An AUF and `alg` after it, as one piece. */
function planWithAuf(stage: CfopSolveStage, auf: string, alg: string, frame: Frame, top: Face): Piece | null {
  const body = planAlg(stage, alg, frame);
  if (!body) return null;
  const lead = auf ? planAlg(stage, auf, frame)! : null;
  return lead ? join([lead], body, top, true, true)![0] ?? { stage, tokens: [], moves: [] } : body;
}

/**
 * An algorithm without the turn about the vertical it starts with ("y'
 * R U R'", "(y2) ..."): an OLL or PLL algorithm keeps the first two layers,
 * so starting it turned about the vertical is the same as starting it after
 * an AUF (and ending with one), which the search tries anyway. Made without
 * it, its moves are read as written (R U R', not B U B').
 */
const withoutLeadingY = (alg: string) => alg.replace(/^\s*(\(\s*y['2]?'?\s*\)|y['2]?'?(?=\s|$))\s*/, '');

/**
 * The first of `cases`' algorithms (each case's in order) that, after an
 * AUF, makes `done` true, as a piece; and the state after it. One that
 * `fits` rejects (it would join a turn across the stage before) gives way to
 * the next, unless none is left.
 */
function byAlgorithm(
  state: CubeState, stage: CfopSolveStage, cases: readonly (readonly string[])[], frame: Frame, top: Face,
  done: (s: CubeState) => boolean, fits: (p: Piece) => boolean,
): { piece: Piece; after: CubeState } | null {
  const depth = Math.max(0, ...cases.map((c) => c.length));
  let fallback: { piece: Piece; after: CubeState } | null = null;
  // Each case's first choice before any second choice: the starred ones win.
  for (let k = 0; k < depth; k++) {
    for (const algs of cases) {
      const alg = algs[k] && withoutLeadingY(algs[k]);
      if (!alg) continue;
      for (const auf of AUFS) {
        const piece = planWithAuf(stage, auf, alg, frame, top);
        if (!piece) continue;
        const after = applyPiece(state, piece);
        if (!done(after)) continue;
        if (fits(piece)) return { piece, after };
        fallback ??= { piece, after };
      }
    }
  }
  return fallback;
}

/**
 * Which of `cases` the state is: the one with the most algorithms that,
 * each after an AUF, make `done` true (so an algorithm listed under the
 * wrong case does not decide it). Null when none fits. The solve's results
 * name their OLL and PLL cases with it (stage-case.ts).
 */
export function caseByAlgorithm(state: CubeState, cases: readonly (readonly string[])[], frame: Frame, done: (s: CubeState) => boolean): number | null {
  const starts = AUFS.map((_, turns) => applyTurn(state, frame.U, turns));
  const fits = (alg: string) => {
    const effect = effectOf(alg, frame);
    return effect !== null && starts.some((start) => done(multiply(start, effect)));
  };
  let best: number | null = null;
  let most = 0;
  cases.forEach((algs, i) => {
    const count = algs.filter(fits).length;
    if (count > most) {
      best = i;
      most = count;
    }
  });
  return best;
}

// What the algorithms caseByAlgorithm tries do to the cube, by frame and
// algorithm: the same few hundred are tried for every solve named. All of an
// algorithm's turns as one state, which `multiply` puts after an AUF at once.
const effects = new Map<string, CubeState | null>();
function effectOf(alg: string, frame: Frame): CubeState | null {
  const key = `${frame.U}${frame.F}|${alg}`;
  let effect = effects.get(key);
  if (effect === undefined) {
    const piece = planAlg('oll', withoutLeadingY(alg), frame);
    effect = piece && applyPiece(SOLVED, piece);
    effects.set(key, effect);
  }
  return effect;
}

/** Work out an algorithm ahead for caseByAlgorithm, so that naming a case finds it made. */
export function planForCases(alg: string, frame: Frame): void {
  effectOf(alg, frame);
}

/** The cube is solved but for a turn of `face` (or not even that). */
export const solvedButFor = (state: CubeState, face: Face): boolean => lastTurn(state, face) !== null;

/** The turn of `face` that solves the cube, or null when none does. */
function lastTurn(state: CubeState, face: Face): Amount | 0 | null {
  for (const n of [0, 1, 2, 3] as const) if (stateEquals(n ? applyTurn(state, face, n) : state, SOLVED)) return n;
  return null;
}

// --- A person's wasted F2L moves

/** Chance per pair of an extra top turn first, and of lifting a slot out first. */
const DETOUR_ODDS: Record<Exclude<HumanLevel, 'off'>, { adjust: number; lift: number }> = {
  mild: { adjust: 0.2, lift: 0.12 },
  strong: { adjust: 0.3, lift: 0.25 },
};

const moveIndex = (face: Face, amount: Amount) => FACES.indexOf(face) * 3 + amount - 1;

/**
 * Moves a person wastes before a pair, at random: an extra turn of the top
 * (the pair then goes in from there, a longer way), or a slot lifted out
 * and put back (F U F', the pair then put in after). They never put a
 * pair in or take one out (every state on the way is no further along, so
 * a result reads the stages where they are), keep the cross whole at the
 * end, and do not begin with the face of the move before (`last`), so no
 * move joins across the stages. Empty when none comes up.
 */
function humanDetour(
  state: CubeState, t: FaceTables, done: readonly boolean[], frame: Frame, cross: Face, last: number,
  level: Exclude<HumanLevel, 'off'>, random: () => number,
): number[] {
  const odds = DETOUR_ODDS[level];
  const roll = random();
  const top = frame.U;
  const amount = (): Amount => (1 + Math.floor(random() * 3)) as Amount;
  let candidates: number[][];
  if (roll < odds.adjust) candidates = [[moveIndex(top, amount())]];
  else if (roll < odds.adjust + odds.lift) {
    const open = t.layout.slots.filter((_, k) => !done[k]);
    candidates = open.flatMap((slot) => slot.faces.flatMap((f) => ([1, 3] as Amount[]).map((d) =>
      [moveIndex(f, d), moveIndex(top, amount()), moveIndex(f, (4 - d) as Amount)])));
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
  } else return [];
  const level0 = cfopLevel(state, cross);
  return candidates.find((moves) => {
    if (last >= 0 && FACE_INDEX(moves[0]) === FACE_INDEX(last)) return false;
    let s = state;
    for (const m of moves) {
      s = applyTurn(s, MOVES[m].face, MOVES[m].amount);
      if (cfopLevel(s, cross) > level0) return false;
    }
    const pairs = t.layout.slots.map((slot) => s.cp[slot.corner] === slot.corner && s.co[slot.corner] === 0
      && s.ep[slot.edge] === slot.edge && s.eo[slot.edge] === 0);
    return cfopLevel(s, cross) === level0 && pairs.every((p, k) => p === done[k]);
  }) ?? [];
}

// --- The solve

function stageOf(piece: Piece): CfopSolvedStage {
  const turns: TestCubeTurn[] = [];
  const moveEnds: number[] = [];
  for (const m of piece.moves) {
    turns.push(...m.turns);
    moveEnds.push(turns.length - 1);
  }
  return { stage: piece.stage, moves: piece.tokens.filter(Boolean).join(' '), moveCount: piece.moves.length, turns, moveEnds };
}

/**
 * A CFOP solve of `state` with the cross on `options.cross`, up to
 * `options.until`: the stages still to do, each with its moves. Null when
 * the state is not a legal cube, or no algorithm given fits its last layer.
 */
export function solveCfop(state: CubeState, options: CfopSolveOptions): CfopSolution | null {
  if (!isSolvable(state)) return null;
  const { cross, frame, until = 'solved' } = options;
  if (frame.D !== cross) return null;
  const t = tablesFor(cross);
  const top = OPPOSITE[cross];
  let pieces: Piece[] = [];
  const result = () => ({ cross, stages: pieces.map(stageOf) });
  /** `piece` after the pieces so far, its turns joined (forced: no other way was found). */
  const add = (piece: Piece) => { pieces = join(pieces, piece, top) ?? join(pieces, piece, top, false, true)!; };
  let s = state;

  const crossMoves = solveCross(s, t);
  if (crossMoves.length) {
    add(pieceOf('cross', crossMoves, frame));
    s = applyMoveList(s, crossMoves);
  }
  if (until === 'cross') return result();

  const slots = t.layout.slots;
  const isDone = (x: CubeState) => slots.map((slot) => x.cp[slot.corner] === slot.corner && x.co[slot.corner] === 0
    && x.ep[slot.edge] === slot.edge && x.eo[slot.edge] === 0);
  const method = options.method ?? 'f2l';
  if (method !== 'f2l') {
    const p = pieceTablesFor(cross);
    const home = (x: CubeState, piece: SlotPiece) => {
      const slot = slots[piece.slot];
      return piece.kind === 'c' ? x.cp[slot.corner] === slot.corner && x.co[slot.corner] === 0 : x.ep[slot.edge] === slot.edge && x.eo[slot.edge] === 0;
    };
    const kinds: ('c' | 'e')[] = method === 'lbl' ? ['c', 'e'] : ['e', 'c'];
    const kept: SlotPiece[] = [];
    for (const kind of kinds) {
      const of = [0, 1, 2, 3].map((slot): SlotPiece => ({ slot, kind }));
      for (;;) {
        // Pieces of this kind already in (by chance too) are kept from here on.
        for (const piece of of) if (home(s, piece) && !kept.some((k) => k.slot === piece.slot && k.kind === kind)) kept.push(piece);
        const left = of.filter((piece) => !home(s, piece));
        if (left.length === 0) break;
        const placed = solveSlotPiece(s, t, p, left, kept, frame, lastMoveIndex(pieces)) ?? solveSlotPiece(s, t, p, left, kept, frame, -1);
        if (!placed) return null;
        add(pieceOf('f2l', placed.moves, frame));
        s = applyMoveList(s, placed.moves);
      }
    }
  }
  for (let done = isDone(s); done.some((d) => !d); done = isDone(s)) {
    const before = lastMoveIndex(pieces);
    const detour = options.human && options.human !== 'off'
      ? humanDetour(s, t, done, frame, cross, before, options.human, options.random ?? Math.random) : [];
    const from = applyMoveList(s, detour);
    const last = detour.length ? detour[detour.length - 1] : before;
    const pair = solvePair(from, t, done, frame, last) ?? solvePair(from, t, done, frame, -1);
    if (!pair) return null;
    const moves = [...detour, ...pair.moves];
    add(pieceOf('f2l', moves, frame));
    s = applyMoveList(s, moves);
  }
  if (until === 'f2l') return result();

  const fits = (piece: Piece) => join(pieces, piece, top) !== null;
  if (cfopLevel(s, cross) < 6) {
    const oll = byAlgorithm(s, 'oll', options.oll, frame, top, (x) => cfopLevel(x, cross) >= 6, fits);
    if (!oll) return null;
    add(oll.piece);
    s = oll.after;
  }
  if (until === 'oll') return result();
  if (lastTurn(s, top) === null) {
    const pll = byAlgorithm(s, 'pll', options.pll, frame, top, (x) => lastTurn(x, top) !== null, fits);
    if (!pll) return null;
    const auf = until === 'pll' ? 0 : lastTurn(pll.after, top)!;
    const piece = auf ? join([pll.piece], planAlg('pll', AUFS[auf], frame)!, top, true, true)![0] : pll.piece;
    if (piece) add(piece);
  } else if (until !== 'pll') {
    const auf = lastTurn(s, top)!;
    if (auf) add(planAlg('pll', AUFS[auf], frame)!);
  }
  return result();
}

// --- Timing, as a solver would make it

/** The stages a pace is set for: the four pairs share one. */
export const PACE_STAGES = ['cross', 'f2l', 'oll', 'pll'] as const;
export type PaceStage = (typeof PACE_STAGES)[number];

export interface StagePace {
  /** Moves per second while executing. */
  tps: number;
  /** The wait before the stage's first turn (its recognition), ms. Before the solve's first turn it is not timed. */
  recogMs: number;
}

export type CfopPace = Record<PaceStage, StagePace>;

/** The stage a turn finishing level `level` (cfopLevel) completes. */
const paceStage = (level: number): PaceStage => (level <= 1 ? 'cross' : level <= 5 ? 'f2l' : level === 6 ? 'oll' : 'pll');

/** The slowest a stage is made, however its TPS is drawn. */
const TPS_MIN = 0.5;

/** How far a gap between moves may stray from the stage's mean, either way, as a hand's does. */
const GAP_SPREAD = 0.35;

/** The second quarter of a half turn, and the second face of a slice, come this long after the first (as test-cube-store makes them). */
const HALF_TURN_MS = 60;
const SLICE_LAG_MS = 12;

/**
 * Each quarter turn of a solution of `start` with the wait before it, paced
 * by the stages as a solve's result reads them (cfop-split.ts: a stage ends
 * at the first turn after which the cube is that far, so an algorithm's
 * trailing AUF or a pair made with the one before counts where it falls):
 * the stage's `recogMs` before its first turn (its recognition), and its
 * moves spaced unevenly, as a hand makes them, so that moves over
 * execution, from its first turn to its last, come to its `tps`. The first
 * turn starts the timer, so its wait (the first stage's recognition) is
 * not timed.
 */
export function paceSolution(
  start: CubeState, solution: CfopSolution, pace: CfopPace, random: () => number = Math.random, human: HumanLevel = 'off',
): { turn: TestCubeTurn; waitMs: number }[] {
  if (human !== 'off') return paceLikeAPerson(start, solution, pace, human, random);
  const turns: TestCubeTurn[] = [];
  /** Whether each turn begins a move. */
  const begins: boolean[] = [];
  for (const stage of solution.stages) {
    stage.turns.forEach((turn, i) => {
      turns.push(turn);
      begins.push(i === 0 || stage.moveEnds.includes(i - 1));
    });
  }
  // Where the stages end, read from the states as a solve's result reads them.
  const segments: { end: number; stage: PaceStage }[] = [];
  let reached = cfopLevel(start, solution.cross);
  let state = start;
  turns.forEach(([face, amount], i) => {
    state = applyTurn(state, face, amount);
    const level = cfopLevel(state, solution.cross);
    if (level > reached) {
      segments.push({ end: i, stage: paceStage(reached + 1) });
      reached = level;
    }
  });
  if (turns.length > 0 && segments[segments.length - 1]?.end !== turns.length - 1) segments.push({ end: turns.length - 1, stage: paceStage(reached + 1) });

  const out: { turn: TestCubeTurn; waitMs: number }[] = [];
  let from = 0;
  for (const { end, stage } of segments) {
    const { tps, recogMs } = pace[stage];
    const inner = (i: number) => (turns[i][2] ? SLICE_LAG_MS : HALF_TURN_MS);
    let moves = 0;
    let innerTotal = 0;
    for (let i = from; i <= end; i++) {
      if (begins[i] || i === from) moves++;
      else innerTotal += inner(i);
    }
    const between = moves > 1 ? Math.max(40, (moves * 1000 / tps - innerTotal) / (moves - 1)) : 0;
    // Uneven gaps with the mean kept: weights around 1, scaled to average 1.
    const weights = Array.from({ length: Math.max(0, moves - 1) }, () => 1 + GAP_SPREAD * (2 * random() - 1));
    const mean = weights.reduce((a, b) => a + b, 0) / (weights.length || 1);
    let gap = 0;
    for (let i = from; i <= end; i++) {
      const waitMs = i === from ? recogMs : begins[i] ? Math.max(40, between * weights[gap++] / mean) : inner(i);
      out.push({ turn: turns[i], waitMs: Math.round(waitMs) });
    }
    from = end + 1;
  }
  return out;
}

// --- Timing as a person's, stage by stage (human-like)

interface Archetype { recog: [number, number]; tps: [number, number] }

/** How a pair goes, as factors of the F2L pace: one of each, shuffled, for the pairs of a solve. */
const PAIR_KINDS: Archetype[] = [
  { recog: [0.3, 0.6], tps: [1.15, 1.35] }, // seen at once, in fast
  { recog: [1.6, 2.4], tps: [0.9, 1.05] }, // looked for
  { recog: [0.8, 1.2], tps: [0.7, 0.85] }, // a long, awkward case
  { recog: [0.8, 1.2], tps: [0.92, 1.08] }, // as set
];
/** Seen during the pair before: no pause at all. */
const LOOKAHEAD: Archetype = { recog: [0, 0.08], tps: [1, 1.2] };

const HUMAN: Record<Exclude<HumanLevel, 'off'>, {
  /** How far the pair kinds go from the pace (1: as listed). */
  pairs: number;
  /** Chance that one pair is looked ahead to. */
  lookahead: number;
  /** Other stages' factors, either way. */
  spread: number;
  /** Chances of a hitch at a gap, a regrip in a stage, an AUF tried before OLL or PLL, a top turn overshot in F2L. */
  hitch: number;
  regrip: number;
  dither: number;
  overshoot: number;
}> = {
  mild: { pairs: 0.7, lookahead: 0.2, spread: 0.3, hitch: 0.05, regrip: 0.15, dither: 0.3, overshoot: 0.12 },
  strong: { pairs: 1, lookahead: 0.35, spread: 0.5, hitch: 0.1, regrip: 0.35, dither: 0.5, overshoot: 0.25 },
};

interface PacedTurn {
  turn: TestCubeTurn;
  /** Begins a move as a result counts them. */
  begins: boolean;
  /** A wasted quarter (an AUF tried, an overshoot) with its own wait; it joins the move beside it. */
  extraMs?: number;
}

/**
 * paceSolution's timing with a person's unevenness: each stage's TPS and
 * recognition drawn around the pace (the pairs each a different kind, now
 * and then one looked ahead to; their means kept to the pace), short
 * hitches, a regrip, triggers (R U R') made fast, and wasted quarter turns
 * of the top: an AUF tried the wrong way and turned back before OLL or PLL,
 * an F2L top turn overshot and turned back. A result joins those with the
 * moves beside them (U U' is nothing), so they cost time only; no state on
 * the way is further along than the cube was before them.
 */
function paceLikeAPerson(start: CubeState, solution: CfopSolution, pace: CfopPace, level: Exclude<HumanLevel, 'off'>, random: () => number): { turn: TestCubeTurn; waitMs: number }[] {
  const h = HUMAN[level];
  const between = (lo: number, hi: number) => lo + (hi - lo) * random();
  const top = OPPOSITE[solution.cross];
  const all: PacedTurn[] = [];
  for (const stage of solution.stages) {
    stage.turns.forEach((turn, i) => all.push({ turn, begins: i === 0 || stage.moveEnds.includes(i - 1) }));
  }

  // The stages as a result reads them, each with the state it starts from and the highest level reached before it.
  const segments: { stage: PaceStage; turns: PacedTurn[]; from: CubeState; reached: number }[] = [];
  let reached = cfopLevel(start, solution.cross);
  let state = start;
  let open: PacedTurn[] = [];
  let from = start;
  all.forEach((t, i) => {
    state = applyTurn(state, t.turn[0], t.turn[1]);
    open.push(t);
    const lv = cfopLevel(state, solution.cross);
    if (lv > reached || i === all.length - 1) {
      segments.push({ stage: paceStage(reached + 1), turns: open, from, reached });
      reached = Math.max(reached, lv);
      open = [];
      from = state;
    }
  });

  // Wasted quarters of the top, where they put nothing further along.
  const quarter = (face: Face, amount: 1 | 3): TestCubeTurn => [face, amount];
  const fits = (s: CubeState, turns: readonly TestCubeTurn[], most: number) => {
    let x = s;
    for (const [f, n] of turns) {
      x = applyTurn(x, f, n);
      if (cfopLevel(x, solution.cross) > most) return false;
    }
    return true;
  };
  for (const seg of segments) {
    const turns: PacedTurn[] = [];
    let s = seg.from;
    if ((seg.stage === 'oll' || seg.stage === 'pll') && seg.turns[0].begins && random() < h.dither) {
      const n = random() < 0.5 ? 1 : 3;
      const tried = [quarter(top, n), quarter(top, n === 1 ? 3 : 1)];
      if (fits(s, tried, seg.reached)) {
        turns.push({ turn: tried[0], begins: true }, { turn: tried[1], begins: false, extraMs: between(180, 320) });
        // The tried AUF takes the recognition and counts as the first move (a result joins them).
        seg.turns[0] = { ...seg.turns[0], begins: false, extraMs: between(150, 280) };
      }
    }
    seg.turns.forEach((t, i) => {
      turns.push(t);
      s = applyTurn(s, t.turn[0], t.turn[1]);
      const lone = t.begins && (seg.turns[i + 1]?.begins ?? false) && t.turn[0] === top && !t.turn[2];
      if (seg.stage === 'f2l' && lone && random() < h.overshoot) {
        const over = [quarter(top, t.turn[1] as 1 | 3), quarter(top, t.turn[1] === 1 ? 3 : 1)];
        if (fits(s, over, seg.reached)) turns.push({ turn: over[0], begins: false, extraMs: between(60, 90) }, { turn: over[1], begins: false, extraMs: between(140, 240) });
      }
    });
    seg.turns = turns;
  }

  // Each stage's factors: the pairs one kind each, the means kept to the pace.
  const factor = (spread: number) => 1 + spread * (2 * random() - 1);
  const f2l = segments.map((seg, i) => (seg.stage === 'f2l' ? i : -1)).filter((i) => i >= 0);
  const kinds = [...PAIR_KINDS];
  for (let i = kinds.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
  }
  if (f2l.length > 1 && random() < h.lookahead) kinds[1 + Math.floor(random() * Math.min(3, f2l.length - 1))] = LOOKAHEAD;
  const toward = (x: number) => 1 + (x - 1) * h.pairs;
  const factors = segments.map((seg) => (seg.stage === 'f2l' ? null : { recog: factor(h.spread), tps: factor(h.spread * 0.6) }));
  f2l.forEach((i, k) => {
    const kind = kinds[k % kinds.length];
    factors[i] = { recog: kind === LOOKAHEAD ? between(...kind.recog) : toward(between(...kind.recog)), tps: toward(between(...kind.tps)) };
  });
  const timed = f2l.filter((i) => i > 0);
  const meanOf = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
  const recogMean = meanOf(timed.map((i) => factors[i]!.recog));
  const tpsMean = meanOf(f2l.map((i) => factors[i]!.tps));
  for (const i of timed) factors[i]!.recog /= recogMean || 1;
  for (const i of f2l) factors[i]!.tps /= tpsMean || 1;

  const out: { turn: TestCubeTurn; waitMs: number }[] = [];
  segments.forEach((seg, si) => {
    const { tps, recogMs } = pace[seg.stage];
    const f = factors[si]!;
    const stageTps = Math.max(TPS_MIN, tps * f.tps);
    const inner = (t: PacedTurn) => t.extraMs ?? (t.turn[2] ? SLICE_LAG_MS : HALF_TURN_MS);
    const starts = seg.turns.flatMap((t, i) => (i === 0 || t.begins ? [i] : []));
    const innerTotal = seg.turns.reduce((n, t, i) => n + (i === 0 || t.begins ? 0 : inner(t)), 0);
    const moves = starts.length;
    const gap = moves > 1 ? Math.max(40, (moves * 1000 / stageTps - innerTotal) / (moves - 1)) : 0;
    // Gap weights: uneven, a trigger's quick, a hitch's long, a regrip once at most; the mean kept.
    const faceOf = (k: number) => seg.turns[starts[k]].turn[0];
    const weights = starts.slice(1).map((_, g) => {
      const k = g + 1;
      let w = 1 + GAP_SPREAD * (2 * random() - 1);
      const trigger = (k >= 1 && k + 1 < moves && faceOf(k - 1) === faceOf(k + 1) && faceOf(k) !== faceOf(k - 1))
        || (k >= 2 && faceOf(k - 2) === faceOf(k) && faceOf(k - 1) !== faceOf(k));
      if (trigger) w *= 0.55;
      if (random() < h.hitch) w *= between(2, 3.5);
      return w;
    });
    if (weights.length > 2 && random() < h.regrip) weights[1 + Math.floor(random() * (weights.length - 2))] *= between(2.5, 4);
    const mean = meanOf(weights);
    let g = 0;
    seg.turns.forEach((t, i) => {
      const waitMs = i === 0 ? (si === 0 ? recogMs : recogMs * f.recog) : t.begins ? Math.max(40, gap * weights[g++] / mean) : inner(t);
      out.push({ turn: t.turn, waitMs: Math.round(waitMs) });
    });
  });
  return out;
}
