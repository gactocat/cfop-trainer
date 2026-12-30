// SAMPLES, this branch only: which look the solve's timer has without a smart
// cube (TimerSamples.tsx). `today` is the app's own. Chosen in the header's
// switch, or by ?timer=a in the address, and kept on this device.
export const TIMER_SAMPLES = ['today', 'a', 'b', 'c'] as const;
export type TimerSampleId = (typeof TIMER_SAMPLES)[number];

const STORAGE_KEY = 'cfop:timer-sample:v1';
const known = (value: unknown): TimerSampleId | null => TIMER_SAMPLES.find((id) => id === value) ?? null;

let cached: TimerSampleId | null = null;
const listeners = new Set<() => void>();

export function getTimerSample(): TimerSampleId {
  if (cached === null) {
    const asked = known(new URLSearchParams(window.location.search).get('timer')?.toLowerCase());
    if (asked) return setTimerSample(asked);
    try {
      cached = known(window.localStorage.getItem(STORAGE_KEY)) ?? 'today';
    } catch {
      cached = 'today';
    }
  }
  return cached;
}

export const getServerTimerSample = (): TimerSampleId => 'today';

export function subscribeTimerSample(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setTimerSample(next: TimerSampleId): TimerSampleId {
  cached = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Private mode or full storage: kept for this page only.
  }
  // Read while rendering the first time, when nothing listens yet.
  listeners.forEach((listener) => listener());
  return next;
}
