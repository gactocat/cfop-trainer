import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { LocaleOffer } from '@/components/LocaleOffer';
import { isPathLocale, PATH_LOCALES } from '@/i18n/path-locales';

// The public pages' copies in other languages (/ja/pll, /vi/pll, /fr/pll:
// lib/locale-path.ts): the same pages, drawn in the language of their path
// (useLocale). The root layout's <html lang> stays "en" in the HTML and is set
// before the first paint (display-init-script.ts); this tag (React puts it in
// <head>) and the Content-Language header (next.config.ts) say it for search
// engines that read the HTML as it is. A browser in another language is
// offered its own (LocaleOffer). `.web.tsx`: the iOS export has none of them.
export function generateStaticParams() {
  return PATH_LOCALES.map((locale) => ({ locale }));
}

// Only these languages, and in each only the pages listed: nothing is drawn on request.
export const dynamicParams = false;

export default async function LocaleLayout({ params, children }: { params: Promise<{ locale: string }>; children: ReactNode }) {
  const { locale } = await params;
  if (!isPathLocale(locale)) notFound();
  return (
    <>
      <meta httpEquiv="content-language" content={locale} />
      <LocaleOffer />
      {children}
    </>
  );
}
