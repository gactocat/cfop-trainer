'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useReducer, useRef, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { useLocale } from '@/hooks/useLocale';
import { useMounted } from '@/hooks/useMounted';
import { usePersistence } from '@/hooks/usePersistence';
import { isDataLoaded } from '@/lib/persistence';
import { headTaken } from '@/lib/head-taken';
import { appPath, hasLocalePages, localePath, pathLocale, UNLISTED_LOCALE_PATHS } from '@/lib/locale-path';
import { getChosenSnapshot, getServerChosenSnapshot, noteLinkLocale, notePublicPage, subscribe } from '@/lib/locale-store';
import { moveUnderWay } from '@/lib/move-under-way';
import { pageRenamed, renamePage as rename } from '@/lib/page-motion';
import { getTimerFocus, subscribeTimerFocus } from '@/lib/timer-focus';

const native = process.env.NEXT_PUBLIC_NATIVE_APP === '1';
/** The longest the copy may take to answer; the page then stays at its URL. */
const ANSWER_MS = 3000;

/**
 * Keeps a public page's URL in the language shown (lib/locale-path.ts): once
 * the settings are known, a page read in a language with pages of its own
 * moves to its copy there (/ja/pll), and a copy read in another language (one
 * chosen in the settings) to that language's, or to the English one, in place
 * (no new history entry). The
 * language is chosen in the browser, never by the server: search engines
 * read both URLs as they are.
 *
 * Only the URL and the title gain by it, so it never costs the page. Next.js
 * loads the document anew when a move's request fails, and offline the
 * service worker may then have only the top page: the copy is asked for
 * first, and without an answer the page stays. The move mounts the page
 * again, so once a press has begun something on it, or the page has been
 * used offline and the connection is back, only the URL changes: the page
 * stays as it is, with its title. A press on a solve's screen may start the
 * timer: there, and when a timer starts, the move is called off. Both hold
 * from before the settings are known (an account's data takes a while) until
 * the new page is in, as this move is never drawn (lib/page-motion.ts).
 * It waits for the first page's head tags to be React's, or they would stay
 * beside the copy's (lib/head-taken.ts).
 *
 * A link pressed goes before all of this: while its move is under way the URL
 * is left alone, as Next.js would drop that move for this one, and follows on
 * the page it leads to.
 */
export function LocaleUrl(): null {
  const pathname = usePathname();
  const router = useRouter();
  const { locale } = useLocale();
  const chosen = useSyncExternalStore(subscribe, getChosenSnapshot, getServerChosenSnapshot);
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  const mounted = useMounted();
  const loaded = isDataLoaded(usePersistence());
  const [, interrupt] = useReducer((times: number) => times + 1, 0);
  // The page whose URL could not follow for want of a connection.
  const behind = useRef<string | null>(null);
  // The page pressed on before the settings were known.
  const used = useRef<string | null>(null);
  // The query and hash to give back to the copy being moved to.
  const taken = useRef<{ path: string; rest: string } | null>(null);
  useEffect(() => {
    if (!native && mounted && loaded && online) noteLinkLocale(locale);
  }, [mounted, loaded, online, locale]);
  useEffect(() => {
    if (native || !mounted || !pathname) return;
    const path = appPath(pathname);
    if (taken.current?.path === pathname && !moveUnderWay()) rename(`${pathname}${taken.current.rest}`);
    taken.current = null;
    if (!hasLocalePages(path)) return;
    notePublicPage(pathname, pathLocale(pathname));
    if (!loaded) {
      const use = () => { used.current = pathname; };
      window.addEventListener('pointerdown', use, true);
      window.addEventListener('keydown', use, true);
      return () => {
        window.removeEventListener('pointerdown', use, true);
        window.removeEventListener('keydown', use, true);
      };
    }
    const wasUsed = used.current === pathname;
    used.current = null;
    const timed = path.startsWith('/solve/');
    const target = localePath(path, locale);
    if (!online) {
      behind.current = pathname;
      return;
    }
    const wasBehind = behind.current === pathname;
    behind.current = null;
    if (target === pathname || getTimerFocus() || moveUnderWay() || (wasUsed && timed)) return;
    const rest = `${location.search}${location.hash}`;
    if (wasBehind || wasUsed) {
      rename(`${target}${rest}`);
      return;
    }
    const asking = new AbortController();
    const timeout = setTimeout(() => asking.abort(), ANSWER_MS);
    let moving = false;
    // Next.js drops a move under way for a newer one: here, to this same
    // page. Once it has its answer React may be rendering the new page, which
    // that alone does not stop: a synchronous update does, and what is
    // rendered next is this page again.
    const callOff = (to: string) => {
      const begun = moving;
      moving = false;
      // A link followed since (a screen reader's press is a click alone) has taken this one's place already.
      if (moveUnderWay()) return;
      rename(to);
      if (begun) queueMicrotask(() => flushSync(interrupt));
    };
    const stay = () => {
      asking.abort();
      taken.current = null;
      if (moving) callOff(location.href);
    };
    const press = () => {
      if (asking.signal.aborted) return;
      if (timed) {
        stay();
        return;
      }
      asking.abort();
      taken.current = null;
      callOff(`${target}${rest}`);
    };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('keydown', press, true);
    // A smart cube starts the timer without a press.
    const unsubscribe = subscribeTimerFocus(() => { if (getTimerFocus()) stay(); });
    Promise.all([fetch(target, { method: 'HEAD', signal: asking.signal }), headTaken()]).then(([{ ok }]) => {
      if (!ok || moveUnderWay()) asking.abort();
      if (asking.signal.aborted) return;
      clearTimeout(timeout);
      moving = true;
      // With a query, Next.js guesses the page from its URL without one,
      // finds the guess wrong and moves again, to the top of the page; after
      // two in a row it loads the page whole. So the query is given back once
      // there, but to a page that reads it (one solve of the records).
      const reads = UNLISTED_LOCALE_PATHS.includes(path);
      if (rest && !reads) taken.current = { path: target, rest };
      pageRenamed(new URL(target, location.href).href);
      router.replace(reads ? `${target}${rest}` : target, { scroll: false });
    }).catch(() => { asking.abort(); /* No answer: the page stays. */ });
    return () => {
      clearTimeout(timeout);
      asking.abort();
      // Not there yet, and the language is another by now (signed out): not to the old one's page.
      if (location.pathname === pathname) stay();
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('keydown', press, true);
      unsubscribe();
    };
  }, [pathname, router, locale, chosen, mounted, loaded, online]);
  return null;
}
