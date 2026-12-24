'use client';

import Link from '@/components/LocaleLink';
import { useSearchParams } from 'next/navigation';
import { useRouter } from '@/hooks/useAppNavigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useDevMode } from '@/hooks/useDevMode';
import { usePersistence } from '@/hooks/usePersistence';
import { useT } from '@/hooks/useT';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  listReleases, listReports, loadRelease, loadReport, ReportsError,
  type ReleaseDetail, type ReleaseSummary, type ReportDay, type ReportSummary,
} from '@/lib/reports/reports-client';
import { DayReport, ReleaseReport, releaseHref, Proposals, VerdictLabel } from './ReportContent';
import { buttonClass, CARD, ChevronIcon, LoaderArea, NeighbourIcon, Segmented, SettingsGroup } from './ui';

// The daily analytics reports and the release pages (/reports, a tab each;
// one day at /reports/day?date=YYYY-MM-DD, one release at
// /reports/release?slug=<slug>), for developers only (anyone else is sent to
// the top page), read through the website's /api/reports (docs/reports.md).
// A report or a release page in version 2 is data, drawn with the app's
// panels (ReportContent); an older one is its own HTML, shown in a sandboxed
// frame with no access to this page. A developer comments on either with a
// developer note. Website only: the iOS app has neither the pages nor the
// route.

export const reportDayHref = (date: string) => `/reports/day?date=${date}`;
export { releaseHref };
export const RELEASES_TAB_HREF = '/reports?tab=releases';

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
    <div role="alert">
      <p className="text-sm text-zinc-600 dark:text-zinc-300">{t('reports.loadFailed')}</p>
      <button type="button" onClick={retry} className={`${buttonClass('secondary', 'sm')} mt-2`}>{t('reports.retry')}</button>
    </div>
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
          <Link key={report.date} href={reportDayHref(report.date)} data-ui="Reports.day" className={ROW_LINK}>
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

const ROW_LINK = 'flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60';

// Newest first, under the day each came out.
function ReleaseList() {
  const { t } = useT();
  const formatDate = useReportDate();
  const { loaded, retry } = useDeveloperLoad<ReleaseSummary[]>('releases', listReleases);
  if (!loaded) return <LoaderArea page loader="size-6 text-[#43bd89]" delayed />;
  if (loaded.failed) return <LoadFailed retry={retry} />;
  if (loaded.value === null) return <NotReady />;
  if (loaded.value.length === 0) return <p className="text-sm text-zinc-500 dark:text-zinc-400">{t('reports.noReleases')}</p>;
  const days: { date: string; releases: ReleaseSummary[] }[] = [];
  for (const release of loaded.value) {
    const last = days[days.length - 1];
    if (last?.date === release.released) last.releases.push(release);
    else days.push({ date: release.released, releases: [release] });
  }
  return (
    <>
      {days.map((day) => (
        <section key={day.date || 'undated'} aria-label={day.date ? formatDate(day.date) : undefined}>
          {day.date && <h2 translate="no" className="mb-1.5 mt-1 px-1 text-xs font-semibold tabular-nums text-zinc-600 dark:text-zinc-300">{formatDate(day.date)}</h2>}
          <SettingsGroup className="overflow-hidden">
            {day.releases.map((release) => (
              <Link key={release.slug} href={releaseHref(release.slug)} data-ui="Reports.release" className={ROW_LINK}>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-medium">{release.title}</span>
                    {release.status && <VerdictLabel status={release.status} />}
                  </span>
                  {release.summary && <span className="mt-0.5 line-clamp-2 block text-xs text-zinc-600 dark:text-zinc-300">{release.summary}</span>}
                </span>
                <ChevronIcon className="size-4 shrink-0 text-zinc-400 dark:text-zinc-500" />
              </Link>
            ))}
          </SettingsGroup>
        </section>
      ))}
    </>
  );
}

type Tab = 'daily' | 'releases';

/** The reports' page: the daily reports or the releases, a tab each (`?tab=releases`). */
export function ReportsHome() {
  const { t } = useT();
  const tab: Tab = useSearchParams().get('tab') === 'releases' ? 'releases' : 'daily';
  const { developer } = useDeveloperGate();
  if (!developer) return null;
  return (
    <div data-ui="Reports" data-replay-block className="mx-auto w-full max-w-2xl space-y-3 text-pretty">
      <Segmented label={t('reports.tabs')} value={tab}
        onChange={(next) => {
          // The tab is the query alone, so the history entry is replaced in
          // place (Next.js keeps useSearchParams in step with it). Not
          // router.replace: after a load at ?tab=releases, Next.js 16.2 keeps
          // that URL as the bare path's canonical one, and a move to
          // '/reports' stays at ?tab=releases.
          if (next !== tab) window.history.replaceState(null, '', next === 'releases' ? RELEASES_TAB_HREF : '/reports');
        }}
        options={[{ value: 'daily', label: t('reports.daily') }, { value: 'releases', label: t('reports.releases') }]} />
      {tab === 'daily' ? <DailyList /> : <ReleaseList />}
    </div>
  );
}

// The report's own document, in a frame that may run its scripts in an
// origin of its own (no allow-same-origin: it cannot reach this page, its
// storage or the account). A small script added to it tells its height, so
// the frame grows to it instead of scrolling inside the page; its links
// open in a new tab.
const FRAME_SCRIPT = '<base target="_blank"><script>(function(){var h=0;function post(){var n=Math.ceil(document.documentElement.getBoundingClientRect().height);if(n!==h){h=n;parent.postMessage({cfopReportHeight:n},"*");}}addEventListener("load",post);if(window.ResizeObserver)new ResizeObserver(post).observe(document.documentElement);post();})();</script>';
// The app's theme and a margin, given to the report's own colours: its CSS
// reads them from variables (with white stand-ins), which are set here first.
const frameStyle = (dark: boolean) => {
  const [background, foreground, card, border, muted, mutedText, accent] = dark
    ? ['#18181b', '#e4e4e7', '#101012', '#27272a', '#27272a', '#a1a1aa', '#43bd89']
    : ['#ffffff', '#27272a', '#fafafa', '#e4e4e7', '#f4f4f5', '#71717a', '#059669'];
  return `<style>:root{color-scheme:${dark ? 'dark' : 'light'};--background:${background};--foreground:${foreground};--card:${card};--card-foreground:${foreground};--border:${border};--muted:${muted};--muted-foreground:${mutedText};--chart-1:${accent};--radius:10px}`
    + `html,body{background:${background}!important;color:${foreground}!important}body{margin:0!important;padding:16px!important;font-family:system-ui,-apple-system,sans-serif}@media (min-width:640px){body{padding:20px 24px!important}}a{color:${accent}}</style>`;
};
const framed = (html: string, dark: boolean) => {
  const added = `${frameStyle(dark)}${FRAME_SCRIPT}`;
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (head) => `${head}${added}`) : `${added}${html}`;
};

function ReportFrame({ html, title }: { html: string; title: string }) {
  const { dark } = useColorTheme();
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
    <div data-ui="Reports.frame" className={`${CARD} overflow-hidden`}>
      <iframe ref={ref} title={title} srcDoc={framed(html, dark)} sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
        referrerPolicy="no-referrer" className="block w-full" style={{ height }} />
    </div>
  );
}

function DayNav({ report }: { report: ReportDay }) {
  const { t } = useT();
  const formatDate = useReportDate();
  const link = (date: string | null, label: string, side: 'previous' | 'next') => (date ? (
    <Link href={reportDayHref(date)} replace data-ui={`Reports.${side}`} aria-label={`${label}: ${formatDate(date)}`}
      className={`${buttonClass('secondary', 'sm')} gap-1`}>
      {side === 'previous' && <NeighbourIcon side={side} className="size-4" />}
      {label}
      {side === 'next' && <NeighbourIcon side={side} className="size-4" />}
    </Link>
  ) : (
    <span aria-disabled className={`${buttonClass('secondary', 'sm')} pointer-events-none gap-1 opacity-40`}>
      {side === 'previous' && <NeighbourIcon side={side} className="size-4" />}
      {label}
      {side === 'next' && <NeighbourIcon side={side} className="size-4" />}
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
        {report.content ? <DayReport report={report} content={report.content} /> : (
          <>
            {report.html !== null
              ? <ReportFrame html={report.html} title={t('reports.frameTitle', { date: formatDate(report.date) })} />
              : <p className="text-sm text-zinc-500 dark:text-zinc-400">{t('reports.noHtml')}</p>}
            <Proposals proposals={report.proposals} />
          </>
        )}
      </>
    );
  }
  // As wide as a version 2 report's panels need on a wide screen; an older one's page reads best narrower.
  const wide = loaded && !loaded.failed && loaded.value?.content ? 'lg:max-w-6xl' : 'lg:max-w-4xl';
  return <div data-ui="ReportDay" data-replay-block className={`mx-auto w-full max-w-2xl space-y-3 text-pretty sm:space-y-4 ${wide}`}>{content}</div>;
}
export function ReleaseView() {
  const { t } = useT();
  const formatDate = useReportDate();
  const slug = useSearchParams().get('slug') ?? '';
  const valid = /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(slug);
  const { developer, loaded, retry } = useDeveloperLoad<ReleaseDetail>(`release:${slug}`, () => (valid ? loadRelease(slug) : Promise.reject(new ReportsError(404))));
  if (!developer) return null;
  let content: ReactNode;
  if (!loaded) content = <LoaderArea page loader="size-6 text-[#43bd89]" delayed />;
  else if (loaded.failed && loaded.status === 404) content = <p className="text-sm text-zinc-500 dark:text-zinc-400">{t('reports.releaseNotFound')}</p>;
  else if (loaded.failed) content = <LoadFailed retry={retry} />;
  else if (loaded.value === null) content = <NotReady />;
  else {
    const release = loaded.value;
    content = (
      <>
        <header data-ui="Reports.header" className="max-w-3xl">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="text-lg font-semibold">{release.title}</h2>
            {release.status && <VerdictLabel status={release.status} />}
          </div>
          {release.released && <p translate="no" className="mt-0.5 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{t('reports.released', { date: formatDate(release.released) })}</p>}
          {release.summary && <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">{release.summary}</p>}
        </header>
        {release.content ? <ReleaseReport release={release} content={release.content} />
          : release.html !== null ? <ReportFrame html={release.html} title={release.title} />
            : <p className="text-sm text-zinc-500 dark:text-zinc-400">{t('reports.noHtml')}</p>}
      </>
    );
  }
  const shown = loaded && !loaded.failed ? loaded.value : null;
  return (
    <div data-ui="ReportRelease" id={shown ? `release-${shown.slug}` : undefined} data-replay-block
      className={`mx-auto w-full max-w-2xl space-y-3 text-pretty sm:space-y-4 ${shown?.content?.effect ? 'lg:max-w-5xl' : 'lg:max-w-3xl'}`}>
      {content}
    </div>
  );
}
