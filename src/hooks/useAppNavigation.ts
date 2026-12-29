'use client';

import { usePathname as useNextPathname, useRouter as useNextRouter } from 'next/navigation';
import { useEffect, useMemo } from 'react';
import { useLinkLocale } from '@/hooks/useLinkLocale';
import { appPath, localizeHref } from '@/lib/locale-path';
import { moveUnderWay, startsMove } from '@/lib/move-under-way';

// Next.js's usePathname and useRouter as the app's pages use them: the path
// is the page's English one (/ja/pll and /vi/pll are /pll, lib/locale-path.ts), and a move
// goes to the page in the language shown, once while it is under way (lib/move-under-way.ts). Use these, not next/navigation's.

export function usePathname(): string {
  return appPath(useNextPathname() ?? '/');
}

export function useRouter(): ReturnType<typeof useNextRouter> {
  const router = useNextRouter();
  const locale = useLinkLocale();
  return useMemo(() => ({
    ...router,
    push: (href, options) => {
      const to = localizeHref(href, locale);
      if (startsMove(to)) router.push(to, options);
    },
    replace: (href, options) => {
      const to = localizeHref(href, locale);
      if (startsMove(to)) router.replace(to, options);
    },
    prefetch: (href, options) => router.prefetch(localizeHref(href, locale), options),
  }), [router, locale]);
}

/**
 * Leads on to `href` in place of this page once `when` holds: the page turns out
 * not to be for them, or what it shows is gone. Known only after a wait, in
 * which a link may have been pressed: that is where they go then.
 */
export function useRedirect(when: boolean, href: string): void {
  const router = useRouter();
  useEffect(() => {
    if (when && !moveUnderWay()) router.replace(href);
  }, [when, href, router]);
}
