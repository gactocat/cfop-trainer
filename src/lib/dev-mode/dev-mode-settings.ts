import { isCubeLook, type CubeLook } from '@/lib/cube-look';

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

// The scales developer mode shows times at, for screenshots (shown-time.ts):
// recognition's and execution's, each a percent, 50 to 150 in steps of 5,
// 100 at first. Kept on this device only, as developer mode is; they matter
// only while developer mode is on. The key once held one percent for every
// time (`{ percent }`): read, it is both.
export const DEV_TIME_SCALE_KEY = 'cfop:dev-time-scale:v1';
export const TIME_PERCENTS = Array.from({ length: 21 }, (_, i) => 50 + i * 5);
export const DEFAULT_TIME_PERCENT = 100;

export interface TimePercents {
  recog: number;
  exec: number;
}
const DEFAULT_PERCENTS: TimePercents = { recog: DEFAULT_TIME_PERCENT, exec: DEFAULT_TIME_PERCENT };

let cachedPercents: TimePercents | null = null;
const percentListeners = new Set<() => void>();

const percentOf = (value: unknown): number | null => (typeof value === 'number' && TIME_PERCENTS.includes(value) ? value : null);

/** The stored percents: `{ recog, exec }`, or the one `{ percent }` from before as both. */
export function parseTimePercents(value: unknown): TimePercents {
  if (typeof value !== 'object' || value === null) return DEFAULT_PERCENTS;
  const { recog, exec, percent } = value as Record<string, unknown>;
  const both = percentOf(percent) ?? DEFAULT_TIME_PERCENT;
  return { recog: percentOf(recog) ?? both, exec: percentOf(exec) ?? both };
}

function readPercents(): TimePercents {
  try {
    const raw = window.localStorage.getItem(DEV_TIME_SCALE_KEY);
    return parseTimePercents(raw === null ? null : JSON.parse(raw));
  } catch {
    return DEFAULT_PERCENTS;
  }
}

export function getTimePercentsSnapshot(): TimePercents {
  if (typeof window === 'undefined') return DEFAULT_PERCENTS;
  cachedPercents ??= readPercents();
  return cachedPercents;
}
export const getTimePercentsServerSnapshot = () => DEFAULT_PERCENTS;

function onPercentStorage(event: StorageEvent) {
  if (event.key !== null && event.key !== DEV_TIME_SCALE_KEY) return;
  cachedPercents = null;
  percentListeners.forEach((listener) => listener());
}

export function subscribeTimePercents(listener: () => void) {
  if (percentListeners.size === 0 && typeof window !== 'undefined') window.addEventListener('storage', onPercentStorage);
  percentListeners.add(listener);
  return () => {
    percentListeners.delete(listener);
    if (percentListeners.size === 0 && typeof window !== 'undefined') window.removeEventListener('storage', onPercentStorage);
  };
}

/** Set one of the two percents (`part`), keeping the other. */
export function setTimePercent(part: keyof TimePercents, percent: number) {
  if (!TIME_PERCENTS.includes(percent)) return;
  const next = { ...getTimePercentsSnapshot(), [part]: percent };
  cachedPercents = next;
  try { window.localStorage.setItem(DEV_TIME_SCALE_KEY, JSON.stringify(next)); } catch { /* kept for this page */ }
  percentListeners.forEach((listener) => listener());
}

// The cubes' look chosen in developer mode (cube-look.ts), kept on this
// device only, as the time scales are; it is shown only while developer mode is on.
export const DEV_CUBE_LOOK_KEY = 'cfop:dev-cube-look:v1';

let cachedLook: CubeLook | null = null;
const lookListeners = new Set<() => void>();

function readLook(): CubeLook {
  try {
    const raw = window.localStorage.getItem(DEV_CUBE_LOOK_KEY);
    const value: unknown = raw === null ? null : JSON.parse(raw);
    const look = typeof value === 'object' && value !== null ? (value as { look?: unknown }).look : null;
    return isCubeLook(look) ? look : 'now';
  } catch {
    return 'now';
  }
}

export function getCubeLookSnapshot(): CubeLook {
  if (typeof window === 'undefined') return 'now';
  cachedLook ??= readLook();
  return cachedLook;
}
export const getCubeLookServerSnapshot = (): CubeLook => 'now';

function onLookStorage(event: StorageEvent) {
  if (event.key !== null && event.key !== DEV_CUBE_LOOK_KEY) return;
  cachedLook = null;
  lookListeners.forEach((listener) => listener());
}

export function subscribeCubeLook(listener: () => void) {
  if (lookListeners.size === 0 && typeof window !== 'undefined') window.addEventListener('storage', onLookStorage);
  lookListeners.add(listener);
  return () => {
    lookListeners.delete(listener);
    if (lookListeners.size === 0 && typeof window !== 'undefined') window.removeEventListener('storage', onLookStorage);
  };
}

export function setCubeLook(look: CubeLook) {
  cachedLook = look;
  try { window.localStorage.setItem(DEV_CUBE_LOOK_KEY, JSON.stringify({ look })); } catch { /* kept for this page */ }
  lookListeners.forEach((listener) => listener());
}
