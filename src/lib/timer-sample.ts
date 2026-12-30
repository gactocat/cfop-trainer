// SAMPLES, this branch only: which timer a solve has without a smart cube.
// `today` is the app's own; the others are the new flow (TimerSamples.tsx)
// with an outline of that shape. Chosen in the header's switch, or by
// ?timer=hexagon in the address, and kept on this device.
import { roundedPath, type OutlineShape } from '@/lib/outline';

export const OUTLINES = {
  /** The cube's outline as the app's own cube icons have it (CubeIcon, SmartCubeIcon: 18 wide, 20 high, a corner on top), its corners rounded as a sticker's. */
  hexagon: { d: roundedPath([[50, -1.3], [100, 26.7], [100, 82.3], [50, 110.3], [0, 82.3], [0, 26.7]], 9), width: 100, height: 109 },
  circle: { d: 'M50 0A50 50 0 0 1 50 100A50 50 0 0 1 50 0Z', width: 100, height: 100 },
  /** One sticker of the cube. */
  sticker: { d: roundedPath([[0, 0], [100, 0], [100, 100], [0, 100]], 20), width: 100, height: 100 },
  /** A panel that is pressed, and one line under its digits, as the records' stage bar. */
  line: { d: roundedPath([[0, 0], [100, 0], [100, 56], [0, 56]], 3.5), width: 100, height: 56, bar: { x: 12, y: 41.5 } },
} satisfies Record<string, OutlineShape>;
export type OutlineId = keyof typeof OUTLINES;

export type TimerSampleId = 'today' | OutlineId;
export const TIMER_SAMPLES: readonly TimerSampleId[] = ['today', ...(Object.keys(OUTLINES) as OutlineId[])];

const STORAGE_KEY = 'cfop:timer-sample:v2';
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
      cached = asked ?? known(window.localStorage.getItem(STORAGE_KEY)) ?? 'today';
    } catch {
      cached = asked ?? 'today';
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

export function setLap(next: LapId) {
  lap = next;
  keep(next, LAP_KEY);
  listeners.forEach((listener) => listener());
}
