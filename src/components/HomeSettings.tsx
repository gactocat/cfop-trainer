'use client';

import Link from '@/components/LocaleLink';
import type { ReactNode } from 'react';
import { useDevMode } from '@/hooks/useDevMode';
import { useMounted } from '@/hooks/useMounted';
import { usePersistence } from '@/hooks/usePersistence';
import { useSmartCube } from '@/hooks/useSmartCube';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { openAccountDialog } from '@/lib/app-dialog';
import { openSmartCubeDialog } from '@/lib/smart-cube-store';
import { WritableArea } from './AccountBoundary';
import { LocaleSelect } from './LocaleSelect';
import { ThemeToggle } from './ThemeToggle';
import { AlgorithmsIcon, ChevronIcon, SmartCubeIcon, GearIcon, Icon, Panel, SettingRow, SettingsGroup, StopwatchIcon } from './ui';

// A setting kept in its own dialog: its name, what it is now, and an arrow.
// As tall as a SettingRow; the second line is there from the start, so the
// row keeps its height when what it is now becomes known in the browser.
export function DialogRow({ icon, label, detail, onClick }: { icon: ReactNode; label: MessageKey; detail: ReactNode; onClick: () => void }) {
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
  drills: <Icon><path d="M3 12h3l3-8 6 16 3-8h3" /></Icon>,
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
// A terminal for the admin console, the developers' own screen.
const CONSOLE_ICON = <Icon><rect x="3" y="4" width="18" height="16" rx="2" /><path d="m7 9 3 3-3 3M13 15h4" /></Icon>;

// The admin console's row, for the accounts the database lists as developers
// only: developer mode and the rest of the developers' tools are on its own
// screen (/console). Across both columns, so it does not sit alone beside an
// empty half.
function ConsoleRow() {
  const { t } = useT();
  const { developer } = useDevMode();
  if (!developer) return null;
  return (
    <SettingsGroup className="overflow-hidden sm:col-span-2">
      <Link href="/console" data-ui="HomeSettings.console"
        className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60">
        <span className="shrink-0 text-zinc-500 dark:text-zinc-400">{CONSOLE_ICON}</span>
        <span className="min-w-0 flex-1 text-sm font-medium">{t('console.title')}</span>
        <ChevronIcon className="size-4 text-zinc-400 dark:text-zinc-500" />
      </Link>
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
          <DialogRow icon={CUBE_ICON} label="smartCube.title" onClick={() => openSmartCubeDialog('home')}
            detail={mounted && t(cube.status !== 'connected' ? 'smartCube.status.idle' : cube.reconnecting ? 'practice.cube.reconnecting' : 'smartCube.status.connected')} />
          <DialogRow icon={ACCOUNT_ICON} label="account.title" onClick={openAccountDialog} detail={mounted && account} />
        </SettingsGroup>
        <ConsoleRow />
      </div>
    </Panel>
  );
}
