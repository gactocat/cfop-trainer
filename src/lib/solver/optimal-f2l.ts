// The shortest moves that put one F2L pair into its slot, for a solve's
// stage: from the cube as the stage began, every move sequence of the fewest
// face turns (HTM, a half turn one move; any face, D and B too) that ends
// with the cross, the pairs kept and the target slot's corner and edge all
// in place, written as the cube is held (the cross at the bottom), each
// turned about the vertical first (y, y', y2, not counted) when that makes
// it easier to turn.
//
// An iterative-deepening search, bounded by distance tables of four pieces
// each (24^4 entries, breadth-first over all 18 moves, built once per cross
// face and slot as needed, about 20 ms each): the cross edges; each slot's
// corner and edge with the two cross edges beside it, and with the two
// opposite. Turns of opposite faces in a row are searched in one order only.
// The last pair (three kept) takes about 1 ms, its 9 tables 0.2 s the first
// time (scripts/verify-optimal-f2l.mts).

import { applyTurn, FACES, SOLVED, type Amount, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { FACE_COLOUR, rotateFrame, turnedDown, userFace, type Frame } from '@/lib/smart-cube/holding';
import { slotPieces } from '@/lib/solve/cfop-split';

const OPPOSITE: Record<Face, Face> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' };
const AMOUNTS: readonly Amount[] = [1, 2, 3];
const MOVE_COUNT = 18;
const faceOf = (m: number) => Math.floor(m / 3);

/** Where an edge code (position * 2 + flip) and a corner code (position * 3 + twist) go under each move. */
const EDGE_MOVE: Uint8Array[] = [];
const CORNER_MOVE: Uint8Array[] = [];
for (const face of FACES) {
  for (const amount of AMOUNTS) {
    const b = applyTurn(SOLVED, face, amount);
    const edges = new Uint8Array(24);
    const corners = new Uint8Array(24);
    for (let i = 0; i < 12; i++) for (let o = 0; o < 2; o++) edges[b.ep[i] * 2 + o] = i * 2 + ((o + b.eo[i]) % 2);
    for (let i = 0; i < 8; i++) for (let o = 0; o < 3; o++) corners[b.cp[i] * 3 + o] = i * 3 + ((o + b.co[i]) % 3);
    EDGE_MOVE.push(edges);
    CORNER_MOVE.push(corners);
  }
}

type Kind = 'c' | 'e';
/** A tracked piece: a corner or an edge, by its number in the solved cube. */
interface Piece { kind: Kind; piece: number }

const SIZE = 24 ** 4;
const tables = new Map<string, Uint8Array>();

/** The distance table of four pieces over every move, built on first use and kept. */
function tableOf(pieces: readonly Piece[]): Uint8Array {
  const key = pieces.map((p) => p.kind + p.piece).join(',');
  let table = tables.get(key);
  if (table) return table;
  table = new Uint8Array(SIZE).fill(255);
  const queue = new Uint32Array(SIZE);
  const start = pieces.reduce((index, p) => index * 24 + p.piece * (p.kind === 'e' ? 2 : 3), 0);
  table[start] = 0;
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  const maps = Array.from({ length: MOVE_COUNT }, (_, m) => pieces.map((p) => (p.kind === 'e' ? EDGE_MOVE[m] : CORNER_MOVE[m])));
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
  tables.set(key, table);
  return table;
}

const edgeCode = (s: CubeState, piece: number) => {
  const p = s.ep.indexOf(piece);
  return p * 2 + s.eo[p];
};
const cornerCode = (s: CubeState, piece: number) => {
  const p = s.cp.indexOf(piece);
  return p * 3 + s.co[p];
};

/** A cube-frame face turn. */
export interface PairTurn { face: Face; amount: Amount }

/** The F2L slots around a cross face, as `slotPieces` numbers them, each with the cross edges beside it and opposite. */
function slotsOf(cross: Face) {
  const { crossEdges, slots } = slotPieces(cross);
  const onFace = (face: Face) => {
    const b = applyTurn(SOLVED, face, 1);
    return b.ep.flatMap((p, i) => (p !== i ? [i] : []));
  };
  return slots.map(({ corner, edge }) => {
    const sides = FACES.filter((f) => f !== cross && f !== OPPOSITE[cross] && onFace(f).includes(edge));
    const near = crossEdges.filter((e) => sides.some((f) => onFace(f).includes(e)));
    const far = crossEdges.filter((e) => !near.includes(e));
    return { corner, edge, near, far };
  });
}

/** Most solutions collected at the shortest length before the search stops listing them. */
const MAX_FOUND = 400;
/** The longest pair searched for; one pair needs far fewer. */
const MAX_DEPTH = 16;

/**
 * Every shortest sequence (up to MAX_FOUND) from `state` to the cross on
 * cube face `cross` with the pairs of `keep` and `target` in their slots
 * (slot numbers as `slotPieces(cross).slots`), as cube-frame turns.
 */
export function shortestPairs(state: CubeState, cross: Face, target: number, keep: readonly number[]): PairTurn[][] {
  const slots = slotsOf(cross);
  const { crossEdges } = slotPieces(cross);
  const kept = keep.filter((s) => s !== target);
  // Tracked: the cross edges, then each slot's corner and edge (the target first).
  const tracked: Piece[] = [
    ...crossEdges.map((piece): Piece => ({ kind: 'e', piece })),
    ...[target, ...kept].flatMap((s): Piece[] => [{ kind: 'c', piece: slots[s].corner }, { kind: 'e', piece: slots[s].edge }]),
  ];
  const at = (kind: Kind, piece: number) => tracked.findIndex((p) => p.kind === kind && p.piece === piece);
  // Each bound: a table and the tracked codes it is indexed by.
  const bounds: { table: Uint8Array; idx: number[] }[] = [];
  const add = (pieces: Piece[]) => bounds.push({ table: tableOf(pieces), idx: pieces.map((p) => at(p.kind, p.piece)) });
  add(crossEdges.map((piece) => ({ kind: 'e', piece })));
  const pair = (s: number): Piece[] => [{ kind: 'c', piece: slots[s].corner }, { kind: 'e', piece: slots[s].edge }];
  const all = [target, ...kept];
  for (const s of all) {
    add([...pair(s), ...slots[s].near.map((piece): Piece => ({ kind: 'e', piece }))]);
    add([...pair(s), ...slots[s].far.map((piece): Piece => ({ kind: 'e', piece }))]);
  }

  const N = tracked.length;
  const moveOf = tracked.map((p) => (p.kind === 'e' ? EDGE_MOVE : CORNER_MOVE));
  const stack = new Uint8Array(N * (MAX_DEPTH + 1));
  tracked.forEach((p, k) => { stack[k] = p.kind === 'e' ? edgeCode(state, p.piece) : cornerCode(state, p.piece); });
  const bound = (base: number) => {
    let h = 0;
    for (const { table, idx } of bounds) {
      const d = table[((stack[base + idx[0]] * 24 + stack[base + idx[1]]) * 24 + stack[base + idx[2]]) * 24 + stack[base + idx[3]]];
      if (d > h) h = d;
    }
    return h;
  };

  const path: number[] = [];
  const found: PairTurn[][] = [];
  const search = (depth: number, togo: number, last: number) => {
    const base = depth * N;
    const h = bound(base);
    if (h === 0) {
      if (togo === 0) found.push(path.map((m) => ({ face: FACES[faceOf(m)], amount: AMOUNTS[m % 3] })));
      return;
    }
    if (h > togo) return;
    const next = base + N;
    for (let m = 0; m < MOVE_COUNT; m++) {
      if (last >= 0) {
        const mf = faceOf(m);
        const lf = faceOf(last);
        if (mf === lf || (FACES[mf] === OPPOSITE[FACES[lf]] && mf < lf)) continue;
      }
      for (let k = 0; k < N; k++) stack[next + k] = moveOf[k][m][stack[base + k]];
      path.push(m);
      search(depth + 1, togo - 1, m);
      path.pop();
      if (found.length >= MAX_FOUND) return;
    }
  };
  for (let d = bound(0); d <= MAX_DEPTH; d++) {
    search(0, d, -1);
    if (found.length) return found;
  }
  return [];
}

/** A shortest pair, as a stage's dialog shows it. */
export interface OptimalPair {
  /**
   * The rotation before it, not counted: a turn about the vertical (y, y',
   * y2), after the one that puts the cross at the bottom when it is not.
   */
  rotation: string;
  /** How the cube is held after the rotation. */
  frame: Frame;
  /** The moves as written from the cube so held. */
  moves: string[];
  /** The same moves as cube-frame turns. */
  turns: PairTurn[];
}

const SUFFIX: Record<Amount, string> = { 1: '', 2: '2', 3: "'" };
/** Of two turns of opposite faces in a row, the one written first. */
const WRITTEN_ORDER: readonly Face[] = ['R', 'L', 'U', 'D', 'F', 'B'];
const Y_TURNS = [['', 0], ['y', 1], ["y'", 3], ['y2', 2]] as const;

function write(turns: readonly PairTurn[], frame: Frame): { moves: string[]; turns: PairTurn[] } {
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
 * How awkward a pair is to turn, lower easier: B and D turns and a rotation
 * before it one each; then the B and D turns alone; then the rotation; then
 * L turns, then F turns (R and U are the easiest).
 */
function awkwardness(pair: OptimalPair): number[] {
  const count = (face: string) => pair.moves.filter((m) => m[0] === face).length;
  const hard = count('B') + count('D');
  const rotation = /y/.test(pair.rotation) ? 1 : 0;
  return [hard + rotation, hard, rotation, count('L'), count('F')];
}

function compare(a: OptimalPair, b: OptimalPair): number {
  if (a.moves.length !== b.moves.length) return a.moves.length - b.moves.length;
  const [x, y] = [awkwardness(a), awkwardness(b)];
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
  const [p, q] = [`${a.rotation} ${a.moves.join(' ')}`, `${b.rotation} ${b.moves.join(' ')}`];
  return p < q ? -1 : p > q ? 1 : 0;
}

/**
 * The best `limit` shortest pairs for slot `target` (`slotPieces(cross)`
 * numbers) from `state` (cube frame), keeping the cross and the pairs of
 * `keep`, written from `frame` turned over to put the cross at the bottom
 * (as it is held for F2L), each from the turn about the vertical that makes
 * it easiest (awkwardness), easiest first.
 */
export function optimalPairs(state: CubeState, frame: Frame, cross: Face, target: number, keep: readonly number[], limit = 3): OptimalPair[] {
  const down = turnedDown(frame, FACE_COLOUR[cross]);
  const seen = new Set<string>();
  const best: OptimalPair[] = [];
  for (const turns of shortestPairs(state, cross, target, keep)) {
    const key = turns.map((t) => `${t.face}${t.amount}`).join('');
    if (seen.has(key)) continue;
    seen.add(key);
    const ways = Y_TURNS.map(([y, times]) => {
      const held = rotateFrame(down.frame, 'y', times);
      return { rotation: [down.rotation, y].filter(Boolean).join(' '), frame: held, ...write(turns, held) };
    });
    best.push(ways.sort(compare)[0]);
  }
  return best.sort(compare).slice(0, limit);
}
