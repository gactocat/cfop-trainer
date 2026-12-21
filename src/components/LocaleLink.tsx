'use client';

import NextLink from 'next/link';
import { forwardRef, type ComponentProps } from 'react';
import { useLocale } from '@/hooks/useLocale';
import { localizeHref } from '@/lib/locale-path';

/**
 * next/link for the app's links: a public page's link leads to its copy under
 * /ja for whoever reads the app in Japanese (lib/locale-path.ts), so the
 * Japanese pages link to each other in their HTML too. Import it as `Link`.
 */
const Link = forwardRef<HTMLAnchorElement, ComponentProps<typeof NextLink>>(function Link({ href, ...props }, ref) {
  const { locale } = useLocale();
  const localized = typeof href === 'string'
    ? localizeHref(href, locale)
    : href.pathname ? { ...href, pathname: localizeHref(href.pathname, locale) } : href;
  return <NextLink ref={ref} href={localized} {...props} />;
});

export default Link;
