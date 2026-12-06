// The pace a solve's replay plays at, a choice of this device (the viewer's,
// on a shared solve's page too): localStorage directly, never the account,
// as the smart cube's settings are kept.
const STORAGE_KEY = 'cfop:replay-speed:v1';

export const REPLAY_SPEEDS = [0.2, 0.5, 1, 2, 5] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];

const DEFAULT: ReplaySpeed = 1;
// A pace no longer offered (0.75x, once among them) or anything else falls back to the default.
const decode = (raw: unknown): ReplaySpeed => (REPLAY_SPEEDS as readonly unknown[]).includes(raw) ? raw as ReplaySpeed : DEFAULT;

let cached: ReplaySpeed | null = null;
const listeners = new Set<() => void>();

export function getSnapshot(): ReplaySpeed {
  if (typeof window === 'undefined') return DEFAULT;
  if (cached === null) {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      cached = raw === null ? DEFAULT : decode(JSON.parse(raw));
    } catch {
      cached = DEFAULT;
    }
  }
  return cached;
}

export const getServerSnapshot = (): ReplaySpeed => DEFAULT;

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setReplaySpeed(next: ReplaySpeed) {
  cached = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Private mode or full storage: kept for this page only.
  }
  listeners.forEach((l) => l());
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    cached = null;
    listeners.forEach((l) => l());
  });
}
