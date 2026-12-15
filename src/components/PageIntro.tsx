'use client';

import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';

/**
 * A list's or a solve's few words on what the page is for, small at its
 * foot, so the page says so in its HTML (for search engines too) without
 * taking a place on the screen. `heading`, when given, is the page's h1,
 * for screen readers and search engines (the header shows its title). It
 * steps aside while timing, as the footer does.
 */
export function PageIntro({ text, heading }: { text: MessageKey; heading?: MessageKey }) {
  const { t } = useT();
  return (
    <div data-ui="PageIntro" data-timer-hide="" className="mx-auto max-w-xl pt-2 text-center">
      {heading && <h1 className="sr-only">{t(heading)}</h1>}
      <p className="text-balance text-xs [word-break:auto-phrase] leading-5 text-zinc-500 dark:text-zinc-400">{t(text)}</p>
    </div>
  );
}
