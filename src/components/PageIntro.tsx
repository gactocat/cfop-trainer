'use client';

import type { ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { Icon, Panel } from './ui';

/** The book the page intros and the drills' guide bands are marked with. */
export const BOOK_ICON = <Icon><path d="M4 19.5V5a2 2 0 0 1 2-2h14v16H6.5A2.5 2.5 0 0 0 4 21.5v0A2.5 2.5 0 0 0 6.5 24" /><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /></Icon>;

/**
 * A page's few words on what it is for (the top page's and the lists'), in
 * a panel of its own at the page's end, named after what the page is about
 * (CFOP, PLL, ...: notation, English in every language), so the page says so in its
 * HTML (for search engines too) in the same look as the rest of the page.
 * It steps aside while timing, as the footer does. A line break in the text
 * starts a new paragraph, a short step below. Japanese fills each line and
 * wraps where it is full (docs/i18n.md). What the page adds to it (`children`,
 * the top page's App Store badge) comes under the words.
 */
export function PageIntro({ title, text, children }: { title: string; text: MessageKey; children?: ReactNode }) {
  const { t } = useT();
  return (
    <div data-ui="PageIntro" data-timer-hide="">
      <Panel title={title} icon={BOOK_ICON}>
        <div className="max-w-3xl space-y-item px-pair text-pretty text-read leading-6 text-secondary [&:lang(ja)]:text-wrap">
          {t(text).split('\n').map((paragraph, i) => <p key={i}>{paragraph}</p>)}
        </div>
        {children && <div className="mt-part px-pair">{children}</div>}
      </Panel>
    </div>
  );
}

/** A page's h1, for screen readers and search engines, where the header shows its title. */
export function PageHeading({ heading }: { heading: MessageKey }) {
  const { t } = useT();
  return <h1 className="sr-only">{t(heading)}</h1>;
}
