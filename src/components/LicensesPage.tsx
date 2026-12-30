'use client';

import { useT } from '@/hooks/useT';
import type { LicensesContent } from '@/lib/licenses/licenses';
import { ChevronIcon, LINK } from './ui';

/**
 * The open source code and fonts the app ships (src/data/licenses/,
 * docs/licenses.md), from the support page's foot. The entries and texts come
 * with this page's HTML, no other page fetches them, and stay in English as
 * they were written; a text is shown once for all that have it, closed until
 * pressed.
 */
export function LicensesPage({ groups, texts }: LicensesContent) {
  const { t } = useT();
  const heading = 'text-lead font-semibold text-body';
  return <article data-ui="LicensesPage" className="mx-auto max-w-2xl space-y-group text-read leading-7 text-secondary">
    <h1 className="text-hero font-semibold text-body">{t('licenses.title')}</h1>
    <p>{t('licenses.intro')}</p>
    {groups.map(({ id, entries }) => <section key={id} className="space-y-item">
      <h2 className={heading}>{t(`licenses.group.${id}`)}</h2>
      <ul className="space-y-part">
        {entries.map(({ name, licenses, copyright, source }) => <li key={name} className="wrap-anywhere">
          <div lang="en" translate="no">
            <h3 className="font-medium leading-5 text-body">{name}</h3>
            <p className="text-note text-faint">{licenses}</p>
            {copyright.map((line) => <p key={line} className="text-note text-faint">{line}</p>)}
          </div>
          {source && <p className="text-note text-faint">{t('licenses.source')} <a href={source} target="_blank" rel="noreferrer" translate="no" className={LINK}>{source}</a></p>}
        </li>)}
      </ul>
    </section>)}
    <section className="space-y-item">
      <h2 className={heading}>{t('licenses.texts')}</h2>
      {texts.map(({ id, name, text }) => <details key={id} data-ui="LicensesPage.text" lang="en" translate="no" className="group rounded-surface border border-zinc-200 bg-surface-inset dark:border-zinc-800">
        <summary className="press-dim flex min-h-row cursor-pointer list-none items-center gap-item px-part font-medium text-body [&::-webkit-details-marker]:hidden">
          <span className="shrink-0 text-faint transition-transform group-open:rotate-90"><ChevronIcon /></span>
          {name}
        </summary>
        <p className="whitespace-pre-line border-t border-zinc-200 px-part py-part leading-6 wrap-anywhere dark:border-zinc-800">{text}</p>
      </details>)}
    </section>
  </article>;
}
