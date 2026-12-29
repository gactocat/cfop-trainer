'use client';

import Link from '@/components/LocaleLink';
import { usePathname } from '@/hooks/useAppNavigation';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { useColorTheme } from '@/hooks/useColorTheme';
import { useMounted } from '@/hooks/useMounted';
import { usePersistence } from '@/hooks/usePersistence';
import { useSmartCube } from '@/hooks/useSmartCube';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { collectInquiryContext } from '@/lib/inquiry/collect-context';
import { INQUIRY_CATEGORIES, INQUIRY_MESSAGE_MAX, isEmail, type InquiryCategory, type InquiryContext } from '@/lib/inquiry/inquiry';
import { INQUIRY_FORM_ON, sendInquiry, type SendResult } from '@/lib/inquiry/send-inquiry';
import { analyticsModel } from '@/lib/smart-cube/protocols';
import { SupportEmail, WithSupportEmail } from './SupportEmail';
import { BusyLabel, buttonClass, CARD, ERROR_TEXT, INPUT_ROW, LINK, Select, Switch, TEXTAREA } from './ui';

// The contact form (/contact): a message, an optional topic and, signed
// out, an optional address for the reply; signed in, the reply goes to the
// account's address and the account's ID goes with it. Everything sent with
// the message is listed under "Information sent with it", where the device
// details can be left out. Saved as data by /api/inquiry (docs/support.md).
// What was written stays until it is sent; a failure says so and gives the
// email address. Until NEXT_PUBLIC_INQUIRY_FORM is on, the page gives the
// email address instead.


const FAILURE: Record<Exclude<SendResult, 'sent'>, MessageKey> = {
  failed: 'contact.failed', offline: 'contact.offline', limit: 'contact.limit',
};

/** The context as label and value, in the order the form lists it. */
function contextRows(context: InquiryContext, t: (key: MessageKey) => string): [MessageKey, string][] {
  const rows: [MessageKey, string | undefined][] = [
    ['contact.field.app', context.platform !== 'web'
      ? `${context.platform === 'android' ? 'Android' : 'iOS'} app${context.appVersion ? ` ${context.appVersion}` : ''}${context.appBuild ? ` (${context.appBuild})` : ''}` : 'Web'],
    ['contact.field.build', context.buildId],
    ['contact.field.system', [context.os, context.osVersion].filter(Boolean).join(' ') || undefined],
    ['contact.field.browser', [context.browser, context.browserVersion].filter(Boolean).join(' ') || undefined],
    ['contact.field.device', context.device],
    ['contact.field.language', context.locale],
    ['contact.field.theme', context.theme],
    ['contact.field.screen', context.screen && `${context.screen.width}×${context.screen.height}`],
    ['contact.field.window', context.viewport && `${context.viewport.width}×${context.viewport.height} @${context.viewport.devicePixelRatio}x`],
    ['contact.field.signedIn', context.signedIn === undefined ? undefined : t(context.signedIn ? 'contact.yes' : 'contact.no')],
    ['contact.field.smartCube', context.smartCube
      ? [context.smartCube.brand, context.smartCube.protocol, context.smartCube.model].filter(Boolean).join(' · ') : t('contact.none')],
    ['contact.field.errors', context.errors?.join('\n') ?? t('contact.none')],
    ['contact.field.pages', context.pages?.join(' → ')],
  ];
  return rows.filter((row): row is [MessageKey, string] => !!row[1]);
}

function ContactForm() {
  const { t, locale } = useT();
  const mounted = useMounted();
  const state = usePersistence();
  const cube = useSmartCube();
  const { choice, dark } = useColorTheme();
  const path = usePathname() ?? '/contact';
  const ids = useId();
  const signedIn = !!state.userId && state.mode !== 'guest';
  const [message, setMessage] = useState('');
  const [category, setCategory] = useState<InquiryCategory | null>(null);
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [includeDetails, setIncludeDetails] = useState(true);
  // One id per message, kept through retries so a send whose answer was lost is kept once.
  const [inquiryId, setInquiryId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Exclude<SendResult, 'sent'> | 'invalid-email' | null>(null);
  const [sent, setSent] = useState<{ reply: boolean } | null>(null);
  const [context, setContext] = useState<InquiryContext | null>(null);
  // Opening the list reads the details again, so it shows what will be sent.
  const [reads, setReads] = useState(0);

  const link = cube.status === 'connected' ? cube.link : null;
  const smartCube = link ? { brand: link.brand, protocol: link.protocol, model: analyticsModel(link.protocol, cube.model, cube.deviceName) } : null;
  const cubeKey = smartCube ? `${smartCube.brand}/${smartCube.protocol}/${smartCube.model}` : '';
  useEffect(() => {
    if (!mounted) return;
    let live = true;
    void collectInquiryContext({ locale, themeChoice: choice, dark, signedIn, smartCube, path }).then((next) => { if (live) setContext(next); });
    return () => { live = false; };
    // smartCube is read through cubeKey, so a new object each render does not collect again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, locale, choice, dark, signedIn, cubeKey, path, reads]);

  const replyEmail = signedIn ? state.email : email.trim() || null;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !message.trim()) return;
    if (!signedIn && email.trim() && !isEmail(email.trim())) {
      setResult('invalid-email');
      return;
    }
    const id = inquiryId ?? crypto.randomUUID();
    setInquiryId(id);
    setBusy(true);
    setResult(null);
    const outcome = await sendInquiry({
      id, message, category, replyEmail: signedIn ? null : email.trim() || null,
      context: includeDetails ? context : null, website,
    });
    setBusy(false);
    if (outcome !== 'sent') {
      setResult(outcome);
      return;
    }
    setSent({ reply: !!replyEmail });
  };

  if (sent) {
    return (
      <div data-ui="ContactForm.sent" role="status" className={`${CARD} space-y-part px-surface py-surface`}>
        <h2 className="text-lead font-semibold text-body">{t('contact.sent.title')}</h2>
        <p className="text-read text-secondary">{t(sent.reply ? 'contact.sent.reply' : 'contact.sent.noReply')}</p>
      </div>
    );
  }

  const rows = context ? contextRows(context, t) : [];
  const label = 'block text-read font-medium text-body';
  const optional = <span className="ml-pair text-note font-normal text-faint">{t('contact.optional')}</span>;
  return (
    <form data-ui="ContactForm" onSubmit={(event) => void submit(event)} noValidate className={`${CARD} space-y-area px-surface py-surface`}>
      <div data-ui="ContactForm.message">
        <label htmlFor={`${ids}-message`} className={label}>{t('contact.message')}</label>
        <textarea id={`${ids}-message`} required rows={7} maxLength={INQUIRY_MESSAGE_MAX} value={message} disabled={busy}
          onChange={(event) => setMessage(event.target.value)} placeholder={t('contact.message.placeholder')}
          className={`${TEXTAREA} mt-pair min-h-36 resize-y`} />
        <p className="mt-pair text-right text-note tabular-nums text-faint" translate="no">
          {message.length} / {INQUIRY_MESSAGE_MAX}
        </p>
      </div>

      <div data-ui="ContactForm.category" className="flex flex-wrap items-center justify-between gap-item">
        <span id={`${ids}-category`} className={label}>{t('contact.category')}{optional}</span>
        <Select label={t('contact.category')} value={category} placeholder={t('contact.category.none')} disabled={busy} className="w-44"
          onChange={setCategory} options={INQUIRY_CATEGORIES.map((value) => ({ value, label: t(`contact.category.${value}`) }))} />
      </div>

      <div data-ui="ContactForm.reply">
        {signedIn ? <>
          <p className={label}>{t('contact.replyTo')}</p>
          <p className="mt-pair text-read"><span data-private className="break-all font-medium">{state.email}</span></p>
          <p className="mt-pair text-read text-secondary">{t('contact.replyAccount')}</p>
        </> : <>
          <label htmlFor={`${ids}-email`} className={label}>{t('contact.replyEmail')}{optional}</label>
          <input id={`${ids}-email`} type="email" autoComplete="email" inputMode="email" maxLength={254} value={email} disabled={busy}
            onChange={(event) => { setEmail(event.target.value); if (result === 'invalid-email') setResult(null); }}
            aria-describedby={`${ids}-email-hint`} aria-invalid={result === 'invalid-email' || undefined}
            className={`${INPUT_ROW} mt-pair`} data-private />
          <p id={`${ids}-email-hint`} className={`mt-pair text-read ${result === 'invalid-email' ? ERROR_TEXT : 'text-secondary'}`}>
            {t(result === 'invalid-email' ? 'contact.emailInvalid' : 'contact.replyEmail.hint')}
          </p>
        </>}
      </div>

      {/* Not for people: a bot that fills every field fills this too. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} /></label>
      </div>

      <details data-ui="ContactForm.details" onToggle={(event) => { if (event.currentTarget.open) setReads((count) => count + 1); }} className="group rounded-surface border border-zinc-200 bg-surface-inset dark:border-zinc-800">
        <summary className="press-dim flex min-h-row cursor-pointer list-none items-center gap-item px-part text-read font-medium text-body [&::-webkit-details-marker]:hidden">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0 text-faint transition-transform group-open:rotate-90" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
          {t('contact.details')}
        </summary>
        <div className="space-y-part border-t border-zinc-200 px-part py-part dark:border-zinc-800">
          <div className="flex items-center justify-between gap-part">
            <span id={`${ids}-include`} className="text-read text-body">{t('contact.details.include')}</span>
            <Switch checked={includeDetails} onChange={setIncludeDetails} labelledBy={`${ids}-include`} disabled={busy} />
          </div>
          {signedIn && <p className="text-read text-secondary">{t('contact.details.account')}</p>}
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-part gap-y-pair text-note">
            {signedIn && <>
              <dt className="text-faint">{t('contact.field.accountId')}</dt>
              <dd data-private className="break-all font-mono text-body" translate="no">{state.userId}</dd>
            </>}
            {includeDetails && rows.map(([key, value]) => <div key={key} className="contents">
              <dt className="text-faint">{t(key)}</dt>
              <dd className="whitespace-pre-line break-words font-mono text-body" translate="no">{value}</dd>
            </div>)}
          </dl>
          {!includeDetails && <p className="text-read text-secondary">{t('contact.details.none')}</p>}
        </div>
      </details>

      <p className="text-read text-secondary">
        {t('contact.privacy')} <Link href="/privacy" className={`${LINK} whitespace-nowrap`}>{t('privacy.title')}</Link>
      </p>

      {/* The failure goes beside the button, which stays where it is (the row only grows below it). */}
      <div className="flex items-start gap-part">
        <p data-ui="ContactForm.status" role="alert" className={`min-w-0 flex-1 pt-pair text-read leading-5 ${ERROR_TEXT}`}>
          {result && result !== 'invalid-email' ? <WithSupportEmail text={t(FAILURE[result], { email: '{email}' })} /> : null}
        </p>
        <button type="submit" data-ui="ContactForm.send" disabled={busy || !message.trim()} className={`${buttonClass('primary')} shrink-0`}>
          <BusyLabel busy={busy}>{t('contact.send')}</BusyLabel>
        </button>
      </div>
    </form>
  );
}

/** The contact page: the form once it is switched on, else the email address. */
export function ContactPage() {
  const { t } = useT();
  return (
    <article data-ui="ContactPage" className="mx-auto w-full max-w-2xl space-y-area text-read leading-7 text-secondary">
      <h1 className="text-hero font-semibold text-body">{t('contact.title')}</h1>
      {INQUIRY_FORM_ON ? <>
        <p>{t('contact.intro')}</p>
        <ContactForm />
        <p className="text-read text-secondary"><WithSupportEmail text={t('contact.emailAlso', { email: '{email}' })} /></p>
      </> : <>
        <p>{t('support.contact.body')}</p>
        <p><SupportEmail /></p>
      </>}
    </article>
  );
}
