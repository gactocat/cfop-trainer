// The PLL two-side drill: a case seen from the front corner only (the two
// side faces in front and the top), with a random AUF on either side of it
// and the cube held from a random side, so the same case comes in all its
// looks. Answered from a quiz (the 21 names) or by turning the case on a
// smart cube, whose turns tell which case was solved.
//
// Pure: no React, no storage.

import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { rotationNeutral } from '@/lib/cube-rotation';
import { invertAlg } from '@/lib/invert-alg';
import { applyTurn, SOLVED, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import type { CubeColour, CubeHolding, Frame } from '@/lib/smart-cube/holding';
import { holdingOf } from '@/lib/smart-cube/holding';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import { pllCaseOf } from '@/lib/solve/stage-case';
import { PLL_IDS, type PllId } from '@/types/pll';
import type { TwoSideAttempt } from '@/lib/drills/drill-store';

/**
 * The answers, a row per family of look-alikes: edges only, corners only,
 * the adjacent swaps (headlights or a bar), the diagonal swaps, the Gs.
 */
export const ANSWER_ROWS: readonly (readonly PllId[])[] = [
  ['Ua', 'Ub', 'H', 'Z'],
  ['Aa', 'Ab', 'E'],
  ['T', 'F', 'Ja', 'Jb', 'Ra', 'Rb'],
  ['V', 'Y', 'Na', 'Nb'],
  ['Ga', 'Gb', 'Gc', 'Gd'],
];

const U_TURN = ['', 'U', 'U2', "U'"] as const;
const SIDES: Record<CubeColour, readonly CubeColour[]> = {
  white: ['green', 'red', 'blue', 'orange'],
  yellow: ['blue', 'red', 'green', 'orange'],
  green: ['white', 'red', 'yellow', 'orange'],
  blue: ['white', 'orange', 'yellow', 'red'],
  red: ['white', 'blue', 'yellow', 'green'],
  orange: ['white', 'green', 'yellow', 'blue'],
};

export interface TwoSideCase {
  caseId: PllId;
  /** How the cube is held: the list's top, a random front. */
  holding: CubeHolding;
  /** Turns from solved, in the holding's notation, that leave the case. */
  setup: string;
}

/** The moves that set `caseId` up on a solved cube: its first preset undone, between AUFs `before` and `after` (0 to 3 quarter turns). */
export function caseSetup(caseId: PllId, before: number, after: number): string {
  const algorithm = PRESET_ALGORITHMS[caseId][0];
  return [U_TURN[before % 4], invertAlg(rotationNeutral(algorithm)), U_TURN[after % 4]].filter(Boolean).join(' ');
}

const below = (n: number, random: () => number) => Math.min(n - 1, Math.floor(random() * n));

/** A look of `caseId`: random AUFs, held from a random side with `top` on top. */
export function twoSideCase(caseId: PllId, top: CubeColour, random: () => number = Math.random): TwoSideCase {
  const front = SIDES[top][below(4, random)];
  return { caseId, holding: holdingOf({ top, front }) ?? 'yellow-blue', setup: caseSetup(caseId, below(4, random), below(4, random)) };
}

/**
 * The state (cube's own frame) a look leaves a solved cube in, and how the
 * cube is held after it: a slice in the setup (M in a U perm) turns the
 * centres, so the cube is shown in the frame the setup ends in.
 */
export function twoSideState(look: TwoSideCase): { state: CubeState; frame: Frame } {
  const plan = planSetup(look.setup, look.holding);
  if (!plan) throw new Error(`Not a setup: ${look.setup}`);
  return { state: applyPlan(SOLVED, plan), frame: plan.finalFrame };
}

/**
 * The PLL case `turns` solve, read by undoing them on a solved cube (the
 * case they would solve) and naming that (stage-case.ts); null when they
 * are not a PLL's (the first two layers or the orientation left changed).
 */
export function turnedCase(turns: readonly { face: Face; amount: number }[], cross: Face): PllId | null {
  let state = SOLVED;
  for (let i = turns.length - 1; i >= 0; i--) state = applyTurn(state, turns[i].face, 4 - (((turns[i].amount % 4) + 4) % 4));
  const met = pllCaseOf(state, cross);
  return met && met.stage === 'pll' && !('skip' in met) ? met.id : null;
}

/** What the weights need of an answer (a two-side's or an AUF drill's). */
type CaseAnswer = Pick<TwoSideAttempt, 'caseId' | 'correct' | 'ms'>;

/** Each case's pull for the next question: more for one missed lately or slow against the others. */
export function caseWeights(ids: readonly PllId[], history: readonly CaseAnswer[]): Map<PllId, number> {
  const recent = new Map<PllId, CaseAnswer[]>();
  for (const a of history) recent.set(a.caseId, [...(recent.get(a.caseId) ?? []), a].slice(-5));
  const correctTimes = history.filter((a) => a.correct).map((a) => a.ms);
  const typical = median(correctTimes);
  const out = new Map<PllId, number>();
  for (const id of ids) {
    const last = recent.get(id) ?? [];
    const wrong = last.filter((a) => !a.correct).length;
    const time = median(last.filter((a) => a.correct).map((a) => a.ms));
    const slow = typical && time ? Math.min(2, Math.max(0, time / typical - 1) * 2) : 0;
    out.set(id, 1 + wrong * 1.5 + slow + (last.length === 0 ? 0.5 : 0));
  }
  return out;
}

/**
 * The next question of a session: weighted by `caseWeights`, a case not yet
 * asked in the session four times as likely as one asked, and never the
 * case just asked (unless it is the only one).
 */
export function pickCase(ids: readonly PllId[], weights: Map<PllId, number>, asked: readonly PllId[], random: () => number = Math.random): PllId {
  const last = asked[asked.length - 1];
  const pool = ids.length > 1 ? ids.filter((id) => id !== last) : ids;
  const w = pool.map((id) => (weights.get(id) ?? 1) * (asked.includes(id) ? 0.25 : 1));
  let r = random() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) {
    r -= w[i];
    if (r < 0) return pool[i];
  }
  return pool[pool.length - 1];
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** A session's figures: its share right, its median time (right answers), its slowest and its missed cases. */
export function sessionSummary(attempts: readonly TwoSideAttempt[]) {
  const right = attempts.filter((a) => a.correct);
  const slow = [...right].sort((a, b) => b.ms - a.ms).slice(0, 3);
  const missed = [...new Set(attempts.filter((a) => !a.correct).map((a) => a.caseId))];
  return {
    count: attempts.length,
    share: attempts.length ? right.length / attempts.length : 0,
    medianMs: median(right.map((a) => a.ms)),
    slow,
    missed,
  };
}

export { PLL_IDS };
