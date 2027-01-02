// Made-up Full Solves for the trial's preview, which has no accounts and no solves of its own: 120 timed by a smart
// cube over two months, made by the app's own solver (scripts/invented-solves.mts), nobody's. Shown through
// useSampleData, so nothing of them is saved or sent. Only the dates move, the newest yesterday's.

import { SAMPLE_ID_PREFIX } from '@/lib/dev-mode/dev-mode-settings';
import type { SampleSet } from '@/lib/dev-mode/sample-data';
import { parseSolveRecord, type SolveRecord } from '@/lib/solve/solve-record';

let set: SampleSet | null = null;
let asked = false;
const listeners = new Set<() => void>();

export const getTrialRecords = () => set;
export const subscribeTrialRecords = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export async function loadTrialRecords() {
  if (asked) return;
  asked = true;
  const made = (await import('./solves.json')).default as unknown as ({ day: number } & Record<string, unknown>)[];
  const today = new Date();
  const at = (day: number, minutes: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - day, 20, minutes).toISOString();
  let day = 0, nth = 0;
  const solves = made.flatMap(({ day: ago, ...rest }, i): SolveRecord[] => {
    nth = ago === day ? nth + 1 : 0; day = ago;
    const record = parseSolveRecord({ ...rest, id: `${SAMPLE_ID_PREFIX}trial-${i + 1}`, recordedAt: at(ago, nth * 2) });
    return record ? [record] : [];
  });
  set = { solves: solves.reverse(), practiceTimes: made.filter((_, i) => i % 4 === 0).map((solve, i) => at(solve.day + 1, -60 + i)) };
  listeners.forEach((listener) => listener());
}
