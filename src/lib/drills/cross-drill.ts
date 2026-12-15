// The cross drills (docs/drills.md): planning the cross in the inspection
// and solving it without looking (or a cross and one pair, an X-cross),
// and colour neutrality (the cross of a colour given, or of the colour
// found easiest, among one, two opposite or all six colours).
//
// An attempt on a smart cube is read from its turns (cube frame, with the
// cube's state after each): whether a cross of a colour wanted was made,
// when, and whether it was made and then broken; its moves (one face's
// quarter turns in a row are one move, as a solve counts them) and its
// time on the cube's clock.
//
// Pure: no React, no storage.

import { type Amount, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { colourFace, CUBE_COLOURS, oppositeColour, type CubeColour } from '@/lib/smart-cube/holding';
import { cfopLevel } from '@/lib/solve/cfop-split';

/** A cross alone, or with one of its four pairs. */
export type CrossShape = 'cross' | 'xcross';
/** The colours a colour-neutral attempt draws from: the cross colour set, it and its opposite, or all six. */
export type ColourSet = 'one' | 'pair' | 'all';
/** A colour given each time, or the colour found easiest in the inspection. */
export type NeutralWay = 'given' | 'choose';
/** The inspection's limit in seconds, 0 for none. */
export type PlanLimit = 15 | 0;

export const PLAN_LIMITS: readonly PlanLimit[] = [15, 0];
export const DEFAULT_PLAN_LIMIT: PlanLimit = 15;
/** No turn for this long (ms, page clock) ends a blind attempt on a smart cube. */
export const STILL_ENDS_MS = 2000;

/** The colours of a set, `base` first. */
export function coloursOf(set: ColourSet, base: CubeColour): CubeColour[] {
  if (set === 'one') return [base];
  if (set === 'pair') return [base, oppositeColour(base)];
  return [base, ...CUBE_COLOURS.filter((c) => c !== base)];
}

/** The shape is done on `colour`: its cross, and for an X-cross one pair with it. */
export function shapeDone(state: CubeState, colour: CubeColour, shape: CrossShape): boolean {
  return cfopLevel(state, colourFace(colour)) >= (shape === 'xcross' ? 2 : 1);
}

/** The colours of `colours` whose shape is done, in their order. */
export const doneColours = (state: CubeState, colours: readonly CubeColour[], shape: CrossShape) =>
  colours.filter((c) => shapeDone(state, c, shape));

/** A turn as the cube reported it: a quarter, its cube-clock time, the state after it. */
export interface DrillTurn {
  face: Face;
  amount: number;
  cubeTime: number;
  state: CubeState;
}

export interface CrossReading {
  /** The shape done at the end, on `colour`. */
  solved: boolean;
  /** The colour done at the end (the first of the colours wanted), else the colour made on the way, else null. */
  colour: CubeColour | null;
  /** Made on the way and not there at the end. */
  broke: boolean;
  /** The moves when it was first made (done or broken later), null if never. */
  madeAt: number | null;
  /** Moves to the end, or to where it was made for good when solved. */
  moves: number;
  /** The moves counted, cube frame. */
  turns: { face: Face; amount: Amount }[];
  /** First turn to the last one counted, cube clock (ms). */
  execMs: number;
}

/**
 * Quarter turns as moves: one face's turns in a row are one move (R R is
 * R2), but turns that cancel (R R') stay as they were turned, each a move,
 * so the moves shown are the moves counted.
 */
export function asMoves(turns: readonly { face: Face; amount: number }[]): { face: Face; amount: Amount }[] {
  const out: { face: Face; amount: Amount }[] = [];
  for (let i = 0; i < turns.length;) {
    let j = i;
    let net = 0;
    while (j < turns.length && turns[j].face === turns[i].face) net += turns[j++].amount;
    if (net % 4 === 0) for (let k = i; k < j; k++) out.push({ face: turns[k].face, amount: (turns[k].amount % 4) as Amount });
    else out.push({ face: turns[i].face, amount: (net % 4) as Amount });
    i = j;
  }
  return out;
}

export const countMoves = (turns: readonly { face: Face; amount: number }[]) => asMoves(turns).length;

/**
 * An attempt's turns from the scrambled cube, read against the colours
 * wanted (`colours`, any one of them will do) and the shape. Solved: the
 * moves and time run to the turn after which it stayed done. Not solved:
 * to the last turn, and whether it was made on the way (broken later).
 */
export function readCrossTurns(turns: readonly DrillTurn[], colours: readonly CubeColour[], shape: CrossShape): CrossReading {
  if (turns.length === 0) return { solved: false, colour: null, broke: false, madeAt: null, moves: 0, turns: [], execMs: 0 };
  const done = turns.map((turn) => doneColours(turn.state, colours, shape));
  const last = done[done.length - 1];
  const madeIndex = done.findIndex((d) => d.length > 0);
  const madeAt = madeIndex < 0 ? null : countMoves(turns.slice(0, madeIndex + 1));
  const solved = last.length > 0;
  let colour: CubeColour | null = null;
  let end = turns.length - 1;
  if (solved) {
    colour = last[0];
    // From where it was made for good.
    while (end > 0 && done[end - 1].includes(colour)) end--;
  } else if (madeIndex >= 0) {
    colour = done[madeIndex][0];
  }
  const counted = turns.slice(0, end + 1);
  return {
    solved,
    colour,
    broke: !solved && madeIndex >= 0,
    madeAt,
    moves: countMoves(counted),
    turns: asMoves(counted),
    execMs: Math.max(0, counted[counted.length - 1].cubeTime - counted[0].cubeTime),
  };
}

/** Fewest moves for each colour, from a stage-optimal answer's solutions (each with its colour). */
export function fewestByColour(solutions: readonly { colour?: CubeColour; moves: readonly string[] }[]): Partial<Record<CubeColour, number>> {
  const out: Partial<Record<CubeColour, number>> = {};
  for (const s of solutions) if (s.colour && (out[s.colour] === undefined || s.moves.length < out[s.colour]!)) out[s.colour] = s.moves.length;
  return out;
}

/** The colours of `colours` with the fewest moves, and that count (null when not known). */
export function easiest(fewest: Partial<Record<CubeColour, number>>, colours: readonly CubeColour[]): { count: number | null; colours: CubeColour[] } {
  const known = colours.filter((c) => fewest[c] !== undefined);
  if (known.length === 0) return { count: null, colours: [] };
  const count = Math.min(...known.map((c) => fewest[c]!));
  return { count, colours: known.filter((c) => fewest[c] === count) };
}

/** What a session's attempts sum up to. */
export interface CrossSummary {
  count: number;
  /** Share solved, 0 to 1. */
  share: number;
  /** Mean moves over the fewest, of the solved attempts that know both; null with none. */
  overMean: number | null;
  planMean: number | null;
  execMean: number | null;
}

interface Summed {
  solved: boolean;
  moves?: number;
  fewest?: number;
  planMs: number | null;
  execMs: number;
}

const mean = (values: readonly number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

export function crossSummary(attempts: readonly Summed[]): CrossSummary {
  const over = attempts.filter((a) => a.solved && a.moves !== undefined && a.fewest !== undefined).map((a) => a.moves! - a.fewest!);
  return {
    count: attempts.length,
    share: attempts.length ? attempts.filter((a) => a.solved).length / attempts.length : 0,
    overMean: mean(over),
    planMean: mean(attempts.flatMap((a) => (a.planMs === null ? [] : [a.planMs]))),
    execMean: mean(attempts.map((a) => a.execMs)),
  };
}

/** Each colour's attempts summed up, in `colours`' order; the colour is the one given, else the one solved. */
export function byColour<T extends Summed & { colour: CubeColour | null }>(attempts: readonly T[], colours: readonly CubeColour[]) {
  return colours.map((colour) => ({ colour, ...crossSummary(attempts.filter((a) => a.colour === colour)) }));
}
