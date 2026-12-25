// Reading a smart cube's reported turns as the moves the user made.
//
// The cube reports outer face turns only, relative to its centres. A slice
// turns the centres instead: M arrives as R and L' (M' as R' and L, M2 as
// both faces twice), E as U and D', S as F' and B, each pair a few
// milliseconds apart and in either order, and once it is done the centres
// sit elsewhere in the user's hands. So two quarter turns of opposite faces
// that turn the same way about their axis, close together on the cube clock
// with nothing on another axis between them, are read as one slice quarter,
// and the turns after it are read in the frame the slice left (after M, the
// face the cube reports where U was is still the user's U).
//
// Both faces really turned at once (R L' made together) looks the same and
// is read as a slice too. A wide turn reports only its opposite face (r as
// L), so it cannot be seen and leaves the frame as it was, as do rotations.
//
// A solve whose holding over time is known (holds.ts, read from a video, or
// roux-holds.ts, from where a Roux solve's blocks are) is
// read with it instead of the window: its changes of holding make wide
// turns, slices and rotations (`held`).

import type { Amount, Face } from '@/lib/smart-cube/cube-state';
import { rotateFrame, userFace, userNotation, type Frame } from '@/lib/smart-cube/holding';
import type { HoldPlan } from '@/lib/smart-cube/holds';

/**
 * Two quarter turns of opposite faces at most this far apart (cube clock, ms)
 * make a slice. A slice turns both faces against the centres in one motion,
 * so they come within a few milliseconds of each other: 0 to 48 ms in 72 real
 * slice quarters. Turns made one after the other came 37 ms apart at the
 * closest in a recording of T perms on a GAN i4, overlapping at speed.
 */
export const SLICE_WINDOW_MS = 60;

/** A reported quarter turn: cube-frame face, 1 clockwise or 3 counter-clockwise, cube clock ms. */
export interface ReportedTurn {
  face: Face;
  amount: number;
  t: number;
}

export interface ReadMove {
  /** As the user made it, in the frame the cube was held in: "R", "U2", "M'", with `held` also "r", "y'". */
  move: string;
  /** Index of the last reported turn it is made of; for a rotation, of the last turn before it (-1 for none). */
  end: number;
  /** How the cube is held after it: turned by a slice (a wide turn, a rotation), else as before. */
  frame: Frame;
  /** When it was made: its last turn's time, or a rotation's own. */
  t: number;
  /** A whole-cube rotation (only with `held`): no move in the counts. */
  rotation?: true;
}

/** A solve's holds read against all its turns (holds.ts' planHolds), and where the turns read start among them. */
export interface HeldReading {
  plan: HoldPlan;
  offset: number;
}

/** Moves as counted: a rotation is none. */
export const countMoves = (moves: readonly ReadMove[]): number => moves.reduce((n, m) => n + (m.rotation ? 0 : 1), 0);

export interface TurnReading {
  moves: ReadMove[];
  /** The frame after the turns: the frame read from, turned by the slices. */
  frame: Frame;
}

const mod4 = (n: number) => ((n % 4) + 4) % 4;
const OPPOSITE: Record<Face, Face> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' };
const SUFFIX = ['', '', '2', "'"];
const sameAxis = (a: Face, b: Face) => a === b || OPPOSITE[a] === b;

// For each user position of the face turning +n: the slice and its amount
// per quarter of that face, and the rotation each slice quarter makes
// (M = R L' x', E = U D' y', S = F' B z, as in setup-guide.ts).
const SLICE_OF: Record<Face, { slice: 'M' | 'E' | 'S'; sign: 1 | -1 }> = {
  R: { slice: 'M', sign: 1 }, L: { slice: 'M', sign: -1 },
  U: { slice: 'E', sign: 1 }, D: { slice: 'E', sign: -1 },
  B: { slice: 'S', sign: 1 }, F: { slice: 'S', sign: -1 },
};
const SLICE_ROTATION = { M: ['x', -1], E: ['y', -1], S: ['z', 1] } as const;

/**
 * One move in the cube's frame: an outer face turn, a slice that turns
 * `face` by `amount` and its opposite back, a wide turn (`face` the outer
 * face reported, its opposite the wide one) or a rotation (`step`).
 */
interface Unit {
  kind: 'face' | 'slice' | 'wide' | 'rotation';
  face: Face;
  amount: number;
  end: number;
  /** The units it was merged from, one a quarter (a slice's two turns one), turns that cancelled within it included. */
  parts: Unit[];
  step?: { move: string; frame: Frame; t: number };
}

/** For each turn, the index of the turn it makes a slice with, or -1. */
function pairSlices(turns: readonly ReportedTurn[], windowMs: number): number[] {
  const candidates: [number, number][] = [];
  for (let i = 0; i < turns.length; i++) {
    for (let j = i + 1; j < turns.length && sameAxis(turns[i].face, turns[j].face); j++) {
      if (turns[j].t - turns[i].t > windowMs) break;
      if (turns[j].face === OPPOSITE[turns[i].face] && mod4(turns[i].amount + turns[j].amount) === 0) candidates.push([i, j]);
    }
  }
  // Closest pairs first: in an M2 the faces' second quarters come together as well.
  candidates.sort((a, b) => (turns[a[1]].t - turns[a[0]].t) - (turns[b[1]].t - turns[b[0]].t) || a[0] - b[0]);
  const partner = turns.map(() => -1);
  for (const [i, j] of candidates) {
    if (partner[i] < 0 && partner[j] < 0) {
      partner[i] = j;
      partner[j] = i;
    }
  }
  return partner;
}

const unitOf = (kind: Unit['kind'], face: Face, amount: number, end: number, step?: Unit['step']): Unit => {
  const unit: Unit = { kind, face, amount: mod4(amount), end, parts: [], ...(step ? { step } : {}) };
  // A copy, as `unit` itself changes when turns merge into it.
  unit.parts.push({ ...unit, parts: [] });
  return unit;
};

/** Each quarter (a slice's two turns one) as a unit, in order, slices paired by the window. */
function windowUnits(turns: readonly ReportedTurn[], windowMs: number): Unit[] {
  const partner = pairSlices(turns, windowMs);
  const out: Unit[] = [];
  turns.forEach((turn, i) => {
    if (partner[i] >= 0 && partner[i] < i) return;
    out.push(unitOf(partner[i] > i ? 'slice' : 'face', turn.face, turn.amount, Math.max(i, partner[i])));
  });
  return out;
}

/**
 * Each move as a unit, in order, read with the solve's holds: the
 * rotations made before each turn, then the turn, or the wide turn or slice
 * it begins. A join that the turns read do not hold whole (a stage that
 * ended inside it) reads as its outer turns, its rotation after its last.
 */
function heldUnits(turns: readonly ReportedTurn[], { plan, offset }: HeldReading): Unit[] {
  const out: Unit[] = [];
  // A rotation as a unit on its axis' positive face, so those on one axis merge as turns of one face do.
  const rotations = (steps: readonly { move: string; frame: Frame; t: number }[], end: number) => {
    for (const step of steps) out.push(unitOf('rotation', ROTATION_FACE[step.move[0] as 'x' | 'y' | 'z'], ROTATION_TIMES[step.move.slice(1)], end, step));
  };
  for (let i = 0; i < turns.length; i++) {
    const k = offset + i;
    rotations(plan.before[k] ?? [], i - 1);
    const join = plan.joins[k];
    if (join && join.to - offset < turns.length) {
      out.push(unitOf(join.kind, join.face, join.amount, join.to - offset));
      i = join.to - offset;
      continue;
    }
    out.push(unitOf('face', turns[i].face, turns[i].amount, i));
    const first = plan.joinOf[k];
    const split = plan.joins[first];
    if (first !== k || split) {
      // Part of a join read in part: its rotation after its last turn.
      if (split && split.to === k) rotations(stepsBetween(plan.frames[first], split.frame, turns[i].t), i);
    }
  }
  return out;
}

const ROTATION_FACE = { x: 'R', y: 'U', z: 'F' } as const;
const ROTATION_TIMES: Record<string, number> = { '': 1, '2': 2, "'": 3 };
const AXIS_OF: Record<Face, 'x' | 'y' | 'z'> = { R: 'x', L: 'x', U: 'y', D: 'y', F: 'z', B: 'z' };
const POSITIVE: Record<Face, boolean> = { R: true, U: true, F: true, L: false, D: false, B: false };
const ROTATION_SUFFIX = ['', '', '2', "'"];
/** The rotation about one axis between two frames, as one step (a join's change is about one axis). */
function stepsBetween(from: Frame, to: Frame, t: number) {
  for (const axis of ['x', 'y', 'z'] as const) {
    for (let n = 1; n < 4; n++) {
      const frame = rotateFrame(from, axis, n);
      if (frame.U === to.U && frame.F === to.F) return [{ move: `${axis}${ROTATION_SUFFIX[n]}`, frame, t }];
    }
  }
  return [];
}

/**
 * The moves turns are read as, each with the quarters it was merged from;
 * `dropped`, per move (and one more for after the last), the turns that
 * added up to nothing just before it ("U U'").
 */
function readUnits(turns: readonly ReportedTurn[], merge: boolean, windowMs: number, held?: HeldReading | null): { out: Unit[]; dropped: Unit[][] } {
  const out: Unit[] = [];
  const dropped: Unit[][] = [];
  let lost: Unit[] = [];
  for (const unit of held ? heldUnits(turns, held) : windowUnits(turns, windowMs)) {
    const last = out[out.length - 1];
    const joins = (a: Unit | undefined) => !!a && a.kind === unit.kind
      && (unit.kind === 'slice' ? sameAxis(a.face, unit.face) : a.face === unit.face);
    // Rotations about one axis in a row merge (y y' as nothing, y y as y2), as
    // the cube ends up held; they take no turns that came to nothing with them,
    // and none is a slip. Turns never merge across one.
    if (merge && unit.kind === 'rotation' && joins(last)) {
      last.amount = mod4(last.amount + unit.amount);
      last.step = { ...unit.step!, move: `${unit.step!.move[0]}${ROTATION_SUFFIX[last.amount]}` };
      if (last.amount === 0) {
        out.pop();
        lost = [...dropped.pop()!, ...lost];
      }
      continue;
    }
    // Consecutive turns of one face merge, as do slices on one axis; those that add up to nothing drop out.
    if (merge && unit.kind !== 'rotation' && joins(last)) {
      last.amount = mod4(last.amount + (last.face === unit.face ? unit.amount : -unit.amount));
      last.end = Math.max(last.end, unit.end);
      last.parts.push(...lost, ...unit.parts);
      lost = [];
      if (last.amount === 0) {
        out.pop();
        lost = [...dropped.pop()!, ...last.parts];
      }
      continue;
    }
    // Turns of its own face that came to nothing just before (R' R R) are part of it.
    if (unit.kind !== 'rotation' && joins(lost[lost.length - 1])) unit.parts.unshift(...lost.splice(0));
    out.push(unit);
    dropped.push(lost);
    lost = [];
  }
  dropped.push(lost);
  return { out, dropped };
}

/**
 * Read reported turns as moves in the user's notation, starting from `frame`.
 * With `merge` (the default) consecutive turns of one face and slices on one
 * axis are joined (R R as R2, R R' as nothing); without it each quarter
 * stays a move of its own, as a live view animates them. With `held` (the
 * turns are `plan`'s from `offset` on) the holds decide the slices, wide
 * turns and rotations, and the frame read from is theirs, not `frame`.
 */
export function readTurns(
  turns: readonly ReportedTurn[],
  frame: Frame,
  { merge = true, windowMs = SLICE_WINDOW_MS, held = null }: { merge?: boolean; windowMs?: number; held?: HeldReading | null } = {},
): TurnReading {
  let current = held ? held.plan.frames[held.offset] : frame;
  const timeOf = (end: number) => turns[end].t;
  const moves = readUnits(turns, merge, windowMs, held).out.map((unit): ReadMove => {
    if (unit.kind === 'face') return { move: userNotation(current, unit.face, unit.amount as Amount), end: unit.end, frame: current, t: timeOf(unit.end) };
    if (unit.kind === 'rotation') {
      current = unit.step!.frame;
      return { move: unit.step!.move, end: unit.end, frame: current, t: unit.step!.t, rotation: true };
    }
    if (unit.kind === 'wide') {
      // The face opposite the one reported, both inner layers with it: r is L with x.
      const wide = OPPOSITE[userFace(current, unit.face)];
      current = rotateFrame(current, AXIS_OF[wide], (POSITIVE[wide] ? 1 : -1) * unit.amount);
      return { move: `${wide.toLowerCase()}${SUFFIX[unit.amount]}`, end: unit.end, frame: current, t: timeOf(unit.end) };
    }
    const { slice, sign } = SLICE_OF[userFace(current, unit.face)];
    const n = mod4(sign * unit.amount);
    const [axis, dir] = SLICE_ROTATION[slice];
    current = rotateFrame(current, axis, dir * n);
    return { move: `${slice}${SUFFIX[n]}`, end: unit.end, frame: current, t: timeOf(unit.end) };
  });
  return { moves, frame: current };
}

/** The moves as one string, e.g. "M2 U M U2 M' U M2". */
export const readNotation = (turns: readonly ReportedTurn[], frame: Frame): string =>
  readTurns(turns, frame).moves.map((m) => m.move).join(' ');

/** Moves as read: a slice is one move, like a face turn, and consecutive turns of one face are one. */
export const readMoveCount = (turns: readonly ReportedTurn[], frame: Frame): number => readTurns(turns, frame).moves.length;

/**
 * Quarter turns on the cube's own clock, as a trainer holds them, read move by
 * move for a live view: each quarter is a move ("R", "R" for R2; "M", "M" for
 * M2), and a quarter shown alone becomes its slice once the other face comes.
 */
export const liveMoves = (turns: readonly { face: Face; amount: number; cubeTime: number }[], frame: Frame): string[] =>
  readTurns(turns.map((t) => ({ face: t.face, amount: t.amount, t: t.cubeTime })), frame, { merge: false }).moves.map((m) => m.move);

/**
 * Each reported turn read as the move it is part of, without merging: both
 * turns of a slice read as the slice ("M"), the others as face turns in the
 * user's notation. For developer mode's cube monitor.
 */
export function readEachTurn(turns: readonly ReportedTurn[], frame: Frame, windowMs = SLICE_WINDOW_MS): { move: string; slice: boolean }[] {
  const partner = pairSlices(turns, windowMs);
  const moves = readTurns(turns, frame, { merge: false, windowMs }).moves;
  const out: { move: string; slice: boolean }[] = [];
  let next = 0;
  turns.forEach((_, i) => {
    const slice = partner[i] >= 0;
    out.push(slice && partner[i] < i ? out[partner[i]] : { move: moves[next++]?.move ?? '', slice });
  });
  return out;
}

/** The quarters a move of `amount` (mod 4) takes at the fewest: U' one, U2 two. */
const fewestQuarters = (amount: number) => (amount === 0 ? 0 : amount === 2 ? 2 : 1);

/** A stage's moves as read, each marked when turned more than it needed. */
export interface MarkedMoves {
  /** Per move as readTurns reads it: the quarters it was made of, as made ("U U U"), when more than it needed (else null). */
  slips: (string[] | null)[];
  /** Per move, and one more for after the last: turns before it that added up to nothing ("U U'"), as made. */
  dropped: string[][];
}

/**
 * Where reported turns turned a face more than the move they made needed:
 * U U' (nothing), U U U (U'), U2 U' (U) or R' R2 (R). A cube reports U2 as
 * U U, so two quarters one way are one move (U2) and no slip. Read with
 * readTurns' merging, so each mark sits on the move it reads.
 */
export function markSlips(turns: readonly ReportedTurn[], frame: Frame, windowMs = SLICE_WINDOW_MS, held: HeldReading | null = null): MarkedMoves {
  const { out, dropped } = readUnits(turns, true, windowMs, held);
  // Each quarter as made, by the last turn it is made of.
  const quarters = new Map(readTurns(turns, frame, { merge: false, windowMs, held }).moves.filter((m) => !m.rotation).map((m) => [m.end, m.move]));
  const written = (parts: Unit[]) => parts.map((part) => quarters.get(part.end) ?? '');
  return {
    slips: out.map((unit) => (unit.kind !== 'rotation' && unit.parts.length > fewestQuarters(unit.amount) ? written(unit.parts) : null)),
    dropped: dropped.map(written),
  };
}
