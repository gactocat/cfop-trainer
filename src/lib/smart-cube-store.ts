// The smart cube connection: one cube (any protocol in smart-cube/protocols.ts),
// its battery and model, and the cube state tracked from its turns. Same store contract as the app's other
// stores; turns are also pushed to `subscribeTurns` listeners so a trainer can
// follow them one by one.
//
// The browser chooses the cube in its own dialog (Web Bluetooth). The iOS app
// has no such dialog: it scans with the Bluetooth plugin, lists the cubes found
// and connects the one picked, or the cube it connected last time.

import { appPath } from '@/lib/locale-path';
import { track, type AnalyticsEvents } from '@/lib/analytics';
import { getAppDialog, openAppDialog } from '@/lib/app-dialog';
import { noteDiagnostic, registerNoteContext } from '@/lib/dev-mode/diagnostics';
import { noteSmartCube } from '@/lib/cube-perf';
import { addLinkGuard } from '@/lib/leave-guard';
import { isAndroidApp, isNativeApp } from '@/lib/native';
import { noteTrial } from '@/lib/smart-cube/cube-trial';
import { SOLVED, applyTurn, stateEquals, stateFromArrays, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import type { CubeCapabilities, CubeEvent, SmartCubeBrand, SmartCubeProtocolId } from '@/lib/smart-cube/cube-protocol';
import type { CubeConnection, CubeConnectionHandlers, CubeTrafficRecord } from '@/lib/smart-cube/cube-session';
import { formatMac, parseMac } from '@/lib/smart-cube/gan-gen4';
import type { FoundCube } from '@/lib/smart-cube/gan-native-bluetooth';
import { MacNeededError, UnsupportedCubeError, connectCube, requestCube, watchGanMac, webBluetoothSupport } from '@/lib/smart-cube/gan-web-bluetooth';
import { macCandidatesFromDeviceInfo, macsMatchingName, type DeviceInfoReport } from '@/lib/smart-cube/device-info';
import { getDevModeSnapshot } from '@/lib/dev-mode/dev-mode-settings';
import { analyticsModel, CUBE_FAMILIES, cubeFamily, macsToTry, type CubeFamily } from '@/lib/smart-cube/protocols';
import { faceletsDecision } from '@/lib/smart-cube/state-sync';
import { bluetoothOs, offMeansNoAdapter, smartCubeUnsupported, type BluetoothOs, type SmartCubeUnsupported } from '@/lib/smart-cube/support';
import type { UnsupportedKind } from '@/lib/smart-cube/unsupported-kind';
import * as settings from '@/lib/smart-cube-settings-store';

export type { FoundCube };
export type SmartCubeStatus = 'idle' | 'choosing' | 'scanning' | 'reading-mac' | 'needs-mac' | 'connecting' | 'connected';
/** Why the last attempt or connection ended, for the settings panel. */
export type SmartCubeProblem =
  | 'unsupported' | 'invalid-mac' | 'wrong-mac' | 'lost' | 'failed'
  // Also in the browser, where the dialog shows how to turn it on (bluetoothOff).
  | 'bluetooth-off'
  // iOS app only.
  | 'none-found' | 'bluetooth-denied'
  // Android app only: no Bluetooth at all, and what a scan needs on Android 10 and 11.
  | 'bluetooth-missing' | 'location-needed' | 'location-denied' | 'location-off';

/** The link in use, for developer mode's cube monitor (never sent anywhere: it has the MAC). */
export interface SmartCubeLink {
  brand: SmartCubeBrand;
  protocol: SmartCubeProtocolId;
  /** Empty when the protocol needs none. */
  mac: string;
  capabilities: CubeCapabilities;
}

/** What the cube says it is beyond model and firmware, where its protocol reports it. */
export interface SmartCubeHardware {
  hardwareVersion: string | null;
  productDate: string | null;
  gyroSupported: boolean | null;
}

export interface SmartCubeSnapshot {
  status: SmartCubeStatus;
  problem: SmartCubeProblem | null;
  deviceName: string | null;
  battery: number | null;
  /** When the battery was last read (performance.now()). */
  batteryAt: number | null;
  model: string | null;
  firmware: string | null;
  hardware: SmartCubeHardware | null;
  link: SmartCubeLink | null;
  /** The chosen cube's Device Information, where it was read (developer mode, or to guess the MAC); it may hold the MAC. */
  deviceInfo: DeviceInfoReport | null;
  /** When the connection came up (performance.now()); kept while it reconnects. */
  connectedAt: number | null;
  /** Tracked cube state in the cube's own frame; null until the cube reports it. */
  state: CubeState | null;
  /** iOS app: cubes found by the last scan, to pick from. */
  found: readonly FoundCube[];
  /** Counts "mark as solved", so a guide in progress can start again from the new state. */
  calibration: number;
  /** The cube connected (or connecting) is the test cube, made in software (test-cube.ts). */
  virtual: boolean;
  /**
   * The link was lost and is being made again (status stays `connected`
   * and `state` is kept, so the screens stay as they are). Gives up after
   * RECONNECT_MS, and only then goes idle with the problem `lost`.
   */
  reconnecting: boolean;
  /**
   * The first cube connected on this device: the dialog asks for a turn to
   * show the link works (once per device, `verified` in the settings).
   */
  verify: boolean;
  /**
   * In the browser, the dialog is on its MAC step: the MAC is asked for, or
   * a link made with the MAC from that step is coming up (or tried once
   * more). It stays there until connected, and a failure comes back to it
   * with its reason, so the steps never go back to choosing the cube.
   */
  macStep: boolean;
}

export interface SmartCubeTurn {
  face: Face;
  /** 1 clockwise, 3 counter-clockwise: the cube reports quarter turns. */
  amount: 1 | 3;
  /** Cube clock, ms. */
  cubeTime: number;
  /** Host clock (performance.now()) when the turn arrived. */
  hostTime: number;
  /** State after the turn. */
  state: CubeState;
}

const INITIAL: SmartCubeSnapshot = {
  status: 'idle', problem: null, deviceName: null, battery: null, batteryAt: null, model: null, firmware: null, hardware: null,
  link: null, deviceInfo: null, connectedAt: null, state: null, found: [],
  calibration: 0, virtual: false, reconnecting: false, verify: false, macStep: false,
};
/** No notification for this long means the link is gone (the cube streams gyro data about 10 times a second). */
const SILENCE_MS = 3000;
/** A cube that does not stream is asked for its battery when quiet this long, so its answer shows the link is up. */
const PING_MS = 1000;
/** A lost link is tried again for this long before the cube counts as gone. */
const RECONNECT_MS = 30000;
/** The wait before each try to reconnect. */
const RETRY_MS = 1000;
/** How long the iOS app scans before it stops by itself. */
const SCAN_MS = 15000;
/** After "mark as solved", how long only the cube's solved report counts (an older one may still be on its way). */
const RESET_CONFIRM_MS = 2000;

/** The cube picked in the browser dialog or from the app's scan, ready to connect. */
interface ChosenCube {
  name: string | null;
  /** iOS app: CoreBluetooth's identifier, remembered once the connection works. */
  nativeId: string | null;
  /** iOS app: the MAC read from the scan, if any. */
  scannedMac: string | null;
  /** The test cube rather than a cube over Bluetooth. */
  virtual?: boolean;
  /** What the cube is, by its name; null for the test cube (a GAN Gen4 cube made in software). */
  family: CubeFamily | null;
  /**
   * Connect with these MACs to try (none for a cube that needs none). With
   * none and `guess` (Web Bluetooth only), the MACs are guessed from the
   * cube's Device Information.
   */
  open(macs: readonly string[], handlers: CubeConnectionHandlers, guess?: (report: DeviceInfoReport) => string[]): Promise<CubeConnection>;
}

let snapshot = INITIAL;
const listeners = new Set<() => void>();
const turnListeners = new Set<(turn: SmartCubeTurn) => void>();
// The cube's orientation as it reports it (cubes with a gyro): the drills count regrips from it.
const gyroListeners = new Set<(quaternion: { x: number; y: number; z: number; w: number }) => void>();
let chosen: ChosenCube | null = null;
let connection: CubeConnection | null = null;
let heartbeat: ReturnType<typeof setInterval> | null = null;
let lastNotification = 0;
let valid = 0;
let invalid = 0;
let confirmed = false;
// The MACs the connection was opened with (empty for a cube that needs none); null before any.
let pendingMacs: readonly string[] | null = null;
// The MACs of this attempt are guesses (from Device Information): none that reads asks for the MAC, not "wrong MAC".
let guessing = false;
// After "mark as solved" on a cube that cannot be reset, its own reports would bring the old state back.
let ignoreReports = false;
let lastPing = 0;
// Analytics: a failed attempt is reported once, with which attempt of this
// page load it was and how it was started.
let failureReported = false;
let attempts = 0;
let attemptVia: ConnectVia = 'chooser';
let endReason: SmartCubeProblem | 'user' | null = null;
let lastMoveSerial: number | null = null;
// Cube clock minus host clock, for turns recovered from the cube's history.
let clockOffset: number | null = null;
// Until then (performance.now()), FACELETS reports wait for the cube to confirm a reset.
let resetUntil = 0;
// While reconnecting: when it gives up (performance.now()), the try waiting,
// and a number for each try so a late one is dropped.
let reconnectUntil = 0;
let lostAt = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectTry = 0;
// Analytics (lib/analytics.ts): a real cube's connection was reported, so its end is too.
let announced = false;
/** The connected cube as analytics names it (brand and model, never its name or MAC), once announced. */
let announcedCube: { brand: SmartCubeBrand; model: string | null } | null = null;

// For developer notes (diagnostics.ts): the latest gyro report and turns, kept
// here only, never shown.
let lastGyro: { x: number; y: number; z: number; w: number; at: number } | null = null;
let recentTurns: { face: Face; amount: 1 | 3; at: number }[] = [];
const RECENT_TURNS = 12;
const round3 = (n: number) => Math.round(n * 1000) / 1000;
registerNoteContext('smartCube', () => ({
  status: snapshot.status, problem: snapshot.problem, reconnecting: snapshot.reconnecting,
  reconnectLeftMs: snapshot.reconnecting ? Math.max(0, Math.round(reconnectUntil - performance.now())) : null,
  virtual: snapshot.virtual, deviceName: snapshot.deviceName,
  model: snapshot.model, firmware: snapshot.firmware, battery: snapshot.battery, stateKnown: snapshot.state !== null,
  lastGyro, recentTurns, now: Math.round(performance.now()),
}));

// A full page load ends a Web Bluetooth connection: after a deploy, moves stay
// client-side while a cube is connecting, connected or reconnecting (status
// stays `connected`), the test cube too (lib/deploy-watch.ts).
if (typeof window !== 'undefined') {
  addLinkGuard(() => snapshot.status === 'connecting' || snapshot.status === 'connected');
}

function update(patch: Partial<SmartCubeSnapshot>) {
  const next = { ...snapshot, ...patch };
  // On the MAC step while the MAC is asked for, and while a link from it comes up.
  next.macStep = !isNativeApp() && (next.status === 'needs-mac' || (next.status === 'connecting' && snapshot.macStep));
  if ((next.status === 'connected') !== (snapshot.status === 'connected')) noteSmartCube(next.status === 'connected');
  if (process.env.NEXT_PUBLIC_CUBE_TRIAL === '1' && (next.status !== snapshot.status || next.problem !== snapshot.problem || next.reconnecting !== snapshot.reconnecting)) {
    noteTrial(`screen: ${next.status}${next.reconnecting ? ', connecting again' : ''}${next.problem ? `, ${next.problem}` : ''}`);
  }
  snapshot = next;
  listeners.forEach((l) => l());
}

export const getSnapshot = () => snapshot;
export const getServerSnapshot = () => INITIAL;
export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function subscribeTurns(listener: (turn: SmartCubeTurn) => void) {
  turnListeners.add(listener);
  return () => { turnListeners.delete(listener); };
}
/** The cube's orientation each time it sends one (only cubes with a gyro do, in whatever axes they use). */
export function subscribeGyro(listener: (quaternion: { x: number; y: number; z: number; w: number }) => void) {
  gyroListeners.add(listener);
  return () => { gyroListeners.delete(listener); };
}

/** Everything the cube sends and is sent, as it happens: developer mode's cube monitor only. */
export interface SmartCubeTap {
  traffic?(record: CubeTrafficRecord): void;
  event?(event: CubeEvent): void;
}
const taps = new Set<SmartCubeTap>();
export function subscribeTap(tap: SmartCubeTap) {
  taps.add(tap);
  return () => { taps.delete(tap); };
}

/** Why a smart cube cannot be used here, or null when it can. */
export function unsupportedReason(): SmartCubeUnsupported | null {
  if (typeof window === 'undefined') return 'browser';
  return smartCubeUnsupported({
    hasBluetooth: 'bluetooth' in navigator,
    secureContext: window.isSecureContext,
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    nativeApp: isNativeApp(),
  });
}

export const hasChosenDevice = () => chosen !== null;

type NativeTransport = typeof import('@/lib/smart-cube/gan-native-bluetooth');
let nativeTransport: Promise<NativeTransport> | null = null;
// Only the app loads the plugin, so the web bundle does not grow.
const loadNative = () => (nativeTransport ??= import('@/lib/smart-cube/gan-native-bluetooth'));

function problemOf(error: unknown): SmartCubeProblem {
  const problem = (error as { problem?: unknown } | null)?.problem;
  switch (problem) {
    case 'bluetooth-off': case 'bluetooth-denied': case 'bluetooth-missing':
    case 'location-needed': case 'location-denied': case 'location-off':
      return problem;
  }
  const message = error instanceof Error ? error.message : '';
  return /Gen4|services the app knows/.test(message) ? 'unsupported' : 'failed';
}

/** How an attempt was started, for analytics: the browser's chooser (or the app's scan), a MAC typed on the MAC step, or Reconnect. */
type ConnectVia = 'chooser' | 'field' | 'reconnect';

/** A new attempt to connect the chosen cube: its failure is reported once. */
function newAttempt(via: ConnectVia) {
  failureReported = false;
  attempts++;
  attemptVia = via;
}

/** Whether the browser reads advertisements (Chrome's experimental flag), so a GAN cube's MAC; for analytics. */
const advertisementsFlag = () => !isNativeApp() && webBluetoothSupport().watchAdvertisements;

type ConnectStep = AnalyticsEvents['smart_cube_connect_step'];
/** One step of connecting in the browser, for analytics (never the cube's name or MAC). */
export function trackConnectStep(step: ConnectStep) {
  if (isNativeApp()) return;
  track('smart_cube_connect_step', step);
}

type CubeOutcome = 'smart_cube_connected' | 'smart_cube_connect_failed';
/**
 * A connection's outcome: the website's event as it is, or, in the iOS app,
 * the few properties it sends from 1.1 on (native-error-tracking.ts), loaded
 * only there.
 */
function trackOutcome<E extends CubeOutcome>(event: E, properties: AnalyticsEvents[E]) {
  // Known at build time: the website's bundle has no chunk for the app's tracking.
  if (process.env.NEXT_PUBLIC_NATIVE_APP !== '1' || !isNativeApp()) {
    track(event, properties);
    return;
  }
  const { brand } = properties;
  const model = 'model' in properties ? properties.model : null;
  const stage = 'stage' in properties ? properties.stage : null;
  void import('@/lib/native-error-tracking')
    .then((tracking) => tracking.trackNativeCubeEvent(event, { brand, model, ...(stage ? { stage } : {}) }))
    .catch(() => {});
}

/**
 * The real cube connected now, for the solve and practice events (so the
 * smart cube figures can be split by brand); null without one or with the
 * test cube. The model is null until it has been read.
 */
export function cubeForAnalytics(): { brand: SmartCubeBrand; model: string | null } | null {
  if (snapshot.status !== 'connected' || snapshot.virtual || !snapshot.link) return null;
  return announcedCube ?? { brand: snapshot.link.brand, model: null };
}

/** A solve or practice event's cube: brand and model when timed by a real cube, else null for both. */
export function cubeKind(smartCube: boolean): { brand: SmartCubeBrand | null; model: string | null } {
  const cube = smartCube ? cubeForAnalytics() : null;
  return { brand: cube?.brand ?? null, model: cube?.model ?? null };
}

/** Where the smart cube dialog was opened from, for analytics. */
export type SmartCubeDialogSource = Extract<ConnectStep, { step: 'dialog_opened' }>['source'];

type Unavailable = Extract<ConnectStep, { step: 'bluetooth_unavailable' }>;
/** Each kind of Bluetooth that cannot be used is reported once per page load. */
const unavailableSent = new Set<string>();
/** Each of Unavailable's kinds without its step. */
type UnavailableKind = Unavailable extends infer U ? (U extends Unavailable ? Omit<U, 'step'> : never) : never;
function reportUnavailable(step: UnavailableKind) {
  const key = `${step.reason}:${step.detail}`;
  if (unavailableSent.has(key)) return;
  unavailableSent.add(key);
  trackConnectStep({ step: 'bluetooth_unavailable', ...step } as Unavailable);
}

/** Whether the system's Bluetooth is on, as the browser says (null when it cannot say). */
async function bluetoothAvailable(): Promise<boolean | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.bluetooth?.getAvailability) return null;
    return await navigator.bluetooth.getAvailability();
  } catch {
    return null;
  }
}

/**
 * Why Bluetooth cannot be used here, for analytics: no Web Bluetooth in this
 * browser (iPhone's Safari, Firefox...), or Bluetooth off. Checked as the
 * dialog opens, without waiting on it.
 */
function checkBluetooth() {
  if (isNativeApp()) {
    void recheckBluetoothAllowed();
    return;
  }
  const unsupported = unsupportedReason();
  if (unsupported) {
    reportUnavailable({ reason: 'no_web_bluetooth', detail: unsupported });
    return;
  }
  offBrand = undefined;
  void bluetoothAvailable().then((available) => {
    if (available === false) {
      reportUnavailable({ reason: 'off', detail: 'availability' });
      bluetoothOff('availability');
    } else if (snapshot.problem === 'bluetooth-off' && snapshot.status === 'idle') {
      // Turned on while the dialog was closed.
      update({ problem: null });
    }
  });
}

/** The system whose steps turn Bluetooth on, from the browser. */
export function currentBluetoothOs(): BluetoothOs {
  if (typeof navigator === 'undefined') return 'other';
  const hints = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData;
  return bluetoothOs(navigator.userAgent, hints?.platform ?? '');
}

/**
 * The brand picked before the chooser that found Bluetooth off (null for
 * "not sure"; undefined when none was picked), so trying again goes on to
 * the same chooser.
 */
let offBrand: SmartCubeBrand | null | undefined;
/** The guide's showings already reported this page load, one per way it was found. */
const guideSent = new Set<string>();
/** Try again pressed and Bluetooth still off, in a row (this page load). */
let offStreak = 0;
/** Still off this many times in a row: the guide adds how to tell there is no Bluetooth, and other ways. */
const STREAK_FOR_CHECK = 2;
/** The check's showing reported this page load. */
let checkSent = false;

/**
 * Whether the Bluetooth guide shows how to tell this device has no Bluetooth
 * and the other ways to connect: where Chrome's "off" means no adapter
 * (Windows, Linux, ChromeOS), or after Try again found it still off twice in
 * a row.
 */
export function bluetoothCheckShown(): boolean {
  return offMeansNoAdapter(currentBluetoothOs()) || offStreak >= STREAK_FOR_CHECK;
}

function reportCheck(why: 'no_adapter' | 'still_off') {
  if (checkSent) return;
  checkSent = true;
  trackConnectStep({ step: 'bluetooth_check_shown', os: currentBluetoothOs(), why });
}

/**
 * In the browser, Bluetooth is off (or has no adapter): the dialog shows how
 * to turn it on (on Windows, Linux and ChromeOS, how to tell there is none,
 * and other ways) and Try again. Never in the iOS app, which says so itself.
 */
function bluetoothOff(found: 'availability' | 'no_adapter', brand?: SmartCubeBrand | null) {
  if (isNativeApp() || connection || snapshot.status !== 'idle') return;
  if (brand !== undefined) offBrand = brand;
  update({ problem: 'bluetooth-off' });
  if (!guideSent.has(found)) {
    guideSent.add(found);
    trackConnectStep({ step: 'bluetooth_guide_shown', os: currentBluetoothOs(), found });
  }
  if (offMeansNoAdapter(currentBluetoothOs())) reportCheck('no_adapter');
}

/**
 * Try again from the Bluetooth guide (from a click): check Bluetooth once
 * more and, when it is on, go on to the browser's chooser (with the brand
 * picked before), or back to picking the brand when none was picked yet.
 * Returns whether Bluetooth is still off.
 */
export async function retryBluetooth(): Promise<boolean> {
  if (isNativeApp()) return false;
  // Asked before the chooser: the click's activation lasts a few seconds, which this check is well within.
  const available = await bluetoothAvailable();
  const stillOff = available === false;
  trackConnectStep({
    step: 'bluetooth_retry', os: currentBluetoothOs(), result: stillOff ? 'still_off' : 'on', check_shown: bluetoothCheckShown(),
  });
  if (stillOff) {
    offStreak += 1;
    if (offStreak >= STREAK_FOR_CHECK) reportCheck('still_off');
    return true;
  }
  offStreak = 0;
  update({ problem: null });
  const brand = offBrand;
  offBrand = undefined;
  if (brand !== undefined || settings.cubeKnownHere()) await connect('', brand ?? null);
  return false;
}

/** How long the browser's chooser was open, as a range (it never says whether it listed a cube). */
function openFor(since: number): '<3s' | '3-10s' | '10-30s' | '30s+' {
  const seconds = (performance.now() - since) / 1000;
  return seconds < 3 ? '<3s' : seconds < 10 ? '3-10s' : seconds < 30 ? '10-30s' : '30s+';
}

/** Open the smart cube dialog (unless it is open already), noting where from. */
export function openSmartCubeDialog(source: SmartCubeDialogSource) {
  if (getAppDialog() === 'smartCube') return;
  trackConnectStep({ step: 'dialog_opened', source });
  checkBluetooth();
  openAppDialog('smartCube');
}

/** Where a connection attempt stopped, for analytics. */
type FailedStage = 'not_found' | 'mac_needed' | 'decrypt_failed' | 'unsupported' | 'timeout' | 'bluetooth_off' | 'bluetooth_denied' | 'failed';

/**
 * Report a failed attempt once: the cube's brand and protocol when known,
 * never its name or MAC. An unsupported device's kind comes a little later,
 * so its event waits for it (two seconds at most); nothing else does.
 */
function reportFailure(stage: FailedStage, error?: unknown, family: CubeFamily | null | undefined = chosen?.family) {
  if (failureReported || chosen?.virtual) return;
  failureReported = true;
  const message = error instanceof Error ? error.message : '';
  const timedOut = /time(d)? ?out/i.test(message);
  const failure = {
    brand: family?.brand ?? null,
    // The protocol is known once connected, or when the brand has only one.
    protocol: connection?.protocol ?? (family && family.protocols.length === 1 ? family.protocols[0].id : null),
    stage: stage === 'failed' && timedOut ? 'timeout' : stage,
    attempt: attempts,
    via: attemptVia,
    flag: advertisementsFlag(),
    platform: 'web',
  } as const;
  const send = (unsupported_kind: UnsupportedKind | null) => trackOutcome('smart_cube_connect_failed', { ...failure, unsupported_kind });
  if (error instanceof UnsupportedCubeError) void error.kind.then(send);
  // Unsupported by its name alone: never connected.
  else send(stage === 'unsupported' && !family ? 'unknown_name' : null);
}

const STAGE_OF: Partial<Record<SmartCubeProblem, FailedStage>> = {
  unsupported: 'unsupported', 'bluetooth-off': 'bluetooth_off', 'bluetooth-denied': 'bluetooth_denied', failed: 'failed',
  'bluetooth-missing': 'bluetooth_off', 'location-off': 'bluetooth_off', 'location-denied': 'bluetooth_denied',
};

/** A hardware name made of printable characters: data that decrypted. */
const readable = (name: string | undefined) => !!name && /^[\x20-\x7e]+$/.test(name);

const linkOf = (link: CubeConnection): SmartCubeLink => ({
  brand: link.brand, protocol: link.protocol, mac: link.mac, capabilities: link.capabilities,
});

function onEvent(event: CubeEvent) {
  taps.forEach((tap) => tap.event?.(event));
  switch (event.type) {
    case 'HARDWARE':
      update({
        model: event.hardwareName ?? null, firmware: event.softwareVersion ?? null,
        hardware: { hardwareVersion: event.hardwareVersion ?? null, productDate: event.productDate ?? null, gyroSupported: event.gyroSupported ?? null },
        // The MAC that worked is known by now where several were tried.
        link: connection ? linkOf(connection) : snapshot.link,
      });
      // Reported once the model is known: the model, brand and protocol only, never the cube's name or MAC.
      if (!announced && !snapshot.virtual && connection) {
        announced = true;
        if (!settings.getSnapshot().verified) {
          update({ verify: true });
          trackConnectStep({ step: 'verify_shown' });
        }
        const model = analyticsModel(connection.protocol, event.hardwareName ?? null, connection.deviceName);
        announcedCube = { brand: connection.brand, model };
        trackOutcome('smart_cube_connected', {
          model,
          brand: connection.brand,
          protocol: connection.protocol,
          // The page's English path (/ja/solve/cfop is /solve/cfop), as before pages in other languages.
          screen: appPath(window.location.pathname),
          flag: advertisementsFlag(),
          attempt: attempts,
          via: attemptVia,
          platform: 'web',
        });
      }
      // A readable model name proves the MAC decrypts the data; remember it.
      if (!confirmed && readable(event.hardwareName) && chosen?.name && !chosen.virtual && connection) {
        confirmed = true;
        if (connection.mac) {
          settings.rememberMac(chosen.name, connection.mac);
          // Reconnect with the MAC that worked, not every one tried.
          pendingMacs = [connection.mac];
        }
        if (chosen.nativeId) settings.rememberLastCube(chosen.nativeId, chosen.name);
        else settings.rememberWebBrand(connection.brand);
      }
      break;
    case 'BATTERY':
      update({ battery: event.batteryLevel, batteryAt: performance.now() });
      break;
    case 'GYRO': {
      const { x, y, z, w } = event.quaternion;
      lastGyro = { x: round3(x), y: round3(y), z: round3(z), w: round3(w), at: Math.round(performance.now()) };
      gyroListeners.forEach((listener) => listener(event.quaternion));
      break;
    }
    case 'FACELETS': {
      // The cube's own state, reported on request and about once a second.
      // Resync to it only when no turn is in flight (the turns applied are
      // newer) and not while a reset is being confirmed (see markSolved).
      if (ignoreReports) break;
      const state = stateFromArrays(event.state.CP, event.state.CO, event.state.EP, event.state.EO);
      if (!state) break;
      const decision = faceletsDecision({
        reported: state, serial: event.serial, lastMoveSerial, confirmingReset: performance.now() < resetUntil,
      });
      if (decision === 'skip') break;
      if (decision === 'confirm-reset') {
        // Solved, plus any turn made since the button, is already the state here.
        resetUntil = 0;
        lastMoveSerial ??= event.serial;
        break;
      }
      lastMoveSerial = event.serial;
      // Most reports repeat the state tracked here: keep that object, so what
      // follows it (the 3D guide) does not start again each second.
      if (snapshot.state && stateEquals(snapshot.state, state)) break;
      if (process.env.NEXT_PUBLIC_CUBE_TRIAL === '1') noteTrial(snapshot.state ? 'the cube’s own state is not the one its turns gave: taken from the cube' : 'the cube’s state is known');
      update({ state });
      break;
    }
    case 'MOVE': {
      const current = snapshot.state;
      lastMoveSerial = event.serial;
      if (!current) break;
      const face = 'URFDLB'[event.face] as Face;
      const amount = event.direction ? 3 : 1;
      const state = applyTurn(current, face, amount);
      if (event.cubeTimestamp !== null && event.localTimestamp !== null) clockOffset = event.cubeTimestamp - event.localTimestamp;
      const cubeTime = event.cubeTimestamp ?? event.timestamp + (clockOffset ?? 0);
      update({ state });
      recentTurns = [...recentTurns, { face, amount: amount as 1 | 3, at: Math.round(performance.now()) }].slice(-RECENT_TURNS);
      const turn: SmartCubeTurn = { face, amount, cubeTime, hostTime: event.localTimestamp ?? event.timestamp, state };
      turnListeners.forEach((l) => l(turn));
      // The first turn on the check after a first connection: the link works.
      if (snapshot.verify && !settings.getSnapshot().verified) {
        settings.markVerified();
        trackConnectStep({ step: 'verify_passed' });
      }
      break;
    }
  }
}

function onTraffic(record: CubeTrafficRecord) {
  taps.forEach((tap) => tap.traffic?.(record));
  if (record.op !== 'notify') return;
  lastNotification = performance.now();
  // The cube talks again: the link is back.
  if (snapshot.reconnecting && connection && record.valid) reconnected();
  if (record.valid) valid++;
  else if (record.valid === false) invalid++;
  // Noise from a wrong MAC fails the packet check most of the time (the test cube counts as GAN).
  // A remembered MAC is kept: it made this cube answer before, so the noise
  // more likely comes from the link, and forgetting it would ask for the MAC
  // on every later attempt (Forget saved MAC addresses clears it).
  const usesMac = chosen?.family ? chosen.family.mac !== 'none' : true;
  if (usesMac && !confirmed && valid + invalid >= 20 && valid < (valid + invalid) / 2) {
    endReason = 'wrong-mac';
    connection?.disconnect();
  }
}

function stopHeartbeat() {
  if (heartbeat) clearInterval(heartbeat);
  heartbeat = null;
}

function startHeartbeat() {
  lastNotification = performance.now();
  heartbeat = setInterval(() => {
    // A hidden page (the app in the background) runs no timers and may get
    // notifications late; it is not silence.
    if (document.hidden) lastNotification = performance.now();
    // While MACs are being guessed the cube may answer nothing; the guessing ends by itself.
    if (guessing && snapshot.state === null) lastNotification = performance.now();
    const quiet = performance.now() - lastNotification;
    if (connection && quiet > SILENCE_MS) {
      endReason = 'lost';
      connection.disconnect();
      return;
    }
    // A cube that sends nothing between turns is asked something, so silence still means a lost link.
    if (connection && !connection.capabilities.streams && quiet > PING_MS && performance.now() - lastPing > PING_MS) {
      lastPing = performance.now();
      void connection.sendCommand({ type: 'REQUEST_BATTERY' }).catch(() => {});
    }
  }, 1000);
}

function onDisconnect(_reason?: string, wrongMac?: boolean) {
  connection = null;
  stopHeartbeat();
  if (wrongMac && endReason !== 'user') {
    // No MAC tried made the cube answer.
    endReason = 'wrong-mac';
    if (guessing && !confirmed) {
      // The guesses were only guesses: ask for the MAC without calling one wrong.
      endReason = null;
      lastMoveSerial = null;
      resetUntil = 0;
      endConnection('needs-mac', null);
      askForMac();
      return;
    }
  }
  const reason = endReason;
  endReason = null;
  lastMoveSerial = null;
  resetUntil = 0;
  // Lost (silent, or dropped by the cube or the system) once it was working:
  // keep the screens as they are and connect again.
  const lost = reason === 'lost' || reason === null;
  if (lost && chosen && pendingMacs && (snapshot.reconnecting || (snapshot.status === 'connected' && snapshot.state !== null))) {
    startReconnect(reason ? 'silence' : 'dropped');
    return;
  }
  if (reason === 'wrong-mac') reportFailure('decrypt_failed');
  // Connected but never heard from (or never told its state).
  else if (!announced && reason !== 'user' && !snapshot.reconnecting) reportFailure('timeout');
  endConnection(reason === 'wrong-mac' ? 'needs-mac' : 'idle', reason === 'user' ? null : reason ?? 'lost');
}

function endConnection(status: SmartCubeStatus, problem: SmartCubeProblem | null) {
  stopReconnect();
  // The test cube is not offered again as the cube to reconnect.
  if (snapshot.virtual) chosen = null;
  announcedCube = null;
  if (announced) {
    announced = false;
    track('smart_cube_disconnected', { reason: problem === null ? 'user' : problem === 'lost' ? 'lost' : 'other' });
  }
  update({ status, problem, state: null, virtual: false, reconnecting: false, link: null, connectedAt: null, verify: false });
}

function stopReconnect() {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  reconnectTry++;
  reconnectUntil = 0;
}

function startReconnect(why: 'silence' | 'dropped') {
  if (!snapshot.reconnecting) {
    lostAt = performance.now();
    reconnectUntil = lostAt + RECONNECT_MS;
    if (process.env.NEXT_PUBLIC_CUBE_TRIAL === '1') noteTrial(`the cube is lost (${why}), tried again for ${RECONNECT_MS / 1000} s`);
    noteDiagnostic('smart-cube-lost', { why, virtual: snapshot.virtual, deviceName: snapshot.deviceName, retryForMs: RECONNECT_MS });
    update({ reconnecting: true, problem: null });
  }
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => void reconnectOnce(), RETRY_MS);
}

/** One try to connect the lost cube again, within what is left of RECONNECT_MS. */
async function reconnectOnce() {
  retryTimer = null;
  const cube = chosen;
  const macs = pendingMacs;
  const left = reconnectUntil - performance.now();
  if (!snapshot.reconnecting || connection) return;
  if (!cube || !macs || left <= 0) {
    noteDiagnostic('smart-cube-reconnect-failed', { virtual: snapshot.virtual, afterMs: Math.round(performance.now() - lostAt) });
    if (announced) track('smart_cube_reconnect', { success: false });
    endConnection('idle', 'lost');
    return;
  }
  const attempt = ++reconnectTry;
  let link: CubeConnection | null = null;
  // A link from an earlier try, or one that came too late, talks to no one.
  const mine = () => link !== null && connection === link;
  const handlers: CubeConnectionHandlers = {
    onEvent: (event) => { if (mine()) onEvent(event); },
    onTraffic: (record) => { if (mine()) onTraffic(record); },
    onDisconnect: (reason, wrongMac) => { if (mine()) onDisconnect(reason, wrongMac); },
  };
  const opening = cube.open(macs, handlers);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    link = await Promise.race([
      opening,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timed out')), left); }),
    ]);
  } catch {
    // Opened after all, too late: let it go.
    opening.then((late) => late.disconnect(), () => {});
    if (attempt === reconnectTry) startReconnect('dropped');
    return;
  } finally {
    clearTimeout(timer);
  }
  if (attempt !== reconnectTry || !snapshot.reconnecting || connection) {
    link.disconnect();
    return;
  }
  connection = link;
  startHeartbeat();
  // The cube's state since: the first report counts (lastMoveSerial is null).
  for (const type of ['REQUEST_FACELETS', 'REQUEST_BATTERY'] as const) {
    await link.sendCommand({ type }).catch(() => {});
  }
}

function reconnected() {
  const afterMs = Math.round(performance.now() - lostAt);
  stopReconnect();
  if (process.env.NEXT_PUBLIC_CUBE_TRIAL === '1') noteTrial(`the cube is back after ${afterMs} ms`);
  noteDiagnostic('smart-cube-reconnected', { virtual: snapshot.virtual, afterMs });
  if (announced) track('smart_cube_reconnect', { success: true });
  update({ reconnecting: false });
}

/** Before the one try again a MAC typed on the MAC step gets when the link fails (Windows' first link after the chooser's can). */
const FIELD_RETRY_MS = 1000;

async function connectWith(macs: readonly string[], guess?: (report: DeviceInfoReport) => string[], retry = false) {
  const cube = chosen;
  if (!cube) return;
  update({ status: 'connecting', problem: null, deviceName: cube.name, virtual: cube.virtual ?? false });
  pendingMacs = macs;
  guessing = macs.length === 0 && !!guess;
  confirmed = false;
  valid = 0;
  invalid = 0;
  endReason = null;
  lastMoveSerial = null;
  clockOffset = null;
  ignoreReports = false;
  try {
    connection = await cube.open(macs, { onEvent, onTraffic, onDisconnect }, guess);
  } catch (error) {
    if (error instanceof MacNeededError) {
      // Nothing in its Device Information made a MAC: ask for it.
      update({ deviceInfo: error.deviceInfo });
      needMac();
      return;
    }
    const problem = problemOf(error);
    if (retry && problem === 'failed') {
      await new Promise((resolve) => setTimeout(resolve, FIELD_RETRY_MS));
      // Still this cube, still waiting: try once more before reporting.
      if (chosen === cube && !connection && snapshot.status === 'connecting') return connectWith(macs, guess);
      return;
    }
    reportFailure(STAGE_OF[problem] ?? 'failed', error);
    // A link from the MAC step that failed goes back to that step, saying why.
    update({ status: snapshot.macStep ? 'needs-mac' : 'idle', problem });
    return;
  }
  startHeartbeat();
  update({
    status: 'connected', battery: null, batteryAt: null, model: null, firmware: null, hardware: null, state: null, found: [],
    link: linkOf(connection),
    deviceInfo: connection.deviceInfo ?? snapshot.deviceInfo,
    connectedAt: performance.now(),
  });
  // Turns count only after the cube has reported its state, so ask for it first.
  for (const type of ['REQUEST_FACELETS', 'REQUEST_HARDWARE', 'REQUEST_BATTERY'] as const) {
    await connection?.sendCommand({ type }).catch(() => {});
  }
}

/**
 * The MAC remembered for a cube, by its name as the browser or the app
 * reports it (matched without regard to case or surrounding spaces), in the
 * form the store writes.
 */
function savedMac(name: string): string | null {
  const macs = settings.getSnapshot().macs;
  const key = name.trim().toLowerCase();
  const saved = macs[name] ?? Object.entries(macs).find(([n]) => n.trim().toLowerCase() === key)?.[1];
  const bytes = saved ? parseMac(saved) : null;
  return bytes ? formatMac(bytes) : null;
}

/**
 * Android: the MACs the system itself gives for the cube (its device ID is
 * its Bluetooth address, and its advertisement may name one), none elsewhere.
 * They go before the one remembered by the cube's name, which another cube
 * of the same name may have left.
 */
function androidMacs(): string[] {
  if (!isAndroidApp() || !chosen?.nativeId) return [];
  const own = parseMac(chosen.nativeId);
  return [...new Set([own ? formatMac(own) : null, chosen.scannedMac].filter((mac) => mac !== null))];
}

/** The MAC to use without asking: typed, remembered for the cube, or read from its scan. */
function knownMac(typedMac: string): string | null {
  const typed = parseMac(typedMac);
  if (typed) return formatMac(typed);
  const [android] = androidMacs();
  if (android) return android;
  const saved = chosen?.name ? savedMac(chosen.name) : null;
  if (saved) return saved;
  return chosen?.scannedMac ?? null;
}

/**
 * The MACs to connect the chosen cube with, or null when one must be found
 * first: typed or remembered, else for a cube whose MAC follows from its name
 * the ones its name gives; none for a cube that needs none.
 */
function macsFor(typedMac: string): readonly string[] | null {
  const family = chosen?.family;
  if (!chosen || !family) return null;
  if (isAndroidApp() && family.mac !== 'none' && !parseMac(typedMac)) {
    // Usually one and the same; where they differ, the driver finds the one that reads.
    const saved = chosen.name ? savedMac(chosen.name) : null;
    const known = [...new Set([...androidMacs(), ...(saved ? [saved] : [])])];
    if (known.length > 0) return known;
  }
  const macs = macsToTry(family, chosen.name ?? '', knownMac(typedMac));
  return family.mac === 'none' || macs.length > 0 ? macs : null;
}

function needMac(problem: SmartCubeProblem | null = null) {
  update({ status: 'needs-mac', problem });
  askForMac();
}

/**
 * The status is needs-mac: report the attempt's end and, in the browser,
 * show the MAC step wherever the attempt was started (a solve's toolbar
 * only names it otherwise).
 */
function askForMac() {
  reportFailure('mac_needed');
  if (isNativeApp()) return;
  trackConnectStep({ step: 'mac_shown' });
  openSmartCubeDialog('auto');
}

/** A cube whose name the app does not know: nothing to connect. */
function unknownCube() {
  reportFailure('unsupported');
  update({ status: 'idle', problem: 'unsupported' });
}

/**
 * Choose a cube and connect: in the browser, in its dialog (must run from a
 * click); in the iOS app, by starting a scan to pick from. The MAC comes from
 * `typedMac`, then the one remembered for the cube, then the cube's
 * advertisements; otherwise the status becomes `needs-mac`.
 */
export async function connect(typedMac = '', brand: SmartCubeBrand | null = null) {
  dropTestCube();
  if (connection || unsupportedReason()) return;
  // A MAC that cannot be read is said so, not dropped on the way to the chooser.
  if (typedMac.trim() && !parseMac(typedMac)) {
    update({ problem: 'invalid-mac' });
    return;
  }
  if (isNativeApp()) return startScan();
  update({ status: 'choosing', problem: null });
  let device: BluetoothDevice;
  trackConnectStep({ step: 'chooser_opened' });
  const openedAt = performance.now();
  try {
    // First await in the handler, so the click still counts as the user's gesture.
    device = await requestCube(brand ? CUBE_FAMILIES.filter((f) => f.brand === brand).flatMap((f) => f.prefixes) : undefined);
  } catch (error) {
    // Closing the dialog without choosing ends up here too: not a failed
    // attempt, but noted as a step (the error's name only, such as
    // NotFoundError when no adapter is there). The browser never says
    // whether the chooser listed a cube: how long it was open, and whether
    // Bluetooth was on, tell a quick close from a wait for a cube that never
    // showed.
    const open_for = openFor(openedAt);
    update({ status: 'idle' });
    const name = error instanceof Error ? error.name : null;
    const message = error instanceof Error ? error.message : '';
    const cancelled = /cancel/i.test(message);
    const bluetooth = await bluetoothAvailable();
    trackConnectStep({ step: 'chooser_closed', result: cancelled ? 'cancelled' : 'error', error_name: cancelled ? null : name, open_for, bluetooth });
    // Chrome says "globally disabled" when a policy or the browser's settings turn Web Bluetooth off.
    if (/globally disabled/i.test(message)) reportUnavailable({ reason: 'denied', detail: 'policy' });
    else if (name === 'SecurityError' || name === 'NotAllowedError') reportUnavailable({ reason: 'denied', detail: name });
    else if (!cancelled && name === 'NotFoundError' && /adapter/i.test(message)) {
      reportUnavailable({ reason: 'off', detail: 'no_adapter' });
      bluetoothOff('no_adapter', brand);
    } else if (bluetooth === false) {
      reportUnavailable({ reason: 'off', detail: 'availability' });
      bluetoothOff('availability', brand);
    }
    return;
  }
  trackConnectStep({ step: 'chooser_closed', result: 'picked', error_name: null, open_for: openFor(openedAt), bluetooth: true });
  const family = cubeFamily(device.name);
  newAttempt('chooser');
  chosen = {
    name: device.name ?? null,
    nativeId: null,
    scannedMac: null,
    family,
    open: (macs, handlers, guess) => connectCube(device, family!.brand, family!.protocols, macs, handlers, {
      readDeviceInfo: getDevModeSnapshot(),
      guessMacs: guess,
    }),
  };
  update({ deviceName: chosen.name, deviceInfo: null });
  if (!family) return unknownCube();
  if (family.mac === 'none' || knownMac(typedMac)) return connectWith(macsFor(typedMac) ?? []);
  if (family.mac === 'advertised') {
    update({ status: 'reading-mac' });
    const fromAdvertisement = await watchGanMac(device);
    if (fromAdvertisement) return connectWith([fromAdvertisement]);
  }
  return connectWith([], guessFor(family, chosen.name ?? ''));
}

/**
 * The MACs to try for a cube in the browser when none is known: those its
 * Device Information holds that agree with the end of its name (a few at
 * most), then for MoYu and QiYi those their name gives.
 */
function guessFor(family: CubeFamily, name: string) {
  return (report: DeviceInfoReport) => {
    const fromInfo = macsMatchingName(macCandidatesFromDeviceInfo(report), name).slice(0, 8);
    const fromName = family.mac === 'name' ? family.macCandidates?.(name) ?? [] : [];
    return [...new Set([...fromInfo, ...fromName])];
  };
}

/**
 * The first step of connecting on a device that has not connected a cube:
 * the brand picked (or none, "not sure"), then the browser's chooser with
 * only that brand's cubes. Must run from the click.
 */
export function connectBrand(brand: SmartCubeBrand | null) {
  trackConnectStep({ step: 'model_picked', brand: brand ?? 'unknown' });
  return connect('', brand);
}

/**
 * Leave the MAC step for the one before it (the brand to pick, or the
 * settings on a device that has connected a cube), with nothing connecting.
 */
export function leaveMacStep() {
  if (snapshot.status !== 'needs-mac' || connection) return;
  update({ status: 'idle', problem: null });
}

/** The check after a first connection is done: close it (and the dialog). */
export function finishVerify() {
  if (snapshot.verify) update({ verify: false });
  if (getAppDialog() === 'smartCube') openAppDialog(null);
}

/** Connect the cube already chosen, with a typed MAC (or the remembered one when empty). */
export async function connectChosen(typedMac = '') {
  dropTestCube();
  if (connection || !chosen) return;
  if (typedMac.trim() && !parseMac(typedMac)) {
    update({ status: 'needs-mac', problem: 'invalid-mac' });
    return;
  }
  if (!chosen.family) return unknownCube();
  const macs = macsFor(typedMac);
  // A MAC typed in after one was asked for is a new attempt.
  const typed = !!parseMac(typedMac);
  if (macs && (chosen.family.mac === 'none' || knownMac(typedMac) || chosen.nativeId)) {
    newAttempt(typed ? 'field' : 'reconnect');
    // In the browser a typed MAC's link is tried once more if it fails.
    return connectWith(macs, undefined, typed && !chosen.nativeId);
  }
  // In the browser, nothing typed or remembered: guess again from the cube's Device Information.
  if (!chosen.nativeId && !chosen.virtual) {
    newAttempt('reconnect');
    return connectWith([], guessFor(chosen.family, chosen.name ?? ''));
  }
  // Nothing typed and nothing remembered is a request for the MAC, not an error.
  needMac();
}

export function disconnect() {
  // Between tries to reconnect there is no link to end.
  if (snapshot.reconnecting && !connection) {
    endConnection('idle', null);
    return;
  }
  if (!connection) return;
  endReason = 'user';
  connection.disconnect();
}

// One cube at a time: a real one replaces the test cube.
function dropTestCube() {
  if (snapshot.virtual) disconnect();
}

/**
 * Connect a cube made in software (the test cube, see test-cube.ts) in place
 * of any cube connected. From here on it is handled like a real one.
 */
export async function connectVirtual(name: string, mac: string, open: (handlers: CubeConnectionHandlers) => CubeConnection) {
  disconnect();
  if (snapshot.status === 'scanning') await stopScan();
  chosen = { name, nativeId: null, scannedMac: mac, virtual: true, family: null, open: async (_macs, handlers) => open(handlers) };
  await connectWith([mac]);
}

/** Ask the cube for its battery level now (developer mode's cube monitor). False when it could not be asked. */
export async function requestBattery(): Promise<boolean> {
  if (!connection || snapshot.status !== 'connected') return false;
  try {
    await connection.sendCommand({ type: 'REQUEST_BATTERY' });
    return true;
  } catch {
    return false;
  }
}

/**
 * The cube in hand is solved: reset the state the cube keeps (it reports that
 * state about once a second, so resetting only the one tracked here would be
 * undone), take solved here at once, and ask the cube to confirm. Until it
 * does, for RESET_CONFIRM_MS, an older report cannot bring the old state back.
 * False when the cube could not be reached.
 */
export async function markSolved(): Promise<boolean> {
  const link = connection;
  if (!link || snapshot.status !== 'connected') return false;
  if (!link.capabilities.reset) {
    // The cube keeps its own state and cannot be told it is solved: follow
    // its turns from solved and stop taking its reports.
    ignoreReports = true;
    lastMoveSerial = null;
    update({ state: SOLVED, calibration: snapshot.calibration + 1 });
    return true;
  }
  try {
    await link.sendCommand({ type: 'REQUEST_RESET' });
  } catch {
    return false;
  }
  if (connection !== link) return false;
  resetUntil = performance.now() + RESET_CONFIRM_MS;
  // The cube may count its turns afresh after a reset: the next report sets the baseline.
  lastMoveSerial = null;
  update({ state: SOLVED, calibration: snapshot.calibration + 1 });
  void link.sendCommand({ type: 'REQUEST_FACELETS' }).catch(() => {});
  return true;
}

// --- iOS app: scan, pick, reconnect

let stopScanning: (() => Promise<void>) | null = null;
let scanTimer: ReturnType<typeof setTimeout> | null = null;
/** Counts the scans asked for: on Android one may wait its turn, and be out of date by then. */
let scanRun = 0;
/** Android: what was asked for when the words about the location came up, to go on with after them. */
let askedFor: (() => Promise<void>) | null = null;

function nativeCube(id: string, name: string, scannedMac: string | null): ChosenCube {
  const family = cubeFamily(name);
  return {
    name,
    nativeId: id,
    scannedMac,
    family,
    open: async (macs, handlers) =>
      (await loadNative()).connectNativeCube({ deviceId: id, name }, family!.brand, family!.protocols, macs, handlers),
  };
}

/** Scan for the cubes the app knows nearby; they appear in `found` as they advertise. Stops by itself. */
export async function startScan(): Promise<void> {
  dropTestCube();
  if (connection || snapshot.status === 'scanning' || snapshot.status === 'connecting') return;
  update({ status: 'scanning', problem: null, found: [] });
  const run = ++scanRun;
  const found = new Map<string, FoundCube>();
  try {
    const stop = await (await loadNative()).scanCubes((cube) => {
      if (snapshot.status !== 'scanning') return;
      const before = found.get(cube.deviceId);
      const mac = cube.mac ?? before?.mac ?? null;
      // The same cube advertises many times a second; update only on news.
      if (before && before.name === cube.name && before.mac === mac) return;
      found.set(cube.deviceId, { ...cube, mac });
      update({ found: [...found.values()] });
    }, () => run === scanRun && snapshot.status === 'scanning');
    // Another scan was asked for while this one waited: its stop is not this one's to keep.
    if (isAndroidApp() && run !== scanRun) return;
    // Read afresh: the status may have changed while the scan was starting.
    if (getSnapshot().status !== 'scanning') {
      // Stopped (or a cube picked) while the scan was starting.
      await stop();
      return;
    }
    stopScanning = stop;
    scanTimer = setTimeout(() => void stopScan(), SCAN_MS);
  } catch (error) {
    const problem = problemOf(error);
    if (problem === 'location-needed') return explainLocation(startScan);
    failureReported = false;
    reportFailure(STAGE_OF[problem] ?? 'failed', error, null);
    update({ status: 'idle', problem });
  }
}

/** Stop scanning, keeping the cubes found so far. Safe to call when not scanning. */
export async function stopScan() {
  if (scanTimer) clearTimeout(scanTimer);
  scanTimer = null;
  const stop = stopScanning;
  stopScanning = null;
  if (snapshot.status === 'scanning') {
    if (snapshot.found.length === 0) {
      failureReported = false;
      reportFailure('not_found', undefined, null);
    }
    update({ status: 'idle', problem: snapshot.found.length > 0 ? null : 'none-found' });
  }
  await stop?.();
}

/** Connect a cube from `found`. */
export async function connectFound(deviceId: string, typedMac = '') {
  dropTestCube();
  const cube = snapshot.found.find((c) => c.deviceId === deviceId);
  if (!cube || connection || snapshot.status === 'connecting') return;
  await stopScan();
  chosen = nativeCube(cube.deviceId, cube.name, cube.mac);
  failureReported = false;
  update({ deviceName: cube.name, problem: null });
  if (!chosen.family) return unknownCube();
  const macs = macsFor(typedMac);
  if (macs) return connectWith(macs);
  needMac();
}

/**
 * Connect the cube connected last time without scanning. Falls back to a scan
 * when iOS no longer knows it or no MAC is remembered for it.
 */
export async function connectLast(typedMac = ''): Promise<void> {
  dropTestCube();
  const last = settings.getSnapshot().lastCube;
  if (!last || connection || snapshot.status === 'connecting' || snapshot.status === 'scanning') return;
  update({ status: 'connecting', problem: null, deviceName: last.name });
  failureReported = false;
  let known: boolean;
  try {
    known = await (await loadNative()).isKnownCube(last.id);
  } catch (error) {
    const problem = problemOf(error);
    if (problem === 'location-needed') return explainLocation(() => connectLast(typedMac));
    reportFailure(STAGE_OF[problem] ?? 'failed', error);
    update({ status: 'idle', problem });
    return;
  }
  chosen = nativeCube(last.id, last.name, null);
  const macs = macsFor(typedMac);
  if (!known || !macs) {
    update({ status: 'idle' });
    return startScan();
  }
  return connectWith(macs);
}

/**
 * iOS app, at start: disconnect cubes the Bluetooth plugin still holds for an
 * earlier load of the page (see releaseLeftoverCubes in gan-native-bluetooth).
 * Leaves this page's own cube alone.
 */
export async function releaseLeftoverCubes() {
  if (!isNativeApp() || connection || snapshot.status !== 'idle') return;
  await (await loadNative()).releaseLeftoverCubes().catch(() => 0);
}

/** Android 10 and 11: say why the system is about to ask about the location, before it does. */
function explainLocation(then: () => Promise<void>) {
  askedFor = then;
  update({ status: 'idle', problem: 'location-needed' });
}

/** Continue from those words: do what was asked for, which now lets the system ask. */
export async function continueAsked() {
  const go = askedFor ?? startScan;
  askedFor = null;
  await go();
}

/**
 * iOS app: Bluetooth was not allowed; look again as the app is back in front
 * (from Settings, for one) or the dialog opens. While it is not allowed the
 * dialog has no button to connect, so an outdated "not allowed" must not stay.
 * Asks nothing of iOS unless it was refused before, so no permission prompt
 * comes up by itself. No attempt to connect, so nothing goes to analytics.
 */
export async function recheckBluetoothAllowed() {
  const denied = () => snapshot.status === 'idle' && snapshot.problem === 'bluetooth-denied';
  // Not on Android: setting up asks again there, and the prompt closing is the app back in front.
  if (!isNativeApp() || isAndroidApp() || !denied()) return;
  let problem: SmartCubeProblem | null = null;
  try {
    await (await loadNative()).ensureBluetooth();
  } catch (error) {
    problem = problemOf(error);
  }
  // Read afresh: an attempt to connect may have begun meanwhile, and tells for itself.
  if (denied() && problem !== 'bluetooth-denied') update({ problem });
}

/**
 * Open the app's page in the system's settings, to allow Bluetooth after
 * declining; on Android, where something is switched off, the page with its
 * switch.
 */
export async function openBluetoothSettings() {
  const { openAppSettings, openSwitchSettings } = await loadNative();
  const off = snapshot.problem;
  if (isAndroidApp() && (off === 'bluetooth-off' || off === 'location-off')) {
    await openSwitchSettings(off === 'location-off' ? 'location' : 'bluetooth').catch(() => {});
    return;
  }
  await openAppSettings().catch(() => {});
}
