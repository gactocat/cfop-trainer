'use client';

import { useMounted } from '@/hooks/useMounted';
import { useT } from '@/hooks/useT';
import Link from '@/components/LocaleLink';
import { openAccountDialog } from '@/lib/app-dialog';
import type { MessageKey } from '@/i18n/messages';
import { INQUIRY_FORM_ON } from '@/lib/inquiry/send-inquiry';
import { isAndroidApp } from '@/lib/native';
import { WithSupportEmail } from './SupportEmail';
import { buttonClass, LINK, TOUCH_TARGET } from './ui';

// The contact section's short Japanese sentences break only at their
// punctuation and spaces, never inside a word or before a lone ます。
// (auto-phrase splits 問い合わせ). Words too long for a line still wrap.
const PHRASES = 'break-keep wrap-break-word text-pretty';

/** What the support page says otherwise in the Android app. */
const ANDROID: Partial<Record<MessageKey, MessageKey>> = {
  'support.intro': 'support.intro.android',
  'support.practice.body': 'support.practice.body.android',
  'support.sync.body': 'support.sync.body.android',
  'support.email.body': 'support.email.body.android',
};

export function PublicPage({ kind }: { kind: 'privacy' | 'support' }) {
  const { t: words } = useT();
  // The page is prerendered once for both apps.
  const android = useMounted() && isAndroidApp();
  const t: typeof words = (key, params) => words((android && ANDROID[key]) || key, params);
  // With the contact form on, the support page's contact section points to the
  // form (which sends the device details itself) and ends with the email
  // address as the other way; the page's closing address would repeat it.
  const form = kind === 'support' && INQUIRY_FORM_ON;
  const sections = kind === 'privacy'
    ? ['operator', 'data', 'analytics', 'purpose', 'providers', 'retention', 'choices', 'changes'] as const
    : ['practice', 'sync', 'email', 'delete', 'contact'] as const;
  return <article data-ui="PublicPage" className="mx-auto max-w-2xl space-y-group text-read leading-7 text-secondary">
    <h1 className="text-hero font-semibold text-body">{t(`${kind}.title`)}</h1>
    <p>{t(`${kind}.intro`)}</p>
    {sections.map((section) => <section key={section} className="space-y-item">
      <h2 className="text-lead font-semibold text-body">{t(`${kind}.${section}.title` as Parameters<typeof t>[0])}</h2>
      <p className={`whitespace-pre-line ${form && section === 'contact' ? PHRASES : ''}`}>{t(form && section === 'contact' ? 'support.contact.formBody' : `${kind}.${section}.body` as Parameters<typeof t>[0])}</p>
      {section === 'analytics' && <span className="flex flex-wrap gap-x-area">
        <a href="https://vercel.com/legal/privacy-notice" target="_blank" rel="noreferrer" className={`${LINK} inline-block underline`}>{t('privacy.data.vercelPolicy')}</a>
        <a href="https://posthog.com/privacy" target="_blank" rel="noreferrer" className={`${LINK} inline-block underline`}>{t('privacy.analytics.posthogPolicy')}</a>
      </span>}
      {section === 'delete' && <button type="button" onClick={openAccountDialog} className={buttonClass('secondary')}>{t('account.open')}</button>}
      {section === 'contact' && form && <>
        <Link href="/contact" data-ui="PublicPage.contactForm" className={`${buttonClass('primary')} mt-pair`}>{t('support.contact.form')}</Link>
        <p className={`pt-pair ${PHRASES}`}><WithSupportEmail text={t('contact.emailAlso', { email: '{email}' })} /></p>
      </>}
    </section>)}
    {!form && <p><a href="mailto:gactocat@gmail.com" className={`${LINK} break-all underline`}>gactocat@gmail.com</a></p>}
    {/* Not fetched ahead: the page has the licences' texts in it. */}
    {kind === 'support' && <p><Link href="/licenses" prefetch={false} data-ui="PublicPage.licenses" className={`${LINK} ${TOUCH_TARGET} inline-block`}>{t('licenses.title')}</Link></p>}
    {/* Apple's credit line for the badge on the top page, once on the website (docs/app-store/website.md). */}
    {kind === 'support' && process.env.NEXT_PUBLIC_NATIVE_APP !== '1' && <p data-ui="PublicPage.trademarks" className="text-note text-faint">{t('support.trademarks')}</p>}
  </article>;
}
