// SAMPLE, this branch only: Stats and Full Solve's records as one (`merged`:
// Stats has a card of solves that leads to the list), or as they are today.
// Chosen in the header's switch, or by ?stats=today in the address, and kept
// on this device.

export type StatsSampleId = 'merged' | 'today';
export const STATS_SAMPLES: readonly StatsSampleId[] = ['merged', 'today'];

const STORAGE_KEY = 'cfop:stats-sample:v1';
const known = (value: string | null | undefined): StatsSampleId | null => STATS_SAMPLES.find((id) => id === value) ?? null;

let cached: StatsSampleId | null = null;
const listeners = new Set<() => void>();

function keep(next: StatsSampleId) {
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Private mode or full storage: kept for this page only.
  }
}
function kept(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function getStatsSample(): StatsSampleId {
  if (cached === null) {
    const wanted = known(new URLSearchParams(window.location.search).get('stats'));
    if (wanted) keep(wanted);
    cached = wanted ?? known(kept()) ?? 'merged';
  }
  return cached;
}
export const getServerStatsSample = (): StatsSampleId => 'merged';

export function subscribeStatsSample(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setStatsSample(next: StatsSampleId) {
  cached = next;
  keep(next);
  listeners.forEach((listener) => listener());
}
