// The shortest crosses of a scrambled cube, for the cross solve's result:
// for each colour, every move sequence of the fewest face turns (HTM, a half
// turn one move) that solves that colour's cross, then the best few of all
// colours, written as the cube is held where it is shown (as it was solved,
// or as the scramble is held), turned over to put the cross at the bottom
// first when it is not there.
//
// Each colour's distance is read from a table of its four cross edges
// (24^4 entries, built once by breadth-first search, about 20 ms each), and
// its sequences are found by a depth-first search that only steps a move
// closer each time. Turns of opposite faces in a row are searched in one
// order only, so U D and D U are one sequence. A sequence that makes a cross
// of any colour before its last move is left out: the cross solve would have
// ended there.

import { applyTurn, FACES, SOLVED, type Amount, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { FACE_COLOUR, turnedDown, userFace, type CubeColour, type Frame } from '@/lib/smart-cube/holding';

const OPPOSITE: Record<Face, Face> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' };
const AMOUNTS: readonly Amount[] = [1, 2, 3];
const MOVE_COUNT = 18;
const faceOf = (m: number) => Math.floor(m / 3);

/** Where an edge code (position * 2 + flip) goes under each move. */
const EDGE_MOVE: Uint8Array[] = [];
for (const face of FACES) {
  for (const amount of AMOUNTS) {
    const b = applyTurn(SOLVED, face, amount);
    const map = new Uint8Array(24);
    for (let i = 0; i < 12; i++) for (let o = 0; o < 2; o++) map[b.ep[i] * 2 + o] = i * 2 + ((o + b.eo[i]) % 2);
    EDGE_MOVE.push(map);
  }
}

/** The edges on each face (its cross edges), as positions and pieces of the solved cube. */
const CROSS_EDGES: number[][] = FACES.map((face) => {
  const b = applyTurn(SOLVED, face, 1);
  return b.ep.flatMap((p, i) => (p !== i ? [i] : []));
});

const SIZE = 24 ** 4;
let tables: Uint8Array[] | null = null;

function buildTable(edges: readonly number[]): Uint8Array {
  const table = new Uint8Array(SIZE).fill(255);
  const queue = new Uint32Array(SIZE);
  const start = ((edges[0] * 2 * 24 + edges[1] * 2) * 24 + edges[2] * 2) * 24 + edges[3] * 2;
  table[start] = 0;
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  while (head < tail) {
    const index = queue[head++];
    const d = table[index] + 1;
    const a = Math.floor(index / 13824);
    const b = Math.floor(index / 576) % 24;
    const c = Math.floor(index / 24) % 24;
    const e = index % 24;
    for (let m = 0; m < MOVE_COUNT; m++) {
      const map = EDGE_MOVE[m];
      const next = ((map[a] * 24 + map[b]) * 24 + map[c]) * 24 + map[e];
      if (table[next] === 255) {
        table[next] = d;
        queue[tail++] = next;
      }
    }
  }
  return table;
}

/** Each face's cross table, built on first use and kept. */
export function crossTables(): Uint8Array[] {
  tables ??= CROSS_EDGES.map(buildTable);
  return tables;
}

/** Codes of the 12 edge pieces, by piece. */
function edgeCodes(state: CubeState): Uint8Array {
  const codes = new Uint8Array(12);
  for (let p = 0; p < 12; p++) codes[state.ep[p]] = p * 2 + state.eo[p];
  return codes;
}

const indexOf = (codes: Uint8Array, edges: readonly number[]) =>
  ((codes[edges[0]] * 24 + codes[edges[1]]) * 24 + codes[edges[2]]) * 24 + codes[edges[3]];

/** A cube-frame face turn. */
export interface CrossTurn { face: Face; amount: Amount }

/** Each face's fewest moves to its cross, in FACES order. */
export function crossDistances(state: CubeState): number[] {
  const t = crossTables();
  const codes = edgeCodes(state);
  return FACES.map((_, f) => t[f][indexOf(codes, CROSS_EDGES[f])]);
}

/**
 * Every shortest sequence to the cross on cube face `face` that makes no
 * cross (of any colour) before its end, as cube-frame turns. With `ends`
 * false, one that makes another colour's cross on the way counts too (a
 * CFOP solve goes on past it).
 */
export function shortestCrosses(state: CubeState, face: Face, ends = true): CrossTurn[][] {
  const t = crossTables();
  const f = FACES.indexOf(face);
  const start = edgeCodes(state);
  const depth = t[f][indexOf(start, CROSS_EDGES[f])];
  const stack = Array.from({ length: depth + 1 }, () => new Uint8Array(12));
  stack[0].set(start);
  const path: number[] = [];
  const found: CrossTurn[][] = [];
  const search = (level: number, last: number) => {
    const codes = stack[level];
    if (level === depth) {
      found.push(path.map((m) => ({ face: FACES[faceOf(m)], amount: AMOUNTS[m % 3] })));
      return;
    }
    const next = stack[level + 1];
    for (let m = 0; m < MOVE_COUNT; m++) {
      if (last >= 0) {
        const mf = faceOf(m);
        const lf = faceOf(last);
        if (mf === lf || (FACES[mf] === OPPOSITE[FACES[lf]] && mf < lf)) continue;
      }
      const map = EDGE_MOVE[m];
      for (let p = 0; p < 12; p++) next[p] = map[codes[p]];
      if (t[f][indexOf(next, CROSS_EDGES[f])] !== depth - level - 1) continue;
      // No cross of any colour before the last move.
      if (ends && level + 1 < depth && t.some((table, g) => table[indexOf(next, CROSS_EDGES[g])] === 0)) continue;
      path.push(m);
      search(level + 1, m);
      path.pop();
    }
  };
  search(0, -1);
  return found;
}

/** A shortest cross, as the result shows it. */
export interface OptimalCross {
  colour: CubeColour;
  /** The whole-cube rotation from the holding given that puts the cross at the bottom ('' when it is there). */
  rotation: string;
  /** The moves as written from the cube so turned over. */
  moves: string[];
  /** The same moves as cube-frame turns. */
  turns: CrossTurn[];
}

const SUFFIX: Record<Amount, string> = { 1: '', 2: '2', 3: "'" };
/** Of two turns of opposite faces in a row, the one written first. */
const WRITTEN_ORDER: readonly Face[] = ['R', 'L', 'U', 'D', 'F', 'B'];

/** Cube-frame turns written from `frame`, a pair of opposite faces in WRITTEN_ORDER. */
function write(turns: readonly CrossTurn[], frame: Frame): { moves: string[]; turns: CrossTurn[] } {
  const items = turns.map((turn) => ({ turn, face: userFace(frame, turn.face) }));
  for (let i = 0; i + 1 < items.length; i++) {
    const [a, b] = [items[i], items[i + 1]];
    if (OPPOSITE[a.face] === b.face && WRITTEN_ORDER.indexOf(b.face) < WRITTEN_ORDER.indexOf(a.face)) {
      items[i] = b;
      items[i + 1] = a;
    }
  }
  return { moves: items.map(({ turn, face }) => `${face}${SUFFIX[turn.amount]}`), turns: items.map(({ turn }) => turn) };
}

/**
 * How awkward a sequence is to turn, for ordering sequences of one length:
 * a turn of the back face or a rotation before it counts one each; then the
 * fewest back turns, then the fewest left turns. Lower is easier.
 */
function awkwardness(cross: OptimalCross): number[] {
  const count = (face: string) => cross.moves.filter((m) => m[0] === face).length;
  const rotations = cross.rotation ? cross.rotation.split(' ').length : 0;
  return [count('B') + rotations, count('B'), count('L')];
}

function compare(a: OptimalCross, b: OptimalCross): number {
  if (a.moves.length !== b.moves.length) return a.moves.length - b.moves.length;
  const [x, y] = [awkwardness(a), awkwardness(b)];
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
  const [p, q] = [`${a.rotation} ${a.moves.join(' ')}`, `${b.rotation} ${b.moves.join(' ')}`];
  return p < q ? -1 : p > q ? 1 : 0;
}

/**
 * The best `limit` shortest crosses of `state` (cube frame), of any colour:
 * each the fewest moves to its own colour's cross, shorter first, then the
 * easier to turn (awkwardness), written from `frame` (how the cube is
 * held where it is shown) turned over to put the cross at the bottom.
 * `colours` limits the colours (all when absent); `ends` as for
 * shortestCrosses.
 */
export function optimalCrosses(state: CubeState, frame: Frame, limit = 3, colours?: readonly CubeColour[], ends = true): OptimalCross[] {
  const distances = crossDistances(state);
  const faces = FACES.filter((face) => !colours || colours.includes(FACE_COLOUR[face]))
    .sort((a, b) => distances[FACES.indexOf(a)] - distances[FACES.indexOf(b)]);
  const all: OptimalCross[] = [];
  for (const face of faces) {
    // Faces in order of distance: once `limit` are found, a longer colour cannot get in.
    if (all.length >= limit && distances[FACES.indexOf(face)] > all.sort(compare)[limit - 1].moves.length) break;
    const colour = FACE_COLOUR[face];
    const down = turnedDown(frame, colour);
    for (const turns of shortestCrosses(state, face, ends)) all.push({ colour, rotation: down.rotation, ...write(turns, down.frame) });
  }
  const seen = new Set<string>();
  return all.sort(compare).filter((cross) => {
    // Opposite faces in a row in one order, as the search found them.
    const turns = [...cross.turns];
    for (let i = 0; i + 1 < turns.length; i++) {
      if (OPPOSITE[turns[i].face] === turns[i + 1].face && FACES.indexOf(turns[i].face) > FACES.indexOf(turns[i + 1].face)) {
        [turns[i], turns[i + 1]] = [turns[i + 1], turns[i]];
      }
    }
    const key = turns.map((t) => `${t.face}${t.amount}`).join('');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, limit);
}
