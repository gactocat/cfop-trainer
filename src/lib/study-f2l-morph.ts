// Study only (branch study/f2l-card-to-3d, never for main): which way the
// F2L list's flat card becomes the case page's 3D cube, picked in the
// window's corner (StudyMorphPicker) and kept on this device.

import { useSyncExternalStore } from 'react';

export const PLANS = ['now', 'a', 'b', 'c', 'ca', 'd'] as const;
export type Plan = (typeof PLANS)[number];

interface Way {
  /** The list's cards are drawn in the 3D cubes' light. */
  litList: boolean;
  /** The case page's picture before its 3D cube is, too. */
  litPage: boolean;
  /** How the 3D cube takes the picture's place: at once, faded in over it, or its light coming up. */
  swap: 'cut' | 'fade' | 'light';
}
export const WAYS: Record<Plan, Way> = {
  now: { litList: false, litPage: false, swap: 'cut' },
  a: { litList: false, litPage: false, swap: 'fade' },
  b: { litList: false, litPage: false, swap: 'light' },
  c: { litList: true, litPage: true, swap: 'cut' },
  ca: { litList: true, litPage: true, swap: 'fade' },
  d: { litList: false, litPage: true, swap: 'fade' },
};

const KEY = 'cfop:study-f2l-morph';
const DEFAULT: Plan = 'now';
const listeners = new Set<() => void>();
let plan: Plan | null = null;

function read(): Plan {
  if (plan) return plan;
  try {
    const kept = window.localStorage.getItem(KEY) as Plan | null;
    plan = kept && PLANS.includes(kept) ? kept : DEFAULT;
  } catch {
    plan = DEFAULT;
  }
  return plan;
}

export function setPlan(next: Plan) {
  plan = next;
  try { window.localStorage.setItem(KEY, next); } catch { /* kept for this page only */ }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const usePlan = (): Plan => useSyncExternalStore(subscribe, read, () => DEFAULT);
