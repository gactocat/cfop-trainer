// How the cube was held in the hands over a solve (SolveRecord.holds), as a
// video shows it, and how that joins with the turns. Turns stay outer turns
// seen from the centres; a change of holding is the whole cube turned in the
// hands. A wide turn or a slice turns the centres too, so it arrives as an
// outer turn (or two opposite ones) with a change of holding about the same
// axis: f is B with z, r is L with x, M is R and L' with x'. A change that
// no turn near it explains is a rotation (x, y, z), made between turns.
//
// Pure; read by slice-moves.ts (readTurns' `held`). See docs/solve.md.

import type { Face } from '@/lib/smart-cube/cube-state';
import { colourFrame, fitsTop, CUBE_COLOURS, rotateFrame, rotationBetween, userFace, type ColourHolding, type CubeColour, type Frame } from '@/lib/smart-cube/holding';

/** From `t` (the turns' clock, ms) the cube was held this way, until the next. The first is how it was held from the start. */
export interface Hold {
  t: number;
  holding: ColourHolding;
}

/**
 * A change of holding joins a turn as one move (a wide turn or a slice)
 * when it is at most this far (ms) from the nearest of the move's turns.
 * The two are one motion, seen apart only by how each was timed: a video's
 * frames are 33 ms apart at 30 fps, so a change read from one lands within
 * a frame or so of its turn. A rotation made after a turn is a motion of
 * its own and comes later.
 */
export const HOLD_JOIN_MS = 40;
/**
 * Every turn of the move it joins is at most this far from the change: a
 * half turn arrives as two quarters, often 50 to 70 ms apart, and
 * an M2 as two pairs.
 */
export const HOLD_MOVE_MS = 120;
/** The most changes a record keeps. */
export const MAX_HOLDS = 500;
/**
 * A move is at most this many quarter turns (an M2 is four), and a change is
 * tried from at most this many turns around it, so a link's data, however
 * made, is read in time in proportion to its length.
 */
const MAX_MOVE_TURNS = 8;
const MAX_TRIED = 16;

const isColour = (value: unknown): value is CubeColour => CUBE_COLOURS.includes(value as CubeColour);

/** A holding as colours, or null when it is not one of the 24. */
export function parseHolding(value: unknown): ColourHolding | null {
  if (!value || typeof value !== 'object') return null;
  const { top, front } = value as Record<string, unknown>;
  return isColour(top) && isColour(front) && fitsTop(top, front) ? { top, front } : null;
}

/** `holds` as a record keeps them: at least one, times finite and never back, each a holding; null otherwise. */
export function parseHolds(value: unknown): Hold[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_HOLDS) return null;
  const out: Hold[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const { t } = item as Record<string, unknown>;
    const holding = parseHolding((item as Record<string, unknown>).holding);
    if (typeof t !== 'number' || !Number.isFinite(t) || !holding) return null;
    if (out.length > 0 && t < out[out.length - 1].t) return null;
    out.push({ t, holding });
  }
  return out;
}

/** One whole-cube rotation about one axis, as written ("y'"), and how the cube is held after it. */
export interface HoldStep {
  move: string;
  frame: Frame;
  /** When it was made. */
  t: number;
}

/** Turns `from` to `to` (inclusive) read as one wide turn or slice with a change of holding. */
export interface HoldJoin {
  to: number;
  kind: 'wide' | 'slice';
  /** As slice-moves.ts' units: a wide turn's reported face; a slice's face on the axis' positive side (R, U, F as held). */
  face: Face;
  amount: number;
  /** How the cube is held after it. */
  frame: Frame;
}

/** What a solve's holds say about each of its turns. */
export interface HoldPlan {
  /** How the cube was held at each turn, before the rotations made just before it (one more, after the last). */
  frames: Frame[];
  /** The rotations made before each turn. */
  before: HoldStep[][];
  /** Per turn, the move it begins with the turns after it, when it is one. */
  joins: (HoldJoin | null)[];
  /** The turn whose move each turn is part of: its own index, or a join's first turn. */
  joinOf: number[];
}

const mod4 = (n: number) => ((n % 4) + 4) % 4;
/** The first index whose time is past `t` (`after`), or at or past it. */
function firstAt(turns: readonly { t: number }[], t: number, after: boolean): number {
  let lo = 0;
  let hi = turns.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (after ? turns[mid].t <= t : turns[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
const sameFrame = (a: Frame, b: Frame) => a.U === b.U && a.F === b.F;
/** Each axis' faces as held: positive (the way x, y, z turn) and negative. */
const AXES = { x: ['R', 'L'], y: ['U', 'D'], z: ['F', 'B'] } as const satisfies Record<string, readonly [Face, Face]>;
type Axis = keyof typeof AXES;

/** The rotation from `from` to `to` when it is about one axis: the axis and quarter turns (1-3) the way it turns. */
function oneAxis(from: Frame, to: Frame): { axis: Axis; k: number } | null {
  for (const axis of ['x', 'y', 'z'] as const) {
    for (let k = 1; k < 4; k++) if (sameFrame(rotateFrame(from, axis, k), to)) return { axis, k };
  }
  return null;
}

/** The single-axis rotations from `from` to `to`, each with the frame after it ("x2 y" is two). */
function steps(from: Frame, to: Frame, t: number): HoldStep[] {
  let frame = from;
  return rotationBetween(from, to).split(' ').filter(Boolean).map((move) => {
    const times = move.endsWith("'") ? 3 : move.endsWith('2') ? 2 : 1;
    frame = rotateFrame(frame, move[0] as Axis, times);
    return { move, frame, t };
  });
}

interface Change {
  /** Index in holds. */
  c: number;
  t: number;
  from: Frame;
  to: Frame;
}

/**
 * How a change of holding by `k` about `axis` and the turns of `turns[i..j]`
 * (all on that axis) make one move: P and N are the axis' faces as held,
 * rho and lam how far the turns turned them. A slice leaves both outer
 * layers still in the hands (rho = -k, lam = k), a wide turn of P its N
 * layer (rho = 0, lam = k), a wide turn of N its P layer (lam = 0, rho = -k).
 */
function joined(turns: readonly { face: Face; amount: number }[], i: number, j: number, change: Change, axis: Axis, k: number): Omit<HoldJoin, 'to'> | null {
  const [P, N] = AXES[axis];
  let rho = 0;
  let lam = 0;
  for (let m = i; m <= j; m++) {
    if (userFace(change.from, turns[m].face) === P) rho += turns[m].amount;
    else lam += turns[m].amount;
  }
  rho = mod4(rho);
  lam = mod4(lam);
  const frame = change.to;
  if (rho === mod4(-k) && lam === k) return { kind: 'slice', face: change.from[P], amount: rho, frame };
  if (rho === 0 && lam === k) return { kind: 'wide', face: change.from[N], amount: lam, frame };
  if (lam === 0 && rho === mod4(-k)) return { kind: 'wide', face: change.from[P], amount: rho, frame };
  return null;
}

/**
 * Read `holds` against `turns` (both on one clock; turns in the cube's own
 * frame): which changes of holding join turns as wide turns or slices, and
 * which are rotations made between turns. Each change is tried in turn
 * against the runs of turns on its axis around it that it is near (one
 * within HOLD_JOIN_MS, all within HOLD_MOVE_MS), and joins the longest that
 * it makes one move with: exactly the rotation the turns explain, same axis,
 * way and amount. Rotations are placed before the first turn after them
 * (one at a turn's own time comes after it); those before the first turn
 * are how the cube was held from the start, and those after the last are
 * not part of the solve. `times` are the times the rotations are shown at
 * (a record shown scaled reads its moves from the record measured).
 */
export function planHolds(turns: readonly { face: Face; amount: number; t: number }[], holds: readonly Hold[], times: readonly Hold[] = holds): HoldPlan {
  const n = turns.length;
  const frames = holds.map((h) => colourFrame(h.holding)!);
  const changes: Change[] = [];
  for (let c = 1; c < holds.length; c++) {
    if (!sameFrame(frames[c], frames[c - 1])) changes.push({ c, t: holds[c].t, from: frames[c - 1], to: frames[c] });
  }
  const joins: (HoldJoin | null)[] = turns.map(() => null);
  const joinOf = turns.map((_, i) => i);
  const consumed = turns.map(() => false);
  // Where each change is made: a join's first and last turn, or before a turn.
  const placed = new Map<Change, { start: number; end: number } | number>();
  let lastEnd = -1;
  for (const change of changes) {
    const rotation = oneAxis(change.from, change.to);
    if (!rotation) continue;
    const { axis, k } = rotation;
    const onAxis = (m: number) => {
      const face = userFace(change.from, turns[m].face);
      return face === AXES[axis][0] || face === AXES[axis][1];
    };
    const near = (m: number) => Math.abs(turns[m].t - change.t) <= HOLD_MOVE_MS;
    let best: { i: number; j: number; gap: number; join: Omit<HoldJoin, 'to'> } | null = null;
    const from = Math.max(lastEnd + 1, firstAt(turns, change.t - HOLD_MOVE_MS, false));
    for (let i = from; i < n && i < from + MAX_TRIED; i++) {
      if (turns[i].t - change.t > HOLD_MOVE_MS) break;
      if (!near(i) || !onAxis(i) || consumed[i]) continue;
      let gap = Infinity;
      for (let j = i; j < n && j < i + MAX_MOVE_TURNS && near(j) && onAxis(j) && !consumed[j]; j++) {
        gap = Math.min(gap, Math.abs(turns[j].t - change.t));
        if (gap > HOLD_JOIN_MS) continue;
        const join = joined(turns, i, j, change, axis, k);
        if (join && (!best || j - i > best.j - best.i || (j - i === best.j - best.i && gap < best.gap))) best = { i, j, gap, join };
      }
    }
    if (!best) continue;
    for (let m = best.i; m <= best.j; m++) {
      consumed[m] = true;
      joinOf[m] = best.i;
    }
    joins[best.i] = { ...best.join, to: best.j };
    placed.set(change, { start: best.i, end: best.j });
    lastEnd = best.j;
  }
  // The others before the first turn after them, after any join before them
  // in the holds and before any join after them, never inside a join.
  let floor = 0;
  const free: Change[] = [];
  for (const change of changes) {
    const at = placed.get(change);
    if (typeof at === 'object') {
      for (const f of free) placed.set(f, Math.min(placed.get(f) as number, at.start));
      free.length = 0;
      floor = at.end + 1;
      continue;
    }
    let k = firstAt(turns, change.t, true);
    if (k < n && joinOf[k] !== k) k = joins[joinOf[k]]!.to + 1;
    placed.set(change, Math.max(floor, k));
    free.push(change);
  }
  const before: HoldStep[][] = turns.map(() => []);
  const out: Frame[] = [];
  let current = frames[0];
  // Folded into the start: rotations before the first turn.
  const at = (change: Change) => placed.get(change) as number;
  const rest = changes.filter((change) => {
    if (typeof placed.get(change) === 'object' || at(change) > 0) return true;
    current = change.to;
    return false;
  });
  let r = 0;
  let open: HoldJoin | null = null;
  for (let k = 0; k < n; k++) {
    out.push(current);
    for (; r < rest.length; r++) {
      const change = rest[r];
      const where = placed.get(change)!;
      if (typeof where === 'object') {
        if (where.start !== k) break;
        continue;
      }
      if (where !== k) break;
      before[k].push(...steps(current, change.to, times[change.c].t));
      current = change.to;
    }
    // Rest the frame as at the join's first turn until after its last.
    if (joins[k]) open = joins[k];
    if (open && open.to === k) {
      current = open.frame;
      open = null;
    }
  }
  out.push(current);
  return { frames: out, before, joins, joinOf };
}

/**
 * `holds` on another clock: the turns' times `from` became `to` (a solve
 * shown scaled, shown-solve.ts and shown-link.ts). A change near a turn
 * keeps its distance from that turn, so it reads with it as before; one
 * farther from any is placed in proportion between the turns around it.
 * Each stays between the same two turns, and none goes back.
 */
export function retimeHolds(holds: readonly Hold[], from: readonly number[], to: readonly number[]): Hold[] {
  const n = from.length;
  const times = from.map((t) => ({ t }));
  let floor = -Infinity;
  return holds.map((hold) => {
    let t: number;
    if (n === 0) t = hold.t;
    else {
      // The turns around it: the last at or before it (k - 1) and the first after (k).
      const k = firstAt(times, hold.t, true);
      const near = [k - 1, k].filter((m) => m >= 0 && m < n).sort((a, b) => Math.abs(from[a] - hold.t) - Math.abs(from[b] - hold.t))[0];
      if (k === 0) t = hold.t + to[0] - from[0];
      else if (k === n) t = hold.t + to[n - 1] - from[n - 1];
      else if (Math.abs(from[near] - hold.t) <= HOLD_MOVE_MS) t = to[near] + hold.t - from[near];
      else t = to[k - 1] + ((hold.t - from[k - 1]) * (to[k] - to[k - 1])) / (from[k] - from[k - 1]);
      if (k > 0 && k < n) t = Math.min(Math.max(t, to[k - 1]), to[k] - Math.min(1, (to[k] - to[k - 1]) / 2));
    }
    floor = Math.max(floor, t);
    return { t: floor, holding: hold.holding };
  });
}
