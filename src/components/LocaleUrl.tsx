'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useSyncExternalStore } from 'react';
import { useChooseLanguage } from '@/hooks/useChooseLanguage';
import { useLocale } from '@/hooks/useLocale';
import { useMounted } from '@/hooks/useMounted';
import { usePersistence } from '@/hooks/usePersistence';
import { openedByLanguageLink } from '@/lib/language-link';
import { appPath, hasLocalePages, localePath, pathLocale } from '@/lib/locale-path';
import { getChosenSnapshot, getServerChosenSnapshot, notePublicPage, subscribe } from '@/lib/locale-store';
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
 * again, so a press or a timer that starts calls it off.
 */
export function LocaleUrl(): null {
  const pathname = usePathname();
  const router = useRouter();
  const { locale } = useLocale();
  const choose = useChooseLanguage();
  const chosen = useSyncExternalStore(subscribe, getChosenSnapshot, getServerChosenSnapshot);
  const mounted = useMounted();
  const { mode } = usePersistence();
  const loaded = mode === 'guest' || mode === 'account';
  useEffect(() => {
    if (native || !mounted || !pathname) return;
    const path = appPath(pathname);
    if (!hasLocalePages(path)) return;
    notePublicPage(pathname, pathLocale(pathname));
    if (!loaded) return;
    const target = localePath(path, locale);
    // A language link opened in a new tab, another language being shown here: chosen, as when pressed.
    if (target !== pathname && openedByLanguageLink(pathname)) {
      choose(pathLocale(pathname) ?? 'en');
      return;
    }
    if (target === pathname || !navigator.onLine || getTimerFocus()) return;
    const asking = new AbortController();
    const timeout = setTimeout(() => asking.abort(), ANSWER_MS);
    let moving = false;
    const stay = () => {
      asking.abort();
      // Next.js drops a move under way for a newer one: here, to this same page.
      if (moving) window.history.replaceState(null, '', location.href);
      moving = false;
    };
    window.addEventListener('pointerdown', stay, true);
    window.addEventListener('keydown', stay, true);
    // A smart cube starts the timer without a press.
    const unsubscribe = subscribeTimerFocus(() => { if (getTimerFocus()) stay(); });
    fetch(target, { method: 'HEAD', signal: asking.signal }).then(({ ok }) => {
      if (!ok || asking.signal.aborted) return;
      clearTimeout(timeout);
      moving = true;
      router.replace(`${target}${location.search}${location.hash}`, { scroll: false });
    }).catch(() => { /* No answer: the page stays. */ });
    return () => {
      clearTimeout(timeout);
      asking.abort();
      // Not there yet, and the language is another by now (signed out): not to the old one's page.
      if (location.pathname === pathname) stay();
      window.removeEventListener('pointerdown', stay, true);
      window.removeEventListener('keydown', stay, true);
      unsubscribe();
    };
  }, [pathname, router, locale, choose, chosen, mounted, loaded]);
  return null;
}
