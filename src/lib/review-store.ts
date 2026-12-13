// The iOS app's App Store review request (review-prompt.ts says when). Kept
// on this device only (localStorage): the first day the app was opened, how
// many results on how many days, and the version and day it last asked.
// After a PB it waits a moment so the PB is seen, and asks only if no
// timer, inspection or press has begun meanwhile. Nothing on the website.

import { appInfo } from '@/lib/app-info';
import { isNativeApp, NativeBridge } from '@/lib/native';
import { getTimerFocus, subscribeTimerFocus } from '@/lib/timer-focus';
import { dayOf, EMPTY_REVIEW_STATE, mayAskForReview, parseReviewState, withAsked, withOpened, withResult, type ReviewState } from '@/lib/review-prompt';

const KEY = 'pll-app:review-prompt:v1';
/** How long the PB is on screen before the request. */
const ASK_AFTER_MS = 2000;
const DAY_MS = 86_400_000;

let waiting: { key: string; timer: ReturnType<typeof setTimeout>; unsubscribe: () => void } | null = null;
const asked = new Set<string>();

function read(): ReviewState {
  try { return parseReviewState(JSON.parse(window.localStorage.getItem(KEY) ?? 'null')); } catch { return parseReviewState(null); }
}

function write(state: ReviewState) {
  try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* not counted this time */ }
}

/** The app opened: its first day is kept (native-runtime.ts). */
export function noteAppOpened() {
  if (!isNativeApp()) return;
  // A debug build launched with -CFOPReviewSeed <n> starts as if it had n
  // results on the three days before today, first opened two weeks ago.
  void appInfo().then((info) => {
    const results = Number(info?.debug ? info.reviewSeed : NaN);
    if (!Number.isInteger(results) || results < 0) return;
    const now = Date.now();
    write({ ...EMPTY_REVIEW_STATE, firstDay: dayOf(now - 14 * DAY_MS), results, days: [3, 2, 1].map((d) => dayOf(now - d * DAY_MS)) });
  }).catch(() => {});
  const state = read();
  const next = withOpened(state, Date.now());
  if (next !== state) write(next);
}

/** A result shown (a solve or a practice attempt), counted once per `key`. */
export function noteResult(key: string, dnf: boolean) {
  if (!isNativeApp()) return;
  const state = read();
  const next = withResult(state, key, dnf, Date.now());
  if (next !== state) write(next);
}

/** Stops a request still waiting (a DNF set, the result gone). */
export function cancelReviewRequest() {
  if (!waiting) return;
  clearTimeout(waiting.timer);
  waiting.unsubscribe();
  waiting = null;
}

/** A PB on the result `key`: the review is asked for in a moment, when allowed. */
export function askForReviewAfterPb(key: string) {
  if (!isNativeApp() || asked.has(key) || waiting?.key === key) return;
  asked.add(key);
  cancelReviewRequest();
  // A timer, an inspection or a press begun meanwhile: not this time.
  const unsubscribe = subscribeTimerFocus(() => { if (getTimerFocus()) cancelReviewRequest(); });
  const timer = setTimeout(() => {
    cancelReviewRequest();
    void ask();
  }, ASK_AFTER_MS);
  waiting = { key, timer, unsubscribe };
}

async function ask() {
  const info = await appInfo();
  const version = info?.version ?? '';
  const now = Date.now();
  const state = read();
  const allowed = !getTimerFocus() && document.visibilityState === 'visible' && mayAskForReview(state, { now, version, pb: true, dnf: false });
  // A debug build says what it decided in the device's log.
  if (info?.debug) void NativeBridge.debugLog({ message: `review-request ${allowed ? 'asked' : 'not asked'} ${JSON.stringify(state)}` }).catch(() => {});
  if (!allowed) return;
  write(withAsked(state, version, now));
  void NativeBridge.requestReview().catch(() => {});
}

/** The App Store's page for writing a review (Settings, any time). */
export function writeReview() {
  void NativeBridge.openAppStore({ review: true }).catch(() => {});
}
