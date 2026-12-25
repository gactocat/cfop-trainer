// A solve's OLL and PLL read against the case's algorithms: whether the
// stage was one of the case's preset algorithms (as optimal-ll.ts has them;
// matched by known-algorithm.ts),
// and where it turned a face more than it needed ("U U'", slice-moves.ts'
// markSlips). A stage done by an algorithm has no shortest moves to show;
// its slips are marked in the stages and its dialog.

import { markSlips, readTurns, type MarkedMoves } from '@/lib/smart-cube/slice-moves';
import { stageEnds, type TimedTurn } from '@/lib/solve/cfop-split';
import { matchedAlgorithm, type LastLayerStage } from '@/lib/solve/known-algorithm';
import { readModeRecord } from '@/lib/solve/mode-record';
import { recordStageCases } from '@/lib/solve/stage-case';
import type { SolveRecord } from '@/lib/solve/solve-record';

export interface StageReading {
  /** The case's preset algorithm the stage was, as the presets write it; null for none. */
  algorithm: string | null;
  /** Its moves, marked where a face was turned more than needed. */
  marks: MarkedMoves;
  /** Any slip at all. */
  slipped: boolean;
}

type ReadStage = LastLayerStage | 'cmll';
const readings = new WeakMap<object, Partial<Record<ReadStage, StageReading>>>();

/**
 * A recorded cube solve's OLL and PLL read against their case's algorithms
 * (each a case met, not skipped), and Roux's
 * CMLL for its slips alone (its cases have no algorithms in the app); empty for a solve timed by hand.
 */
export function recordLastLayer(record: SolveRecord): Partial<Record<ReadStage, StageReading>> {
  const known = readings.get(record);
  if (known) return known;
  const out: Partial<Record<ReadStage, StageReading>> = {};
  const reading = readModeRecord(record);
  const turns: readonly TimedTurn[] | undefined = record.turns;
  if (reading && turns) {
    const cases = recordStageCases(record);
    // The frame each stage began in: the solve's, turned by the slices before it (as mode-record.ts' stageMoves).
    let frame = reading.frame;
    const ends = stageEnds(reading.split, reading);
    ends.forEach(({ stage, end }, i) => {
      const from = i === 0 ? -1 : ends[i - 1].end;
      const own = turns.slice(from + 1, end + 1);
      const held = reading.held ? { plan: reading.held, offset: from + 1 } : null;
      const begun = held ? held.plan.frames[held.offset] : frame;
      frame = readTurns(own, frame, { held }).frame;
      if ((stage !== 'oll' && stage !== 'pll' && stage !== 'cmll') || own.length === 0) return;
      const met = stage === 'cmll' ? undefined : cases[stage];
      const marks = markSlips(own, begun, undefined, held);
      const slipped = marks.slips.some(Boolean) || marks.dropped.some((d) => d.length > 0);
      const algorithm = met && stage !== 'cmll' && !('skip' in met) ? matchedAlgorithm(own, begun, reading.split.cross, stage, met.id) : null;
      out[stage] = { algorithm, marks, slipped };
    });
  }
  readings.set(record, out);
  return out;
}
