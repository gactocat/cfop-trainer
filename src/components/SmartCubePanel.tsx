'use client';

import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { useSmartCube, useSmartCubeSettings } from '@/hooks/useSmartCube';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import type { SmartCubeBrand } from '@/lib/smart-cube/cube-protocol';
import { stateEquals, SOLVED, type CubeState } from '@/lib/smart-cube/cube-state';
import { holdingFrame } from '@/lib/smart-cube/holding';
import { nameMacSuffix } from '@/lib/smart-cube/device-info';
import { macTailFromName, readMacEntry } from '@/lib/smart-cube/mac-entry';
import { cubeFamily } from '@/lib/smart-cube/protocols';
import { offMeansNoAdapter, type BluetoothOs, type SmartCubeUnsupported } from '@/lib/smart-cube/support';
import { isAndroidApp, isNativeApp } from '@/lib/native';
import { APP_STORE_URL } from '@/lib/site-metadata';
import {
  connect,
  connectBrand,
  connectChosen,
  connectFound,
  connectLast,
  continueAsked,
  bluetoothCheckShown,
  currentBluetoothOs,
  disconnect,
  finishVerify,
  hasChosenDevice,
  leaveMacStep,
  openBluetoothSettings,
  retryBluetooth,
  startScan,
  stopScan,
  subscribeTurns,
  trackConnectStep,
  unsupportedReason,
  type SmartCubeProblem,
  type SmartCubeSnapshot,
  type SmartCubeStatus,
  type SmartCubeTurn,
} from '@/lib/smart-cube-store';
import { cubeKnownHere, forgetMac } from '@/lib/smart-cube-settings-store';
import { formatMac, parseMac } from '@/lib/smart-cube/gan-gen4';
import { clearSmartSolves, MAX_SMART_SOLVES } from '@/lib/smart-solve-store';
import { useSmartSolveCount } from '@/hooks/useSmartSolves';
import { BatteryLevel } from './BatteryLevel';
import { WindowsBluetoothFigure } from './BluetoothFigures';
import { InfoTip } from './InfoTip';
import { MarkSolvedButton } from './MarkSolvedButton';
import { SmartCubeMacGuide } from './SmartCubeMacGuide';
import { VirtualCube, type CubeGuide } from './VirtualCube';
import { BusyLabel, buttonClass, ChevronIcon, CopyButton, DONE_TEXT, GUIDE, Icon, INPUT, LINK, Loader, MarkChip, SettingRow, SettingsGroup, NOTICE_TEXT } from './ui';

/** The Android trial build's log (cube-trial.ts); any other build has none of it. */
const CubeTrialLog = process.env.NEXT_PUBLIC_CUBE_TRIAL === '1' ? lazy(() => import('./CubeTrialLog')) : null;

export const UNSUPPORTED: Record<SmartCubeUnsupported, MessageKey> = {
  ios: 'smartCube.unsupported.ios',
  insecure: 'smartCube.unsupported.insecure',
  firefox: 'smartCube.unsupported.firefox',
  safari: 'smartCube.unsupported.safari',
  browser: 'smartCube.unsupported.browser',
};
export const STATUS: Record<SmartCubeStatus, MessageKey> = {
  idle: 'smartCube.status.idle',
  choosing: 'smartCube.status.choosing',
  scanning: 'smartCube.status.scanning',
  'reading-mac': 'smartCube.status.readingMac',
  'needs-mac': 'smartCube.status.needsMac',
  connecting: 'smartCube.status.connecting',
  connected: 'smartCube.status.connected',
};
export const PROBLEM: Record<SmartCubeProblem, MessageKey> = {
  unsupported: 'smartCube.problem.unsupported',
  'invalid-mac': 'smartCube.problem.invalidMac',
  'wrong-mac': 'smartCube.problem.wrongMac',
  lost: 'smartCube.problem.lost',
  failed: 'smartCube.problem.failed',
  'none-found': 'smartCube.problem.noneFound',
  'bluetooth-off': 'smartCube.problem.bluetoothOff',
  'bluetooth-denied': 'smartCube.problem.bluetoothDenied',
  'bluetooth-missing': 'smartCube.problem.bluetoothMissing',
  'location-needed': 'smartCube.problem.locationNeeded',
  'location-denied': 'smartCube.problem.locationDenied',
  'location-off': 'smartCube.problem.locationOff',
};
/** Where the Android app has other words: it has no Control Center, and calls the permission by another name. */
const ANDROID_PROBLEM: Partial<Record<SmartCubeProblem, MessageKey>> = {
  'bluetooth-off': 'smartCube.problem.bluetoothOff.android',
  'bluetooth-denied': 'smartCube.problem.bluetoothDenied.android',
};
/** Problems the system's settings put right, with a way there; Bluetooth's switch has one on Android only. */
const inSettings = (problem: SmartCubeProblem | null) => problem === 'bluetooth-denied' || problem === 'location-denied'
  || problem === 'location-off' || (problem === 'bluetooth-off' && isAndroidApp());

/**
 * What the smart cube is doing, in a line: why it cannot connect here, what
 * went wrong, what it is waiting for, or that it is connected (with its name).
 * The same words under its setting and in the dialog.
 */
export function cubeStatusKey(cube: Pick<SmartCubeSnapshot, 'status' | 'problem'> & { reconnecting?: boolean }): MessageKey {
  if (cube.status === 'connected' && cube.reconnecting) return 'smartCube.status.reconnecting';
  const unsupported = cube.status === 'connected' ? null : unsupportedReason();
  if (unsupported) return UNSUPPORTED[unsupported];
  // The browser shows the steps to turn it on beside this (BluetoothOffGuide), not the iOS app's words;
  // where Chrome's off means no adapter, that Bluetooth was not found.
  if (cube.problem === 'bluetooth-off' && cube.status !== 'connected' && !isNativeApp()) {
    return offMeansNoAdapter(currentBluetoothOs()) ? 'smartCube.bluetoothOff.notFound' : 'smartCube.problem.bluetoothOffWeb';
  }
  if (cube.problem && cube.status !== 'connected') return (isAndroidApp() ? ANDROID_PROBLEM[cube.problem] : undefined) ?? PROBLEM[cube.problem];
  return STATUS[cube.status];
}

/** Why this browser cannot connect a cube; on iPhone and iPad the app's name (`{app}`) is a link to its App Store page. */
function UnsupportedText({ reason }: { reason: SmartCubeUnsupported }) {
  const { t } = useT();
  const [before, after] = t(UNSUPPORTED[reason]).split('{app}');
  if (after === undefined) return <>{before}</>;
  return (
    <>
      {before}
      <a data-ui="SmartCubePanel.appStore" href={APP_STORE_URL} target="_blank" rel="noopener noreferrer" className={`${LINK} underline`}>
        {t('smartCube.unsupported.iosApp')}
      </a>
      {after}
    </>
  );
}

/**
 * cubeStatusKey's words, with the Loader in place of a wait (reading the MAC,
 * connecting). In the smart cube dialog (`dialog`) an unsupported device's
 * point to the (i) by its title, which lists the cubes that work.
 */
export function CubeStatusText({ cube, dialog = false }: {
  cube: Pick<SmartCubeSnapshot, 'status' | 'problem'> & { reconnecting?: boolean };
  dialog?: boolean;
}) {
  const { t } = useT();
  const unsupported = cube.status === 'connected' ? null : unsupportedReason();
  if (unsupported) return <UnsupportedText reason={unsupported} />;
  const said = cubeStatusKey(cube);
  const key = dialog && said === PROBLEM.unsupported ? 'smartCube.problem.unsupportedDialog' : said;
  const waiting = (cube.status === 'reading-mac' || cube.status === 'connecting') && key === STATUS[cube.status];
  return waiting ? <Loader className="size-4 align-middle text-[#43bd89]" label={t(key)} /> : <>{t(key)}</>;
}

/**
 * Whether CubeStatusText is a sentence to be read (why not, what went wrong,
 * what to do), which a setting-row shows whole (`wrapDetail`), and not the name of a state.
 */
export const cubeStatusTells = (cube: Pick<SmartCubeSnapshot, 'status' | 'problem'>) => cube.status !== 'connected'
  && (cube.problem !== null || unsupportedReason() !== null || ['choosing', 'scanning', 'needs-mac'].includes(cube.status));

const CHECK = <Icon className="size-3.5"><path d="M20 6 9 17l-5-5" /></Icon>;

/** The brands to pick from before the browser's chooser, with the models people know them by (names, not translated). */
const BRANDS: readonly { brand: SmartCubeBrand; name: string; models: string }[] = [
  { brand: 'gan', name: 'GAN', models: 'i4, 12 ui, 356 i3, Monster Go 3Ai' },
  { brand: 'moyu', name: 'MoYu', models: 'AI 2023, WeiLong V10 AI' },
  { brand: 'qiyi', name: 'QiYi', models: 'AI Smart Cube, Tornado V4 AI' },
  { brand: 'giiker', name: 'Giiker / Xiaomi', models: 'i3s, Mi Smart' },
  { brand: 'gocube', name: 'GoCube', models: 'GoCube, Edge, Connected' },
];

/** The cube needs its MAC typed in when the browser cannot read it (GAN, MoYu AI 2023). */
const macStepFor = (name: string | null) => cubeFamily(name)?.mac === 'advertised';

type Step = 'cube' | 'mac' | 'verify';

/** Where the steps are: a dot each (MAC only where the cube needs it), done ones checked. */
function ConnectSteps({ at, mac }: { at: Step; mac: boolean }) {
  const { t } = useT();
  const steps: { id: Step; label: MessageKey }[] = [
    { id: 'cube', label: 'smartCube.steps.cube' },
    ...(mac ? [{ id: 'mac' as const, label: 'smartCube.steps.mac' as const }] : []),
    { id: 'verify', label: 'smartCube.steps.verify' },
  ];
  const current = steps.findIndex((step) => step.id === at);
  return (
    <ol data-ui="ConnectSteps" aria-label={t('smartCube.steps.label')} className="flex items-center justify-center gap-item text-note">
      {steps.map((step, i) => (
        <li key={step.id} aria-current={i === current ? 'step' : undefined}
          className={`flex items-center gap-pair ${i === current ? 'font-medium text-body' : 'text-faint'}`}>
          <span className={`flex size-5 items-center justify-center rounded-full border text-note tabular-nums ${i < current
            ? 'border-emerald-600 bg-emerald-600 text-white'
            : i === current ? 'border-zinc-900 dark:border-zinc-100' : 'border-zinc-300 dark:border-zinc-700'}`}>
            {i < current ? CHECK : i + 1}
          </span>
          {t(step.label)}
          {i < steps.length - 1 && <span aria-hidden className="ml-pair h-px w-4 bg-zinc-300 dark:bg-zinc-700" />}
        </li>
      ))}
    </ol>
  );
}

/** A line kept for what the cube is doing or what went wrong, so nothing moves when it comes or goes. */
function StatusLine({ cube }: { cube: SmartCubeSnapshot }) {
  const shown = cube.problem !== null || cube.status === 'choosing' || cube.status === 'reading-mac' || cube.status === 'connecting';
  return (
    <p aria-live="polite" className={`flex min-h-10 items-center justify-center text-center ${cube.problem ? `text-read ${NOTICE_TEXT}` : GUIDE}`}>
      {shown && <span><CubeStatusText cube={cube} dialog /></span>}
    </p>
  );
}

/** Where a Mac and an Android phone turn Bluetooth on, in their own menu names. */
const BLUETOOTH_STEPS: Partial<Record<BluetoothOs, MessageKey>> = {
  macos: 'smartCube.bluetoothOff.macos',
  android: 'smartCube.bluetoothOff.android',
};

/**
 * In the browser with Bluetooth off: where to turn it on for this system, and
 * Try again. Where Chrome's off means no adapter (Windows, Linux, ChromeOS),
 * or after Try again found it still off twice, also how to tell there is no
 * Bluetooth (on Windows, a drawing of where its switch would be) and the
 * other ways: a USB adapter, or Chrome on an Android phone.
 */
function BluetoothOffGuide() {
  const { t } = useT();
  const [checking, setChecking] = useState(false);
  const [stillOff, setStillOff] = useState(false);
  const [check, setCheck] = useState(bluetoothCheckShown);
  const os = currentBluetoothOs();
  const noAdapter = offMeansNoAdapter(os);
  const retry = async () => {
    setChecking(true);
    setStillOff(false);
    try {
      setStillOff(await retryBluetooth());
      setCheck(bluetoothCheckShown());
    } finally {
      setChecking(false);
    }
  };
  return (
    <div data-ui="SmartCubePanel.bluetoothOff" className="space-y-part rounded-surface bg-surface-inset px-surface py-surface text-center">
      <p className={`font-medium ${NOTICE_TEXT}`}>
        {t(noAdapter ? 'smartCube.bluetoothOff.notFound' : 'smartCube.problem.bluetoothOffWeb')}
      </p>
      {os === 'windows' ? (
        <div data-ui="SmartCubePanel.bluetoothCheck" className="space-y-item">
          <p className={`text-balance ${GUIDE}`}>{t('smartCube.bluetoothOff.checkWindows')}</p>
          <WindowsBluetoothFigure words={{
            settings: t('smartCube.bluetoothOff.figure.settings'),
            page: t('smartCube.bluetoothOff.figure.page'),
            bluetooth: t('smartCube.bluetoothOff.figure.bluetooth'),
            on: t('smartCube.bluetoothOff.figure.on'),
          }} />
        </div>
      ) : (
        <p className={`text-balance ${GUIDE}`}>
          {t(BLUETOOTH_STEPS[os] ?? 'smartCube.bluetoothOff.checkOther')}
        </p>
      )}
      {check && (
        <div data-ui="SmartCubePanel.bluetoothElsewhere" className="space-y-pair">
          {noAdapter && <p className="text-balance font-medium text-body">{t('smartCube.bluetoothOff.noSwitch')}</p>}
          <p className={`text-pretty ${GUIDE}`}>
            {t(noAdapter ? 'smartCube.bluetoothOff.elsewhere' : 'smartCube.bluetoothOff.elsewhereStillOff')}
          </p>
        </div>
      )}
      <div className="flex flex-col items-center gap-pair">
        <button type="button" data-ui="SmartCubePanel.bluetoothRetry" className={buttonClass('primary')} disabled={checking} onClick={() => void retry()}>
          <BusyLabel busy={checking}>{t('smartCube.bluetoothOff.retry')}</BusyLabel>
        </button>
        <p aria-live="polite" className={`flex h-5 items-center text-read ${NOTICE_TEXT}`}>
          {stillOff && t(noAdapter ? 'smartCube.bluetoothOff.stillNotFound' : 'smartCube.bluetoothOff.stillOff')}
        </p>
      </div>
    </div>
  );
}

// Step 1 on a device that has not connected a cube: which brand, so the
// browser's chooser lists only those cubes (or every cube, "not sure").
function CubeStep({ cube }: { cube: SmartCubeSnapshot }) {
  const { t } = useT();
  const busy = cube.status === 'choosing' || cube.status === 'reading-mac' || cube.status === 'connecting';
  const row = 'press-shrink flex min-h-row w-full items-center gap-part rounded-surface border border-zinc-200 bg-surface px-surface py-item text-left transition-colors hover:border-zinc-400 disabled:opacity-50 dark:border-zinc-800 dark:hover:border-zinc-600';
  // With Bluetooth off the brands would lead nowhere: the steps to turn it on take their place.
  if (cube.problem === 'bluetooth-off') {
    return (
      <div data-ui="SmartCubePanel.cubeStep" className="space-y-part">
        <ConnectSteps at="cube" mac />
        <BluetoothOffGuide />
      </div>
    );
  }
  return (
    <div data-ui="SmartCubePanel.cubeStep" className="space-y-part">
      <ConnectSteps at="cube" mac />
      <p className={`text-center ${GUIDE}`}>{t('smartCube.pick.title')}</p>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-item">
        {BRANDS.map((item) => (
          <button key={item.brand} type="button" data-ui="SmartCubePanel.brand" disabled={busy} onClick={() => void connectBrand(item.brand)} className={row}>
            <span className="min-w-0 flex-1">
              <span translate="no" className="block font-medium">{item.name}</span>
              <span translate="no" className="block truncate text-note text-faint">{item.models}</span>
            </span>
            {item.brand === 'gan' && <MarkChip>{t('smartCube.pick.macOnce')}</MarkChip>}
            <ChevronIcon className="size-4 shrink-0 text-faint" />
          </button>
        ))}
        <button type="button" data-ui="SmartCubePanel.brand" disabled={busy} onClick={() => void connectBrand(null)} className={row}>
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{t('smartCube.pick.unknown')}</span>
            <span className="block text-note text-faint">{t('smartCube.pick.unknownDetail')}</span>
          </span>
          <ChevronIcon className="size-4 shrink-0 text-faint" />
        </button>
      </div>
      <StatusLine cube={cube} />
    </div>
  );
}

type MacNote = 'hint' | 'match' | 'mismatch' | 'invalid';

// Step 2, a GAN cube (or MoYu AI 2023) whose MAC the browser cannot read:
// the field, with the last two bytes from the cube's name already in it, one
// Connect, and the ways to find the MAC folded under it.
function MacStep({ cube }: { cube: SmartCubeSnapshot }) {
  const { t } = useT();
  const [typed, setTyped] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const name = cube.deviceName;
  const tail = macTailFromName(name);
  const entry = readMacEntry(typed, name);
  const busy = cube.status !== 'needs-mac';
  // A whole MAC typed (or pasted), or the Bluetooth page's Manufacturer
  // Data, takes the field: the tail is not added to it.
  const read = entry.format === 'manufacturer_data';
  const whole = read || /0x/i.test(typed) || parseMac(typed.trim().replace(/[:\-\s]+$/, '')) !== null;
  const note: MacNote = entry.mac && (entry.tailMatches === true || read) ? 'match'
    : entry.tailMatches === false ? 'mismatch'
    : submitted && !entry.mac ? 'invalid' : 'hint';
  const submit = () => {
    trackConnectStep({ step: 'mac_submitted', format: entry.format, tail_matches: entry.tailMatches });
    if (!entry.mac) { setSubmitted(true); return; }
    void connectChosen(entry.mac);
  };
  const suffix = nameMacSuffix(name ?? '') ?? '';
  const noteText = note === 'hint' ? (tail ? t('smartCube.mac.fromName', { tail }) : t('smartCube.mac.example'))
    : note === 'match' ? (read ? t('smartCube.mac.read', { mac: entry.mac ?? '' }) : t('smartCube.mac.match'))
    : note === 'mismatch' ? t('smartCube.mac.mismatch', { tail: suffix })
    : t('smartCube.mac.invalid');
  return (
    <div data-ui="SmartCubePanel.macStep" className="space-y-part">
      <ConnectSteps at="mac" mac />
      <SettingsGroup>
        <SettingRow label={name ?? t('smartCube.device')} detail={(
          <span aria-live="polite" className={cube.problem ? NOTICE_TEXT : ''}>
            {cube.problem || busy ? <CubeStatusText cube={cube} dialog /> : t('smartCube.mac.once')}
          </span>
        )} wrapDetail />
        <SettingRow label={t('smartCube.mac.label')} stacked info="smartCube.mac">
          {(labelId) => (
            <form className="space-y-item" onSubmit={(event) => { event.preventDefault(); submit(); }}>
              <div className="flex gap-item">
                <label className={`${INPUT} flex items-center font-mono focus-within:ring-2 focus-within:ring-emerald-500`}>
                  <input value={typed} onChange={(event) => { setTyped(event.target.value); setSubmitted(false); }} aria-labelledby={labelId}
                    data-dialog-focus placeholder={tail ? 'AB:12:CD:34' : 'AB:12:CD:34:EF:56'} spellCheck={false} autoCapitalize="characters"
                    autoComplete="off" translate="no" className="w-0 min-w-0 flex-1 bg-transparent outline-none placeholder:text-zinc-400 dark:placeholder:text-zinc-600" />
                  {tail && !whole && <span aria-hidden translate="no" className="text-faint">:{tail}</span>}
                </label>
                <button type="submit" disabled={busy} className={buttonClass('primary')}>
                  <BusyLabel busy={cube.status === 'connecting'}>{t('practice.cube.connectShort')}</BusyLabel>
                </button>
              </div>
              <p data-ui="SmartCubePanel.macNote" title={noteText} className={`flex h-5 items-center gap-pair text-read ${note === 'match'
                ? DONE_TEXT
                : note === 'hint' ? 'text-secondary' : NOTICE_TEXT}`}>
                {note === 'match' && CHECK}
                <span className="truncate">{noteText}</span>
              </p>
            </form>
          )}
        </SettingRow>
      </SettingsGroup>
      <SmartCubeMacGuide name={name} />
      <div className="flex">
        <button type="button" data-ui="SmartCubePanel.macBack" className={buttonClass('secondary')} disabled={busy} onClick={leaveMacStep}>
          <ChevronIcon className="-ml-pair size-4 rotate-180" />{t('smartCube.steps.back')}
        </button>
      </div>
    </div>
  );
}

/** A turn as notation (R, U'). */
const notation = (turn: SmartCubeTurn) => `${turn.face}${turn.amount === 3 ? "'" : ''}`;
const SHOWN_TURNS = 8;
// The dialog holds the cube in its own frame, white on top and green in front,
// whatever the practice holding: the turns the check lists are the cube's own,
// so the faces they name are where the 3D cube turns.
const CUBE_FRAME = holdingFrame('white-green');

/**
 * The connected cube as it is, white on top and green in front, each turn
 * played as it comes. Until the cube has reported its state, a loader keeps
 * its place. Mounted only while the dialog is open, so nothing draws or turns
 * behind a closed one.
 */
function LiveCube({ state, className }: { state: CubeState | null; className: string }) {
  const guide = useMemo<CubeGuide | null>(() => (state ? { state, move: { frame: CUBE_FRAME, alg: '' } } : null), [state]);
  return (
    <div className={`flex aspect-square items-center justify-center ${className}`}>
      {guide ? <VirtualCube practice={null} holding={null} guide={guide} className="h-full w-full" /> : <Loader className="size-5 text-[#43bd89]" />}
    </div>
  );
}

// Step 3, once on a device: the cube is connected; a turn shows it comes through.
function VerifyStep({ cube, mac }: { cube: SmartCubeSnapshot; mac: boolean }) {
  const { t } = useT();
  const [turns, setTurns] = useState<string[]>([]);
  useEffect(() => subscribeTurns((turn) => setTurns((before) => [...before, notation(turn)].slice(-SHOWN_TURNS))), []);
  const model = cube.model ? ` (${cube.model})` : '';
  return (
    <div data-ui="SmartCubePanel.verifyStep" className="space-y-part">
      <ConnectSteps at="verify" mac={mac} />
      <SettingsGroup>
        <SettingRow label={`${cube.deviceName ?? t('smartCube.device')}${model}`}
          detail={<span className={`flex items-center gap-pair ${DONE_TEXT}`}>{CHECK}{t('smartCube.verify.connected')}</span>}>
          {cube.battery !== null && <span className="text-read"><BatteryLevel level={cube.battery} labelled /></span>}
        </SettingRow>
        <div className="flex flex-col items-center gap-item px-surface py-area">
          <p className={`text-center ${GUIDE}`}>{t('smartCube.verify.prompt')}</p>
          <div data-ui="SmartCubePanel.verifyCube" className="w-full max-w-48"><LiveCube state={cube.state} className="w-full" /></div>
          {/* Until the first turn, faint dashes hold the place the turns will take. */}
          <p translate="no" className={`flex h-9 items-center font-mono text-hero tracking-wide ${turns.length > 0 ? '' : 'text-zinc-300 dark:text-zinc-700'}`}>
            {turns.length > 0 ? turns.join(' ') : '– – –'}
          </p>
          <p className={`flex h-5 items-center gap-pair text-read ${DONE_TEXT} ${turns.length > 0 ? '' : 'invisible'}`}>
            {CHECK}{t('smartCube.verify.passed')}
          </p>
        </div>
      </SettingsGroup>
      <div className="flex justify-center">
        <button type="button" className={buttonClass('primary')} onClick={finishVerify}>{t('smartCube.verify.start')}</button>
      </div>
    </div>
  );
}

// The smart cube dialog. In the browser, connecting goes in steps: which
// cube (only on a device that has not connected one), its MAC (only where
// the browser cannot read it) and, once per device, a turn to see it works.
// Otherwise, and in the iOS app (which lists the cubes it finds and reads
// their MACs), it is setting rows like the top page's: the cube (what it is
// doing, and connecting or disconnecting it; once connected its battery,
// state and "mark as solved"), the MAC address and the solves it recorded.
// Explanations are behind each (i). The developer cube is connected from
// developer mode (HomeSettings) and shows here as the cube.
export function SmartCubePanel() {
  const mounted = useMounted();
  const cube = useSmartCube();
  useSmartCubeSettings();
  // The app scans while this panel is open; closing it ends the scan.
  useEffect(() => () => { void stopScan(); }, []);
  if (!mounted) return null;
  const native = isNativeApp();
  const steps = !unsupportedReason() && !cube.virtual;
  const connected = cube.status === 'connected';
  const mac = macStepFor(cube.deviceName);
  if (steps && connected && cube.verify) return <VerifyStep cube={cube} mac={mac && !native} />;
  // Connecting with the MAC typed there stays on the MAC step, its field kept.
  if (steps && !native && cube.macStep) return <MacStep key={cube.deviceName ?? ''} cube={cube} />;
  if (steps && !native && !connected && !cubeKnownHere()) return <CubeStep cube={cube} />;
  return <SettingsView />;
}

function SettingsView() {
  const { t, tn } = useT();
  const solveCount = useSmartSolveCount();
  const cube = useSmartCube();
  const { macs, lastCube } = useSmartCubeSettings();
  const [mac, setMac] = useState('');
  const [forgot, setForgot] = useState(false);

  const unsupported = unsupportedReason();
  // The iOS app has no browser dialog to choose a cube in: it scans and lists them.
  const native = isNativeApp();
  const scanning = cube.status === 'scanning';
  const busy = cube.status === 'choosing' || scanning || cube.status === 'reading-mac' || cube.status === 'connecting';
  const connected = cube.status === 'connected';
  const askMac = cube.status === 'needs-mac';
  // The app may not use Bluetooth: connecting cannot work, so the way to Settings is there in its
  // place, until recheckBluetoothAllowed finds it allowed. Android asks again itself: a link beside the words there.
  const denied = native && !isAndroidApp() && !connected && cube.problem === 'bluetooth-denied';
  // The connected cube's MAC (read, worked out or typed), to copy to the web: in place of the field, as tall.
  const linkMac = connected ? parseMac(cube.link?.mac ?? '') : null;
  const connectedMac = linkMac ? formatMac(linkMac) : null;
  // The developer cube works where Bluetooth does not, so its part shows there too.
  const testCube = cube.virtual && (connected || cube.status === 'connecting');
  // The app offers the last cube by name instead (connectLast).
  const canReconnect = !native && cube.status === 'idle' && hasChosenDevice();
  // In the browser the MAC is typed on its own step; here it shows once
  // connected (to copy), with the button that forgets the saved ones.
  const macRow = native || connectedMac !== null || Object.keys(macs).length > 0;
  const state = cube.state === null
    ? t('smartCube.state.unknown')
    : t(stateEquals(cube.state, SOLVED) ? 'smartCube.state.solved' : 'smartCube.state.unsolved');
  const name = cube.virtual ? t('smartCube.test.title') : cube.deviceName;
  const model = connected && cube.model && !cube.virtual ? ` (${cube.model}${cube.firmware ? ` ${cube.firmware}` : ''})` : '';

  return (
    <div data-ui="SmartCubePanel" className="space-y-part text-read">
      {!native && !connected && cube.problem === 'bluetooth-off' && <BluetoothOffGuide />}
      {(!unsupported || testCube) ? (
        <SettingsGroup>
          <SettingRow
            label={name ? `${name}${model}` : t('smartCube.device')}
            detail={(
              <span aria-live="polite" className={cube.problem && !connected ? NOTICE_TEXT : ''}>
                <CubeStatusText cube={cube} dialog />
                {isAndroidApp() && inSettings(cube.problem) && !connected && (
                  <>{' '}<button type="button" className={`${LINK} underline`} onClick={() => void openBluetoothSettings()}>{t('smartCube.openSettings.android')}</button></>
                )}
                {cube.problem === 'location-needed' && !connected && (
                  <>{' '}<button type="button" data-ui="SmartCubePanel.continue" className={`${LINK} underline`} onClick={() => void continueAsked()}>{t('smartCube.continue')}</button></>
                )}
              </span>
            )}
            wrapDetail={cubeStatusTells(cube)}
          >
            <div className="flex flex-wrap gap-item">
              {connected && <button type="button" className={buttonClass('secondary')} onClick={disconnect}>{t('smartCube.disconnect')}</button>}
              {/* A real cube can be connected in place of the developer cube. */}
              {unsupported || (connected && !cube.virtual) ? null : denied ? (
                <button type="button" data-ui="SmartCubePanel.openSettings" className={buttonClass('primary')} onClick={() => void openBluetoothSettings()}>
                  {t('smartCube.openSettings')}
                </button>
              ) : native ? (
                <>
                  {lastCube && (
                    <button type="button" className={buttonClass('primary')} disabled={busy} onClick={() => void connectLast(mac)}>
                      {t('smartCube.connectLast', { name: lastCube.name })}
                    </button>
                  )}
                  {scanning ? (
                    <button type="button" className={buttonClass('secondary')} onClick={() => void stopScan()}>{t('smartCube.stopScan')}</button>
                  ) : (
                    <button type="button" className={buttonClass(lastCube ? 'secondary' : 'primary')} disabled={busy} onClick={() => void startScan()}>
                      {t('smartCube.scan')}
                    </button>
                  )}
                </>
              ) : (
                <button type="button" className={buttonClass('primary')} disabled={busy} onClick={() => void connect()}>{t('smartCube.connect')}</button>
              )}
              {canReconnect && (
                <button type="button" className={buttonClass('secondary')} onClick={() => void connectChosen()}>{t('smartCube.reconnect')}</button>
              )}
            </div>
          </SettingRow>
          {native && !connected && cube.found.length > 0 && (
            <ul aria-label={t('smartCube.found')} className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {cube.found.map((found) => (
                <li key={found.deviceId}>
                  <SettingRow label={found.name}>
                    <button type="button" className={buttonClass('secondary')} disabled={cube.status === 'connecting'}
                      onClick={() => void connectFound(found.deviceId, mac)}>
                      {t('smartCube.connectFound')}
                    </button>
                  </SettingRow>
                </li>
              ))}
            </ul>
          )}
          {/* Only once the connected cube has reported its level: every
              driver asks for it on connecting, so a cube that never answers
              shows no row at all rather than a dash. */}
          {connected && cube.battery !== null && (
            <SettingRow label={t('smartCube.battery')}>
              <span className="text-read"><BatteryLevel level={cube.battery} labelled /></span>
            </SettingRow>
          )}
          {connected ? (
            // The cube beside its state, with the button that sets both back
            // to solved when the screen no longer matches the cube in hand.
            <div data-ui="SmartCubePanel.state" className="flex items-center gap-area px-surface py-part">
              <div className="min-w-0 flex-1 space-y-item">
                <div>
                  <div className="flex items-center gap-pair text-read font-medium">
                    <span>{t('smartCube.state')}</span>
                    <InfoTip help="smartCube.state" />
                  </div>
                  <p className="truncate text-note text-faint">{state}</p>
                </div>
                <MarkSolvedButton variant="button" />
              </div>
              <LiveCube state={cube.state} className="w-24 shrink-0 [--cube-fill:1]" />
            </div>
          ) : (
            <SettingRow label={t('smartCube.state')} info="smartCube.state">
              <span className="text-read text-body">-</span>
            </SettingRow>
          )}
        </SettingsGroup>
      ) : (
        <SettingsGroup>
          <SettingRow label={t('smartCube.device')} detail={<UnsupportedText reason={unsupported} />} wrapDetail />
        </SettingsGroup>
      )}

      {!unsupported && macRow && (
        <SettingsGroup>
          <SettingRow label={t('smartCube.mac.label')} stacked info={native ? 'smartCube.macNative' : 'smartCube.mac'}>
            {(labelId) => (
              <div className="space-y-item">
                {connectedMac ? (
                  <div className="flex h-8 items-center gap-pair">
                    <span className="select-all font-mono text-read">{connectedMac}</span>
                    <CopyButton text={connectedMac} />
                  </div>
                ) : native && (
                  <div className="flex gap-item">
                    <input value={mac} onChange={(event) => setMac(event.target.value)} aria-labelledby={labelId}
                      placeholder="AB:12:CD:34:EF:56" spellCheck={false} autoCapitalize="characters"
                      className={`${INPUT} font-mono`} />
                    {askMac && (
                      <button type="button" className={buttonClass('primary')} onClick={() => void connectChosen(mac)}>{t('practice.cube.connectShort')}</button>
                    )}
                  </div>
                )}
                {Object.keys(macs).length > 0 && (
                  <button type="button" className={buttonClass('secondary')} onClick={() => { forgetMac(); setForgot(true); }}>
                    {t('smartCube.forgetMacs')}
                  </button>
                )}
                {forgot && Object.keys(macs).length === 0 && <p role="status" className="text-read text-secondary">{t('smartCube.forgotMacs')}</p>}
              </div>
            )}
          </SettingRow>
        </SettingsGroup>
      )}

      {(!unsupported || (solveCount ?? 0) > 0) && (
        <SettingsGroup>
          <SettingRow label={t('smartCube.records.title')} info="smartCube.records" infoParams={{ max: MAX_SMART_SOLVES }}
            detail={solveCount === null ? '-' : tn('smartCube.records.count', solveCount)}>
            {(solveCount ?? 0) > 0 && (
              <button type="button" className={buttonClass('danger')}
                onClick={() => { if (window.confirm(t('smartCube.records.confirmClear'))) void clearSmartSolves(); }}>
                {t('smartCube.records.clear')}
              </button>
            )}
          </SettingRow>
        </SettingsGroup>
      )}
      {CubeTrialLog && native && <Suspense fallback={null}><CubeTrialLog /></Suspense>}
    </div>
  );
}
