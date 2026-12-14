'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useDevMode } from '@/hooks/useDevMode';
import { usePersistence } from '@/hooks/usePersistence';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import {
  listFeatures, listReports, loadFeature, loadReport, REPLY_MAX, ReportsError, sendReply,
  type FeatureDetail, type FeatureStatus, type FeatureSummary, type ReportDay, type ReportReply, type ReportSummary,
} from '@/lib/reports/reports-client';
import { BusyLabel, buttonClass, CARD, ChevronIcon, LINK, LoaderArea, Segmented, SettingsGroup, TEXTAREA } from './ui';

// The daily analytics reports and the features' effect pages (/reports, a
// tab each; one day at /reports/day?date=YYYY-MM-DD, one feature at
// /reports/feature?slug=<slug>), for developers only (anyone else is sent to
// the top page), read through the website's /api/reports (docs/reports.md).
// A report or a feature's page is its own HTML, shown in a sandboxed frame
// with no access to this page, and under it the replies and a box to write
// one (a day has one for each proposal). Website only: the iOS app has
// neither the pages nor the route.

export const reportDayHref = (date: string) => `/reports/day?date=${date}`;
export const featureHref = (slug: string) => `/reports/feature?slug=${encodeURIComponent(slug)}`;
export const FEATURES_TAB_HREF = '/reports?tab=features';

type Loaded<T> = { key: string; value: T | null; failed: false } | { key: string; failed: true; status: number };

/** Whether the account is a developer's; anyone else is sent to the top page. */
function useDeveloperGate() {
  const router = useRouter();
  const { developer, known } = useDevMode();
  useEffect(() => {
    if (known && !developer) router.replace('/');
  }, [known, developer, router]);
  return { developer };
}

/** Loads `load()` for `key` once the account is a developer's; sends anyone else to the top page. */
function useDeveloperLoad<T>(key: string, load: () => Promise<T | null>) {
  const { userId } = usePersistence();
  const { developer } = useDeveloperGate();
  const [attempt, setAttempt] = useState(0);
  const fullKey = `${userId}:${key}:${attempt}`;
  const [result, setResult] = useState<Loaded<T> | null>(null);
  const loadRef = useRef(load);
  useEffect(() => { loadRef.current = load; });

  useEffect(() => {
    if (!developer) return;
    let live = true;
    loadRef.current().then(
      (value) => { if (live) setResult({ key: fullKey, value, failed: false }); },
      (error: unknown) => {
        console.warn('Reports were not loaded', error);
        if (live) setResult({ key: fullKey, failed: true, status: error instanceof ReportsError ? error.status : 0 });
      },
    );
    return () => { live = false; };
  }, [developer, fullKey]);

  return { developer, loaded: result?.key === fullKey ? result : null, retry: () => setAttempt((count) => count + 1) };
}

// A report's date in the reader's language, as the date it names (not shifted by the time zone).
function useReportDate() {
  const { intl } = useT();
  const format = new Intl.DateTimeFormat(intl, { dateStyle: 'medium', timeZone: 'UTC' });
  const weekday = new Intl.DateTimeFormat(intl, { weekday: 'short', timeZone: 'UTC' });
  return (date: string) => {
    const day = new Date(`${date}T00:00:00Z`);
    return Number.isNaN(day.getTime()) ? date : `${format.format(day)} (${weekday.format(day)})`;
  };
}

function NotReady() {
  const { t } = useT();
  return (
    <div data-ui="Reports.notReady" className={`${CARD} px-4 py-6 text-center`}>
      <p className="text-sm font-medium">{t('reports.notReady')}</p>
      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{t('reports.notReadyDetail')}</p>
    </div>
  );
}

function LoadFailed({ retry }: { retry: () => void }) {
  const { t } = useT();
  return (
    <p role="alert" className="text-sm text-zinc-600 dark:text-zinc-300">
      {t('reports.loadFailed')}{' '}
      <button type="button" onClick={retry} className={LINK}>{t('reports.retry')}</button>
    </p>
  );
}

function DailyList() {
  const { t } = useT();
  const formatDate = useReportDate();
  const { loaded, retry } = useDeveloperLoad<ReportSummary[]>('list', listReports);
  let content: ReactNode;
  if (!loaded) content = <LoaderArea page loader="size-6 text-[#43bd89]" delayed />;
  else if (loaded.failed) content = <LoadFailed retry={retry} />;
  else if (loaded.value === null) content = <NotReady />;
  else if (loaded.value.length === 0) content = <p className="text-sm text-zinc-500 dark:text-zinc-400">{t('reports.empty')}</p>;
  else {
    content = (
      <SettingsGroup className="overflow-hidden">
        {loaded.value.map((report) => (
          <Link key={report.date} href={reportDayHref(report.date)} data-ui="Reports.day"
            className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60">
            <span className="min-w-0 flex-1">
              <span translate="no" className="block text-sm font-medium tabular-nums">{formatDate(report.date)}</span>
              {report.summary && <span className="mt-0.5 line-clamp-2 block text-xs text-zinc-500 dark:text-zinc-400">{report.summary}</span>}
            </span>
            <ChevronIcon className="size-4 shrink-0 text-zinc-400 dark:text-zinc-500" />
          </Link>
        ))}
      </SettingsGroup>
    );
  }
  return content;
}

const STATUS_LOOK: Record<FeatureStatus, string> = {
  measuring: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200',
  effective: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200',
  no_change: 'bg-zinc-200/80 text-zinc-700 dark:bg-zinc-700/60 dark:text-zinc-200',
  inconclusive: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200',
};

/** A feature's verdict as a small label: measuring, effective, no change or inconclusive. */
function FeatureStatusLabel({ status }: { status: FeatureStatus }) {
  const { t } = useT();
  return (
    <span data-ui="Reports.status" className={`inline-flex h-[18px] shrink-0 items-center whitespace-nowrap rounded px-1.5 text-[11px] font-medium leading-none ${STATUS_LOOK[status]}`}>
      {t(`reports.status.${status}` as MessageKey)}
    </span>
  );
}

function FeatureRows({ features }: { features: FeatureSummary[] }) {
  const { t } = useT();
  const formatDate = useReportDate();
  return (
    <SettingsGroup className="overflow-hidden">
      {features.map((feature) => (
        <Link key={feature.slug} href={featureHref(feature.slug)} data-ui="Reports.feature"
          className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60">
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-sm font-medium">{feature.title}</span>
              <FeatureStatusLabel status={feature.status} />
            </span>
            {feature.released && <span translate="no" className="mt-0.5 block text-xs text-zinc-500 tabular-nums dark:text-zinc-400">{t('reports.released', { date: formatDate(feature.released) })}</span>}
            {feature.summary && <span className="mt-0.5 line-clamp-2 block text-xs text-zinc-600 dark:text-zinc-300">{feature.summary}</span>}
          </span>
          <ChevronIcon className="size-4 shrink-0 text-zinc-400 dark:text-zinc-500" />
        </Link>
      ))}
    </SettingsGroup>
  );
}

// Open features first, closed ones under them.
function FeatureList() {
  const { t } = useT();
  const { loaded, retry } = useDeveloperLoad<FeatureSummary[]>('features', listFeatures);
  if (!loaded) return <LoaderArea page loader="size-6 text-[#43bd89]" delayed />;
  if (loaded.failed) return <LoadFailed retry={retry} />;
  if (loaded.value === null) return <NotReady />;
  if (loaded.value.length === 0) return <p className="text-sm text-zinc-500 dark:text-zinc-400">{t('reports.noFeatures')}</p>;
  const open = loaded.value.filter((feature) => !feature.closed);
  const closed = loaded.value.filter((feature) => feature.closed);
  return (
    <>
      {[['open', open], ['closed', closed]].map(([group, features]) => (features as FeatureSummary[]).length > 0 && (
        <section key={group as string} aria-labelledby={`features-${group}`}>
          <h2 id={`features-${group}`} className="mb-2 px-1 text-sm font-semibold text-zinc-700 dark:text-zinc-300">{t(`reports.${group}` as MessageKey)}</h2>
          <FeatureRows features={features as FeatureSummary[]} />
        </section>
      ))}
    </>
  );
}

type Tab = 'daily' | 'features';

/** The reports' page: the daily reports or the features, a tab each (`?tab=features`). */
export function ReportsHome() {
  const { t } = useT();
  const router = useRouter();
  const tab: Tab = useSearchParams().get('tab') === 'features' ? 'features' : 'daily';
  const { developer } = useDeveloperGate();
  if (!developer) return null;
  return (
    <div data-ui="Reports" data-replay-block className="mx-auto w-full max-w-2xl space-y-3">
      <Segmented label={t('reports.tabs')} value={tab}
        onChange={(next) => router.replace(next === 'features' ? FEATURES_TAB_HREF : '/reports', { scroll: false })}
        options={[{ value: 'daily', label: t('reports.daily') }, { value: 'features', label: t('reports.features') }]} />
      {tab === 'daily' ? <DailyList /> : <FeatureList />}
    </div>
  );
}

// The report's own document, in a frame that may run its scripts in an
// origin of its own (no allow-same-origin: it cannot reach this page, its
// storage or the account). A small script added to it tells its height, so
// the frame grows to it instead of scrolling inside the page; its links
// open in a new tab.
const FRAME_SCRIPT = '<base target="_blank"><script>(function(){var h=0;function post(){var n=Math.ceil(document.documentElement.getBoundingClientRect().height);if(n!==h){h=n;parent.postMessage({cfopReportHeight:n},"*");}}addEventListener("load",post);if(window.ResizeObserver)new ResizeObserver(post).observe(document.documentElement);post();})();</script>';
const framed = (html: string) => (/<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (head) => `${head}${FRAME_SCRIPT}`) : `${FRAME_SCRIPT}${html}`);

function ReportFrame({ html, title }: { html: string; title: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(480);
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== ref.current?.contentWindow) return;
      const next = (event.data as { cfopReportHeight?: unknown } | null)?.cfopReportHeight;
      if (typeof next === 'number' && Number.isFinite(next)) setHeight(Math.min(Math.max(Math.ceil(next), 120), 40000));
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  return (
    <div data-ui="Reports.frame" className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800">
      <iframe ref={ref} title={title} srcDoc={framed(html)} sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
        referrerPolicy="no-referrer" className="block w-full" style={{ height }} />
    </div>
  );
}

/** A proposal's or a feature's replies, oldest first, and a box to write one (`targetId`: the proposal's id, or feature-<slug>). */
function Replies({ targetId, initial }: { targetId: string; initial: ReportReply[] }) {
  const { t, intl } = useT();
  const [replies, setReplies] = useState<ReportReply[]>(initial);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<'idle' | 'sent' | 'failed' | 'notReady'>('idle');
  const format = new Intl.DateTimeFormat(intl, { dateStyle: 'medium', timeStyle: 'short' });
  const send = async () => {
    const body = draft.trim();
    if (!body) return;
    setBusy(true);
    setState('idle');
    try {
      const reply = await sendReply(targetId, body);
      if (reply) {
        setReplies((current) => [...current, reply]);
        setDraft('');
        setState('sent');
      } else {
        setState('notReady');
      }
    } catch (error) {
      console.warn('The reply was not sent', error);
      setState('failed');
    }
    setBusy(false);
  };
  return (
    <div data-ui="Reports.replies">
      <h3 className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">{t('reports.replies')}</h3>
      {replies.length === 0 ? (
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{t('reports.noReplies')}</p>
      ) : (
        <ul className="mt-1.5 space-y-1.5">
          {replies.map((reply) => (
            <li key={reply.created_at} data-ui="Reports.reply" className="rounded-lg bg-surface-inset px-3 py-2">
              <p className="text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">{format.format(new Date(reply.created_at))}</p>
              <p className="mt-0.5 whitespace-pre-wrap break-words text-sm">{reply.body}</p>
            </li>
          ))}
        </ul>
      )}
      <label className="mt-3 block text-xs font-medium text-zinc-600 dark:text-zinc-300">{t('reports.reply')}
        <textarea rows={3} maxLength={REPLY_MAX} value={draft} disabled={busy} data-ui="Reports.replyText"
          onChange={(event) => { setDraft(event.target.value); setState('idle'); }} className={`${TEXTAREA} mt-1 font-normal`} />
      </label>
      <div className="mt-2 flex items-center justify-end gap-3">
        <span role="status" className={`mr-auto min-w-0 truncate text-xs ${state === 'failed' ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-500 dark:text-zinc-400'}`}>
          {state === 'failed' ? t('reports.sendFailed') : state === 'sent' ? t('reports.sent') : state === 'notReady' ? t('reports.notReady')
            : draft.length > REPLY_MAX * 0.9 ? `${draft.length} / ${REPLY_MAX}` : ''}
        </span>
        <button type="button" data-ui="Reports.send" disabled={busy || !draft.trim()} onClick={() => void send()} className={buttonClass('primary', 'sm')}>
          <BusyLabel busy={busy}>{t('reports.send')}</BusyLabel>
        </button>
      </div>
    </div>
  );
}

function DayNav({ report }: { report: ReportDay }) {
  const { t } = useT();
  const formatDate = useReportDate();
  const link = (date: string | null, label: string, side: 'previous' | 'next') => (date ? (
    <Link href={reportDayHref(date)} replace data-ui={`Reports.${side}`} aria-label={`${label}: ${formatDate(date)}`}
      className={`${buttonClass('secondary', 'sm')} gap-1`}>
      {side === 'previous' && <ChevronIcon className="size-4 rotate-180" />}
      {label}
      {side === 'next' && <ChevronIcon className="size-4" />}
    </Link>
  ) : (
    <span aria-disabled className={`${buttonClass('secondary', 'sm')} pointer-events-none gap-1 opacity-40`}>
      {side === 'previous' && <ChevronIcon className="size-4 rotate-180" />}
      {label}
      {side === 'next' && <ChevronIcon className="size-4" />}
    </span>
  ));
  return (
    <nav data-ui="Reports.nav" aria-label={t('reports.title')} className="flex items-center justify-between gap-2">
      {link(report.previous, t('reports.previous'), 'previous')}
      {link(report.next, t('reports.next'), 'next')}
    </nav>
  );
}

export function ReportDayView() {
  const { t, intl } = useT();
  const formatDate = useReportDate();
  const date = useSearchParams().get('date') ?? '';
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const { developer, loaded, retry } = useDeveloperLoad<ReportDay>(`day:${date}`, () => (valid ? loadReport(date) : Promise.reject(new ReportsError(404))));
  if (!developer) return null;
  let content: ReactNode;
  if (!loaded) content = <LoaderArea page loader="size-6 text-[#43bd89]" delayed />;
  else if (loaded.failed && loaded.status === 404) content = <p className="text-sm text-zinc-500 dark:text-zinc-400">{t('reports.notFound')}</p>;
  else if (loaded.failed) content = <LoadFailed retry={retry} />;
  else if (loaded.value === null) content = <NotReady />;
  else {
    const report = loaded.value;
    const generated = report.generated_at ? new Date(report.generated_at) : null;
    content = (
      <>
        <DayNav report={report} />
        <header data-ui="Reports.header">
          <h2 translate="no" className="text-lg font-semibold tabular-nums">{formatDate(report.date)}</h2>
          {report.summary && <p className="mt-0.5 text-sm text-zinc-600 dark:text-zinc-300">{report.summary}</p>}
          {generated && !Number.isNaN(generated.getTime()) && (
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              {t('reports.generated', { when: new Intl.DateTimeFormat(intl, { dateStyle: 'medium', timeStyle: 'short' }).format(generated) })}
            </p>
          )}
        </header>
        {report.features.length > 0 && (
          <section data-ui="Reports.dayFeatures" aria-labelledby="report-features">
            <h2 id="report-features" className="mb-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-300">{t('reports.dayFeatures')}</h2>
            <ul className="flex flex-wrap gap-1.5">
              {report.features.map((feature) => (
                <li key={feature.slug}>
                  <Link href={featureHref(feature.slug)} data-ui="Reports.dayFeature"
                    className={`${buttonClass('secondary', 'sm')} gap-2`}>
                    {feature.title}
                    <FeatureStatusLabel status={feature.status} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {report.html !== null
          ? <ReportFrame html={report.html} title={t('reports.frameTitle', { date: formatDate(report.date) })} />
          : <p className="text-sm text-zinc-500 dark:text-zinc-400">{t('reports.noHtml')}</p>}
        <section aria-labelledby="report-proposals" className="pt-2">
          <h2 id="report-proposals" className="mb-2 px-1 text-sm font-semibold text-zinc-700 dark:text-zinc-300">{t('reports.proposals')}</h2>
          {report.proposals.length === 0
            ? <p className="px-1 text-sm text-zinc-500 dark:text-zinc-400">{t('reports.noProposals')}</p>
            : (
              <ul className="space-y-2">
                {report.proposals.map((proposal, index) => (
                  <li key={proposal.id} data-ui="Reports.proposal" className={`${CARD} space-y-3 px-4 py-3`} aria-labelledby={`proposal-${proposal.id}`}>
                    <p id={`proposal-${proposal.id}`} className="text-sm font-medium">
                      <span className="mr-1.5 text-zinc-500 tabular-nums dark:text-zinc-400">{index + 1}.</span>{proposal.title}
                    </p>
                    <Replies targetId={proposal.id} initial={proposal.replies} />
                  </li>
                ))}
              </ul>
            )}
        </section>
      </>
    );
  }
  return <div data-ui="ReportDay" data-replay-block className="mx-auto w-full max-w-2xl space-y-3">{content}</div>;
}

export function FeatureView() {
  const { t, intl } = useT();
  const formatDate = useReportDate();
  const slug = useSearchParams().get('slug') ?? '';
  const valid = /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(slug);
  const { developer, loaded, retry } = useDeveloperLoad<FeatureDetail>(`feature:${slug}`, () => (valid ? loadFeature(slug) : Promise.reject(new ReportsError(404))));
  if (!developer) return null;
  let content: ReactNode;
  if (!loaded) content = <LoaderArea page loader="size-6 text-[#43bd89]" delayed />;
  else if (loaded.failed && loaded.status === 404) content = <p className="text-sm text-zinc-500 dark:text-zinc-400">{t('reports.featureNotFound')}</p>;
  else if (loaded.failed) content = <LoadFailed retry={retry} />;
  else if (loaded.value === null) content = <NotReady />;
  else {
    const feature = loaded.value;
    const updated = feature.updated_at ? new Date(feature.updated_at) : null;
    content = (
      <>
        <header data-ui="Reports.header">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="text-lg font-semibold">{feature.title}</h2>
            <FeatureStatusLabel status={feature.status} />
            {feature.closed && <span className="text-xs text-zinc-500 dark:text-zinc-400">{t('reports.closed')}</span>}
          </div>
          {feature.summary && <p className="mt-0.5 text-sm text-zinc-600 dark:text-zinc-300">{feature.summary}</p>}
          <p className="mt-0.5 text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
            {[
              feature.released && t('reports.released', { date: formatDate(feature.released) }),
              updated && !Number.isNaN(updated.getTime()) && t('reports.updated', { when: new Intl.DateTimeFormat(intl, { dateStyle: 'medium', timeStyle: 'short' }).format(updated) }),
            ].filter(Boolean).join(' · ')}
          </p>
        </header>
        {feature.html !== null
          ? <ReportFrame html={feature.html} title={feature.title} />
          : <p className="text-sm text-zinc-500 dark:text-zinc-400">{t('reports.noHtml')}</p>}
        <section data-ui="Reports.featureReplies" className={`${CARD} px-4 py-3`}>
          <Replies key={feature.slug} targetId={`feature-${feature.slug}`} initial={feature.replies} />
        </section>
      </>
    );
  }
  return <div data-ui="ReportFeature" data-replay-block className="mx-auto w-full max-w-2xl space-y-3">{content}</div>;
}
