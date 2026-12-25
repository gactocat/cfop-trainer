// The colours a recorded cube solve's first stages were built in: the
// cross's colour, and for each F2L pair the two colours of the slot it went
// into (the faces either side of it), read from the cube as each stage began
// and ended. A solve timed by hand has none; one whose turns do not replay
// to its stages, only the cross's; a layer (LBL, M2L)
// none. A Roux solve has its blocks' instead. Pure.

import type { CubeState, Face } from '@/lib/smart-cube/cube-state';
import { FACE_COLOUR, type CubeColour } from '@/lib/smart-cube/holding';
import { OPPOSITE, slotsInPlace, type SolveStage } from '@/lib/solve/cfop-split';
import { readModeRecord, recordStageSpans } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';

export type StageColours = Partial<Record<SolveStage, readonly CubeColour[]>>;

export const F2L_STAGES = ['f2l1', 'f2l2', 'f2l3', 'f2l4'] as const;
export type F2LStage = (typeof F2L_STAGES)[number];

/** The slot an F2L stage put its pair into, and the cube as the stage began. */
export interface StageSlot {
  corner: number;
  edge: number;
  /** The side faces either side of it, left then right with the cross at the bottom. */
  sides: readonly [Face, Face];
  start: CubeState;
}

/**
 * Each F2L stage's slot: the pair in place at the stage's end that was not
 * at its start. A stage skipped (ended on the turn the one before did, as
 * after an X-cross) put none in, so has none.
 */
export function recordStageSlots(record: SolveRecord): { cross: Face; slots: Partial<Record<F2LStage, StageSlot>> } | null {
  const read = recordStageSpans(record);
  if (!read) return null;
  const { cross, spans } = read;
  const slots: Partial<Record<F2LStage, StageSlot>> = {};
  const named = new Set<number>();
  for (const stage of F2L_STAGES) {
    const span = spans[stage];
    if (!span) continue;
    const before = new Set(slotsInPlace(span.start, cross).map((s) => s.corner));
    const slot = slotsInPlace(span.end, cross).find((s) => !before.has(s.corner) && !named.has(s.corner));
    if (!slot) continue;
    named.add(slot.corner);
    slots[stage] = { ...slot, start: span.start };
  }
  return { cross, slots };
}

/** The cross's colour as a solve's figures give it; null for one without (by hand, the last layer alone, Roux). */
export function shownCross(record: SolveRecord): CubeColour | null {
  const reading = readModeRecord(record);
  return !reading || reading.roux || record.event === 'll' ? null : FACE_COLOUR[reading.split.cross];
}

/**
 * The cross's colour, and each F2L stage's slot colours (left, right, with
 * the cross at the bottom), as recordStageSlots finds the slot. For Roux,
 * each block's side and bottom.
 */
export function recordStageColours(record: SolveRecord): StageColours {
  const reading = readModeRecord(record);
  if (!reading) return {};
  // The cross's colour as the solve's figures give it, whether or not its turns replay.
  if (reading.roux) {
    // Each block's side, then the bottom they share.
    const { left, bottom } = reading.roux;
    return { fb: [FACE_COLOUR[left], FACE_COLOUR[bottom]], sb: [FACE_COLOUR[OPPOSITE[left]], FACE_COLOUR[bottom]] };
  }
  const out: StageColours = { cross: [FACE_COLOUR[reading.split.cross]] };
  const slots = recordStageSlots(record)?.slots ?? {};
  for (const stage of F2L_STAGES) {
    const slot = slots[stage];
    if (slot) out[stage] = slot.sides.map((face) => FACE_COLOUR[face]);
  }
  return out;
}
