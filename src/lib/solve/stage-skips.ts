// Which stages of a cube solve were skips, as its stages table marks them
// (SolveStages' SKIP and Skip chips): a stage that ended on the turn the one
// before did, or an F2L4, OLL or PLL begun already done (stage-case.ts names
// such a stage's case a skip). A skip's figures stay out of a stage's bests,
// means and judgements (solve-evaluation.ts, solve-analysis.ts); the solve's
// time, and the parts that add up to it, still count it. Pure and light, so
// the top page's advice can read it.

import { isSolvedUpToLastLayerTurn, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { cfopLevel, OPPOSITE, type SolveStage } from '@/lib/solve/cfop-split';
import { measuredRecord } from '@/lib/solve/measured-record';
import { modeRecordStages, recordStageStarts } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';

/** Whether F2L4, OLL or PLL began already done: the four pairs in, the last layer oriented, solved but for an AUF. */
export function begunDone(stage: 'f2l4' | 'oll' | 'pll', state: CubeState, cross: Face): boolean {
  if (stage === 'pll') return isSolvedUpToLastLayerTurn(state, OPPOSITE[cross]);
  return cfopLevel(state, cross) >= (stage === 'oll' ? 6 : 5);
}

const skipsOf = new WeakMap<object, ReadonlySet<SolveStage>>();

/**
 * The stages of a recorded cube solve that were skips (a PLL skip's AUF
 * still takes a move); none for a solve timed by hand. Read from the turns
 * alone, once per record measured.
 */
export function recordSkips(shown: SolveRecord): ReadonlySet<SolveStage> {
  const record = measuredRecord(shown);
  const known = skipsOf.get(record);
  if (known) return known;
  const stages = modeRecordStages(record) ?? [];
  const skips = new Set(stages.filter((s) => s.skipped).map((s) => s.stage));
  const open = (['f2l4', 'oll', 'pll'] as const).filter((stage) => stages.some((s) => s.stage === stage) && !skips.has(stage));
  const read = open.length > 0 ? recordStageStarts(record) : null;
  for (const stage of open) {
    const start = read?.starts[stage];
    if (start && begunDone(stage, start, read.cross)) skips.add(stage);
  }
  skipsOf.set(record, skips);
  return skips;
}
