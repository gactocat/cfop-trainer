// A practice attempt shared: its result as a link's data (practice-link.ts)
// and back, and as its share image's payload. Pure, shared by the app and
// the server (the link's page and card).

import { getOLLDefinition } from '@/data/oll-definitions';
import { PLL_DEFINITIONS } from '@/data/pll-definitions';
import type { Locale } from '@/i18n/messages';
import type { PracticeResult } from '@/lib/practice-log';
import { linkSolution, type SharedAttempt } from '@/lib/practice-link';
import { practiceReplay } from '@/lib/practice-replay';
import { practiceSharePayload } from '@/lib/share-image/from-record';
import type { PracticeSharePayload } from '@/lib/share-image/payload';
import type { CubeHolding } from '@/lib/smart-cube/holding';
import type { TrainerPractice } from '@/lib/smart-cube/trainer-session';
import type { PllId } from '@/types/pll';
import type { OLLId } from '@/types/oll';

/** A case's name as the app's lists give it (T Perm, OLL 21, F2L 37); the same in every language. */
export function caseNameOf(practice: TrainerPractice, caseId: string): string {
  if (practice === 'pll') return PLL_DEFINITIONS[caseId as PllId]?.name ?? caseId;
  if (practice === 'oll') return getOLLDefinition(caseId as OLLId)?.name ?? caseId;
  return `F2L ${caseId.replace(/^F2L-/, '')}`;
}

/** A practice's holding when the result has none of its own (no smart cube): the default. */
const SHOWN_HOLDING: CubeHolding = 'yellow-blue';

/** An attempt's result, as its link gives it. */
export function sharedResult(attempt: SharedAttempt): PracticeResult {
  const seconds = attempt.ms / 1000;
  return {
    key: 0, caseId: attempt.caseId, name: caseNameOf(attempt.practice, attempt.caseId), solution: attempt.solution,
    seconds, recognitionMs: attempt.recognitionMs, moveCount: attempt.moveCount,
    tps: attempt.moveCount === null || seconds <= 0 ? null : Math.round((attempt.moveCount / seconds) * 100) / 100,
    undone: false, at: 0, cube: attempt.cube,
  };
}

/** What a result's link carries. */
export function attemptOf(result: PracticeResult, practice: TrainerPractice): SharedAttempt {
  return {
    practice, caseId: result.caseId, solution: linkSolution(result.solution), ms: Math.round(result.seconds * 1000),
    recognitionMs: result.recognitionMs === null ? null : Math.round(result.recognitionMs),
    moveCount: result.moveCount, cube: result.cube ?? null,
  };
}

/** A result's share image's payload; null when its moves cannot be followed. */
export function resultSharePayload(result: PracticeResult, practice: TrainerPractice, holding: CubeHolding, locale: Locale, theme: PracticeSharePayload['theme']): PracticeSharePayload | null {
  const replay = practiceReplay({
    holding: result.cube?.holding ?? holding, solution: result.solution, seconds: result.seconds, recognitionMs: result.recognitionMs, cube: result.cube,
  });
  if (!replay) return null;
  return practiceSharePayload({
    practice, name: result.name, solution: result.solution, ms: Math.round(result.seconds * 1000),
    recognitionMs: result.recognitionMs, moveCount: result.moveCount, tps: result.tps, replay,
  }, locale, theme);
}

/** The image of an attempt read from its link (the link's card): held as the practice is by default. */
export const sharedSharePayload = (attempt: SharedAttempt, locale: Locale, theme: PracticeSharePayload['theme']) =>
  resultSharePayload(sharedResult(attempt), attempt.practice, SHOWN_HOLDING, locale, theme);

export { SHOWN_HOLDING };
