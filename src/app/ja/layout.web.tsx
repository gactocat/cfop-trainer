import type { ReactNode } from 'react';
import { LocaleOffer } from '@/components/LocaleOffer';

// The Japanese copies of the public pages (lib/locale-path.ts): the same
// pages, drawn in Japanese from their path (useLocale). The root layout's
// <html lang> stays "en" in the HTML and is set to "ja" before the first
// paint (display-init-script.ts); this tag (React puts it in <head>) and the
// Content-Language header (next.config.ts) say so for search engines that
// read the HTML as it is. A browser in another language is offered its own
// (LocaleOffer). `.web.tsx`: the iOS export has none of them.
export default function JaLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <meta httpEquiv="content-language" content="ja" />
      <LocaleOffer />
      {children}
    </>
  );
}
