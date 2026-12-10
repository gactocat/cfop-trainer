// One practice attempt shared as a link: the same page as a solve's
// (https://cfop.app/s?d=<data>, solve-link.ts), its first 8 bits 2 where a
// solve's are 1, so a solve's link reads as before and each kind refuses
// the other's. Only what the attempt's result shows goes in: the case, the
// algorithm as practised, the time, recognition, the move count, and with
// a smart cube its holding, the setup and the turns with their times. The
// layout is in docs/solve.md. Pure; see scripts/verify-solve-link.mts.

import { OLL_IDS } from '@/types/oll';
import { F2L_IDS } from '@/types/f2l';
import { PLL_IDS } from '@/types/pll';
import { algorithmMoves, practiceReplay, type PracticeCubeSolve } from '@/lib/practice-replay';
import { FACES } from '@/lib/smart-cube/cube-state';
import { CUBE_HOLDINGS, holdingColours, holdingOf } from '@/lib/smart-cube/holding';
import { planSetup } from '@/lib/smart-cube/setup-guide';
import type { TrainerPractice } from '@/lib/smart-cube/trainer-session';
import {
  bestK, DAY_MS, fromBase64Url, holdingIndex, HOLDINGS, MAX_TURNS, readScramble, Reader, SOLVE_LINK_MAX, SOLVE_LINK_PARAM, SOLVE_LINK_PATH,
  toBase64Url, writeScramble, Writer,
} from '@/lib/solve/solve-link';

/** The first 8 bits of a practice attempt's link. */
export const PRACTICE_LINK_VERSION = 2;
/** The same, for a smart cube's attempt held with a top other than yellow or white: its holding in 5 bits (any of 24). */
const PRACTICE_LINK_ANY_HOLDING = 3;

/** A practice attempt as its link carries it. */
export interface SharedAttempt {
  practice: TrainerPractice;
  caseId: string;
  /** The algorithm as practised, its AUF included, moves as written (brackets dropped). */
  solution: string;
  /** The time recorded, ms. */
  ms: number;
  recognitionMs: number | null;
  moveCount: number | null;
  /** The smart cube's attempt, to replay it move by move; null without one. */
  cube: PracticeCubeSolve | null;
}

const PRACTICES: readonly TrainerPractice[] = ['f2l', 'oll', 'pll'];
const CASES: Record<TrainerPractice, readonly string[]> = { f2l: F2L_IDS, oll: OLL_IDS, pll: PLL_IDS };
/** The algorithm's moves: a face, a wide turn, a slice or a rotation, with its amount. */
const BASES = ['U', 'D', 'R', 'L', 'F', 'B', 'u', 'd', 'r', 'l', 'f', 'b', 'M', 'E', 'S', 'x', 'y', 'z'];
const ALG_MOVES = BASES.flatMap((base) => ['', '2', "'", "2'"].map((amount) => `${base}${amount}`));
const MAX_ALG_MOVES = 64;
const MAX_ALG_TEXT = 200;
const ALG_TEXT = /^[A-Za-z0-9']+(?: [A-Za-z0-9']+)*$/;

/** The algorithm's moves, brackets dropped, as the link writes them. */
export const linkSolution = (solution: string) => algorithmMoves(solution).join(' ');

function writeAttempt(a: SharedAttempt): Uint8Array | null {
  const w = new Writer();
  // A holding with yellow or white on top is written as before, so older versions read the link.
  const anyHolding = a.cube !== null && !CUBE_HOLDINGS.includes(a.cube.holding);
  w.put(anyHolding ? PRACTICE_LINK_ANY_HOLDING : PRACTICE_LINK_VERSION, 8);
  w.put(PRACTICES.indexOf(a.practice), 2);
  const caseIndex = CASES[a.practice].indexOf(a.caseId);
  if (caseIndex < 0) return null;
  w.put(caseIndex, 6);
  const solution = linkSolution(a.solution);
  const tokens = solution ? solution.split(' ') : [];
  const packed = tokens.map((t) => ALG_MOVES.indexOf(t));
  if (tokens.length <= MAX_ALG_MOVES && packed.every((i) => i >= 0)) {
    w.put(0, 1);
    w.eg(packed.length, 3);
    for (const i of packed) w.put(i, 7);
  } else {
    if (solution.length > MAX_ALG_TEXT || !ALG_TEXT.test(solution)) return null;
    w.put(1, 1);
    w.eg(solution.length, 5);
    for (const char of solution) w.put(char.charCodeAt(0), 7);
  }
  w.eg(Math.round(a.ms), 10);
  w.put(a.recognitionMs !== null ? 1 : 0, 1);
  if (a.recognitionMs !== null) w.eg(Math.max(0, Math.round(a.recognitionMs)), 10);
  w.put(a.moveCount !== null ? 1 : 0, 1);
  if (a.moveCount !== null) w.eg(a.moveCount, 3);
  w.put(a.cube ? 1 : 0, 1);
  if (a.cube) {
    const { holding, scramble, turns } = a.cube;
    if (turns.length === 0) return null;
    if (anyHolding) {
      const i = holdingIndex(holdingColours(holding));
      if (i < 0) return null;
      w.put(i, 5);
    } else w.put(CUBE_HOLDINGS.indexOf(holding), 3);
    writeScramble(w, scramble);
    // To the millisecond, as the cube reports them: a turn's time decides whether it reads with the next as a slice (60 ms).
    const steps = turns.map((t, i) => Math.round(t.cubeTime - (i === 0 ? t.cubeTime : turns[i - 1].cubeTime)));
    if (steps.some((d) => d < 0)) return null;
    const ticks = steps;
    const k = bestK(ticks);
    w.eg(turns.length, 6);
    w.put(k, 3);
    turns.forEach((turn, i) => {
      w.put(FACES.indexOf(turn.face) * 2 + (turn.amount === 3 ? 1 : 0), 4);
      w.eg(ticks[i], k);
    });
  }
  return w.bytes();
}

function readAttempt(bytes: Uint8Array): SharedAttempt {
  const r = new Reader(bytes);
  const version = r.get(8);
  if (version !== PRACTICE_LINK_VERSION && version !== PRACTICE_LINK_ANY_HOLDING) throw new Error('version');
  const p = r.get(2);
  if (p >= PRACTICES.length) throw new Error('practice');
  const practice = PRACTICES[p];
  const c = r.get(6);
  if (c >= CASES[practice].length) throw new Error('case');
  const caseId = CASES[practice][c];
  let solution: string;
  if (r.get(1) === 0) {
    const count = r.eg(3, MAX_ALG_MOVES);
    const moves: string[] = [];
    for (let i = 0; i < count; i++) {
      const m = r.get(7);
      if (m >= ALG_MOVES.length) throw new Error('move');
      moves.push(ALG_MOVES[m]);
    }
    solution = moves.join(' ');
  } else {
    const length = r.eg(5, MAX_ALG_TEXT);
    solution = '';
    for (let i = 0; i < length; i++) solution += String.fromCharCode(r.get(7));
    if (!ALG_TEXT.test(solution)) throw new Error('algorithm');
  }
  const ms = r.eg(10, DAY_MS);
  const recognitionMs = r.get(1) ? r.eg(10, DAY_MS) : null;
  const moveCount = r.get(1) ? r.eg(3, 1000) : null;
  let cube: PracticeCubeSolve | null = null;
  if (r.get(1)) {
    let holding;
    if (version === PRACTICE_LINK_ANY_HOLDING) {
      const i = r.get(5);
      if (i >= HOLDINGS.length) throw new Error('holding');
      holding = holdingOf(HOLDINGS[i])!;
    } else holding = CUBE_HOLDINGS[r.get(3)];
    const scramble = readScramble(r);
    const count = r.eg(6, MAX_TURNS);
    if (count === 0) throw new Error('turns');
    const k = r.get(3);
    let at = 0;
    const turns: PracticeCubeSolve['turns'][number][] = [];
    for (let i = 0; i < count; i++) {
      const code = r.get(4);
      if (code >= 12) throw new Error('turn');
      at += r.eg(k, DAY_MS);
      if (at > DAY_MS) throw new Error('range');
      turns.push({ face: FACES[code >> 1], amount: code & 1 ? 3 : 1, cubeTime: at });
    }
    cube = { holding, scramble, turns, recognitionMs, executionMs: turns[turns.length - 1].cubeTime };
  }
  if (!r.done()) throw new Error('trailing');
  return { practice, caseId, solution, ms, recognitionMs, moveCount, cube };
}

/** Whether an attempt read back holds together: its setup can be followed and it replays. */
function holdsTogether(a: SharedAttempt): boolean {
  if (a.cube && !planSetup(a.cube.scramble, a.cube.holding)) return false;
  return !!practiceReplay({ holding: a.cube?.holding ?? 'yellow-blue', solution: a.solution, seconds: a.ms / 1000, recognitionMs: a.recognitionMs, cube: a.cube });
}

/** The attempt's data for its link; null when it cannot be read back. */
export function encodePracticeLink(attempt: SharedAttempt): string | null {
  const bytes = writeAttempt(attempt);
  const data = bytes && toBase64Url(bytes);
  return data && data.length <= SOLVE_LINK_MAX && decodePracticeLink(data) ? data : null;
}

/** The attempt in a link's data, or null when it is not a practice attempt's link this version can read. */
export function decodePracticeLink(data: string | null | undefined): SharedAttempt | null {
  if (!data || data.length > SOLVE_LINK_MAX) return null;
  const bytes = fromBase64Url(data);
  if (!bytes) return null;
  let attempt: SharedAttempt;
  try {
    attempt = readAttempt(bytes);
  } catch {
    return null;
  }
  return holdsTogether(attempt) ? attempt : null;
}

/** The link to an attempt on `origin`; null as for encodePracticeLink. */
export function practiceLink(attempt: SharedAttempt, origin: string): string | null {
  const data = encodePracticeLink(attempt);
  return data && `${origin}${SOLVE_LINK_PATH}?${SOLVE_LINK_PARAM}=${data}`;
}
