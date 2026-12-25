// A Roux solve worked out as a person makes one, for the developer cube, from
// the method's definition: the first block (a 1x2x3 at the bottom left), the
// second (the same at the right), the last four corners by an algorithm
// (CMLL), and the last six edges with M and U turns (LSE).
//
// - First block: the shortest with any face, M and r, of the four sides that
//   go with the bottom colour, or on the side asked for.
// - Second block: the shortest with U, R, r and M, which leave the first be.
// - CMLL: an OLL or PLL algorithm (they keep both blocks) that solves the
//   corners but for a turn of the top, after an AUF; two when none does.
// - LSE: the edges oriented, then UL and UR in with the corners, then the
//   middle slice, each the shortest.
//
// Pieces are followed as the user holds the cube, the centres of the middle
// slice moving with it, as M and wide turns leave them. The turns given are
// the cube's: a slice as both faces together, a wide turn as the face
// opposite it, all in the frame the moves before left.

import { applyTurn, FACES, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { rotateFrame, userFace, type Frame } from '@/lib/smart-cube/holding';
import { planSetup } from '@/lib/smart-cube/setup-guide';
import { stepTurns, type TestCubeTurn } from '@/lib/smart-cube/test-cube';
import { CORNER_FACES, EDGE_FACES, OPPOSITE, type RouxStage } from '@/lib/solve/cfop-split';
import type { CfopPace, HumanLevel, PaceStage } from '@/lib/solver/cfop-solver';
import { isSolvable } from '@/lib/solver/two-phase';

export interface RouxMove {
  /** As the user makes it: "R", "U2", "M'", "r"; an algorithm's as written. */
  move: string;
  turns: TestCubeTurn[];
}

export interface RouxSolution {
  /** How the cube is held from the start: the blocks at the bottom, the first at the left. */
  frame: Frame;
  /** In order; a stage already done has no moves. */
  stages: { stage: RouxStage; moves: RouxMove[] }[];
}

// --- Stickers as held: a place and the way it faces

type Vec = readonly [number, number, number];
const WAY: Record<Face, Vec> = { R: [1, 0, 0], L: [-1, 0, 0], U: [0, 1, 0], D: [0, -1, 0], F: [0, 0, 1], B: [0, 0, -1] };
/** A quarter turn clockwise of R, U and F, of any vector. */
const QUARTER: Record<'x' | 'y' | 'z', (v: Vec) => Vec> = {
  x: ([x, y, z]) => [x, z, -y],
  y: ([x, y, z]) => [-z, y, x],
  z: ([x, y, z]) => [y, -x, z],
};

/** A piece's sticker: the faces its place is on, the one it faces first. */
const keyOf = (faces: readonly Face[]) => faces[0] + [...faces.slice(1)].sort().join('');
const EDGE_STICKERS = EDGE_FACES.flatMap(([a, b]) => [[a, b], [b, a]]) as Face[][];
const CORNER_STICKERS = CORNER_FACES.flatMap(([a, b, c]) => [[a, b, c], [b, c, a], [c, a, b]]) as Face[][];
const CENTRES = FACES.map((f) => [f]) as Face[][];
const INDEX = Object.fromEntries([EDGE_STICKERS, CORNER_STICKERS, CENTRES].flatMap((list) => list.map((faces, i) => [keyOf(faces), i]))) as Record<string, number>;

const TURNS: Record<string, { axis: 'x' | 'y' | 'z'; layers: number[]; way: 1 | -1 }> = {
  U: { axis: 'y', layers: [1], way: 1 }, D: { axis: 'y', layers: [-1], way: -1 },
  R: { axis: 'x', layers: [1], way: 1 }, L: { axis: 'x', layers: [-1], way: -1 },
  F: { axis: 'z', layers: [1], way: 1 }, B: { axis: 'z', layers: [-1], way: -1 },
  M: { axis: 'x', layers: [0], way: -1 }, r: { axis: 'x', layers: [0, 1], way: 1 },
};
const AXIS_AT = { x: 0, y: 1, z: 2 } as const;
const SUFFIX = ['', '', '2', "'"];

interface HeldMove { name: string; letter: string; amount: 1 | 2 | 3; edges: Uint8Array; corners: Uint8Array; centres: Uint8Array }

function heldMove(letter: string, amount: 1 | 2 | 3): HeldMove {
  const { axis, layers, way } = TURNS[letter];
  const map = (stickers: readonly Face[][]) => Uint8Array.from(stickers, (faces) => {
    const at = faces.reduce((sum, f) => sum + WAY[f][AXIS_AT[axis]], 0);
    if (!layers.includes(at)) return INDEX[keyOf(faces)];
    const turned = faces.map((f) => {
      let v = WAY[f];
      for (let n = 0; n < ((way * amount) + 4) % 4; n++) v = QUARTER[axis](v);
      return FACES.find((g) => WAY[g].every((c, i) => c === v[i]))!;
    });
    return INDEX[keyOf(turned)];
  });
  return { name: letter + SUFFIX[amount], letter, amount, edges: map(EDGE_STICKERS), corners: map(CORNER_STICKERS), centres: map(CENTRES) };
}
const movesOf = (letters: string) => [...letters].flatMap((letter) => ([1, 2, 3] as const).map((n) => heldMove(letter, n)));
const FB_MOVES = movesOf('UDFBRLMr');
const SB_MOVES = movesOf('URrM');
const LSE_MOVES = movesOf('MU');

/** The cube's turns of a move made held in `frame`, the faces of a slice quarter in either order, and the frame after it. */
function cubeTurns({ letter, amount }: Pick<HeldMove, 'letter' | 'amount'>, frame: Frame, random: () => number): { turns: TestCubeTurn[]; frame: Frame } {
  const n = amount === 3 ? 3 : 1;
  const quarters = amount === 2 ? 2 : 1;
  const turns: TestCubeTurn[] = [];
  for (let q = 0; q < quarters; q++) {
    if (letter === 'M') {
      const pair: [Face, 1 | 3][] = [[frame.R, n], [frame.L, n === 1 ? 3 : 1]];
      if (random() < 0.5) pair.reverse();
      turns.push(pair[0], [...pair[1], true]);
    } else turns.push([letter === 'r' ? frame.L : frame[letter as Face], n]);
  }
  return { turns, frame: letter === 'M' ? rotateFrame(frame, 'x', -amount) : letter === 'r' ? rotateFrame(frame, 'x', amount) : frame };
}

// --- Pieces followed: where the sticker of a piece in its first colour is

const edgeAt = (s: CubeState, frame: Frame, colours: readonly [Face, Face]): number => {
  const piece = EDGE_FACES.findIndex((f) => colours.every((c) => f.includes(c)));
  const p = s.ep.indexOf(piece);
  const n = (EDGE_FACES[piece].indexOf(colours[0]) + s.eo[p]) % 2;
  return INDEX[keyOf([EDGE_FACES[p][n], EDGE_FACES[p][1 - n]].map((f) => userFace(frame, f)))];
};
const cornerAt = (s: CubeState, frame: Frame, colours: readonly Face[]): number => {
  const piece = CORNER_FACES.findIndex((f) => colours.every((c) => f.includes(c)));
  const p = s.cp.indexOf(piece);
  const n = (CORNER_FACES[piece].indexOf(colours[0]) + s.co[p]) % 3;
  return INDEX[keyOf([0, 1, 2].map((k) => userFace(frame, CORNER_FACES[p][(n + k) % 3])))];
};

type Kind = 'e' | 'c';
interface Piece { kind: Kind; home: readonly Face[] }
/** A block at the bottom on `side`: its three edges and two corners, by their places as held. */
const block = (side: 'L' | 'R'): Piece[] => [
  { kind: 'e', home: ['D', side] }, { kind: 'e', home: ['F', side] }, { kind: 'e', home: ['B', side] },
  { kind: 'c', home: ['D', side, 'F'] }, { kind: 'c', home: ['D', side, 'B'] },
];
const homeCode = (p: Piece) => INDEX[keyOf(p.home)];
/** Where each piece of `pieces` is; its colours are those of `named`, how the cube is held with its centres home. */
const codesOf = (s: CubeState, frame: Frame, named: Frame, pieces: readonly Piece[]) => pieces.map(({ kind, home }) => {
  const colours = home.map((f) => named[f]);
  return kind === 'e' ? edgeAt(s, frame, colours as [Face, Face]) : cornerAt(s, frame, colours);
});

function distances(pieces: readonly Piece[], moves: readonly HeldMove[]): Uint8Array {
  const size = 24 ** pieces.length;
  const table = new Uint8Array(size).fill(255);
  const queue = new Uint32Array(size);
  const maps = moves.map((m) => pieces.map((p) => (p.kind === 'e' ? m.edges : m.corners)));
  const start = pieces.reduce((n, p) => n * 24 + homeCode(p), 0);
  table[start] = 0;
  queue[0] = start;
  const codes = new Uint8Array(pieces.length);
  for (let head = 0, tail = 1; head < tail; head++) {
    let index = queue[head];
    const d = table[index] + 1;
    for (let k = pieces.length - 1; k >= 0; k--) {
      codes[k] = index % 24;
      index = Math.floor(index / 24);
    }
    for (const map of maps) {
      let next = 0;
      for (let k = 0; k < codes.length; k++) next = next * 24 + map[k][codes[k]];
      if (table[next] === 255) {
        table[next] = d;
        queue[tail++] = next;
      }
    }
  }
  return table;
}

let tables: { fb: { of: number[]; table: Uint8Array }[]; sb: { of: number[]; table: Uint8Array }[] } | null = null;
/** Built on first use; both blocks' searches look their bounds up in them. */
function blockTables() {
  const of = (side: 'L' | 'R', which: number[], moves: readonly HeldMove[]) => ({ of: which, table: distances(which.map((i) => block(side)[i]), moves) });
  tables ??= {
    fb: [of('L', [0, 1, 2, 3], FB_MOVES), of('L', [0, 1, 2, 4], FB_MOVES)],
    sb: [of('R', [0, 1, 2, 3], SB_MOVES), of('R', [0, 1, 2, 4], SB_MOVES), of('R', [0, 2, 3, 4], SB_MOVES)],
  };
  return tables;
}

/** The shortest moves that put a block's pieces home, within `most`, not beginning with the layer turned `before`. */
function solveBlock(start: readonly number[], side: 'L' | 'R', most = 20, before?: string): HeldMove[] | null {
  const pieces = block(side);
  const moves = side === 'L' ? FB_MOVES : SB_MOVES;
  const bounds = blockTables()[side === 'L' ? 'fb' : 'sb'];
  const bound = (codes: readonly number[]) => Math.max(...bounds.map(({ of, table }) => table[of.reduce((n, i) => n * 24 + codes[i], 0)]));
  const path: HeldMove[] = [];
  const search = (codes: readonly number[], togo: number): boolean => {
    const h = bound(codes);
    if (h === 0) return true;
    if (h > togo) return false;
    const last = path[path.length - 1]?.letter ?? before;
    for (const m of moves) {
      // Never a layer twice in a row, nor two on one axis but in one order.
      if (last && TURNS[m.letter].axis === TURNS[last].axis && (path.length ? m.letter <= last : m.letter === last)) continue;
      path.push(m);
      if (search(codes.map((c, k) => (pieces[k].kind === 'e' ? m.edges : m.corners)[c]), togo - 1)) return true;
      path.pop();
    }
    return false;
  };
  for (let d = bound(start); d <= most; d++) if (search(start, d)) return path;
  return null;
}

// --- The last six edges

const SIX: Piece[] = [['U', 'L'], ['U', 'R'], ['U', 'F'], ['U', 'B'], ['D', 'F'], ['D', 'B']].map((home) => ({ kind: 'e', home: home as Face[] }));
const TOP_CORNER: Piece = { kind: 'c', home: ['U', 'R', 'F'] };
/** Six edges, a corner of the top (which the AUF moves) and the centre that belongs on top. */
interface Six { edges: number[]; corner: number; centre: number }
const sixKey = (s: Six) => [...s.edges, s.corner, s.centre].join();
const facesUpDown = (code: number) => 'UD'.includes(EDGE_STICKERS[code][0]);
const LSE_STEPS: ((s: Six) => boolean)[] = [
  (s) => s.edges.every(facesUpDown) && 'UD'.includes(CENTRES[s.centre][0]),
  (s) => s.edges.every(facesUpDown) && 'UD'.includes(CENTRES[s.centre][0]) && s.corner === homeCode(TOP_CORNER) && s.edges[0] === homeCode(SIX[0]) && s.edges[1] === homeCode(SIX[1]),
  (s) => s.edges.every((c, k) => c === homeCode(SIX[k])) && s.corner === homeCode(TOP_CORNER) && s.centre === INDEX.U,
];

function solveSix(start: Six, before?: string): HeldMove[] | null {
  const out: HeldMove[] = [];
  let at = start;
  for (const done of LSE_STEPS) {
    const seen = new Set([sixKey(at)]);
    let edge: { s: Six; path: HeldMove[] }[] = [{ s: at, path: [] }];
    let found = done(at) ? edge[0] : null;
    while (!found && edge.length > 0) {
      const next: typeof edge = [];
      for (const { s, path } of edge) {
        const last = (path[path.length - 1] ?? out[out.length - 1])?.letter ?? before;
        for (const m of LSE_MOVES) {
          if (last === m.letter) continue;
          const to: Six = { edges: s.edges.map((c) => m.edges[c]), corner: m.corners[s.corner], centre: m.centres[s.centre] };
          const key = sixKey(to);
          if (seen.has(key)) continue;
          seen.add(key);
          const node = { s: to, path: [...path, m] };
          if (done(to)) { found = node; break; }
          next.push(node);
        }
        if (found) break;
      }
      edge = next;
    }
    if (!found) return null;
    out.push(...found.path);
    at = found.s;
  }
  return out;
}

// --- The solve

const TOP_CORNERS: Piece[] = [['U', 'R', 'F'], ['U', 'F', 'L'], ['U', 'L', 'B'], ['U', 'B', 'R']].map((home) => ({ kind: 'c', home: home as Face[] }));
const U_TURNS = [null, ...movesOf('U')];

export interface RouxSolveOptions {
  /** The bottom colour's face, and the side (cube face) of the first block; the side with the shortest first block when left out. */
  bottom: Face;
  first?: Face;
  /** Algorithms that keep the first two layers (OLL and PLL ones), tried for the corners. */
  algorithms: readonly string[];
  random?: () => number;
}

/** A Roux solve of `state`; null when it is not a legal cube or no algorithm solves its corners. */
export function solveRoux(state: CubeState, { bottom, first, algorithms, random = Math.random }: RouxSolveOptions): RouxSolution | null {
  if (!isSolvable(state)) return null;
  const sides = first ? [first] : FACES.filter((f) => f !== bottom && f !== OPPOSITE[bottom]);
  let best: { named: Frame; moves: HeldMove[] } | null = null;
  for (const side of sides) {
    const named = everyFrame().find((f) => f.D === bottom && f.L === side)!;
    const moves = solveBlock(codesOf(state, named, named, block('L')), 'L', best ? best.moves.length - 1 : 20);
    if (moves) best = { named, moves };
  }
  if (!best) return null;
  const { named } = best;
  let frame = named;
  let s = state;
  const stages: RouxSolution['stages'] = [];
  const make = (stage: RouxStage, moves: readonly HeldMove[]) => {
    stages.push({ stage, moves: moves.map((m) => {
      const { turns, frame: after } = cubeTurns(m, frame, random);
      for (const [face, n] of turns) s = applyTurn(s, face, n);
      frame = after;
      return { move: m.name, turns };
    }) });
  };
  make('fb', best.moves);
  const second = solveBlock(codesOf(s, frame, named, block('R')), 'R', 20, best.moves[best.moves.length - 1]?.letter);
  if (!second) return null;
  make('sb', second);

  // The corners: solved but for a turn of the top, both blocks where they were.
  const blocks = [...block('L'), ...block('R')];
  const kept = (x: CubeState, f: Frame) => codesOf(x, f, named, blocks).every((c, k) => c === homeCode(blocks[k]));
  const corners = (x: CubeState, f: Frame) => codesOf(x, f, named, TOP_CORNERS);
  const placed = (codes: readonly number[]) => U_TURNS.some((m) => codes.every((c, k) => (m ? m.corners[c] : c) === homeCode(TOP_CORNERS[k])));
  const cmll: RouxMove[] = [];
  const offset = Math.floor(random() * algorithms.length);
  const tries = algorithms.map((_, i) => algorithms[(i + offset) % algorithms.length]);
  for (let round = 0; !placed(corners(s, frame)); round++) {
    if (round === 2) return null;
    // A second algorithm only when no one alone does: the first then the one that turns the corners up.
    const oriented = (codes: readonly number[]) => codes.every((c) => CORNER_STICKERS[c][0] === 'U');
    const find = (goal: (codes: readonly number[]) => boolean) => {
      for (const alg of tries) {
        for (const auf of U_TURNS) {
          const from = auf ? applyTurn(s, frame.U, auf.amount) : s;
          const plan = planSetup(alg, frame);
          if (!plan) continue;
          // An AUF before an algorithm that starts with one would be one move, not two.
          if (auf && /^\(?\s*U/.test(alg)) continue;
          const moves = plan.steps.map((step) => ({ move: step.moves, turns: stepTurns(step.turns) })).filter((m) => m.turns.length > 0);
          const after = moves.reduce((x, m) => m.turns.reduce((y, [f, n]) => applyTurn(y, f, n), x), from);
          // The frame the blocks are left in: the algorithm's own, whatever its rotations.
          const held = [0, 1, 2, 3].map((k) => rotateFrame(frame, 'x', k)).find((f) => kept(after, f));
          if (held && goal(corners(after, held))) return { moves: auf ? [{ move: auf.name, turns: cubeTurns(auf, frame, random).turns }, ...moves] : moves, after, held };
        }
      }
      return null;
    };
    const found = find(placed) ?? find(oriented);
    if (!found) return null;
    cmll.push(...found.moves);
    s = found.after;
    frame = found.held;
  }
  stages.push({ stage: 'cmll', moves: cmll });

  const top = FACES.find((f) => f === named.U)!;
  const last = solveSix({
    edges: codesOf(s, frame, named, SIX),
    corner: corners(s, frame)[0],
    centre: INDEX[userFace(frame, top)],
  }, cmll[cmll.length - 1]?.move[0] === 'U' ? 'U' : undefined);
  if (!last) return null;
  make('lse', last);
  return { frame: named, stages };
}

// --- Timing, as a solver would make it

/** The pace set for CFOP's stages, by the stage of Roux that takes their place. */
export const ROUX_PACE: Record<RouxStage, PaceStage> = { fb: 'cross', sb: 'f2l', cmll: 'oll', lse: 'pll' };
const HALF_TURN_MS = 60;
/** The faces of a slice quarter came 0 to 48 ms apart on a real cube, mostly about 10 (docs/smart-cube.md). */
const sliceLag = (random: () => number) => Math.round(3 + 17 * random());
const SPREAD: Record<HumanLevel, { stage: number; gap: number; hitch: number }> = {
  off: { stage: 0, gap: 0.35, hitch: 0 }, mild: { stage: 0.25, gap: 0.5, hitch: 0.05 }, strong: { stage: 0.4, gap: 0.6, hitch: 0.1 },
};

/**
 * Each quarter turn with the wait before it: a stage's recognition, then its
 * moves at its TPS, the gaps uneven. `human` strays further from the pace,
 * with short hitches, and tries a turn of the top and takes it back before
 * the corners now and then.
 */
export function paceRoux(solution: RouxSolution, pace: CfopPace, random: () => number = Math.random, human: HumanLevel = 'off'): { turn: TestCubeTurn; waitMs: number }[] {
  const { stage: spread, gap: uneven, hitch } = SPREAD[human];
  const around = (by: number) => 1 + by * (2 * random() - 1);
  const out: { turn: TestCubeTurn; waitMs: number }[] = [];
  let frame = solution.frame;
  for (const { stage, moves } of solution.stages) {
    const { tps, recogMs } = pace[ROUX_PACE[stage]];
    const gap = 1000 / Math.max(0.5, tps * around(spread));
    let wait = out.length ? recogMs * around(spread) : recogMs;
    if (stage === 'cmll' && human !== 'off' && moves.length > 0 && random() < 0.3) {
      const n = random() < 0.5 ? 1 : 3;
      out.push({ turn: [frame.U, n], waitMs: Math.round(wait) }, { turn: [frame.U, n === 1 ? 3 : 1], waitMs: Math.round(220 * around(0.3)) });
      wait = gap;
    }
    for (const { move, turns } of moves) {
      turns.forEach((turn, i) => {
        out.push({ turn, waitMs: Math.round(i === 0 ? wait : turn[2] ? sliceLag(random) : HALF_TURN_MS * around(0.2)) });
      });
      wait = Math.max(40, gap * around(uneven) * (random() < hitch ? 2.5 : 1) - (turns.length > 1 ? HALF_TURN_MS : 0));
      if (stage === 'fb' || stage === 'sb') frame = afterMove(frame, move);
    }
  }
  return out;
}

/** How the cube is held after a block's move: M and r take the top's centre with them. */
const afterMove = (frame: Frame, move: string): Frame => {
  const amount = move.endsWith("'") ? 3 : move.endsWith('2') ? 2 : 1;
  return move[0] === 'M' ? rotateFrame(frame, 'x', -amount) : move[0] === 'r' ? rotateFrame(frame, 'x', amount) : frame;
};

let frames: Frame[] | null = null;
function everyFrame(): Frame[] {
  const home: Frame = { U: 'U', R: 'R', F: 'F', D: 'D', L: 'L', B: 'B' };
  frames ??= (['x', 'z'] as const).flatMap((axis) => [0, 1, 2, 3].flatMap((n) => [0, 1, 2, 3].map((y) => rotateFrame(rotateFrame(home, axis, n), 'y', y))));
  return frames;
}
