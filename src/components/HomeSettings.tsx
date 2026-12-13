'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { useDevMode } from '@/hooks/useDevMode';
import { useMounted } from '@/hooks/useMounted';
import { usePersistence } from '@/hooks/usePersistence';
import { useSmartCube } from '@/hooks/useSmartCube';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { openAccountDialog, openAppDialog } from '@/lib/app-dialog';
import { isNativeApp } from '@/lib/native';
import { writeReview } from '@/lib/review-store';
import { disconnect } from '@/lib/smart-cube-store';
import { connectTestCube } from '@/lib/test-cube-store';
import { TIME_PERCENTS } from '@/lib/dev-mode/dev-mode-settings';
import { CONTACT_PATH } from '@/lib/inquiry/send-inquiry';
import { WritableArea } from './AccountBoundary';
import { AppModal } from './AppModal';
import { LocaleSelect } from './LocaleSelect';
import { ThemeToggle } from './ThemeToggle';
import { AlgorithmsIcon, BusyLabel, buttonClass, ChevronIcon, SmartCubeIcon, GearIcon, Icon, Panel, SettingRow, SettingsGroup, Slider, StopwatchIcon, Switch } from './ui';

// A setting kept in its own dialog: its name, what it is now, and an arrow.
// As tall as a SettingRow; the second line is there from the start, so the
// row keeps its height when what it is now becomes known in the browser.
function DialogRow({ icon, label, detail, onClick }: { icon: ReactNode; label: MessageKey; detail: ReactNode; onClick: () => void }) {
  const { t } = useT();
  return (
    <button type="button" onClick={onClick} data-ui="DialogRow"
      className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60">
      <span className="shrink-0 text-zinc-500 dark:text-zinc-400">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{t(label)}</span>
        <span className="block truncate text-xs text-zinc-500 dark:text-zinc-400">{detail || ' '}</span>
      </span>
      <ChevronIcon className="size-4 text-zinc-400 dark:text-zinc-500" />
    </button>
  );
}

/** The sections' icons: a list of algorithms, a stopwatch for solves, a gear for settings. */
export const SECTION_ICON = {
  algorithms: <AlgorithmsIcon />,
  solve: <StopwatchIcon />,
  settings: <GearIcon />,
} as const;

export const CUBE_ICON = <SmartCubeIcon />;
const ACCOUNT_ICON = <Icon><circle cx="12" cy="8" r="4" /><path d="M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2" /></Icon>;
// Two scripts for the language; a palette for the theme, so its row does not
// look like one of the theme's own choices (a screen, a sun, a moon).
const LANGUAGE_ICON = <Icon><path d="m5 8 6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6" /></Icon>;
const THEME_ICON = (
  <Icon>
    <path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z" />
    <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" /><circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
    <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" /><circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
  </Icon>
);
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
const CUBE_MONITOR_ICON = <Icon><path d="M22 12h-4l-3 9L9 3l-3 9H2" /></Icon>;
// An envelope for the contact form; a tray for the inquiries it brings.
const CONTACT_ICON = <Icon><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" /></Icon>;
const INQUIRIES_ICON = <Icon><path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" /></Icon>;
const RESET_ICON = <Icon><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /></Icon>;
// A link row's icon, drawn as SettingRow and DialogRow draw theirs.
const rowIcon = (icon: ReactNode) => <span className="shrink-0 text-zinc-500 dark:text-zinc-400">{icon}</span>;

// A star for the App Store review, and an arrow out of a box: it leaves the app.
const REVIEW_ICON = <Icon><path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z" /></Icon>;
const EXTERNAL_ICON = <Icon className="size-4 text-zinc-400 dark:text-zinc-500"><path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /></Icon>;

// The iOS app only: the App Store's page for writing a review, any time.
function AppStoreReview() {
  const { t } = useT();
  const mounted = useMounted();
  if (!mounted || !isNativeApp()) return null;
  return (
    <SettingsGroup className="overflow-hidden">
      <button type="button" onClick={writeReview} data-ui="HomeSettings.review"
        className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60">
        {rowIcon(REVIEW_ICON)}
        <span className="min-w-0 flex-1 text-sm font-medium">{t('settings.review')}</span>
        {EXTERNAL_ICON}
      </button>
    </SettingsGroup>
  );
}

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

// Developer mode, for the accounts the database lists as developers only:
// on or off on this device, the notes written with it and, while it is on,
// the developer cube (a smart cube made in software; its panel turns it).
// Nobody else sees it. Turning developer mode off disconnects the cube
// (DevMode). While it is on, recognition and execution can each be shown
// scaled for screenshots (shown-time.ts); off, times show as measured.
function DevModeSettings() {
  const { t } = useT();
  const { developer, enabled, setEnabled, timePercents, setTimePercent } = useDevMode();
  const cube = useSmartCube();
  if (!developer) return null;
  const devCube = cube.virtual && cube.status !== 'idle';
  return (
    <SettingsGroup className="overflow-hidden">
      <SettingRow icon={DEV_MODE_ICON} label={t('devMode.title')}>
        {(labelId) => <Switch checked={enabled} onChange={setEnabled} labelledBy={labelId} />}
      </SettingRow>
      <Link href="/dev-notes" data-ui="DevModeSettings.notes"
        className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60">
        {rowIcon(DEV_NOTES_ICON)}
        <span className="min-w-0 flex-1 text-sm font-medium">{t('devNotes.title')}</span>
        <ChevronIcon className="size-4 text-zinc-400 dark:text-zinc-500" />
      </Link>
      <Link href="/inquiries" data-ui="DevModeSettings.inquiries"
        className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60">
        {rowIcon(INQUIRIES_ICON)}
        <span className="min-w-0 flex-1 text-sm font-medium">{t('devInquiries.title')}</span>
        <ChevronIcon className="size-4 text-zinc-400 dark:text-zinc-500" />
      </Link>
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
      {enabled && <ResetEverything />}
    </SettingsGroup>
  );
}

// The app's settings, on the top page below the F2L / OLL / PLL entries:
// language and theme in place, and the smart cube and the account in their
// dialogs. Each list keeps its own AUF display, changed while selecting its
// cases (see ListHeaderActions).
export function HomeSettings() {
  const { t } = useT();
  const mounted = useMounted();
  const state = usePersistence();
  const cube = useSmartCube();
  // Signed in, the address shows while the account loads too; a lost
  // session or unreadable storage counts as signed out. Until either is
  // known (boot), the second line stays empty and keeps its place.
  const account = state.mode === 'guest' || state.error === 'session' || state.error === 'local' ? t('home.settings.guest')
    : state.mode !== 'boot' ? <span data-private>{state.email}</span> : null;
  return (
    <Panel id="settings" title={t('landing.group.settings')} icon={SECTION_ICON.settings}>
      <div className="grid gap-2 sm:grid-cols-2 sm:gap-3">
        <WritableArea>
          <SettingsGroup>
            <SettingRow icon={LANGUAGE_ICON} label={t('settings.language.title')}><LocaleSelect /></SettingRow>
            <SettingRow icon={THEME_ICON} label={t('settings.theme')}><ThemeToggle /></SettingRow>
          </SettingsGroup>
        </WritableArea>
        <SettingsGroup className="overflow-hidden">
          <DialogRow icon={CUBE_ICON} label="smartCube.title" onClick={() => openAppDialog('smartCube')}
            detail={mounted && t(cube.status !== 'connected' ? 'smartCube.status.idle' : cube.reconnecting ? 'practice.cube.reconnecting' : 'smartCube.status.connected')} />
          <DialogRow icon={ACCOUNT_ICON} label="account.title" onClick={openAccountDialog} detail={mounted && account} />
        </SettingsGroup>
        <AppStoreReview />
        <SettingsGroup className="overflow-hidden">
          {/* The contact form once it is on (NEXT_PUBLIC_INQUIRY_FORM), else the support page's email address. */}
          <Link href={CONTACT_PATH} data-ui="HomeSettings.contact"
            className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60">
            {rowIcon(CONTACT_ICON)}
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{t('contact.open')}</span>
              <span className="block truncate text-xs text-zinc-500 dark:text-zinc-400">{t('contact.open.detail')}</span>
            </span>
            <ChevronIcon className="size-4 text-zinc-400 dark:text-zinc-500" />
          </Link>
        </SettingsGroup>
        <DevModeSettings />
      </div>
    </Panel>
  );
}
