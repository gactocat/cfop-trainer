// Inspection as the WCA runs it: up to 15 seconds to look at the cube before
// starting. Starting after 15 seconds (up to 17) adds two seconds; after 17
// it is a DNF. The judge calls out 8 and 12 seconds. A longer inspection
// (45 seconds) keeps the same rules from its own limit: +2 for two seconds
// past it, then DNF, with the calls 7 and 3 seconds before it. Pure, so the
// boundaries can be checked on their own (scripts/verify-solve.mts).

import type { Penalty } from '@/lib/solve/solve-record';

/** The inspection's lengths to choose from, in seconds; 15 as the WCA's. */
export const INSPECTION_SECONDS = [15, 45] as const;
export type InspectionSeconds = (typeof INSPECTION_SECONDS)[number];
export const DEFAULT_INSPECTION_SECONDS: InspectionSeconds = 15;
export const isInspectionSeconds = (value: unknown): value is InspectionSeconds =>
  INSPECTION_SECONDS.includes(value as InspectionSeconds);

export const INSPECTION_MS = 15_000;
export const PLUS2_UNTIL_MS = 17_000;
/** When the judge calls out how long the inspection has run (of 15 seconds). */
export const INSPECTION_CALLS = [8_000, 12_000] as const;

const limitMs = (seconds: InspectionSeconds) => seconds * 1000;
/** The +2 lasts as long past the limit as the WCA's (17 - 15 seconds). */
const plus2UntilMs = (seconds: InspectionSeconds) => limitMs(seconds) + (PLUS2_UNTIL_MS - INSPECTION_MS);

/** The penalty for starting `ms` after an inspection of `seconds` began. */
export function inspectionPenalty(ms: number, seconds: InspectionSeconds = DEFAULT_INSPECTION_SECONDS): Penalty | null {
  if (ms > plus2UntilMs(seconds)) return 'dnf';
  if (ms > limitMs(seconds)) return 'plus2';
  return null;
}

/** What the inspection shows `ms` after it began, counting up: whole seconds gone (0 to the limit), then +2, then DNF. */
export function inspectionShown(ms: number, seconds: InspectionSeconds = DEFAULT_INSPECTION_SECONDS): { seconds: number } | { penalty: Penalty } {
  const penalty = inspectionPenalty(ms, seconds);
  if (penalty) return { penalty };
  return { seconds: Math.max(0, Math.floor(ms / 1000)) };
}

/** The calls' times for an inspection of `seconds`: as long before its limit as 8 and 12 are before 15. */
export function inspectionCalls(seconds: InspectionSeconds = DEFAULT_INSPECTION_SECONDS): readonly [number, number] {
  const shift = limitMs(seconds) - INSPECTION_MS;
  return [INSPECTION_CALLS[0] + shift, INSPECTION_CALLS[1] + shift];
}

/** The latest call reached (8 and 12 seconds of 15, 38 and 42 of 45), or null before the first and after the limit. */
export function inspectionCall(ms: number, seconds: InspectionSeconds = DEFAULT_INSPECTION_SECONDS): number | null {
  if (ms >= limitMs(seconds)) return null;
  const [first, second] = inspectionCalls(seconds);
  if (ms >= second) return second / 1000;
  if (ms >= first) return first / 1000;
  return null;
}
