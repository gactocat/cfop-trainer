// When the iOS app asks for an App Store review (StoreKit's own prompt,
// review-store.ts): after a personal best, for someone who has kept using
// the app. Pure; the days are this device's own.
//
// - 10 results or more (a solve of any kind or a practice attempt, not a
//   DNF), on 3 days or more, all on this device;
// - never on the day the app was first opened, never after a DNF;
// - once per app version at most, and 120 days apart at least.
// Apple shows it at most three times a year and may show nothing; nobody
// is asked first whether they like the app, and nothing is given for it.

export const REVIEW_MIN_RESULTS = 10;
export const REVIEW_MIN_DAYS = 3;
export const REVIEW_GAP_DAYS = 120;
const DAY_MS = 86_400_000;
/** Days kept: enough to know there were three. */
const DAYS_KEPT = REVIEW_MIN_DAYS;

export interface ReviewState {
  /** The day the app was first opened (this device's calendar, YYYY-MM-DD). */
  firstDay: string | null;
  /** Results counted, DNFs left out. */
  results: number;
  /** The latest days with a result, newest last, at most DAYS_KEPT. */
  days: string[];
  /** The last result counted, so it is not counted twice. */
  lastKey: string | null;
  /** The version and the time (ms) the review was last asked for. */
  askedVersion: string | null;
  askedAt: number | null;
}

export const EMPTY_REVIEW_STATE: ReviewState = { firstDay: null, results: 0, days: [], lastKey: null, askedVersion: null, askedAt: null };

/** This device's calendar day of `ms`. */
export function dayOf(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** A stored state as written, or the empty one. */
export function parseReviewState(value: unknown): ReviewState {
  if (!value || typeof value !== 'object') return EMPTY_REVIEW_STATE;
  const v = value as Record<string, unknown>;
  const text = (x: unknown) => (typeof x === 'string' ? x : null);
  const count = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null);
  return {
    firstDay: text(v.firstDay),
    results: count(v.results) ?? 0,
    days: Array.isArray(v.days) ? v.days.filter((d): d is string => typeof d === 'string').slice(-DAYS_KEPT) : [],
    lastKey: text(v.lastKey),
    askedVersion: text(v.askedVersion),
    askedAt: count(v.askedAt),
  };
}

/** The app opened at `now`: its first day kept, if not already. */
export const withOpened = (state: ReviewState, now: number): ReviewState =>
  state.firstDay ? state : { ...state, firstDay: dayOf(now) };

/** A result shown at `now` (counted once per `key`; a DNF is not counted). */
export function withResult(state: ReviewState, key: string, dnf: boolean, now: number): ReviewState {
  if (key === state.lastKey) return state;
  const opened = withOpened(state, now);
  if (dnf) return { ...opened, lastKey: key };
  const day = dayOf(now);
  const days = opened.days.includes(day) ? opened.days : [...opened.days, day].slice(-DAYS_KEPT);
  return { ...opened, results: opened.results + 1, days, lastKey: key };
}

/** Whether to ask for a review now, after a result (`pb`, `dnf`) in app `version`. */
export function mayAskForReview(state: ReviewState, { now, version, pb, dnf }: { now: number; version: string; pb: boolean; dnf: boolean }): boolean {
  if (!pb || dnf || !version) return false;
  if (state.results < REVIEW_MIN_RESULTS || state.days.length < REVIEW_MIN_DAYS) return false;
  if (!state.firstDay || dayOf(now) === state.firstDay) return false;
  if (state.askedVersion === version) return false;
  if (state.askedAt !== null && now - state.askedAt < REVIEW_GAP_DAYS * DAY_MS) return false;
  return true;
}

/** Asked at `now` in `version`. */
export const withAsked = (state: ReviewState, version: string, now: number): ReviewState =>
  ({ ...state, askedVersion: version, askedAt: now });
