'use client';

import { usePathname as useNextPathname, useRouter as useNextRouter } from 'next/navigation';
import { useMemo } from 'react';
import { useLinkLocale } from '@/hooks/useLinkLocale';
import { appPath, localizeHref } from '@/lib/locale-path';
import { startsMove } from '@/lib/move-under-way';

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
