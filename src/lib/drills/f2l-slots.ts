// The F2L four-slot drill's reading (docs/drills.md): one F2L case set up in
// each of the four slots in turn, the cube held the same way throughout, so
// the pair is put in front-right, front-left, back-right and back-left
// without turning the cube over. The place a pair went to is read from the
// cube's state; the whole cube turned (a y, or any regrip of 60° or more) is
// counted from the gyro when the cube sends one.
//
// Pure: no React, no storage.

import type { F2LSlotPlace } from '@/lib/f2l-slot';
import type { CubeState, Face } from '@/lib/smart-cube/cube-state';
import type { Frame } from '@/lib/smart-cube/holding';
import { CORNER_FACES, EDGE_FACES } from '@/lib/solve/cfop-split';

/** Rounds in a session: each puts one case in every slot once, in a random order. */
export const SLOT_ROUNDS = 3;
export const SLOT_SESSION = SLOT_ROUNDS * 4;
/** The places as the results list them: the front pair, then the back. */
export const SLOT_ORDER: readonly F2LSlotPlace[] = ['FR', 'FL', 'BR', 'BL'];
export const isBackSlot = (place: F2LSlotPlace) => place === 'BR' || place === 'BL';

/** The sides (as held) each place sits between. */
const SIDES: Record<F2LSlotPlace, ['F' | 'B', 'R' | 'L']> = { FR: ['F', 'R'], FL: ['F', 'L'], BR: ['B', 'R'], BL: ['B', 'L'] };

const sameSet = (a: readonly Face[], b: readonly Face[]) => a.length === b.length && a.every((f) => b.includes(f));

/** The slot at a place of a cube held this way: its corner's and edge's positions in the cube's own frame. */
export function slotAt(frame: Frame, place: F2LSlotPlace): { corner: number; edge: number } {
  const [a, b] = SIDES[place].map((side) => frame[side]);
  const corner = CORNER_FACES.findIndex((faces) => sameSet(faces, [frame.D, a, b]));
  const edge = EDGE_FACES.findIndex((faces) => sameSet(faces, [a, b]));
  return { corner, edge };
}

const home = (state: CubeState, { corner, edge }: { corner: number; edge: number }) =>
  state.cp[corner] === corner && state.co[corner] === 0 && state.ep[edge] === edge && state.eo[edge] === 0;

/** The cross round the bottom (as held) is in place. */
export function crossHome(state: CubeState, frame: Frame): boolean {
  return EDGE_FACES.every((faces, e) => !faces.includes(frame.D) || (state.ep[e] === e && state.eo[e] === 0));
}

/** The pair of `place` in place. */
export const slotHome = (state: CubeState, frame: Frame, place: F2LSlotPlace) => home(state, slotAt(frame, place));

/**
 * The other slot the pair meant for `target` went into: its corner and its
 * edge both there (however twisted), the cross kept. Null when it is not in
 * another slot.
 */
export function wrongSlotOf(state: CubeState, frame: Frame, target: F2LSlotPlace): F2LSlotPlace | null {
  if (!crossHome(state, frame)) return null;
  const want = slotAt(frame, target);
  for (const place of SLOT_ORDER) {
    if (place === target) continue;
    const at = slotAt(frame, place);
    if (state.cp[at.corner] === want.corner && state.ep[at.edge] === want.edge) return place;
  }
  return null;
}

/** Four places in a random order. */
export function shuffledPlaces(random: () => number = Math.random): F2LSlotPlace[] {
  const places = [...SLOT_ORDER];
  for (let i = places.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [places[i], places[j]] = [places[j], places[i]];
  }
  return places;
}

/**
 * A session's attempts: for each round a case (the one case, or one of the
 * cases picked, not the round before's when there are others) in every
 * place once, in a random order.
 */
export function slotPlan<C extends string>(cases: readonly C[], random: () => number = Math.random, rounds = SLOT_ROUNDS): { caseId: C; place: F2LSlotPlace }[] {
  const plan: { caseId: C; place: F2LSlotPlace }[] = [];
  let last: C | null = null;
  for (let r = 0; r < rounds; r++) {
    const pool = cases.length > 1 ? cases.filter((c) => c !== last) : cases;
    const caseId = pool[Math.floor(random() * pool.length)];
    last = caseId;
    for (const place of shuffledPlaces(random)) plan.push({ caseId, place });
  }
  return plan;
}

// --- The gyro: the whole cube turned

/** A turn of the whole cube this large (degrees) from where it was is a regrip; a y is 90. */
export const REGRIP_DEGREES = 60;

export interface Quaternion { x: number; y: number; z: number; w: number }

/** The angle (degrees) between two orientations, whatever axes the cube reports them in. */
export function turnedBy(a: Quaternion, b: Quaternion): number {
  const dot = Math.abs(a.w * b.w + a.x * b.x + a.y * b.y + a.z * b.z) / (Math.hypot(a.w, a.x, a.y, a.z) * Math.hypot(b.w, b.x, b.y, b.z) || 1);
  return (2 * Math.acos(Math.min(1, dot)) * 180) / Math.PI;
}

/**
 * Regrips in a stream of orientations: each time the cube has turned
 * REGRIP_DEGREES or more from where it was last counted, one more, counted
 * from there. A hand's tilt while turning stays under it.
 */
export function regripCounter() {
  let from: Quaternion | null = null;
  let count = 0;
  let samples = 0;
  return {
    add(q: Quaternion) {
      samples++;
      if (!from) { from = q; return; }
      if (turnedBy(from, q) >= REGRIP_DEGREES) {
        count++;
        from = q;
      }
    },
    /** Null when the cube sent no orientation (it has no gyro, or it is off). */
    get count(): number | null { return samples < 2 ? null : count; },
  };
}

// --- A session's figures

export interface SlotResult {
  place: F2LSlotPlace;
  ms: number;
  correct: boolean;
  moveCount?: number;
  stops?: number;
}

export interface PlaceFigures {
  place: F2LSlotPlace;
  /** Attempts in that place, and those whose pair went there. */
  count: number;
  right: number;
  /** Means over the right ones; null without one. */
  ms: number | null;
  moves: number | null;
  stops: number | null;
}

const mean = (values: readonly number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

/** Each place's means, over the attempts whose pair went where it was meant to. */
export function placeFigures(attempts: readonly SlotResult[]): PlaceFigures[] {
  return SLOT_ORDER.map((place) => {
    const at = attempts.filter((a) => a.place === place);
    const right = at.filter((a) => a.correct);
    const of = (pick: (a: SlotResult) => number | undefined) => mean(right.map(pick).filter((v): v is number => v !== undefined));
    return { place, count: at.length, right: right.length, ms: of((a) => a.ms), moves: of((a) => a.moveCount), stops: of((a) => a.stops) };
  });
}

/** The back slots' mean time less the front's (ms) and as a share of the front's; null until both have a right attempt. */
export function backOverFront(attempts: readonly SlotResult[]): { ms: number; share: number } | null {
  const right = attempts.filter((a) => a.correct);
  const front = mean(right.filter((a) => !isBackSlot(a.place)).map((a) => a.ms));
  const back = mean(right.filter((a) => isBackSlot(a.place)).map((a) => a.ms));
  if (front === null || back === null || front <= 0) return null;
  return { ms: back - front, share: (back - front) / front };
}
