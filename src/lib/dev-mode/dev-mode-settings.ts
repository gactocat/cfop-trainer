// Developer mode on or off, kept on this device only (as the smart cube's
// settings are): it never enters the account document, whose keys the
// database checks. It matters only while a developer is signed in.
export const DEV_MODE_KEY = 'cfop:dev-mode:v1';

let cached: boolean | null = null;
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    const raw = window.localStorage.getItem(DEV_MODE_KEY);
    const value: unknown = raw === null ? null : JSON.parse(raw);
    return typeof value === 'object' && value !== null && (value as { enabled?: unknown }).enabled === true;
  } catch {
    return false;
  }
}

export function getDevModeSnapshot(): boolean {
  if (typeof window === 'undefined') return false;
  cached ??= read();
  return cached;
}
export const getDevModeServerSnapshot = () => false;

export function subscribeDevMode(listener: () => void) {
  if (listeners.size === 0 && typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

function onStorage(event: StorageEvent) {
  if (event.key !== null && event.key !== DEV_MODE_KEY) return;
  cached = null;
  listeners.forEach((listener) => listener());
}

export function setDevModeEnabled(enabled: boolean) {
  cached = enabled;
  try { window.localStorage.setItem(DEV_MODE_KEY, JSON.stringify({ enabled })); } catch { /* kept for this page */ }
  listeners.forEach((listener) => listener());
}

// The scale developer mode shows times at, for screenshots (shown-time.ts):
// a percent, 50 to 150 in steps of 5, 100 at first. Kept on this device only,
// as developer mode is; it matters only while developer mode is on.
export const DEV_TIME_SCALE_KEY = 'cfop:dev-time-scale:v1';
export const TIME_PERCENTS = Array.from({ length: 21 }, (_, i) => 50 + i * 5);
export const DEFAULT_TIME_PERCENT = 100;

let cachedPercent: number | null = null;
const percentListeners = new Set<() => void>();

function readPercent(): number {
  try {
    const raw = window.localStorage.getItem(DEV_TIME_SCALE_KEY);
    const value: unknown = raw === null ? null : JSON.parse(raw);
    const percent = typeof value === 'object' && value !== null ? (value as { percent?: unknown }).percent : null;
    return typeof percent === 'number' && TIME_PERCENTS.includes(percent) ? percent : DEFAULT_TIME_PERCENT;
  } catch {
    return DEFAULT_TIME_PERCENT;
  }
}

export function getTimePercentSnapshot(): number {
  if (typeof window === 'undefined') return DEFAULT_TIME_PERCENT;
  cachedPercent ??= readPercent();
  return cachedPercent;
}
export const getTimePercentServerSnapshot = () => DEFAULT_TIME_PERCENT;

function onPercentStorage(event: StorageEvent) {
  if (event.key !== null && event.key !== DEV_TIME_SCALE_KEY) return;
  cachedPercent = null;
  percentListeners.forEach((listener) => listener());
}

export function subscribeTimePercent(listener: () => void) {
  if (percentListeners.size === 0 && typeof window !== 'undefined') window.addEventListener('storage', onPercentStorage);
  percentListeners.add(listener);
  return () => {
    percentListeners.delete(listener);
    if (percentListeners.size === 0 && typeof window !== 'undefined') window.removeEventListener('storage', onPercentStorage);
  };
}

export function setTimePercent(percent: number) {
  if (!TIME_PERCENTS.includes(percent)) return;
  cachedPercent = percent;
  try { window.localStorage.setItem(DEV_TIME_SCALE_KEY, JSON.stringify({ percent })); } catch { /* kept for this page */ }
  percentListeners.forEach((listener) => listener());
}
