// SAMPLES, this branch only: how the timer looks. `today` is the app's own;
// the others are the new flow (TimerSamples.tsx), its round button drawn in
// one of four ways. Chosen in the header's switch, or by ?timer=c2 in the
// address (&ring=grey: a ring round it while it waits), and kept on this device.
import type { OutlineShape } from '@/lib/outline';

/** The timer's ring: every solve's time stands in it, the timer's meter. */
export const RING: OutlineShape = { d: 'M50 0A50 50 0 0 1 50 100A50 50 0 0 1 50 0Z', width: 100, height: 100 };

/** The button's edge, its face one flat colour in all: `a` none, `c1` a thin rim of light, `c2` a side under it, `c3` both. */
export type TimerLook = 'a' | 'c1' | 'c2' | 'c3';
export type TimerSampleId = 'today' | TimerLook;
export const TIMER_SAMPLES: readonly TimerSampleId[] = ['c1', 'c2', 'c3', 'a', 'today'];
/** Without a choice; a build for the checks of today's screens sets it. */
const FIRST: TimerSampleId = process.env.NEXT_PUBLIC_TIMER_SAMPLE === 'today' ? 'today' : 'c1';

const STORAGE_KEY = 'cfop:timer-sample:v3';
const known = (value: unknown): TimerSampleId | null => TIMER_SAMPLES.find((id) => id === value) ?? null;

/** How long one lap of the line takes while timing: the solver's own average, or a minute for everybody. */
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

export function getTimerSample(): TimerSampleId {
  if (cached === null) {
    const asked = known(new URLSearchParams(window.location.search).get('timer')?.toLowerCase());
    if (asked) keep(asked);
    try {
      cached = asked ?? known(window.localStorage.getItem(STORAGE_KEY)) ?? FIRST;
    } catch {
      cached = asked ?? FIRST;
    }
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
    const asked = new URLSearchParams(window.location.search).get('lap');
    if (asked) keep(asked, LAP_KEY);
    try {
      lap = (asked ?? window.localStorage.getItem(LAP_KEY)) === 'minute' ? 'minute' : 'own';
    } catch {
      lap = asked === 'minute' ? 'minute' : 'own';
    }
  }
  return lap;
}
export const getServerLap = (): LapId => 'own';

/** Whether a ring stands round the disc while it waits; as something is measured it is there in both. */
export type TimerRingId = 'none' | 'grey';
const RING_KEY = 'cfop:timer-sample-ring:v1';
let ring: TimerRingId | null = null;

export function getRing(): TimerRingId {
  if (ring === null) {
    const asked = new URLSearchParams(window.location.search).get('ring');
    if (asked) keep(asked, RING_KEY);
    try {
      ring = (asked ?? window.localStorage.getItem(RING_KEY)) === 'grey' ? 'grey' : 'none';
    } catch {
      ring = asked === 'grey' ? 'grey' : 'none';
    }
  }
  return ring;
}
export const getServerRing = (): TimerRingId => 'none';

export function setRing(next: TimerRingId) {
  ring = next;
  keep(next, RING_KEY);
  listeners.forEach((listener) => listener());
}

export function setLap(next: LapId) {
  lap = next;
  keep(next, LAP_KEY);
  listeners.forEach((listener) => listener());
}
