// The colours a recorded cube solve's first stages were built in: the
// cross's colour, and for each F2L pair the two colours of the slot it went
// into (the faces either side of it), read from the cube as each stage began
// and ended. A solve timed by hand has none; one whose turns do not replay
// to its stages, only the cross's; a layer (LBL, M2L) none. Pure.

import type { Face } from '@/lib/smart-cube/cube-state';
import { FACE_COLOUR, type CubeColour } from '@/lib/smart-cube/holding';
import { pairsInPlace, type SolveStage } from '@/lib/solve/cfop-split';
import { readModeRecord, recordStageSpans } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';

export type StageColours = Partial<Record<SolveStage, readonly CubeColour[]>>;

const F2L_STAGES = ['f2l1', 'f2l2', 'f2l3', 'f2l4'] as const;
const slotKey = ([a, b]: readonly Face[]) => a + b;

/**
 * The cross's colour, and each F2L stage's slot colours (left, right, with
 * the cross at the bottom): the pair in place at the stage's end that was
 * not at its start. A stage skipped (ended on the turn the one before did,
 * as after an X-cross) put none in, so has none.
 */
export function recordStageColours(record: SolveRecord): StageColours {
  const reading = readModeRecord(record);
  if (!reading) return {};
  const { cross } = reading.split;
  // The cross's colour as the solve's figures give it, whether or not its turns replay.
  const out: StageColours = { cross: [FACE_COLOUR[cross]] };
  const spans = recordStageSpans(record)?.spans;
  if (!spans) return out;
  const named = new Set<string>();
  for (const stage of F2L_STAGES) {
    const span = spans[stage];
    if (!span) continue;
    const before = new Set(pairsInPlace(span.start, cross).map(slotKey));
    const slot = pairsInPlace(span.end, cross).find((pair) => !before.has(slotKey(pair)) && !named.has(slotKey(pair)));
    if (!slot) continue;
    named.add(slotKey(slot));
    out[stage] = slot.map((face) => FACE_COLOUR[face]);
  }
  return out;
}
