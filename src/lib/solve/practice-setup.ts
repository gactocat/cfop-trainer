// A practice case's setup made as a solve's scramble is: the state the case
// starts from is solved with the two-phase algorithm and the solution turned
// around, so the setup is face turns only (no slice, wide turn or rotation),
// whatever the algorithm it comes from is written with.
//
// The state is the one the plain setup (the algorithm's inverse, with the
// AUF turns the practice adds) leaves a solved cube in, read in the
// scramble's own notation (white top, green front: the identity frame).
//
// Random practice adds noise, so the case cannot be read off the setup and
// the same case does not get the same setup twice:
//
//   f2l  the last layer does not matter, so its pieces (wherever the case
//        leaves them) are shuffled and twisted at random
//   oll  only the orientation matters, so the last layer's pieces are
//        moved among their places, each place keeping its orientation
//   pll  every piece matters, so the setup starts with two random turns
//        and the rest is the route from there to the case
//
// Several noisy states are tried and the shortest setup is kept, so the
// setup stays about as long as a solve's scramble at most.

import { applyTurn, SOLVED, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { routeBetween, scrambleState } from '@/lib/solve/scramble';
import { cryptoRandom, invertMoves, movesToString, solveTwoPhase, type SolverMove } from '@/lib/solver/two-phase';
import type { Amount } from '@/lib/smart-cube/cube-state';

export type PracticeSetupKind = 'f2l' | 'oll' | 'pll';

export interface PracticeSetupRequest {
  kind: PracticeSetupKind;
  /** Moves that set the case up on a solved cube, in any notation, leaving the cube as it was held. */
  setup: string;
  /** Vary the setup (random practice); otherwise the shortest setup found for the exact state. */
  noise: boolean;
}

/** Setups no longer than this (a solve's scramble is at most 21 moves). */
export const PRACTICE_SETUP_MAX_MOVES = 21;
/** Noisy states tried per setup; the shortest setup wins. */
const NOISE_TRIES = 4;
const EXACT_SEARCH = { targetLength: 0, timeLimitMs: 150 };
const NOISE_SEARCH = { targetLength: 0, timeLimitMs: 40 };

/** The last layer's places (the U face in the scramble's notation). */
const U_CORNERS = places('U').corners;
const U_EDGES = places('U').edges;

function places(face: Face): { corners: number[]; edges: number[] } {
  const turned = applyTurn(SOLVED, face, 1);
  return {
    corners: turned.cp.flatMap((p, i) => (p !== i ? [i] : [])),
    edges: turned.ep.flatMap((p, i) => (p !== i ? [i] : [])),
  };
}

const below = (n: number, random: () => number) => Math.min(n - 1, Math.floor(random() * n));

function shuffled<T>(items: readonly T[], random: () => number): { order: T[]; odd: boolean } {
  const order = [...items];
  let odd = false;
  for (let i = order.length - 1; i > 0; i--) {
    const j = below(i + 1, random);
    if (j !== i) {
      [order[i], order[j]] = [order[j], order[i]];
      odd = !odd;
    }
  }
  return { order, odd };
}

/** The state with the pieces at `at` moved among those places at random, each place keeping its orientation. */
function permuteAt(state: CubeState, corners: readonly number[], edges: readonly number[], random: () => number): CubeState {
  const cp = [...state.cp];
  const ep = [...state.ep];
  const c = shuffled(corners.map((i) => state.cp[i]), random);
  const e = shuffled(edges.map((i) => state.ep[i]), random);
  corners.forEach((place, k) => { cp[place] = c.order[k]; });
  edges.forEach((place, k) => { ep[place] = e.order[k]; });
  // Corner and edge permutations must keep the same parity.
  if (c.odd !== e.odd) {
    if (edges.length >= 2) [ep[edges[0]], ep[edges[1]]] = [ep[edges[1]], ep[edges[0]]];
    else if (corners.length >= 2) [cp[corners[0]], cp[corners[1]]] = [cp[corners[1]], cp[corners[0]]];
    else return state;
  }
  return { cp, co: [...state.co], ep, eo: [...state.eo] };
}

/** Random orientations at `at`, adding up (mod `mod`) to what they added up to before. */
function reorientAt(orientation: readonly number[], at: readonly number[], mod: number, random: () => number): number[] {
  const next = [...orientation];
  if (at.length === 0) return next;
  const total = at.reduce((sum, i) => sum + orientation[i], 0) % mod;
  let sum = 0;
  at.forEach((place, k) => {
    next[place] = k < at.length - 1 ? below(mod, random) : (((total - sum) % mod) + mod) % mod;
    sum += next[place];
  });
  return next;
}

/** F2L: every last-layer piece, wherever the case left it, moved and turned at random among their places. */
function f2lNoise(state: CubeState, random: () => number): CubeState {
  const corners = state.cp.flatMap((piece, i) => (U_CORNERS.includes(piece) ? [i] : []));
  const edges = state.ep.flatMap((piece, i) => (U_EDGES.includes(piece) ? [i] : []));
  const moved = permuteAt(state, corners, edges, random);
  return { ...moved, co: reorientAt(moved.co, corners, 3, random), eo: reorientAt(moved.eo, edges, 2, random) };
}

/** OLL: the last layer's pieces moved among its places, the orientation each place shows kept. */
const ollNoise = (state: CubeState, random: () => number) => permuteAt(state, U_CORNERS, U_EDGES, random);

const FACES: readonly Face[] = ['U', 'R', 'F', 'D', 'L', 'B'];
const AXIS: Record<Face, number> = { U: 0, D: 0, R: 1, L: 1, F: 2, B: 2 };

/** `count` random turns, never one face twice in a row or both faces of an axis. */
function randomTurns(count: number, random: () => number): SolverMove[] {
  const moves: SolverMove[] = [];
  while (moves.length < count) {
    const face = FACES[below(FACES.length, random)];
    const last = moves[moves.length - 1];
    if (last && AXIS[last.face] === AXIS[face]) continue;
    moves.push({ face, amount: (1 + below(3, random)) as Amount });
  }
  return moves;
}

/** Turns run together: a face turned twice in a row becomes one turn (or none). */
function joined(moves: readonly SolverMove[]): SolverMove[] {
  const out: SolverMove[] = [];
  for (const move of moves) {
    const last = out[out.length - 1];
    if (last && last.face === move.face) {
      const amount = (last.amount + move.amount) % 4;
      out.pop();
      if (amount) out.push({ face: move.face, amount: amount as Amount });
    } else out.push(move);
  }
  return out;
}

function exactSetup(target: CubeState): SolverMove[] | null {
  const solution = solveTwoPhase(target, { ...EXACT_SEARCH, maxLength: PRACTICE_SETUP_MAX_MOVES });
  return solution && invertMoves(solution);
}

function noisySetup(kind: PracticeSetupKind, target: CubeState, random: () => number): SolverMove[] | null {
  if (kind === 'pll') {
    const lead = randomTurns(2, random);
    const from = lead.reduce<CubeState>((s, m) => applyTurn(s, m.face, m.amount), SOLVED);
    // One of several tries: with nothing found in its time, it is left out.
    const rest = routeBetween(from, target, NOISE_SEARCH.timeLimitMs, PRACTICE_SETUP_MAX_MOVES);
    return rest && joined([...lead, ...rest]);
  }
  const state = kind === 'f2l' ? f2lNoise(target, random) : ollNoise(target, random);
  const solution = solveTwoPhase(state, { ...NOISE_SEARCH, maxLength: PRACTICE_SETUP_MAX_MOVES });
  return solution && invertMoves(solution);
}

/**
 * The case's setup as face turns, or null when the plain setup is not a
 * move sequence or reaches no legal state (the caller keeps it then).
 */
export function computePracticeSetup(request: PracticeSetupRequest, random: () => number = cryptoRandom): string | null {
  let target: CubeState;
  try {
    target = scrambleState(request.setup, 'white-green');
  } catch {
    return null;
  }
  if (!request.noise) {
    const moves = exactSetup(target);
    return moves && movesToString(moves);
  }
  let best: SolverMove[] | null = null;
  for (let i = 0; i < NOISE_TRIES; i++) {
    const moves = noisySetup(request.kind, target, random);
    if (moves && moves.length <= PRACTICE_SETUP_MAX_MOVES && (!best || moves.length < best.length)) best = moves;
  }
  best ??= exactSetup(target);
  return best && movesToString(best);
}
