'use client';

import Link from '@/components/LocaleLink';
import { useRouter } from '@/hooks/useAppNavigation';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useDevMode } from '@/hooks/useDevMode';
import { useSampleChoice } from '@/hooks/useSampleChoice';
import { useSmartCube } from '@/hooks/useSmartCube';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import {
  EVALUATION_PREVIEWS, getEvalPreviewServerSnapshot, getEvalPreviewSnapshot, setEvalPreview, subscribeEvalPreview, TIME_PERCENTS,
  type EvaluationPreview,
} from '@/lib/dev-mode/dev-mode-settings';
import { disconnect } from '@/lib/smart-cube-store';
import { connectTestCube } from '@/lib/test-cube-store';
import { AppModal } from './AppModal';
import { SampleIcon } from './SampleSwitch';
import { BusyLabel, buttonClass, ChevronIcon, Icon, Select, SettingRow, SettingsGroup, Slider, StopwatchIcon, Switch } from './ui';

// The admin console (/console), for the accounts the database lists as
// developers only (others are sent to the top page): the app's developer
// tools, and links to the services the app runs on. Every link here is a
// public URL of a dashboard that asks for its own sign-in; never put a key,
// token, webhook URL or address here (the repository is public).

// Developer mode's rows: code for the mode itself, a sticky note for the notes,
// a book for the help texts, a signal for the cube monitor, a flask for the cube made in software (not the
// smart cube's own box), and an arrow turning back for the reset.
const DEV_MODE_ICON = <Icon><path d="m16 18 6-6-6-6M8 6l-6 6 6 6" /></Icon>;
const DEV_NOTES_ICON = <Icon><path d="M15.5 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5z" /><path d="M15 3v6h6" /></Icon>;
const HELP_TEXTS_ICON = <Icon><path d="M12 7v14" /><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" /></Icon>;
const DEV_CUBE_ICON = (
  <Icon>
    <path d="M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2" />
    <path d="M6.453 15h11.094M8.5 2h7" />
  </Icon>
);
// A line of a signal for the cube monitor.
const VIDEO_ICON = <Icon><path d="m16 13 5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4L16 11" /><rect x="2" y="6" width="14" height="12" rx="2" /></Icon>;
const CUBE_MONITOR_ICON = <Icon><path d="M22 12h-4l-3 9L9 3l-3 9H2" /></Icon>;
// A tray for the inquiries the contact form brings.
const INQUIRIES_ICON = <Icon><path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" /></Icon>;
// A line rising over a page for the daily reports.
const REPORTS_ICON = <Icon><path d="M3 3v18h18" /><path d="m7 15 4-4 3 3 6-6" /></Icon>;
// The reports are read through the website's server; the iOS app has none, so it does not show them.
const SHOW_REPORTS = process.env.NEXT_PUBLIC_NATIVE_APP !== '1';
const RESET_ICON = <Icon><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /></Icon>;
// A link row's icon, drawn as SettingRow and DialogRow draw theirs.
const rowIcon = (icon: ReactNode) => <span className="shrink-0 text-zinc-500 dark:text-zinc-400">{icon}</span>;

// Reset everything (reset-everything.ts): signed in, the account's solves and
// document are deleted and it is signed out; everything on this device goes.
// Asked again in a dialog, then the top page loads again as for a first
// visitor.
function ResetEverything() {
  const { t } = useT();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const reset = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const { resetEverything } = await import('@/lib/dev-mode/reset-everything');
      await resetEverything();
    } catch {
      // The account could not be emptied; nothing on this device was deleted.
      setBusy(false);
      setFailed(true);
      return;
    }
    window.location.replace('/');
  };
  return (
    <SettingRow icon={RESET_ICON} label={t('devMode.reset')} info="dev.reset">
      <button type="button" data-ui="DevModeSettings.reset" className={buttonClass('danger', 'sm')} onClick={() => { setFailed(false); setAsking(true); }}>
        {t('devMode.reset.action')}
      </button>
      {asking && (
        <AppModal title={t('devMode.reset.confirmTitle')} onClose={() => { if (!busy) setAsking(false); }}>
          {failed
            ? <p role="alert" className="text-sm text-red-600 dark:text-red-400">{t('devMode.reset.failed')}</p>
            : <p className="text-sm text-zinc-600 dark:text-zinc-300">{t('devMode.reset.confirmBody')}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" disabled={busy} onClick={() => setAsking(false)} className={buttonClass('secondary')}>{t('common.cancel')}</button>
            <button data-ui="DevModeSettings.resetConfirm" type="button" disabled={busy} className={buttonClass('danger')} onClick={() => void reset()}>
              <BusyLabel busy={busy}>{t('devMode.reset.action')}</BusyLabel>
            </button>
          </div>
        </AppModal>
      )}
    </SettingRow>
  );
}

type OpenCounts = { notes: number | null; inquiries: number | null };

// How many developer notes and inquiries are still open, read under the
// tables' policies (developers only) each time the console is shown, so a
// note or inquiry marked done on its page is counted out on the way back. A
// count that cannot be read is null and shows nothing.
function useOpenCounts(): OpenCounts {
  const [counts, setCounts] = useState<OpenCounts>({ notes: null, inquiries: null });
  useEffect(() => {
    let live = true;
    const read = () => {
      const settle = (key: keyof OpenCounts) => (promise: Promise<number>) => promise.then(
        (count) => { if (live) setCounts((was) => ({ ...was, [key]: count })); },
        () => { if (live) setCounts((was) => ({ ...was, [key]: null })); },
      );
      settle('notes')(import('@/lib/dev-mode/dev-notes').then((m) => m.countOpenDevNotes()));
      settle('inquiries')(import('@/lib/inquiry/dev-inquiries').then((m) => m.countOpenInquiries()));
    };
    read();
    const onVisible = () => { if (document.visibilityState === 'visible') read(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { live = false; document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  return counts;
}

// A link row's count of what is still open, at its right end before the
// chevron as the iOS settings place a badge: a quiet pill, none at 0.
function OpenCount({ count }: { count: number | null }) {
  const { tn } = useT();
  if (!count) return null;
  return (
    <span data-ui="DevModeSettings.openCount" className="shrink-0">
      <span aria-hidden translate="no" className="block min-w-6 rounded-full bg-zinc-200 px-2 text-center text-xs leading-6 font-semibold tabular-nums text-zinc-700 dark:bg-zinc-700 dark:text-zinc-100">
        {count}
      </span>
      <span className="sr-only">{tn('console.openCount', count)}</span>
    </span>
  );
}

// Developer mode: on or off on this device, the notes written with it, the
// inquiries, the daily reports (website only), the help texts and, while it is on, the cube monitor and the
// developer cube (a smart cube made in software; its panel turns it).
// Turning developer mode off disconnects the cube
// (DevMode). While it is on, recognition and execution can each be shown
// scaled for screenshots (shown-time.ts); off, times show as measured.
function DevModeSettings() {
  const { t, locale } = useT();
  const { enabled, setEnabled, timePercents, setTimePercent } = useDevMode();
  const cube = useSmartCube();
  const devCube = cube.virtual && cube.status !== 'idle';
  const open = useOpenCounts();
  return (
    <SettingsGroup className="overflow-hidden">
      <SettingRow icon={DEV_MODE_ICON} label={t('devMode.title')}>
        {(labelId) => <Switch checked={enabled} onChange={setEnabled} labelledBy={labelId} />}
      </SettingRow>
      <Link href="/dev-notes" data-ui="DevModeSettings.notes"
        className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60">
        {rowIcon(DEV_NOTES_ICON)}
        <span className="min-w-0 flex-1 text-sm font-medium">{t('devNotes.title')}</span>
        <OpenCount count={open.notes} />
        <ChevronIcon className="size-4 text-zinc-400 dark:text-zinc-500" />
      </Link>
      <Link href="/inquiries" data-ui="DevModeSettings.inquiries"
        className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60">
        {rowIcon(INQUIRIES_ICON)}
        <span className="min-w-0 flex-1 text-sm font-medium">{t('devInquiries.title')}</span>
        <OpenCount count={open.inquiries} />
        <ChevronIcon className="size-4 text-zinc-400 dark:text-zinc-500" />
      </Link>
      {SHOW_REPORTS && (
        <Link href="/reports" data-ui="DevModeSettings.reports"
          className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60">
          {rowIcon(REPORTS_ICON)}
          <span className="min-w-0 flex-1 text-sm font-medium">{t('reports.title')}</span>
          <ChevronIcon className="size-4 text-zinc-400 dark:text-zinc-500" />
        </Link>
      )}
      <Link href="/help-texts" data-ui="DevModeSettings.helpTexts"
        className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60">
        {rowIcon(HELP_TEXTS_ICON)}
        <span className="min-w-0 flex-1 text-sm font-medium">{t('helpTexts.title')}</span>
        <ChevronIcon className="size-4 text-zinc-400 dark:text-zinc-500" />
      </Link>
      {enabled && (
        <Link href="/cube-monitor" data-ui="DevModeSettings.cubeMonitor"
          className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60">
          {rowIcon(CUBE_MONITOR_ICON)}
          <span className="min-w-0 flex-1 text-sm font-medium">{t('cubeMonitor.title')}</span>
          <ChevronIcon className="size-4 text-zinc-400 dark:text-zinc-500" />
        </Link>
      )}
      {/* Only in an app built with the video reader's networks (docs/video-solve.md); all but the video's solves in Japanese only. */}
      {enabled && process.env.NEXT_PUBLIC_VIDEO_READER === '1' && ([['/camera-solve', 'カメラで解く'], ['/video-solve', locale === 'ja' ? '動画から読む' : 'Read a video'], ['/video-frames', '動画のコマ']] as const).map(([href, name]) => (
        <Link key={href} href={href} data-ui="DevModeSettings.video"
          className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60">
          {rowIcon(VIDEO_ICON)}
          <span className="min-w-0 flex-1 text-sm font-medium">{name}</span>
          <ChevronIcon className="size-4 text-zinc-400 dark:text-zinc-500" />
        </Link>
      ))}
      {enabled && (
        <SettingRow icon={DEV_CUBE_ICON} label={t('smartCube.test.title')} info="dev.testCube">
          {devCube
            ? <button type="button" className={buttonClass('secondary', 'sm')} onClick={disconnect}>{t('smartCube.disconnect')}</button>
            : <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void connectTestCube()}>{t('practice.cube.connectShort')}</button>}
        </SettingRow>
      )}
      {enabled && (
        <SettingRow icon={<StopwatchIcon />} label={t('devMode.timeScale')} info="dev.timeScale">
          {(labelId) => (
            <span data-ui="DevModeSettings.timeScale" className="flex flex-col items-end gap-1">
              {(['recog', 'exec'] as const).map((part) => (
                <span key={part} className="flex items-center gap-2">
                  <span id={`${labelId}-${part}`} className="w-11 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    {t(part === 'recog' ? 'solve.stage.recognition' : 'solve.stage.execution')}
                  </span>
                  <Slider values={TIME_PERCENTS} value={timePercents[part]} onChange={(percent) => setTimePercent(part, percent)}
                    format={(percent) => `${percent}%`} labelledBy={`${labelId} ${labelId}-${part}`} />
                </span>
              ))}
            </span>
          )}
        </SettingRow>
      )}
      {enabled && <EvaluationPreviewRow />}
      {enabled && <SampleDataRow />}
      {enabled && <ResetEverything />}
    </SettingsGroup>
  );
}

const PREVIEW_LABEL: Record<EvaluationPreview, MessageKey> = {
  none: 'devMode.evalPreview.none',
  good: 'devMode.evalPreview.good',
  great: 'devMode.evalPreview.great',
  best: 'devMode.evalPreview.best',
  stages: 'devMode.evalPreview.stages',
};
const PREVIEW_ICON = <Icon><path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z" /></Icon>;

// The result's evaluation forced to one look (solve-evaluation.ts), so each
// can be seen without a solve that fast: on every result and solve page
// judged while it is chosen, back to the solves' own with None.
function EvaluationPreviewRow() {
  const { t } = useT();
  const preview = useSyncExternalStore(subscribeEvalPreview, getEvalPreviewSnapshot, getEvalPreviewServerSnapshot);
  return (
    <SettingRow icon={PREVIEW_ICON} label={t('devMode.evalPreview')}>
      <span data-ui="DevModeSettings.evalPreview">
        <Select label={t('devMode.evalPreview')} value={preview} onChange={setEvalPreview} className="w-36"
          options={EVALUATION_PREVIEWS.map((value) => ({ value, label: t(PREVIEW_LABEL[value]) }))} />
      </span>
    </SettingRow>
  );
}

// Records of someone else's months of practice in place of the viewer's own
// on Stats, Full Solve's records and their pages (usePastSolves), to see the
// app as that person does; the real records stay as they are, back with None.
// Those screens have the same choice beside their titles (SampleSwitch).
function SampleDataRow() {
  const { t } = useT();
  const { sample, setSample, options } = useSampleChoice();
  return (
    <SettingRow icon={<SampleIcon />} label={t('sampleData.title')}>
      {/* At the right on a line of its own too, where a long label leaves no room beside it. */}
      <span data-ui="DevModeSettings.sampleData" className="ml-auto">
        <Select label={t('sampleData.title')} value={sample} onChange={setSample} className="w-52" options={options} />
      </span>
    </SettingRow>
  );
}

const EXTERNAL_ICON = <Icon className="size-3"><path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /></Icon>;

const POSTHOG = 'https://us.posthog.com/project/786126';
const VERCEL = 'https://vercel.com/gactocats-projects/cfop-trainer';
const GITHUB = 'https://github.com/gactocat/cfop-trainer';

// One row a site, by name (English in every language), with a small link for
// each place opened there; a site with one place has one Open.
const SERVICES: { name: string; links: { label: MessageKey; href: string }[] }[] = [
  { name: 'GitHub', links: [
    { label: 'console.link.repository', href: GITHUB },
    { label: 'console.link.actions', href: `${GITHUB}/actions` },
  ] },
  { name: 'Vercel', links: [
    { label: 'console.link.deployments', href: `${VERCEL}/deployments` },
    { label: 'console.link.analytics', href: `${VERCEL}/analytics` },
  ] },
  { name: 'Supabase', links: [{ label: 'console.link.open', href: 'https://supabase.com/dashboard/project/lwlsbgcksljmonggtiex' }] },
  { name: 'PostHog', links: [
    { label: 'console.link.dashboard', href: `${POSTHOG}/dashboard/2448933` },
    { label: 'console.link.errors', href: `${POSTHOG}/error_tracking` },
    { label: 'console.link.replay', href: `${POSTHOG}/replay/home` },
  ] },
  { name: 'App Store Connect', links: [{ label: 'console.link.open', href: 'https://appstoreconnect.apple.com/apps/6814041928/distribution' }] },
  { name: 'Google Search Console', links: [{ label: 'console.link.open', href: 'https://search.google.com/u/2/search-console?resource_id=sc-domain%3Acfop.app' }] },
];

// Each link opens in a new tab (in the iOS app, in Safari). Where the links
// do not fit beside the name, they go whole onto a line of their own under it.
function ServiceLinks() {
  const { t } = useT();
  return (
    <SettingsGroup className="overflow-hidden">
      {SERVICES.map((service) => (
        <div key={service.name} data-ui="AdminConsole.service" className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
          <span lang="en" className="mr-auto text-sm font-medium">{service.name}</span>
          <span className="ml-auto flex gap-1">
            {service.links.map((link) => (
              <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer" data-ui="AdminConsole.serviceLink"
                className={`${buttonClass('secondary', 'sm')} gap-1! px-2!`}>
                {t(link.label)}
                <span className="text-zinc-400 dark:text-zinc-500">{EXTERNAL_ICON}</span>
              </a>
            ))}
          </span>
        </div>
      ))}
    </SettingsGroup>
  );
}

function Section({ id, title, children }: { id: string; title: MessageKey; children: ReactNode }) {
  const { t } = useT();
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-2 px-1 text-sm font-semibold text-zinc-700 dark:text-zinc-300">{t(title)}</h2>
      {children}
    </section>
  );
}

export function AdminConsole() {
  const router = useRouter();
  const { developer, known } = useDevMode();
  useEffect(() => {
    if (known && !developer) router.replace('/');
  }, [known, developer, router]);
  if (!developer) return null;
  return (
    <div data-ui="AdminConsole" className="mx-auto w-full max-w-2xl space-y-6">
      <Section id="console-app" title="console.app"><DevModeSettings /></Section>
      <Section id="console-services" title="console.services"><ServiceLinks /></Section>
    </div>
  );
}
