'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { useDevMode } from '@/hooks/useDevMode';
import { useMounted } from '@/hooks/useMounted';
import { usePersistence } from '@/hooks/usePersistence';
import { usePracticeSettings } from '@/hooks/usePracticeSettings';
import { useSmartCube } from '@/hooks/useSmartCube';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { openAccountDialog, openAppDialog } from '@/lib/app-dialog';
import { isNativeApp } from '@/lib/native';
import { setHaptics } from '@/lib/practice-settings-store';
import { disconnect } from '@/lib/smart-cube-store';
import { connectTestCube } from '@/lib/test-cube-store';
import { WritableArea } from './AccountBoundary';
import { AppModal } from './AppModal';
import { LocaleToggle } from './LocaleToggle';
import { ThemeToggle } from './ThemeToggle';
import { AlgorithmsIcon, BusyLabel, buttonClass, ChevronIcon, CubeIcon, GearIcon, Icon, Panel, SettingRow, SettingsGroup, StopwatchIcon, Switch } from './ui';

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

export const CUBE_ICON = <CubeIcon />;
const ACCOUNT_ICON = <Icon><circle cx="12" cy="8" r="4" /><path d="M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2" /></Icon>;

// Reset everything this device keeps and, signed in, the account's document
// (reset-device.ts), asked again in a dialog, then the top page loads again
// as on a first visit. The sign-in, developer mode and the account's solves
// stay.
function ResetEverything() {
  const { t } = useT();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const reset = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const { resetDeviceData } = await import('@/lib/dev-mode/reset-device');
      await resetDeviceData({ account: true });
    } catch {
      // The account's document was not saved empty; nothing was deleted.
      setBusy(false);
      setFailed(true);
      return;
    }
    window.location.replace('/');
  };
  return (
    <SettingRow label={t('devMode.reset')} info="dev.reset">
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
// (DevMode).
function DevModeSettings() {
  const { t } = useT();
  const { developer, enabled, setEnabled } = useDevMode();
  const cube = useSmartCube();
  if (!developer) return null;
  const devCube = cube.virtual && cube.status !== 'idle';
  return (
    <SettingsGroup className="overflow-hidden">
      <SettingRow label={t('devMode.title')}>
        {(labelId) => <Switch checked={enabled} onChange={setEnabled} labelledBy={labelId} />}
      </SettingRow>
      <Link href="/dev-notes" data-ui="DevModeSettings.notes"
        className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60">
        <span className="min-w-0 flex-1 text-sm font-medium">{t('devNotes.title')}</span>
        <ChevronIcon className="size-4 text-zinc-400 dark:text-zinc-500" />
      </Link>
      <Link href="/help-texts" data-ui="DevModeSettings.helpTexts"
        className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60">
        <span className="min-w-0 flex-1 text-sm font-medium">{t('helpTexts.title')}</span>
        <ChevronIcon className="size-4 text-zinc-400 dark:text-zinc-500" />
      </Link>
      {enabled && (
        <SettingRow label={t('smartCube.test.title')} info="dev.testCube">
          {devCube
            ? <button type="button" className={buttonClass('secondary', 'sm')} onClick={disconnect}>{t('smartCube.disconnect')}</button>
            : <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void connectTestCube()}>{t('practice.cube.connectShort')}</button>}
        </SettingRow>
      )}
      {enabled && <ResetEverything />}
    </SettingsGroup>
  );
}

// The app's settings, on the top page below the F2L / OLL / PLL entries:
// language, theme (and, in the iOS app, the timer's haptics) in place, and the smart cube and the account in their
// dialogs. Each list keeps its own AUF display, changed while selecting its
// cases (see ListHeaderActions).
export function HomeSettings() {
  const { t } = useT();
  const mounted = useMounted();
  const state = usePersistence();
  const cube = useSmartCube();
  const { settings } = usePracticeSettings();
  const account = state.mode === 'account' ? state.email
    : state.mode === 'guest' ? t('home.settings.guest') : null;
  return (
    <Panel id="settings" title={t('landing.group.settings')} icon={SECTION_ICON.settings}>
      <div className="grid gap-2 sm:grid-cols-2 sm:gap-3">
        <WritableArea>
          <SettingsGroup>
            <SettingRow label={t('settings.language.title')}><LocaleToggle /></SettingRow>
            <SettingRow label={t('settings.theme')}><ThemeToggle /></SettingRow>
            {/* Only the iOS app can tap; its first paint waits for the client, so the row never moves the page. */}
            {mounted && isNativeApp() && (
              <SettingRow label={t('settings.haptics')} info="settings.haptics">
                {(labelId) => <Switch checked={settings.haptics !== false} onChange={setHaptics} labelledBy={labelId} />}
              </SettingRow>
            )}
          </SettingsGroup>
        </WritableArea>
        <SettingsGroup className="overflow-hidden">
          <DialogRow icon={CUBE_ICON} label="smartCube.title" onClick={() => openAppDialog('smartCube')}
            detail={mounted && t(cube.status === 'connected' ? 'smartCube.status.connected' : 'smartCube.status.idle')} />
          <DialogRow icon={ACCOUNT_ICON} label="account.title" onClick={openAccountDialog} detail={mounted && account} />
        </SettingsGroup>
        <DevModeSettings />
      </div>
    </Panel>
  );
}
