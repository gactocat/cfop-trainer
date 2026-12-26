'use client';

import { useRouter } from '@/hooks/useAppNavigation';
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { useDevMode } from '@/hooks/useDevMode';
import { useLocale } from '@/hooks/useLocale';
import { makeTranslator, useT } from '@/hooks/useT';
import { HELP, HELP_IDS, helpKey, type HelpId } from '@/i18n/help';
import { LOCALE_LABELS, LOCALES } from '@/i18n/locales';
import type { MessageKey } from '@/i18n/messages';
import { getLanguagesHere, subscribeWords, wantWords } from '@/i18n/words';
import { COMMENT_MAX, saveDevNote } from '@/lib/dev-mode/dev-notes';
import { elementTarget } from '@/lib/dev-mode/note-target';
import { isNativeApp } from '@/lib/native';
import { HELP_BUBBLE, HelpBody, helpText } from './HelpText';
import { buttonClass, CARD, TEXTAREA } from './ui';

// Developer mode's list of help texts (/help-texts): every (i) in the app,
// from i18n/help.ts, with where it is and its text in each language as the
// bubble shows it. "Request a change" saves a developer note on the text
// (target.kind 'help', with the message's key and file), which is passed on
// to the webhook like any other note.

const PAGE = '/help-texts';
// Every id's first part has its group (a Record over them), so none is left out.
type Group = HelpId extends `${infer G}.${string}` ? G : never;
const GROUPS: Record<Group, MessageKey> = {
  list: 'helpTexts.group.list',
  case: 'helpTexts.group.case',
  practice: 'helpTexts.group.practice',
  solve: 'helpTexts.group.solve',
  stats: 'helpTexts.group.stats',
  smartCube: 'helpTexts.group.smartCube',
  dev: 'helpTexts.group.dev',
};

function RequestForm({ id, onSaved, onCancel }: { id: HelpId; onSaved: () => void; onCancel: () => void }) {
  const { t } = useT();
  const { locale } = useLocale();
  const form = useRef<HTMLFormElement>(null);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const text = comment.trim();
    const entry = form.current?.closest('[data-ui="HelpTexts.entry"]');
    if (!text || saving || !entry) return;
    setSaving(true);
    setFailed(false);
    try {
      await saveDevNote({
        id: crypto.randomUUID(), page: PAGE,
        viewport: { width: window.innerWidth, height: window.innerHeight, devicePixelRatio: window.devicePixelRatio || 1 },
        theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light', locale,
        appVersion: process.env.NEXT_PUBLIC_APP_VERSION || 'unknown', platform: isNativeApp() ? 'ios' : 'web',
        target: {
          ...elementTarget(entry), kind: 'help',
          help: {
            key: helpKey(id), file: 'src/i18n/messages.en.ts', screen: HELP[id].screen, ui: HELP[id].ui,
            en: makeTranslator('en').t(helpKey(id)), ja: makeTranslator('ja').t(helpKey(id)),
          },
        },
        comment: text, screenshot: null,
      });
      onSaved();
    } catch (error) {
      console.warn('Help text note was not saved', error);
      setFailed(true);
      setSaving(false);
    }
  };
  return (
    <form ref={form} onSubmit={(event) => void save(event)} data-ui="HelpTexts.request" className="mt-3 space-y-2">
      <textarea value={comment} onChange={(event) => setComment(event.target.value)} rows={3} maxLength={COMMENT_MAX}
        aria-label={t('helpTexts.instruction')} placeholder={t('helpTexts.instruction')} autoFocus className={TEXTAREA} />
      <div className="flex items-center justify-end gap-2">
        <span role="status" className="mr-auto min-w-0 truncate text-xs text-rose-600 dark:text-rose-400">{failed ? t('devMode.saveFailed') : ''}</span>
        <button type="button" onClick={onCancel} disabled={saving} className={buttonClass('ghost', 'sm')}>{t('common.cancel')}</button>
        <button type="submit" disabled={saving || !comment.trim()} className={buttonClass('primary', 'sm')}>{t('common.save')}</button>
      </div>
    </form>
  );
}

function Entry({ id }: { id: HelpId }) {
  const { t } = useT();
  const [requesting, setRequesting] = useState(false);
  const [saved, setSaved] = useState(false);
  const entry = HELP[id];
  return (
    <li data-ui="HelpTexts.entry" data-help={id} className={`${CARD} px-4 py-3`}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <p className="break-all font-mono text-sm font-medium">{helpKey(id)}</p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">{entry.screen} · {entry.ui}</p>
        </div>
        {!requesting && (
          <span className="flex shrink-0 items-center gap-2">
            <span role="status" className="text-xs text-emerald-700 dark:text-emerald-300">{saved ? t('helpTexts.saved') : ''}</span>
            <button type="button" onClick={() => { setRequesting(true); setSaved(false); }} className={buttonClass('secondary', 'sm')}>
              {t('helpTexts.request')}
            </button>
          </span>
        )}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {LOCALES.map((locale) => (
          <div key={locale} lang={locale} className="min-w-0">
            <p className="mb-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">{LOCALE_LABELS[locale]}</p>
            <div className={`${HELP_BUBBLE} max-w-[22rem] shadow-none`}>
              <HelpBody text={helpText(makeTranslator(locale).t, id)} />
            </div>
          </div>
        ))}
      </div>
      <details className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
        <summary className="cursor-pointer select-none">{t('helpTexts.source')}</summary>
        {LOCALES.map((locale) => (
          <pre key={locale} lang={locale} className="mt-1 whitespace-pre-wrap break-words rounded-md bg-zinc-100 p-2 font-mono text-[11px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
            {makeTranslator(locale).t(helpKey(id))}
          </pre>
        ))}
      </details>
      {requesting && <RequestForm id={id} onCancel={() => setRequesting(false)} onSaved={() => { setRequesting(false); setSaved(true); }} />}
    </li>
  );
}

export function HelpTexts() {
  const { t } = useT();
  const router = useRouter();
  const { developer, known } = useDevMode();
  useEffect(() => {
    if (known && !developer) router.replace('/');
  }, [known, developer, router]);
  // Every language's words, drawn as they come.
  useSyncExternalStore(subscribeWords, getLanguagesHere, () => 1);
  useEffect(() => {
    if (!developer) return;
    const stops = LOCALES.map(wantWords);
    return () => stops.forEach((stop) => stop());
  }, [developer]);
  if (!developer) return null;
  return (
    <div data-ui="HelpTexts" className="mx-auto w-full max-w-3xl space-y-6">
      <p className="text-sm text-zinc-600 dark:text-zinc-300">{t('helpTexts.count', { count: HELP_IDS.length })}</p>
      {(Object.keys(GROUPS) as Group[]).map((group) => (
        <section key={group} aria-labelledby={`help-${group}`}>
          <h2 id={`help-${group}`} className="mb-2 px-1 text-sm font-semibold text-zinc-700 dark:text-zinc-300">
            {t(GROUPS[group])}
          </h2>
          <ul className="space-y-2">
            {HELP_IDS.filter((id) => id.startsWith(`${group}.`)).map((id) => <Entry key={id} id={id} />)}
          </ul>
        </section>
      ))}
    </div>
  );
}
