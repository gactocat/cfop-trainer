// A tab opened before a deploy keeps the earlier build's code. Moving to
// another page in it fetches the new build's page, and Next.js compares the
// two builds only after it has read that page, by when it may have loaded
// the new build's chunks: their modules then run beside the earlier build's
// (a function gone from one called from the other) until Next.js loads the
// page whole. So the tab asks /api/build which build is out, and once that
// is a newer one, the next move to another page the person makes is a full
// page load from the start.
//
// It asks when the tab comes back to the front and, while it is used, at
// most every few minutes; a click on a link while the answer is on its way
// waits for it (a second at most). It never reloads by itself, and a move
// stays as Next.js makes it while a solve or practice is timed, a save is
// on its way or a smart cube is connected (lib/leave-guard.ts); the first
// move after that is a full load.
//
// A chunk that fails to load reloads the page once per build, unless a timed
// solve or a save holds (a cube does not: the page is broken); the next move
// loads its page whole in any case. The build that is out is asked for
// first. A newer one has removed the file: the page is loaded at once.
// Otherwise the file is still there, and Safari may only have stopped it, as
// it does with all a page still loads once the person goes on to another: a
// reload then took them back. So the page is loaded only if it stays. A link
// pressed meanwhile, whose page has not come, is gone to instead.
//
// The words of a language are fetched apart from the scripts (i18n/words.ts).
// Theirs is asked for again, so only a newer build, which may have removed
// the file, loads the page.
//
// Nothing runs in the iOS app, which carries its own files, or under
// `next dev`. See docs/deploys.md.

import { getTimerFocus } from '@/lib/timer-focus';
import { leaveHeld, linkHeld } from '@/lib/leave-guard';
import { keepPressed, startsMove, wayTo } from '@/lib/move-under-way';
import { isNativeApp } from '@/lib/native';
import { onWordsLost } from '@/i18n/words';

const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? '';
const ENDPOINT = '/api/build';
/** Between two checks while the tab is in use. */
const USE_GAP_MS = 5 * 60_000;
/** Between two checks when the tab comes back to the front. */
const RETURN_GAP_MS = 60_000;
/** The longest a click waits for a check on its way. */
const HOLD_MS = 1000;
/** A page that lost a chunk no deploy removed is not being left if it is still here after this long. */
const STAY_MS = 5000;
/** The build a chunk error last reloaded, in this tab. */
const CHUNK_RELOAD_KEY = 'pll-app:chunk-reload:v1';

let started = false;
let stale = false;
let lastCheck = 0;
let checking: Promise<void> | null = null;
/** A chunk was lost, and what to do about it is being found out. */
let broken = false;
/** Another page is on its way in place of this one (iPhone's Safari does not say). */
let leaving = false;
/** The page shown, as path and query, for back and forward. */
let shown = '';
/** A link clicked again after its check: let through. */
let passing: Element | null = null;

/** Whether a newer build is out; throws without an answer. */
async function newerBuild(): Promise<boolean> {
  const response = await fetch(ENDPOINT, { cache: 'no-store' });
  // Anything but the id (an error page, an offline answer) says nothing.
  if (!response.ok || !response.headers.get('content-type')?.startsWith('text/plain')) throw new Error('no build id');
  const id = (await response.text()).trim();
  return id !== '' && id.length < 200 && id !== BUILD_ID;
}

function check(gap: number) {
  if (stale || checking || getTimerFocus() || performance.now() - lastCheck < gap) return;
  lastCheck = performance.now();
  checking = newerBuild()
    .then((newer) => { if (newer) stale = true; })
    // No answer (the network not back yet after a sleep): the next use asks
    // again, rather than a few minutes of moves in a tab that may be old.
    .catch(() => { lastCheck = -Infinity; })
    .finally(() => { checking = null; });
}

/** Whether the page may be loaded whole now. */
const mayReload = () => !getTimerFocus() && !leaveHeld();
/** Whether a move may load its page whole now: also not while a link such as a smart cube's is up. */
const mayMoveWhole = () => mayReload() && !linkHeld();

const pathOf = (url: URL | Location) => `${url.pathname}${url.search}`;

function linkOf(event: MouseEvent): { anchor: HTMLAnchorElement; url: URL } | null {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
  if (!(anchor instanceof HTMLAnchorElement) || anchor === passing) return null;
  if ((anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return null;
  const url = new URL(anchor.href, location.href);
  if (url.origin !== location.origin) return null;
  // A place on this page.
  if (pathOf(url) === pathOf(location) && url.hash) return null;
  return { anchor, url };
}

function onClick(event: MouseEvent) {
  const link = linkOf(event);
  if (!link) return;
  const { anchor, url } = link;
  if (stale) {
    if (!mayMoveWhole()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (startsMove(url.href, anchor, true)) location.assign(url.href);
    return;
  }
  const pending = checking;
  if (!pending) return;
  // The answer decides the kind of move: hold the click until it is in.
  event.preventDefault();
  event.stopImmediatePropagation();
  keepPressed(anchor, true);
  void Promise.race([pending, new Promise((resolve) => setTimeout(resolve, HOLD_MS))]).then(() => {
    if ((stale && mayMoveWhole()) || !anchor.isConnected) {
      if (startsMove(url.href, anchor, true)) location.assign(url.href);
      return;
    }
    keepPressed(null, false);
    passing = anchor;
    try { anchor.click(); }
    finally { passing = null; }
  });
}

// Runs before Next.js's own listener (capture listeners come first on the
// window), so the router never starts the move.
function onPopState(event: PopStateEvent) {
  const from = shown;
  shown = pathOf(location);
  if (!stale || from === shown) return;
  if (!mayMoveWhole()) return;
  event.stopImmediatePropagation();
  location.reload();
}

function isChunkError(reason: unknown): boolean {
  if (!(reason instanceof Error)) return false;
  return reason.name === 'ChunkLoadError'
    || /Failed to load chunk|Loading chunk \S+ failed|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(reason.message);
}

function onChunkError(reason: unknown) {
  if (!isChunkError(reason)) return;
  // The next move loads its page whole in any case.
  stale = true;
  if (broken) return;
  broken = true;
  newerBuild().then((newer) => {
    if (newer) reloadOnce();
    else setTimeout(reloadOnce, STAY_MS);
  }, () => { broken = false; });
}

let lastLost = -Infinity;
function onLostWords() {
  if (performance.now() - lastLost < RETURN_GAP_MS) return;
  lastLost = performance.now();
  newerBuild().then((newer) => {
    if (!newer) return;
    stale = true;
    reloadOnce();
  }, () => { /* No answer: the file is asked for again. */ });
}

function reloadOnce() {
  if (leaving || !mayReload()) return;
  const way = wayTo();
  // The page is being left already (iPhone's Safari does not say).
  if (way?.whole) return;
  try {
    if (sessionStorage.getItem(CHUNK_RELOAD_KEY) === BUILD_ID) return;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, BUILD_ID);
  } catch {
    // No way to count the reloads: none.
    return;
  }
  if (way) location.assign(way.href);
  else location.reload();
}

/** The page shown now (the app's own moves change it without an event). */
export function noteShownPage() {
  if (typeof window !== 'undefined') shown = pathOf(location);
}

export function startDeployWatch() {
  if (started || typeof window === 'undefined' || !BUILD_ID) return;
  if (process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_NATIVE_APP === '1' || isNativeApp()) return;
  started = true;
  lastCheck = performance.now();
  noteShownPage();
  window.addEventListener('click', onClick, true);
  window.addEventListener('popstate', onPopState, true);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check(RETURN_GAP_MS);
  });
  window.addEventListener('focus', () => check(RETURN_GAP_MS));
  window.addEventListener('pointerdown', () => check(USE_GAP_MS), { capture: true, passive: true });
  window.addEventListener('keydown', () => check(USE_GAP_MS), { capture: true, passive: true });
  window.addEventListener('beforeunload', () => { leaving = true; });
  // Come back to, kept as it was.
  window.addEventListener('pageshow', () => { leaving = false; });
  onWordsLost(onLostWords);
  window.addEventListener('error', (event) => onChunkError(event.error));
  window.addEventListener('unhandledrejection', (event) => onChunkError(event.reason));
}
