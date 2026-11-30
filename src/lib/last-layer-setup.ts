import { rotationNeutral } from '@/lib/cube-rotation';
import { appendUTurn, combineAuf, invertAuf, prefixAuf } from '@/lib/f2l-auf';
import { invertAlg } from '@/lib/invert-alg';
import type { PracticeSettings } from '@/lib/practice-settings-store';
import type { Auf } from '@/types/pll';

export interface LastLayerAlgorithm {
  algorithm: string;
  auf: Auf;
}

// One source of truth for the physical setup, diagram and displayed solution.
// Cube mode applies the stored AUF before presenting the case, so only the
// body remains to solve. Prefix mode leaves that AUF in the solution.
//
// The scramble is the plain inverse of the solution: it fixes the state the
// case starts from. Practice shows a setup computed from that state as face
// turns instead (lib/solve/practice-setup.ts).
export function buildLastLayerSetup(
  record: LastLayerAlgorithm,
  aufDisplay: PracticeSettings['aufDisplay'],
  uOffset: Auf = 'U0',
) {
  const baseAuf = aufDisplay === 'prefix' ? record.auf : 'U0';
  const baseSolution = prefixAuf(baseAuf, record.algorithm);
  const effectiveAuf = combineAuf(invertAuf(uOffset), baseAuf);
  return {
    scramble: appendUTurn(invertAlg(rotationNeutral(baseSolution)), uOffset),
    solution: prefixAuf(effectiveAuf, record.algorithm),
    effectiveAuf,
    body: record.algorithm,
  };
}

export type LastLayerSetup = ReturnType<typeof buildLastLayerSetup>;

/**
 * A practice case: the case in its usual orientation (as the "In algorithm"
 * display shows it) turned by `uOffset` (see AufStart). The list's AUF
 * display only changes how the solution is written, not the case drawn.
 */
export function buildPracticeSetup(
  record: LastLayerAlgorithm,
  uOffset: Auf,
): LastLayerSetup {
  return buildLastLayerSetup(record, 'prefix', uOffset);
}
