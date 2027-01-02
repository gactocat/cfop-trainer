// TRIAL ONLY, never to be released: whether the made-up smart cube is on (?cube=demo), and its solves.
// It is this file and components/DemoCube.tsx. To take it out, delete both and the lines that
// `grep -rn "demo-cube\|DemoCube" src` finds (each beside the line it stands in for).
//
// What is made with it is not kept: a solve has a sample's id, which the store neither saves, changes nor
// deletes (isSampleId), and lives in this page's memory alone; a practice's time is not saved to its algorithm;
// neither can be shared. So none is ever beside a real one or leaves the device.
import { useSyncExternalStore } from 'react';
import { SAMPLE_ID_PREFIX } from '@/lib/dev-mode/dev-mode-settings';
import type { SolveEvent, SolveRecord } from '@/lib/solve/solve-record';

const KEY = 'cfop:demo-cube';
let on: boolean | null = null;

/** Asked for in the address (`?cube=demo`, `?cube=off` ends it), then kept in this tab, as links drop it from the address. */
export function demoCubeOn(): boolean {
  if (typeof window === 'undefined') return false;
  if (on === null) {
    const asked = new URLSearchParams(window.location.search).get('cube');
    try {
      if (asked === 'demo') sessionStorage.setItem(KEY, '1');
      else if (asked !== null) sessionStorage.removeItem(KEY);
      on = asked === 'demo' || (asked === null && sessionStorage.getItem(KEY) === '1');
    } catch { on = asked === 'demo'; }
  }
  return on;
}
const never = () => () => {};
export const useDemoCube = () => useSyncExternalStore(never, demoCubeOn, () => false);

const made: Partial<Record<SolveEvent, SolveRecord[]>> = {};
let count = 0;

/** A solve just made: the demo cube's as one that is never kept. */
export function demoSolve(solve: SolveRecord): SolveRecord {
  if (!demoCubeOn() || solve.timer !== 'cube') return solve;
  const marked = { ...solve, id: `${SAMPLE_ID_PREFIX}demo-${++count}` };
  made[solve.event] = [marked, ...made[solve.event] ?? []];
  return marked;
}

/** What a result is judged by and averaged with: the demo's own solves for one of them, `real` for any other. */
export const demoHistory = (result: SolveRecord | null, real: readonly SolveRecord[] | undefined) =>
  (result?.id.startsWith(`${SAMPLE_ID_PREFIX}demo-`) ? made[result.event] : real);
