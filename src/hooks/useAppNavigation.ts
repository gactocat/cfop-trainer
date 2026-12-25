'use client';

import { usePathname as useNextPathname, useRouter as useNextRouter } from 'next/navigation';
import { useMemo } from 'react';
import { useLinkLocale } from '@/hooks/useLinkLocale';
import { appPath, localizeHref } from '@/lib/locale-path';

// Next.js's usePathname and useRouter as the app's pages use them: the path
// is the page's English one (/ja/pll and /vi/pll are /pll, lib/locale-path.ts), and a move
// goes to the page in the language shown. Use these, not next/navigation's.

export function usePathname(): string {
  return appPath(useNextPathname() ?? '/');
}

export function useRouter(): ReturnType<typeof useNextRouter> {
  const router = useNextRouter();
  const locale = useLinkLocale();
  return useMemo(() => ({
    ...router,
    push: (href, options) => router.push(localizeHref(href, locale), options),
    replace: (href, options) => router.replace(localizeHref(href, locale), options),
    prefetch: (href, options) => router.prefetch(localizeHref(href, locale), options),
  }), [router, locale]);
}
