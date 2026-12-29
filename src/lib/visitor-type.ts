// New or returning visitor, for PostHog's `visitor_type` (analytics.ts). The
// only thing kept is the day of the first visit, as `YYYY-MM-DD` on this
// device's clock, or `before` for a device that used the app before this key
// existed. The date itself is never sent, only `days_since_first_visit` as a
// range. See docs/analytics.md.

export const FIRST_VISIT_KEY = 'cfop:analytics-first-visit:v1';
export const BEFORE = 'before';
export type VisitorType = 'new' | 'returning' | 'unknown';
/** Days since the first visit, as a range; never the date or the exact count. */
export type DaysSinceFirstVisit = '0' | '1' | '2-3' | '4-7' | '8-14' | '15-30' | '31+' | 'before' | 'unknown';

/** The part of `Storage` used here, so the check runs on a stand-in too. */
export interface KeyStore {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** A day on this device's clock, as `YYYY-MM-DD`. */
export function localDay(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Keys the app writes by itself on a first visit, or that say nothing of use. */
const IGNORED = new Set([
  FIRST_VISIT_KEY,
  'cfop:analytics-developer-device:v1',
  'cfop:display:v1', // the theme and language last shown
  'cfop:last-screen:v1', // the page last open
  'cfop:diagnostics:v1',
  'cfop:left-solves:v1', // when a version that looks for solves left behind first ran (solve-import.ts)
  'cfop:practice-setups:v1', // the setups a random practice gave last, written as one is opened (shown-setups.ts)
  'cfop:cube-shaders:v1', // a cube drawn once, so its shaders are in the browser's cache (cube-look.ts)
  'cfop:cube-unlit:v1', // a device whose 3D cubes are, or may be, drawn flat (cube-look.ts)
]);
/** Algorithm lists, written with the preset algorithms when a list is first shown. */
const ALGORITHM_KEYS = new Set(['pll-app:algorithms:v1', 'pll-app:f2l-algorithms:v1', 'pll-app:oll-algorithms:v1']);
/** Whether there are solves to show, written `false` when a solve page is first opened. */
const SOLVES_SEEN_KEY = 'cfop:solves-seen:v1';

/** A list as the presets wrote it today, or one with a time or a record from an earlier day. */
function algorithmsFromBefore(value: string, todayStart: number): boolean {
  let records: unknown;
  try { records = JSON.parse(value); } catch { return false; }
  if (!Array.isArray(records)) return false;
  return records.some((record: { createdAt?: unknown; times?: unknown }) => {
    if (Array.isArray(record?.times) && record.times.length > 0) return true;
    const created = typeof record?.createdAt === 'string' ? Date.parse(record.createdAt) : NaN;
    return !(created >= todayStart);
  });
}

/**
 * Whether this device has the app's data from before today: records,
 * settings, a starred or added algorithm, solves, a smart cube, a sign-in.
 * What the app writes by itself on a first visit (the display hint, the
 * preset algorithms, the solves hint while it is false) does not count.
 */
export function usedBefore(storage: KeyStore, now: Date): boolean {
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key === null) continue;
    if (key.startsWith('sb-')) return true; // Supabase's session
    if (!key.startsWith('pll-app:') && !key.startsWith('cfop:')) continue;
    if (IGNORED.has(key)) continue;
    const value = storage.getItem(key) ?? '';
    if (ALGORITHM_KEYS.has(key)) {
      if (algorithmsFromBefore(value, todayStart)) return true;
      continue;
    }
    if (key === SOLVES_SEEN_KEY) {
      if (value.includes('true')) return true;
      continue;
    }
    return true;
  }
  return false;
}

/** Whole calendar days from a kept `YYYY-MM-DD` to today on this device's clock, or null if it is not a day. */
export function daysBetween(kept: string, now: Date): number | null {
  if (!DAY.test(kept)) return null;
  const [y, m, d] = kept.split('-').map(Number);
  const start = Date.UTC(y, m - 1, d);
  // Reject days that do not exist (2026-02-30), which Date.UTC rolls over.
  const check = new Date(start);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  // Both days in UTC, so a daylight saving change never shifts the count.
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((today - start) / 86_400_000);
}

/** The range for a kept value: `before`, a day, or `unknown` for anything else or a day ahead of today. */
export function daysSinceFirstVisit(kept: string | null, now: Date): DaysSinceFirstVisit {
  if (kept === BEFORE) return 'before';
  const days = kept === null ? null : daysBetween(kept, now);
  if (days === null || days < 0) return 'unknown';
  if (days === 0) return '0';
  if (days === 1) return '1';
  if (days <= 3) return '2-3';
  if (days <= 7) return '4-7';
  if (days <= 14) return '8-14';
  if (days <= 30) return '15-30';
  return '31+';
}

export interface FirstVisit {
  visitor_type: VisitorType;
  days_since_first_visit: DaysSinceFirstVisit;
}

/**
 * Reads the first visit's day, writing it on the first visit: `new` on that
 * day, `returning` after it or for a device that used the app before,
 * `unknown` when storage cannot be read or written. With it the range of
 * days since then: `0` with `new`, `1` or more with `returning`, `unknown`
 * for a value that is not a day (written again as today) or a day ahead.
 */
export function firstVisit(storage: KeyStore, now: Date = new Date()): FirstVisit {
  try {
    const today = localDay(now);
    const kept = storage.getItem(FIRST_VISIT_KEY);
    if (kept === BEFORE) return { visitor_type: 'returning', days_since_first_visit: 'before' };
    if (kept !== null && DAY.test(kept)) {
      return { visitor_type: kept < today ? 'returning' : 'new', days_since_first_visit: daysSinceFirstVisit(kept, now) };
    }
    if (usedBefore(storage, now)) {
      storage.setItem(FIRST_VISIT_KEY, BEFORE);
      return { visitor_type: 'returning', days_since_first_visit: 'before' };
    }
    storage.setItem(FIRST_VISIT_KEY, today);
    // A broken value's first day is not known, though it is kept as today from now on.
    return { visitor_type: 'new', days_since_first_visit: kept === null ? '0' : 'unknown' };
  } catch {
    return { visitor_type: 'unknown', days_since_first_visit: 'unknown' };
  }
}

export function visitorType(storage: KeyStore, now: Date = new Date()): VisitorType {
  return firstVisit(storage, now).visitor_type;
}
