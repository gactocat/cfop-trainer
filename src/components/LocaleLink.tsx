'use client';

import NextLink from 'next/link';
import { forwardRef, type ComponentProps } from 'react';
import { useLinkLocale } from '@/hooks/useLinkLocale';
import { localizeHref } from '@/lib/locale-path';

/**
 * next/link for the app's links: a public page's link leads to its copy in
 * the language shown (/ja/pll, lib/locale-path.ts; offline, useLinkLocale), so each language's pages
 * link to each other in their HTML too. Import it as `Link`.
 */
const Link = forwardRef<HTMLAnchorElement, ComponentProps<typeof NextLink>>(function Link({ href, ...props }, ref) {
  const locale = useLinkLocale();
  const localized = typeof href === 'string'
    ? localizeHref(href, locale)
    : href.pathname ? { ...href, pathname: localizeHref(href.pathname, locale) } : href;
  return <NextLink ref={ref} href={localized} {...props} />;
});

export default Link;
