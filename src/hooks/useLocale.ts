'use client';

import { usePathname } from 'next/navigation';
import { useCallback, useSyncExternalStore } from 'react';
import type { Locale } from '@/i18n/messages';
import { shownLocale, subscribeWords } from '@/i18n/words';
import { appPath, hasLocalePages, pathLocale } from '@/lib/locale-path';
import {
  getChosenSnapshot, getFollowingPathSnapshot, getPageLocaleSnapshot, getServerChosenSnapshot,
  getServerFollowingPathSnapshot, getServerPageLocaleSnapshot,
  getServerSnapshot, getSnapshot, setLocale as chooseLocale, subscribe,
} from '@/lib/locale-store';

export interface UseLocaleResult {
  locale: Locale;
  /** The language chosen or the browser's, which `locale` is once its words are here (i18n/words.ts). */
  wanted: Locale;
  /** Shown in the page's language (under /ja, say), nothing being chosen, though the browser's differs. */
  byPage: boolean;
  setLocale: (locale: Locale) => void;
}

/**
 * The language the app is shown in: the one chosen in the settings; else a
 * page under /ja is Japanese, one under /vi Vietnamese (on the server too, so
 * its HTML is), and a page with no copy there follows the last public page shown in this tab; else
 * the browser's language, as before these pages existed (locale-store.ts).
 * Choosing the language shown leaves nothing chosen.
 */
export function useLocale(): UseLocaleResult {
  const pathname = usePathname();
  const chosen = useSyncExternalStore(subscribe, getChosenSnapshot, getServerChosenSnapshot);
  const fallback = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const remembered = useSyncExternalStore(subscribe, getPageLocaleSnapshot, getServerPageLocaleSnapshot);
  const following = useSyncExternalStore(subscribe, getFollowingPathSnapshot, getServerFollowingPathSnapshot);
  // A URL that only followed a choice does not outlive it (an account's, signed out).
  const fromUrl = pathname === following ? null : pathLocale(pathname);
  const fromPage = fromUrl ?? (pathname && !hasLocalePages(appPath(pathname)) ? remembered : null);
  const wanted = chosen ?? fromPage ?? fallback;
  const locale = useSyncExternalStore(subscribeWords, () => shownLocale(wanted), () => wanted);
  const setLocale = useCallback((next: Locale) => { if (next !== wanted) chooseLocale(next); }, [wanted]);
  return { locale, wanted, byPage: chosen === null && fromPage !== null && fromPage !== fallback, setLocale };
}
