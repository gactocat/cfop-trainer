// The AUF drill: a PLL with the top layer off, and the turn of the top
// that comes before its algorithm or after it. Asked as a quiz (the case
// shown with the algorithm, the AUF picked from none, U, U' and U2) or
// turned on a smart cube in one go: the AUF, the algorithm, the AUF.
//
// The right answers are not worked out from how a case was made but by
// trying every AUF before and after the algorithm on the case's state, so
// a case that looks the same from two sides (H, Z, E, N) takes either AUF
// that works, and an algorithm with a rotation or a slice in it is read as
// the cube is held after it.
//
// Pure: no React, no storage.

import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { rotationNeutral } from '@/lib/cube-rotation';
import { invertAlg } from '@/lib/invert-alg';
import { applyTurn, SOLVED, stateEquals, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { holdingOf, toFrame, type CubeColour, type CubeHolding, type Frame } from '@/lib/smart-cube/holding';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import { pllCaseOf } from '@/lib/solve/stage-case';
import { matchedAlgorithm } from '@/lib/solve/known-algorithm';
import { stopGap } from '@/lib/drills/alg-reps';
import type { PllId } from '@/types/pll';

/** An AUF as quarter turns of the top clockwise: none, U, U2, U'. */
export type AufTurn = 0 | 1 | 2 | 3;
export const AUF_MOVES = ['', 'U', 'U2', "U'"] as const;
/** The answers in the order shown: none, U, U', U2. */
export const AUF_CHOICES: readonly AufTurn[] = [0, 1, 3, 2];

export type AufAsk = 'pre' | 'post';

const SIDES: Record<CubeColour, readonly CubeColour[]> = {
  white: ['green', 'red', 'blue', 'orange'],
  yellow: ['blue', 'red', 'green', 'orange'],
  green: ['white', 'red', 'yellow', 'orange'],
  blue: ['white', 'orange', 'yellow', 'red'],
  red: ['white', 'blue', 'yellow', 'green'],
  orange: ['white', 'green', 'yellow', 'blue'],
};

const below = (n: number, random: () => number) => Math.min(n - 1, Math.floor(random() * n));
const mod4 = (n: number) => ((n % 4) + 4) % 4;

/** The state `moves` leave `state` in, and how the cube is held after them; null when they cannot be read. */
function afterMoves(state: CubeState, moves: string, holding: CubeHolding | Frame): { state: CubeState; frame: Frame } | null {
  const plan = planSetup(moves, holding);
  return plan ? { state: applyPlan(state, plan), frame: plan.finalFrame } : null;
}

/**
 * Every AUF before `algorithm` (0 to 3) with the AUF after it that then
 * solves `state` (cube held as `frame`): one pair for most cases, two or
 * four for a case that looks the same turned. Empty when the algorithm
 * does not solve the case from any side. An AUF is a turn of the top as the
 * case is held, before the algorithm and after it.
 */
export function aufAnswers(state: CubeState, frame: Frame, algorithm: string): { pre: AufTurn; post: AufTurn }[] {
  const out: { pre: AufTurn; post: AufTurn }[] = [];
  for (let pre = 0; pre < 4; pre++) {
    const done = afterMoves(state, [AUF_MOVES[pre], algorithm].filter(Boolean).join(' '), frame);
    if (!done) return [];
    for (let post = 0; post < 4; post++) {
      // The last layer's face as the case was held: an algorithm that leaves the cube rotated (r' twice) still ends on its top.
      const end = post === 0 ? done.state : applyTurn(done.state, frame.U, post);
      if (stateEquals(end, SOLVED)) out.push({ pre: pre as AufTurn, post: post as AufTurn });
    }
  }
  return out;
}

export interface AufQuestion {
  caseId: PllId;
  ask: AufAsk;
  /** The algorithm asked about (the one starred for the case, or its first preset). */
  algorithm: string;
  /** How the cube is held: the list's top, a random front. */
  holding: CubeHolding;
  /** Turns from solved, in the holding's notation, that leave the case as shown. */
  setup: string;
  /** The right answers. */
  answers: AufTurn[];
  /** Every AUF before the algorithm that works, with the one after it then. */
  pairs: { pre: AufTurn; post: AufTurn }[];
}

/** The algorithm to ask about: `starred` when it solves the case, else the case's first preset (without the AUF it is written with). */
export function questionAlgorithm(caseId: PllId, starred: string | null | undefined): string {
  const preset = splitAuf(PRESET_ALGORITHMS[caseId][0]).rest;
  if (!starred?.trim()) return preset;
  const look = afterMoves(SOLVED, invertAlg(rotationNeutral(starred)), 'yellow-blue');
  if (!look) return preset;
  const met = pllCaseOf(look.state, toFrame('yellow-blue').D);
  return met && met.stage === 'pll' && !('skip' in met) && met.id === caseId && aufAnswers(look.state, look.frame, starred).length > 0 ? starred : preset;
}

/**
 * A question on `caseId` with `algorithm`, held from a random side with
 * `top` on top. Asked about the AUF after it, the case is shown ready for
 * the algorithm (any AUF before it already made); asked about the AUF
 * before it, the case is shown with a random AUF either side.
 */
export function aufQuestion(caseId: PllId, algorithm: string, ask: AufAsk, top: CubeColour, random: () => number = Math.random): AufQuestion {
  const holding = holdingOf({ top, front: SIDES[top][below(4, random)] }) ?? 'yellow-blue';
  const after = AUF_MOVES[below(4, random)];
  const before = ask === 'pre' ? AUF_MOVES[below(4, random)] : '';
  const setup = [after, invertAlg(rotationNeutral(algorithm)), before].filter(Boolean).join(' ');
  const shown = aufState({ setup, holding });
  const pairs = aufAnswers(shown.state, shown.frame, algorithm);
  const answers = ask === 'pre'
    ? [...new Set(pairs.map((p) => p.pre))]
    : pairs.filter((p) => p.pre === 0).map((p) => p.post);
  return { caseId, ask, algorithm, holding, setup, answers, pairs };
}

/** The state (cube's own frame) a question's setup leaves a solved cube in, and how the cube is held after it. */
export function aufState(question: Pick<AufQuestion, 'setup' | 'holding'>): { state: CubeState; frame: Frame } {
  const done = afterMoves(SOLVED, question.setup, question.holding);
  if (!done) throw new Error(`Not a setup: ${question.setup}`);
  return done;
}

// --- On a smart cube

/** A reported quarter turn with the cube's clock and the state after it. */
export interface AufQuarter {
  face: Face;
  amount: 1 | 3;
  cubeTime: number;
  state: CubeState;
}

/** The quarters an AUF needs at least: none, one, two (a half turn), one. */
const LEAST = [0, 1, 2, 1];

export interface AufSide {
  /** The AUF as made: its quarter turns added up (0 to 3). */
  net: AufTurn;
  /** Quarter turns made. */
  quarters: number;
  /** Quarter turns made over those needed (U then U' back, U then U2 for U'). */
  extra: number;
}

export interface AufReading {
  pre: AufSide;
  /** Null when the cube was not solved but for the top at the end. */
  post: AufSide | null;
  /** From the algorithm's last turn to the AUF's first, ms; null with no AUF after it. */
  gapMs: number | null;
  /** The gap is a stop: well over the usual gap between the algorithm's turns (alg-reps.ts' stopGap). */
  gapLong: boolean;
  /** The algorithm's first quarter and the one it ends at (the AUF after begins after it). */
  first: number;
  postFrom: number | null;
  /** First turn to last, ms. */
  ms: number;
  solved: boolean;
  /** The algorithm turned, when it was the starred one or one of the case's presets; null otherwise. */
  algorithm: string | null;
}

function side(quarters: readonly AufQuarter[]): AufSide {
  const net = mod4(quarters.reduce((sum, q) => sum + (q.amount === 1 ? 1 : -1), 0)) as AufTurn;
  return { net, quarters: quarters.length, extra: quarters.length - LEAST[net] };
}

/** The turn of `face` (1 to 3) `state` is from solved, 0 when solved, null when neither. */
function turnFromSolved(state: CubeState, face: Face): number | null {
  for (let k = 0; k < 4; k++) if (stateEquals(applyTurn(SOLVED, face, k), state)) return k;
  return null;
}

/**
 * One attempt read from its quarter turns, the cube held as `frame` with
 * the case set up on it (cross on `frame.D`). The AUF before is the turns
 * of the top before the first turn of another face; the AUF after is the
 * turns of the top from where the cube is solved but for the top to the
 * end (the algorithm's own last turn of the top, when it ends with one,
 * goes with it). Their extra quarters are the hesitations. Which algorithm
 * was turned is read as a solve's PLL is (stage-algorithm.ts), with the
 * starred one tried first.
 */
export function readAufAttempt(quarters: readonly AufQuarter[], frame: Frame, caseId: PllId, starred: string | null, cubeClock = true): AufReading | null {
  const top = frame.U;
  const first = quarters.findIndex((q) => q.face !== top);
  if (first < 0) return null;
  const last = quarters.length - 1;
  const end = quarters[last].state;
  const solved = stateEquals(end, SOLVED);
  // The AUF after: from the first quarter (from the algorithm's first) where
  // the cube is a turn of the top from solved and only the top turns after.
  // The top stays the cube's face `top` whatever the algorithm's slices and
  // wide turns did to the grip: the cube's own faces never move.
  let postFrom: number | null = null;
  for (let i = first; i <= last && postFrom === null; i++) {
    if (quarters.slice(i + 1).some((q) => q.face !== top)) continue;
    if (turnFromSolved(quarters[i].state, top) !== null) postFrom = i;
  }
  const post = postFrom === null ? null : side(quarters.slice(postFrom + 1));
  const gapMs = postFrom !== null && postFrom < last ? quarters[postFrom + 1].cubeTime - quarters[postFrom].cubeTime : null;
  // The usual gap between the algorithm's turns: the median, a half turn's two quarters left as one.
  const algEnd = postFrom ?? last;
  const gaps = quarters.slice(first + 1, algEnd + 1).map((q, i) => q.cubeTime - quarters[first + i].cubeTime).filter((g) => g > 60).sort((a, b) => a - b);
  const usual = Math.max(40, gaps.length ? gaps[Math.floor(gaps.length / 2)] : 100);
  const turns = quarters.map((q) => ({ face: q.face, amount: q.amount }));
  const extra = starred ? [starred] : [];
  return {
    pre: side(quarters.slice(0, first)),
    post,
    gapMs,
    gapLong: gapMs !== null && gapMs >= stopGap(usual, cubeClock),
    first,
    postFrom,
    ms: quarters[last].cubeTime - quarters[0].cubeTime,
    solved,
    algorithm: matchedAlgorithm(turns, frame, frame.D, 'pll', caseId, extra),
  };
}

/** An attempt on the cube is right when it ends solved with no extra quarter on either AUF. */
export const aufClean = (r: Pick<AufReading, 'pre' | 'post' | 'solved'>) => r.solved && r.pre.extra === 0 && (r.post?.extra ?? 0) === 0;

/** The question turned at its best: the first AUF before that works, the algorithm, the AUF after. */
export const cleanTurns = (q: Pick<AufQuestion, 'pairs' | 'algorithm'>) => {
  const pair = q.pairs[0];
  return pair ? [AUF_MOVES[pair.pre], q.algorithm, AUF_MOVES[pair.post]].filter(Boolean).join(' ') : q.algorithm;
};
