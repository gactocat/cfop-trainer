// What a solve's stage dialog asks the solver (stage-optimal.ts): the cube
// as the stage began, held as the replay holds it, and for an F2L pair the
// slot it went into (the pair in place at the stage's end that was not at
// its start, as stage-colours.ts names it) and the pairs in place to keep;
// for OLL and PLL the case met (stage-case.ts). A cross made
// with pairs in it and a ZBLL have none: the fewest moves to less than they
// did say nothing of them.
// Read from the record's turns as shown, so old records and links have it.

import { FACE_COLOUR } from '@/lib/smart-cube/holding';
import type { CubeState } from '@/lib/smart-cube/cube-state';
import { slotPieces, type SolveStage } from '@/lib/solve/cfop-split';
import { ollCaseOf, pllCaseOf, recordStageKinds } from '@/lib/solve/stage-case';
import { readModeRecord, type SolveReplay } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import type { SolveStageOptimalRequest as StageOptimalRequest } from '@/lib/solver/stage-optimal';

/** The stages that have a dialog: the cross, each pair, OLL and PLL (not a layer). */
export const OPTIMAL_STAGES: readonly SolveStage[] = ['cross', 'f2l1', 'f2l2', 'f2l3', 'f2l4', 'oll', 'pll'];

const inPlace = (s: CubeState, corner: number, edge: number) => s.cp[corner] === corner && s.co[corner] === 0 && s.ep[edge] === edge && s.eo[edge] === 0;

/** The request for one stage of a replayed solve; null for a stage with none (skipped, a layer, an XCross, a ZBLL, an OLL or PLL skip or one of no case). */
export function stageOptimalRequest(record: SolveRecord, replay: SolveReplay, stage: SolveStage): StageOptimalRequest | null {
  if (!OPTIMAL_STAGES.includes(stage)) return null;
  const span = replay.stages.find((s) => s.stage === stage);
  const reading = readModeRecord(record);
  if (!span || span.to === span.from || !reading) return null;
  if ((stage === 'cross' || stage === 'oll') && recordStageKinds(record)[stage]) return null;
  const { cross } = reading.split;
  const start = replay.points[span.from];
  if (stage === 'cross') return { stage, state: start.state, frame: start.frame, colour: FACE_COLOUR[cross], ends: record.event === 'cross' };
  if (stage === 'oll' || stage === 'pll') {
    const met = (stage === 'oll' ? ollCaseOf : pllCaseOf)(start.state, cross);
    if (!met || 'skip' in met) return null;
    return { stage, state: start.state, frame: start.frame, cross, id: met.id };
  }
  const end = replay.points[span.to].state;
  const slots = slotPieces(cross).slots;
  const keep = slots.flatMap(({ corner, edge }, k) => (inPlace(start.state, corner, edge) ? [k] : []));
  const target = slots.findIndex(({ corner, edge }, k) => !keep.includes(k) && inPlace(end, corner, edge));
  if (target < 0) return null;
  return { stage: 'f2l', state: start.state, frame: start.frame, cross, target, keep };
}
