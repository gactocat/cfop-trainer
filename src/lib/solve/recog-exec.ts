// A solve's recognition and execution in all, from its stages as the stage
// table reads them (cfop-split.ts), so the figures agree with the table.
//
// The whole is the stages' times added up, the same sum the table's % is
// taken of (skipped stages count 0); for a cube solve it is the time
// recorded. The first stage has no recognition (its look is the
// inspection's), so a solve with none (the cross alone) gets null.

import type { StageResult } from '@/lib/solve/cfop-split';

export interface RecogExec {
  recognitionMs: number;
  executionMs: number;
  /** Shares of the whole in whole percent, adding up to 100 (execution takes the rounding). */
  recognitionPct: number;
  executionPct: number;
}

export function recogExec(stages: readonly StageResult[]): RecogExec | null {
  let recognitionMs = 0;
  let executionMs = 0;
  for (const s of stages) {
    if (s.skipped) continue;
    recognitionMs += s.recognitionMs;
    executionMs += s.executionMs;
  }
  const total = recognitionMs + executionMs;
  if (total <= 0 || recognitionMs <= 0) return null;
  const recognitionPct = Math.round((recognitionMs / total) * 100);
  return { recognitionMs, executionMs, recognitionPct, executionPct: 100 - recognitionPct };
}
