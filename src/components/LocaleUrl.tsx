'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useLocale } from '@/hooks/useLocale';
import { useMounted } from '@/hooks/useMounted';
import { usePersistence } from '@/hooks/usePersistence';
import { appPath, hasLocalePages, localePath, pathLocale } from '@/lib/locale-path';
import { notePageLocale } from '@/lib/locale-store';

const native = process.env.NEXT_PUBLIC_NATIVE_APP === '1';

/**
 * Keeps a public page's URL in the language shown (lib/locale-path.ts): once
 * the settings are known, a page read in a language with pages of its own
 * moves to its copy there (/ja/pll), and a copy read in another language (one
 * chosen in the settings) to that language's, or to the English one, in place
 * (no new history entry). The
 * language is chosen in the browser, never by the server: search engines
 * read both URLs as they are.
 */
export function LocaleUrl(): null {
  const pathname = usePathname();
  const router = useRouter();
  const { locale } = useLocale();
  const mounted = useMounted();
  const { mode } = usePersistence();
  const loaded = mode === 'guest' || mode === 'account';
  useEffect(() => {
    if (native || !mounted || !pathname) return;
    const path = appPath(pathname);
    if (!hasLocalePages(path)) return;
    const shown = pathLocale(pathname);
    notePageLocale(shown);
    if (!loaded) return;
    const target = localePath(path, locale);
    if (target !== pathname) router.replace(`${target}${location.search}${location.hash}`, { scroll: false });
  }, [pathname, router, locale, mounted, loaded]);
  return null;
}
