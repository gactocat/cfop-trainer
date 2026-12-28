// The sample data developer mode can show in place of the real records
// (docs/dev-mode.md): made in memory by a module loaded only once one is
// chosen, and never stored or sent anywhere.

import type { SampleData } from '@/lib/dev-mode/dev-mode-settings';
import type { SolveRecord } from '@/lib/solve/solve-record';

export interface SampleSet {
  /** Full Solves, newest first. */
  solves: readonly SolveRecord[];
  /** When each algorithm practice attempt was made (ISO). */
  practiceTimes: readonly string[];
}

/** Each sample's maker, in a chunk of its own. Another one goes here and in SAMPLE_DATA. */
type Kind = SampleData | 'recog-study';
const MAKERS: Record<Exclude<Kind, 'none'>, () => Promise<(today: Date) => SampleSet>> = {
  'no-cube': () => import('@/lib/dev-mode/samples/no-cube').then((m) => m.noCubeSample),
  // Study only: cube solves, with stages (lib/recog-study.ts).
  'recog-study': () => import('@/lib/recog-study-solves').then((m) => m.recogStudySample),
};

const made = new Map<Kind, { day: string; set: SampleSet }>();
const listeners = new Set<() => void>();

export const subscribeSampleSet = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** The sample's records, or null until `loadSampleSet` has made them. */
export const getSampleSet = (kind: Kind): SampleSet | null => made.get(kind)?.set ?? null;

/** Make the sample, counted back from today (again on another day). A chunk that did not load is asked for again by the next screen. */
export async function loadSampleSet(kind: Exclude<Kind, 'none'>): Promise<void> {
  if (made.get(kind)?.day === new Date().toDateString()) return;
  try {
    const make = await MAKERS[kind]();
    const today = new Date();
    if (made.get(kind)?.day === today.toDateString()) return;
    made.set(kind, { day: today.toDateString(), set: make(today) });
    listeners.forEach((listener) => listener());
  } catch { /* offline: the screens keep their loader */ }
}
