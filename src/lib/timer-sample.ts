// SAMPLES, this branch only: the order of the solve's screen. `today` is the
// app's own; the others have the timer as a round button (TimerSamples.tsx)
// under today's scramble: `a` the 3D cube over it, `b` the 3D cube under it.
// Chosen in the header's switch, or by ?timer=b in the address (b-order too),
// and kept on this device.

export type TimerOrder = 'a' | 'b';
export type TimerSampleId = TimerOrder | 'today';
export const TIMER_SAMPLES: readonly TimerSampleId[] = ['a', 'b', 'today'];
/** Without a choice; a build for the checks of today's screens sets it. */
const FIRST: TimerSampleId = process.env.NEXT_PUBLIC_TIMER_SAMPLE === 'today' ? 'today' : 'b';

const STORAGE_KEY = 'cfop:timer-sample:v4';
const known = (value: string | null | undefined): TimerSampleId | null => TIMER_SAMPLES.find((id) => id === value?.toLowerCase().replace(/-order$/, '')) ?? null;

/** How long one lap of the ring takes while timing: the solver's own average, or a minute (?lap=minute, by address only). */
export type LapId = 'own' | 'minute';
const LAP_KEY = 'cfop:timer-sample-lap:v1';

let cached: TimerSampleId | null = null;
let lap: LapId | null = null;
const listeners = new Set<() => void>();

const keep = (next: string, key = STORAGE_KEY) => {
  try {
    window.localStorage.setItem(key, next);
  } catch {
    // Private mode or full storage: kept for this page only.
  }
};
const kept = (key: string) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const asked = (name: string) => new URLSearchParams(window.location.search).get(name);

export function getTimerSample(): TimerSampleId {
  if (cached === null) {
    const wanted = known(asked('timer'));
    if (wanted) keep(wanted);
    cached = wanted ?? known(kept(STORAGE_KEY)) ?? FIRST;
  }
  return cached;
}

export const getServerTimerSample = (): TimerSampleId => 'today';

export function subscribeTimerSample(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setTimerSample(next: TimerSampleId) {
  cached = next;
  keep(next);
  listeners.forEach((listener) => listener());
}

export function getLap(): LapId {
  if (lap === null) {
    const wanted = asked('lap');
    if (wanted) keep(wanted, LAP_KEY);
    lap = (wanted ?? kept(LAP_KEY)) === 'minute' ? 'minute' : 'own';
  }
  return lap;
}
export const getServerLap = (): LapId => 'own';
