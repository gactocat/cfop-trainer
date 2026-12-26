// Keeps the pages people start from on the device while nothing else goes on,
// so a tab opened anew without a connection has them (docs/offline.md). The
// service worker fetches and keeps them, one request for each word from
// here (public/sw.js, keepNext), away from the page's own thread; this file
// says when: the page loaded and quiet, nobody pressing or timing, no cube
// connecting, and a connection that has room. A press stops the request on its
// way. A new service worker takes the earlier one's place at such a moment too
// (docs/deploys.md). Loaded by ServiceWorkerRegister once the page has been quiet, never in
// the iOS app, which has every page in it.

import { LOCALES, type Locale } from '@/i18n/locales';
import { OFFLINE_PATHS } from '@/lib/offline-paths';
import { localePath } from '@/lib/locale-path';
import { getSnapshot as getCube } from '@/lib/smart-cube-store';
import { getTimerFocus, subscribeTimerFocus } from '@/lib/timer-focus';

const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? '';
/** Without a press, a key, a scroll or a request of the page's for this long, it is quiet. */
const QUIET_MS = 3000;
/** Between two looks whether it is. */
const LOOK_MS = 1000;
/**
 * A slow line, told by what is fetched (Safari's only sign): none of the first
 * few answers began within SLOW_WAIT, or a large file came at less than
 * SLOW_RATE bytes a second (2 Mbit/s), both as sent. A single long
 * wait says nothing: after a deploy a file is not at Vercel's edge yet, and
 * the first to ask for it waits half a second on any line.
 */
const SLOW_WAIT = 120;
const FEW_ANSWERS = 4;
const SLOW_RATE = 250_000;
const LARGE_FILE = 50_000;
/** Given up without an answer from the service worker (an earlier one, which does not know the word). */
const ANSWER_MS = 60_000;

interface Connection { saveData?: boolean; effectiveType?: string }
type Answer = { next: 'more' | 'done' | 'stop' | 'held'; sent?: number; wait?: number; ms?: number; cached?: boolean };

let lastSign = 0;
const sign = () => { lastSign = performance.now(); };

/** Whether the person asked for less data, or the line is known to be slow (Safari tells neither). */
function sparing(): boolean {
  const connection = (navigator as Navigator & { connection?: Connection }).connection;
  return connection?.saveData === true || (connection?.effectiveType !== undefined && connection.effectiveType !== '4g');
}

const busy = () => document.visibilityState !== 'visible' || !navigator.onLine || getTimerFocus() || getCube().status === 'connecting' || getCube().reconnecting
  || performance.now() - lastSign < QUIET_MS;

const idle = () => new Promise<void>((resolve) => {
  if ('requestIdleCallback' in window) requestIdleCallback(() => resolve());
  else setTimeout(resolve, 50);
});

async function quiet() {
  for (;;) {
    await idle();
    if (!busy()) return;
    await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
  }
}

/** The fonts this page came to use, for the words of its language. */
const fontsHere = () => performance.getEntriesByType('resource').map(({ name }) => new URL(name))
  .filter(({ origin, pathname }) => origin === location.origin && /^\/_next\/static\/media\/.*\.woff2$/.test(pathname)).map(({ pathname }) => pathname);

/** A script the page waits for: the browser tells of a file once it has come. */
const awaitsScript = (come: Set<string>) => [...document.scripts].some(({ src, noModule }) => !noModule && src.startsWith(`${location.origin}/_next/`) && !come.has(src));

function ask(worker: ServiceWorker, locale: Locale): Promise<Answer> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const timer = setTimeout(() => resolve({ next: 'stop' }), ANSWER_MS);
    port1.onmessage = ({ data }: MessageEvent<Answer>) => {
      clearTimeout(timer);
      port1.close();
      resolve(data);
    };
    worker.postMessage({ type: 'keep-pages', pages: OFFLINE_PATHS.map((path) => localePath(path, locale)), build: BUILD_ID, fonts: fontsHere(), reader: locale }, [port2]);
  });
}

let started = false;
export async function keepOfflinePages(registration: ServiceWorkerRegistration) {
  if (started || !BUILD_ID) return;
  started = true;
  sign();
  let keeping = true;
  const hold = () => {
    sign();
    if (keeping) registration.active?.postMessage({ type: 'hold-pages' });
  };
  // The app's own files; Supabase and analytics may be asked now and then for as long as the page is open.
  const come = new Set<string>();
  const requests = new PerformanceObserver((list) => {
    const own = list.getEntries().filter(({ name }) => new URL(name).origin === location.origin);
    if (own.length > 0) sign();
    for (const { name } of own) come.add(name);
  });
  requests.observe({ type: 'resource', buffered: true });
  const options = { capture: true, passive: true };
  for (const type of ['pointerdown', 'keydown', 'touchmove', 'wheel']) window.addEventListener(type, hold, options);
  subscribeTimerFocus(hold);
  // Safari cuts off what the earlier service worker still answers when a new one takes over (public/sw.js).
  const letNewIn = async () => {
    while (registration.installing || registration.waiting) {
      await quiet();
      if (!awaitsScript(come)) registration.waiting?.postMessage({ type: 'take-over' });
      await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
    }
  };
  // Chromium looks for a new one some seconds after the load, maybe once all below is done.
  registration.addEventListener('updatefound', () => { if (!keeping) void letNewIn(); });
  let answers = 0;
  let quickest = Infinity;
  try {
    for (;;) {
      await quiet();
      await letNewIn();
      const worker = registration.active;
      const lang = document.documentElement.lang as Locale;
      if (!worker || sparing()) return;
      const { next, sent = 0, wait = 0, ms = 0, cached } = await ask(worker, LOCALES.includes(lang) ? lang : 'en');
      if (next === 'done' || next === 'stop') return;
      if (cached !== false) continue;
      answers += 1;
      quickest = Math.min(quickest, wait);
      if ((answers >= FEW_ANSWERS && quickest > SLOW_WAIT) || (sent >= LARGE_FILE && sent / (ms / 1000) < SLOW_RATE)) return;
    }
  } finally {
    keeping = false;
    void letNewIn();
  }
}
