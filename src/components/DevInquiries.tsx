'use client';

import { useRouter } from '@/hooks/useAppNavigation';
import { useEffect, useState } from 'react';
import { useDevMode } from '@/hooks/useDevMode';
import { usePersistence } from '@/hooks/usePersistence';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { INQUIRIES_PAGE, inquiryText, listInquiries, replyMailto, setInquiryNote, setInquiryStatus, type Inquiry, type InquiryStatus } from '@/lib/inquiry/dev-inquiries';
import { isInquiryCategory } from '@/lib/inquiry/inquiry';
import { buttonClass, CARD, CopyButton, LoaderArea, Segmented, TEXTAREA } from './ui';

// The inquiries sent with the contact form (/inquiries), for developers only
// (anyone else is sent to the top page), as the developer notes' page is:
// open or done, newest first, each with what it said, its topic, reply
// address, account and what was sent with it, a note, a mail draft quoting
// it, and a button to mark it done or open it again.

const ORDER = ['platform', 'appVersion', 'appBuild', 'buildId', 'os', 'osVersion', 'browser', 'browserVersion', 'device',
  'locale', 'theme', 'screen', 'viewport', 'signedIn', 'smartCube', 'errors', 'pages'];

function ContextList({ context }: { context: Inquiry['context'] }) {
  const { t } = useT();
  // In the form's order (the database keeps jsonb keys in its own).
  const entries = Object.entries(context ?? {}).filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99));
  if (entries.length === 0) return <p className="text-xs text-zinc-500 dark:text-zinc-400">{t('devInquiries.noContext')}</p>;
  const show = (value: unknown) => {
    if (typeof value === 'string') return value;
    if (Array.isArray(value) && value.every((item) => typeof item === 'string')) return value.join('\n');
    const size = value as { width?: unknown; height?: unknown; devicePixelRatio?: unknown } | null;
    if (size && typeof size.width === 'number' && typeof size.height === 'number') {
      return `${size.width}×${size.height}${typeof size.devicePixelRatio === 'number' ? ` @${size.devicePixelRatio}x` : ''}`;
    }
    const cube = value as { brand?: unknown; protocol?: unknown; model?: unknown } | null;
    if (cube && typeof cube.brand === 'string') return [cube.brand, cube.protocol, cube.model].filter(Boolean).join(' · ');
    return JSON.stringify(value);
  };
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 font-mono text-[11px]">
      {entries.map(([key, value]) => <div key={key} className="contents">
        <dt className="text-zinc-500 dark:text-zinc-400">{key}</dt>
        <dd className="whitespace-pre-line break-words text-zinc-700 dark:text-zinc-300">{show(value)}</dd>
      </div>)}
    </dl>
  );
}

function InquiryRow({ inquiry, status, onMoved }: { inquiry: Inquiry; status: InquiryStatus; onMoved: (status: InquiryStatus) => void }) {
  const { t, intl } = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState(inquiry.staff_note ?? '');
  const [savedNote, setSavedNote] = useState(inquiry.staff_note ?? '');
  const [noteState, setNoteState] = useState<'idle' | 'saved' | 'failed'>('idle');
  const format = new Intl.DateTimeFormat(intl, { dateStyle: 'medium', timeStyle: 'short' });
  const next: InquiryStatus = status === 'open' ? 'done' : 'open';
  const mailto = replyMailto(inquiry, intl);
  const category = isInquiryCategory(inquiry.category) ? t(`contact.category.${inquiry.category}` as MessageKey) : t('devInquiries.noCategory');
  const change = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await setInquiryStatus(inquiry.id, next);
      onMoved(next);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };
  const saveNote = async () => {
    setBusy(true);
    try {
      await setInquiryNote(inquiry.id, note);
      setSavedNote(note.trim());
      setNoteState('saved');
    } catch {
      setNoteState('failed');
    }
    setBusy(false);
  };
  return (
    <li data-ui="DevInquiries.inquiry" className={`${CARD} px-4 py-3`}>
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        <span className="font-medium text-zinc-700 dark:text-zinc-300">{category}</span> · {format.format(new Date(inquiry.created_at))}
        {status === 'done' && inquiry.handled_at ? <> · {t('devInquiries.doneAt', { when: format.format(new Date(inquiry.handled_at)) })}</> : null}
      </p>
      <p className="mt-1.5 whitespace-pre-wrap break-words text-sm">{inquiry.message}</p>
      <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs">
        <dt className="text-zinc-500 dark:text-zinc-400">{t('contact.replyTo')}</dt>
        <dd className="break-all">{inquiry.reply_email ?? <span className="text-zinc-500 dark:text-zinc-400">{t('devInquiries.noReplyTo')}</span>}</dd>
        <dt className="text-zinc-500 dark:text-zinc-400">{t('devInquiries.account')}</dt>
        <dd className="break-all font-mono">{inquiry.user_id ?? <span className="font-sans text-zinc-500 dark:text-zinc-400">{t('devInquiries.guest')}</span>}</dd>
      </dl>
      <details className="mt-2">
        <summary className="press-dim cursor-pointer text-xs font-medium text-zinc-600 dark:text-zinc-300">{t('devInquiries.context')}</summary>
        <div className="mt-1.5"><ContextList context={inquiry.context} /></div>
      </details>
      <label className="mt-3 block text-xs font-medium text-zinc-600 dark:text-zinc-300">{t('devInquiries.note')}
        <textarea rows={2} maxLength={4000} value={note} disabled={busy}
          onChange={(event) => { setNote(event.target.value); setNoteState('idle'); }} className={`${TEXTAREA} mt-1 font-normal`} />
      </label>
      <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
        <span role="status" className={`mr-auto min-w-0 truncate text-xs ${failed || noteState === 'failed' ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-500 dark:text-zinc-400'}`}>
          {failed || noteState === 'failed' ? t('devInquiries.changeFailed') : noteState === 'saved' ? t('devInquiries.noteSaved') : ''}
        </span>
        {note.trim() !== savedNote && (
          <button type="button" disabled={busy} onClick={() => void saveNote()} className={buttonClass('ghost', 'sm')}>{t('devInquiries.saveNote')}</button>
        )}
        <CopyButton text={inquiryText(inquiry)} label={t('devInquiries.copy')} />
        {mailto && <a href={mailto} data-ui="DevInquiries.reply" className={buttonClass('ghost', 'sm')}>{t('devInquiries.reply')}</a>}
        <button type="button" disabled={busy} onClick={() => void change()} className={buttonClass(status === 'open' ? 'ghostAccent' : 'ghost', 'sm')}>
          {t(status === 'open' ? 'devInquiries.markDone' : 'devInquiries.reopen')}
        </button>
      </div>
    </li>
  );
}

export function DevInquiries() {
  const { t } = useT();
  const router = useRouter();
  const { userId } = usePersistence();
  const { developer, known } = useDevMode();
  const [status, setStatus] = useState<InquiryStatus>('open');
  const [attempt, setAttempt] = useState(0);
  // Inquiries marked done or opened again here, which leave the list they were in.
  const [moved, setMoved] = useState<Readonly<Record<string, InquiryStatus>>>({});
  const key = `${userId}:${status}:${attempt}`;
  const [result, setResult] = useState<{ key: string; inquiries: Inquiry[] | null } | null>(null);

  useEffect(() => {
    if (known && !developer) router.replace('/');
  }, [known, developer, router]);

  useEffect(() => {
    if (!developer) return;
    let live = true;
    listInquiries(status).then(
      (inquiries) => { if (live) setResult({ key, inquiries }); },
      (error: unknown) => {
        console.warn('Inquiries were not loaded', error);
        if (live) setResult({ key, inquiries: null });
      },
    );
    return () => { live = false; };
  }, [developer, status, key]);

  if (!developer) return null;
  const loaded = result?.key === key ? result : null;
  const inquiries = loaded?.inquiries?.filter((inquiry) => (moved[inquiry.id] ?? inquiry.status) === status) ?? [];
  return (
    <div data-ui="DevInquiries" data-replay-block className="mx-auto w-full max-w-2xl space-y-3">
      <Segmented label={t('devInquiries.show')} value={status} onChange={setStatus}
        options={[{ value: 'open', label: t('devInquiries.open') }, { value: 'done', label: t('devInquiries.done') }]} />
      {!loaded ? (
        <LoaderArea page loader="size-6 text-[#43bd89]" delayed />
      ) : loaded.inquiries === null ? (
        <div role="alert">
          <p className="text-sm text-zinc-600 dark:text-zinc-300">{t('devInquiries.loadFailed')}</p>
          <button type="button" onClick={() => setAttempt(attempt + 1)} className={`${buttonClass('secondary', 'sm')} mt-2`}>{t('devInquiries.retry')}</button>
        </div>
      ) : inquiries.length === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">{t('devInquiries.empty')}</p>
      ) : (
        <ul className="space-y-2">
          {inquiries.map((inquiry) => (
            <InquiryRow key={inquiry.id} inquiry={inquiry} status={status}
              onMoved={(next) => setMoved((current) => ({ ...current, [inquiry.id]: next }))} />
          ))}
        </ul>
      )}
      {loaded?.inquiries?.length === INQUIRIES_PAGE && <p className="text-xs text-zinc-500 dark:text-zinc-400">{t('devInquiries.more', { count: INQUIRIES_PAGE })}</p>}
    </div>
  );
}
