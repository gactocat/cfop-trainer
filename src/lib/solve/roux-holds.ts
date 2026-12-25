// How a Roux solve's turns were made in the hands: its M turns as slices and
// its r turns as wide ones, as a HoldPlan (holds.ts), so the readers of a
// solve with holds write its moves.
//
// A cube reports r as L alone. What tells them apart in Roux is where the
// blocks are: they stay at the bottom, so how far they are turned from the
// centres (roux-method.ts) gives how the cube is held as each stage ends.
// Between two such points each turn of one side alone is either that side's
// (L) or the wide turn that reports it (r), and the reading taken is the one
// that begins and ends as held, by the least of a cost for each move: the
// first block never leaves its place in the second (so L alone is r), and an
// algorithm turns U, R and F, seldom B or D. In the first block nothing
// tells, so a turn is the side's own.

import type { Face } from '@/lib/smart-cube/cube-state';
import { rotateFrame, userFace, type Frame } from '@/lib/smart-cube/holding';
import type { HoldJoin, HoldPlan } from '@/lib/smart-cube/holds';
import { SLICE_WINDOW_MS, type ReportedTurn } from '@/lib/smart-cube/slice-moves';
import { OPPOSITE } from '@/lib/solve/cfop-split';
import { rouxFrame, type RouxSplit } from '@/lib/solve/roux-method';

const AXIS: Record<Face, 'x' | 'y' | 'z'> = { R: 'x', L: 'x', U: 'y', D: 'y', F: 'z', B: 'z' };
const POSITIVE: Record<'x' | 'y' | 'z', Face> = { x: 'R', y: 'U', z: 'F' };
const mod4 = (n: number) => ((n % 4) + 4) % 4;
const key = (f: Frame) => f.U + f.F;

type Cost = Partial<Record<string, number>>;
const FAR = 20;
const COST: Record<'fb' | 'sb' | 'cmll' | 'lse', Cost> = {
  fb: {},
  sb: { U: 0, R: 0, r: 0.5, M: 0.5, F: 2, D: 4, B: 4, L: 8, l: 8 },
  cmll: { U: 0, R: 0, F: 0.6, L: 1.5, r: 1, M: 1, D: 1.5, B: 2.5, l: 3, f: 3, d: 3, u: 4, S: 4, E: 4, b: 5 },
  lse: { U: 0, M: 0, R: 4, r: 4, L: 5, l: 5 },
};

/** Turns `from` to `to` as one unit: a slice, or a turn of one face. */
interface Unit { from: number; to: number; slice: boolean; face: Face; amount: number }

function unitsOf(turns: readonly ReportedTurn[], from: number, to: number, windowMs: number): Unit[] {
  const out: Unit[] = [];
  for (let i = from; i <= to; i++) {
    const a = turns[i];
    const b = i < to ? turns[i + 1] : null;
    const pairs = (x: ReportedTurn, y: ReportedTurn | null) => !!y && y.face === OPPOSITE[x.face] && mod4(x.amount + y.amount) === 0 && y.t - x.t <= windowMs;
    // Of two it could go with, the nearer (R, R L': the second R).
    const c = i + 1 < to ? turns[i + 2] : null;
    if (pairs(a, b) && !(c && pairs(b!, c) && c.t - b!.t < b!.t - a.t)) {
      out.push({ from: i, to: i + 1, slice: true, face: a.face, amount: a.amount });
      i++;
    } else out.push({ from: i, to: i, slice: false, face: a.face, amount: a.amount });
  }
  return out;
}

/**
 * The last six edges' turns: M and U alone, and no side turns by itself, so
 * the turns of the two sides between two U turns are M however far apart
 * its faces came. Cut where both sides have turned the same way as far (an
 * M2 that came as R R L' L' is one); a run that never evens out, not made
 * as LSE, is read by the window.
 */
function lseUnits(turns: readonly ReportedTurn[], from: number, to: number): Unit[] {
  const out: Unit[] = [];
  for (let i = from; i <= to;) {
    let end = i;
    while (end < to && (turns[end + 1].face === turns[i].face || turns[end + 1].face === OPPOSITE[turns[i].face])) end++;
    const units: Unit[] = [];
    let start = i;
    let own = 0;
    let other = 0;
    for (let k = i; k <= end; k++) {
      if (turns[k].face === turns[i].face) own += turns[k].amount;
      else other += turns[k].amount;
      if (mod4(own) === 0 || mod4(own + other) !== 0) continue;
      units.push({ from: start, to: k, slice: true, face: turns[i].face, amount: mod4(own) });
      start = k + 1;
      own = 0;
      other = 0;
    }
    out.push(...(start > end ? units : unitsOf(turns, i, end, SLICE_WINDOW_MS)));
    i = end + 1;
  }
  return out;
}

type Way = { letter: string; frame: Frame; key: string };
// Each way for a frame and a turn, worked out once (under a thousand): every Roux solve read asks for the same ones.
const knownWays = new Map<string, Way[]>();

/** The ways a unit may have been made held in `frame`: its letter, and the frame after it. */
function ways(unit: Pick<Unit, 'slice' | 'face' | 'amount'>, frame: Frame): Way[] {
  const id = `${frame.U}${frame.F}${unit.face}${unit.amount}${unit.slice ? 's' : ''}`;
  let known = knownWays.get(id);
  if (!known) knownWays.set(id, known = waysOf(unit, frame).map((way) => ({ ...way, key: key(way.frame) })));
  return known;
}
function waysOf(unit: Pick<Unit, 'slice' | 'face' | 'amount'>, frame: Frame): Omit<Way, 'key'>[] {
  const held = userFace(frame, unit.face);
  const axis = AXIS[held];
  const sign = held === POSITIVE[axis] ? 1 : -1;
  if (unit.slice) return [{ letter: axis === 'x' ? 'M' : axis === 'y' ? 'E' : 'S', frame: rotateFrame(frame, axis, -sign * unit.amount) }];
  const plain = { letter: held as string, frame };
  // r is L with x, f is B with z: the way the reported face did not go.
  return [plain, { letter: OPPOSITE[held].toLowerCase(), frame: rotateFrame(frame, axis, -sign * unit.amount) }];
}

interface Step { unit: Unit; wide: boolean; frame: Frame; after: Frame }

/** The cheapest way through `units` from `start` to `end`; to the cheapest end when none gets there. */
function through(units: readonly Unit[], start: Frame, end: Frame, cost: Cost): Step[] {
  type Node = { total: number; frame: Frame; step: Step | null; before: Node | null };
  let nodes = new Map<string, Node>([[key(start), { total: 0, frame: start, step: null, before: null }]]);
  for (const unit of units) {
    const next = new Map<string, Node>();
    for (const node of nodes.values()) {
      ways(unit, node.frame).forEach(({ letter, frame, key: at }, i) => {
        const total = node.total + (cost[letter] ?? FAR);
        const known = next.get(at);
        if (!known || total < known.total) next.set(at, { total, frame, step: { unit, wide: i === 1, frame: node.frame, after: frame }, before: node });
      });
    }
    nodes = next;
  }
  let node: Node | null = nodes.get(key(end)) ?? [...nodes.values()].reduce((a, b) => (b.total < a.total ? b : a));
  const steps: Step[] = [];
  for (; node?.step; node = node.before) steps.unshift(node.step);
  return steps;
}

export function rouxHolds(turns: readonly ReportedTurn[], split: RouxSplit): HoldPlan {
  const joins: (HoldJoin | null)[] = turns.map(() => null);
  const joinOf = turns.map((_, i) => i);
  const frames: Frame[] = [];
  const add = (steps: readonly Step[]) => {
    for (const { unit, wide, frame, after } of steps) {
      for (let i = unit.from; i <= unit.to; i++) {
        frames[i] = frame;
        joinOf[i] = unit.from;
      }
      if (unit.slice || wide) {
        const positive = frame[POSITIVE[AXIS[userFace(frame, unit.face)]]];
        joins[unit.from] = unit.slice
          ? { to: unit.to, kind: 'slice', face: positive, amount: unit.face === positive ? unit.amount : mod4(-unit.amount), frame: after }
          : { to: unit.to, kind: 'wide', face: unit.face, amount: unit.amount, frame: after };
      }
    }
  };
  const names = ['fb', 'sb', 'cmll', 'lse'] as const;
  let held = rouxFrame(split, split.offsets[0]);
  // The first block backwards from how it was held at its end: only its slices moved the centres.
  const first = unitsOf(turns, 0, split.ends[0], SLICE_WINDOW_MS);
  const back: Step[] = [];
  let frame = held;
  for (const unit of [...first].reverse()) {
    const before = unit.slice ? ways({ ...unit, amount: mod4(-unit.amount) }, frame)[0].frame : frame;
    back.unshift({ unit, wide: false, frame: before, after: frame });
    frame = before;
  }
  add(back);
  let from = split.ends[0] + 1;
  for (let k = 1; k < 4; k++) {
    const to = split.ends[k] ?? turns.length - 1;
    const end = rouxFrame(split, split.offsets[k] ?? 0);
    const units = names[k] === 'lse' ? lseUnits(turns, from, to) : unitsOf(turns, from, to, SLICE_WINDOW_MS);
    const steps = through(units, held, end, COST[names[k]]);
    add(steps);
    held = end;
    from = to + 1;
  }
  for (let i = from; i <= turns.length; i++) frames[i] = held;
  return { frames, before: turns.map(() => []), joins, joinOf };
}
