// What the Stats page needs of each solve, read once from its turns: its
// moves, its stages' figures, the cases it met, the cross's colour and the
// fewest moves its cross could take. Reading a cube solve replays its turns
// and matches its cases against every algorithm, so for thousands of solves
// this runs in a worker (stats-worker.ts); a hand-timed solve has none of
// it. Pure, see scripts/verify-solve-analysis.mts.

import { FACES } from '@/lib/smart-cube/cube-state';
import { FACE_COLOUR, type CubeColour } from '@/lib/smart-cube/holding';
import type { SolveStage } from '@/lib/solve/cfop-split';
import { modeMoveCount, modeRecordStages, readModeRecord, recordReplay } from '@/lib/solve/mode-record';
import { recordStageCases, recordStageKinds, type CaseStage } from '@/lib/solve/stage-case';
import { recordSkips } from '@/lib/solve/stage-skips';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { crossDistances } from '@/lib/solver/optimal-cross';

/** One stage's figures, as the stages table reads them (StageResult without its moves written out). */
export interface StageFacts {
  stage: SolveStage;
  ms: number;
  recognitionMs: number;
  executionMs: number;
  moves: number;
  tps: number | null;
  /** Ended on the turn the stage before did: no time of its own. */
  skipped: boolean;
  /** A skip as the stages table marks it (recordSkips): skipped, or begun done (a PLL's AUF alone too). */
  skip: boolean;
  /** What it is called when it was more than its stage (XCross, ZBLL T): apart from the stage's means and bests. */
  kind?: string;
}

export interface RecordFacts {
  id: string;
  /** Moves of the solve as the screens count them; absent for a hand-timed solve. */
  moves?: number;
  /** The solve's stages; absent for a hand-timed solve. */
  stages?: StageFacts[];
  /** The cross's colour. */
  cross?: CubeColour;
  /** The first two layers made a layer at a time. */
  layers?: 'lbl' | 'm2l';
  /** The case each stage met (its id, as the lists name them; a ZBLL's its name), or 'skip'. */
  cases?: Partial<Record<CaseStage, string>>;
  /** Fewest moves to the solve's cross from the scrambled cube; absent for an XCross, which did more. */
  crossFewest?: number;
}

/** How much is read: the figures, then the cases met, then the cross's fewest moves. */
export type FactsLevel = 'figures' | 'cases' | 'optimal';
export const FACTS_LEVELS: readonly FactsLevel[] = ['figures', 'cases', 'optimal'];

/** One level of a solve's facts (with its id): each adds to those before. */
export function recordFacts(record: SolveRecord, level: FactsLevel): RecordFacts {
  const facts: RecordFacts = { id: record.id };
  const reading = readModeRecord(record);
  const stages = reading && modeRecordStages(record);
  if (!reading || !stages) return facts;
  if (level === 'figures') {
    facts.moves = modeMoveCount(record);
    const skips = recordSkips(record);
    const kinds = recordStageKinds(record);
    facts.stages = stages.map(({ stage, ms, recognitionMs, executionMs, moves, tps, skipped }) => {
      const kind = stage === 'cross' || stage === 'oll' ? kinds[stage] : undefined;
      return { stage, ms, recognitionMs, executionMs, moves, tps, skipped, skip: skips.has(stage), ...(kind ? { kind } : {}) };
    });
    if (!reading.roux) facts.cross = FACE_COLOUR[reading.split.cross];
    if (reading.layers) facts.layers = reading.layers.method;
    return facts;
  }
  if (level === 'cases') {
    if (stages.some((s) => s.stage.startsWith('f2l') || s.stage === 'oll' || s.stage === 'pll')) {
      const cases = recordStageCases(record);
      facts.cases = Object.fromEntries(Object.entries(cases).map(([stage, met]) => [stage, 'skip' in met ? 'skip' : met.id]));
    }
    return facts;
  }
  const replay = recordReplay(record);
  if (!replay) return facts;
  if (stages.some((s) => s.stage === 'cross') && !recordStageKinds(record).cross) {
    facts.crossFewest = crossDistances(replay.points[0].state)[FACES.indexOf(reading.split.cross)];
  }
  return facts;
}
