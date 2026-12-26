'use client';

import { usePathname } from 'next/navigation';
import { use, type ReactNode } from 'react';
import { firstWords } from '@/i18n/words';
import { pathLocale } from '@/lib/locale-path';

/** Hydration waits here for the words the page's HTML is written in (i18n/words.ts); the HTML is shown meanwhile. */
export function WordsGate({ children }: { children: ReactNode }) {
  const waiting = firstWords(pathLocale(usePathname()) ?? 'en');
  if (waiting) use(waiting);
  return children;
}
