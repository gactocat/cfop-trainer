'use client';

import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';

/**
 * A page's few words on what it is for (the top page's and the lists'),
 * small at its foot, so the page says so in its HTML (for search engines
 * too) without taking a place on the screen. It steps aside while timing,
 * as the footer does.
 */
export function PageIntro({ text }: { text: MessageKey }) {
  const { t } = useT();
  return (
    <div data-ui="PageIntro" data-timer-hide="" className="mx-auto max-w-xl pt-2 text-center">
      <p className="text-balance text-xs [word-break:auto-phrase] leading-5 text-zinc-500 dark:text-zinc-400">{t(text)}</p>
    </div>
  );
}

/** A page's h1, for screen readers and search engines, where the header shows its title. */
export function PageHeading({ heading }: { heading: MessageKey }) {
  const { t } = useT();
  return <h1 className="sr-only">{t(heading)}</h1>;
}
