'use client';

import { useSmartCube, useSmartCubeSettings } from '@/hooks/useSmartCube';
import type { useSolveSettings } from '@/hooks/useSolveSettings';
import { useT } from '@/hooks/useT';
import { openAppDialog } from '@/lib/app-dialog';
import { isNativeApp } from '@/lib/native';
import { connect, connectLast, startScan, unsupportedReason } from '@/lib/smart-cube-store';
import { BatteryLevel } from './BatteryLevel';
import { cubeStatusKey } from './SmartCubePanel';
import { SolveSettingsButton } from './SolveSettings';
import { StripPortal, useSideStrip } from './SideStrip';
import { BusyLabel, buttonClass, SmartCubeIcon, Icon, iconButtonClass, Loader, TOUCH_AFTER_GAP, TOUCH_BEFORE_END } from './ui';

export const CUBE_ICON = <SmartCubeIcon className="size-3.5" />;

const BUSY = ['choosing', 'scanning', 'reading-mac', 'connecting'];

// The smart cube, small, the same on a scramble's or a case's toolbar and
// under the practice's settings: a button to connect it, or once connected
// its battery, which opens the smart cube dialog (holding, MAC, disconnect).
// One size in every state, so connecting moves nothing around it. In a
// narrow panel (a phone's scramble panel, a container: there is no other)
// its words are left to screen readers, so it fits beside the panel's name:
// connected, the battery without its level under 19rem; to connect, the cube
// icon alone under 17rem.
const NARROW_LEVEL = '@max-[19rem]:sr-only';
export function CubeConnection({ strip = false }: { strip?: boolean } = {}) {
  const { t } = useT();
  const cube = useSmartCube();
  const { lastCube } = useSmartCubeSettings();
  const chip = buttonClass('secondary', 'sm');
  // A connected cube shows even where Bluetooth cannot connect one (the test cube).
  if (cube.status === 'connected') {
    const name = cube.virtual ? t('smartCube.test.title') : cube.deviceName ?? t('smartCube.title');
    const back = cube.reconnecting;
    const stateText = t(back ? 'practice.cube.reconnecting' : 'smartCube.status.connected');
    // Down iPhone Duo's side strip: an icon button as the strip's others,
    // the battery (or the Loader while reconnecting) with its state's dot.
    if (strip) {
      return (
        <button data-ui="CubeConnection" type="button" onClick={() => openAppDialog('smartCube')} title={name} aria-label={`${name}, ${stateText}`} className={iconButtonClass()}>
          {back ? <Loader className="size-4 text-[#43bd89]" label={stateText} />
            : cube.battery === null ? <SmartCubeIcon className="size-4" /> : <span aria-hidden className="text-sm"><BatteryLevel level={cube.battery} levelClassName="sr-only" /></span>}
          <span aria-hidden className={`absolute right-0.5 top-0.5 size-1.5 rounded-full ${back ? 'bg-amber-500' : 'bg-emerald-500'}`} />
        </button>
      );
    }
    // Reconnecting puts the Loader and its word in the battery's place. Both
    // sit in one grid cell, the one not shown kept invisible, so the button
    // is as wide either way and nothing moves when the link drops.
    return (
      <button data-ui="CubeConnection" type="button" onClick={() => openAppDialog('smartCube')} title={name} aria-label={`${name}, ${stateText}`} className={chip}>
        <span aria-hidden className={`size-2 rounded-full ${back ? 'bg-amber-500' : 'bg-emerald-500'}`} />
        <span aria-hidden className="grid items-center justify-items-center">
          <span className={`col-start-1 row-start-1 inline-flex items-center ${back ? 'invisible' : ''}`}>
            {cube.battery === null ? <span className={NARROW_LEVEL}>{t('smartCube.status.connected')}</span>
              : <BatteryLevel level={cube.battery} levelClassName={NARROW_LEVEL} />}
          </span>
          <span className={`col-start-1 row-start-1 inline-flex items-center gap-1 ${back ? '' : 'invisible'}`}>
            {back ? <Loader className="size-3.5 text-[#43bd89]" label={stateText} /> : <span className="size-3.5" />}
            <span className={NARROW_LEVEL}>{t('practice.cube.reconnecting')}</span>
          </span>
        </span>
      </button>
    );
  }
  if (unsupportedReason() !== null) return null;
  const busy = BUSY.includes(cube.status);
  const statusText = t(cube.status === 'needs-mac' ? 'practice.cube.enterMac' : 'practice.cube.connectShort');
  const onConnect = () => {
    if (cube.status === 'needs-mac') {
      openAppDialog('smartCube');
    } else if (isNativeApp()) {
      // The app has no system chooser: the dialog lists the cubes it finds.
      openAppDialog('smartCube');
      void (lastCube ? connectLast() : startScan());
    } else {
      // Opens the browser's chooser, so it has to run in the click.
      void connect();
    }
  };
  if (strip) {
    return (
      <button data-ui="CubeConnection" type="button" disabled={busy} onClick={onConnect} title={t(cubeStatusKey(cube))} aria-label={statusText} className={iconButtonClass()}>
        {busy ? <Loader className="size-4" /> : <SmartCubeIcon className="size-4" />}
      </button>
    );
  }
  return (
    <button data-ui="CubeConnection" type="button" disabled={busy} onClick={onConnect} title={t(cubeStatusKey(cube))} className={chip}>
      {/* Narrow, the icon alone: busy, the loader in its place. */}
      <span className="relative inline-flex">
        <span className={busy ? '@max-[17rem]:invisible' : undefined}>{CUBE_ICON}</span>
        {busy && <span className="absolute inset-0 hidden items-center justify-center @max-[17rem]:flex"><Loader className="size-3.5" /></span>}
      </span>
      <span className="@max-[17rem]:sr-only">
        <BusyLabel busy={busy}>{statusText}</BusyLabel>
      </span>
    </button>
  );
}

// The scramble screen's controls, for any kind of solve: the smart cube
// (connect, or its battery), a new scramble and the solve's settings. With
// iPhone Duo's side strip they go down the strip, the smart cube as an
// icon button as the others (its icon, or its battery).
export function SolveToolbar({ settings, onNewScramble, newDisabled }: {
  settings: ReturnType<typeof useSolveSettings>;
  onNewScramble: () => void;
  newDisabled: boolean;
}) {
  const { t } = useT();
  const strip = useSideStrip();
  const newIcon = <Icon><path d="M20 11a8 8 0 0 0-14.7-4.4L4 8m0-4v4h4M4 13a8 8 0 0 0 14.7 4.4L20 16m0 4v-4h-4" /></Icon>;
  if (strip) {
    return (
      <StripPortal order="tools">
        <CubeConnection strip />
        <button type="button" onClick={onNewScramble} disabled={newDisabled} aria-label={t('solve.scramble.new')} title={t('solve.scramble.new')}
          className={iconButtonClass()}>
          {newIcon}
        </button>
        <SolveSettingsButton settings={settings} disabled={false} className={iconButtonClass()} />
      </StripPortal>
    );
  }
  return (
    <div data-ui="SolveToolbar" className="flex shrink-0 flex-wrap items-center justify-end gap-1">
      <span className="mr-1"><CubeConnection /></span>
      <button type="button" onClick={onNewScramble} disabled={newDisabled} aria-label={t('solve.scramble.new')} title={t('solve.scramble.new')}
        className={`${iconButtonClass()} ${TOUCH_AFTER_GAP}`}>
        {newIcon}
      </button>
      {/* 4 px apart, so on a touch screen the new scramble takes the gap and the settings reach out (TOUCH_AFTER_GAP). */}
      <SolveSettingsButton settings={settings} disabled={false} className={`${iconButtonClass()} ${TOUCH_BEFORE_END}`} />
    </div>
  );
}
