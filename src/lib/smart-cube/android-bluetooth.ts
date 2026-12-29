// What smart cubes need on Android and not on iOS (gan-native-bluetooth.ts
// calls it behind `isAndroidApp()`): asking for the location on Android 10
// and 11, where a scan needs it; scans held back, as Android stops answering
// an app that starts too many; a cube's name read from its advertisement; and
// which links are this app's own. A device's ID on Android is its Bluetooth
// address, so its MAC.

import { NativeBridge } from '@/lib/native';
import { formatMac, parseMac } from '@/lib/smart-cube/gan-gen4';

/** What stands in the way of a scan, told in words of its own each. */
export type AndroidBluetoothProblem = 'bluetooth-missing' | 'location-needed' | 'location-denied' | 'location-off';

/** What NativeBridge.bluetoothSupport answers. */
export interface BluetoothSupport {
  /** The device has Bluetooth LE. */
  le: boolean;
  /** Android 10 and 11: a scan needs the location permission and the location switched on. */
  locationToScan: boolean;
  locationAllowed: boolean;
  locationOn: boolean;
}

export async function bluetoothSupport(): Promise<BluetoothSupport> {
  try {
    return await NativeBridge.bluetoothSupport();
  } catch {
    // Not known: the plugin's own answers tell.
    return { le: true, locationToScan: false, locationAllowed: true, locationOn: true };
  }
}

/** The words before the system's question about location were shown on this page load. */
let explained = false;

/** What to tell before Bluetooth is set up, or null to go on (and let the system ask, if it has to). */
export function problemBefore(support: BluetoothSupport, toScan: boolean): AndroidBluetoothProblem | null {
  if (!support.le) return 'bluetooth-missing';
  if (!support.locationToScan) return null;
  if (!support.locationAllowed) {
    if (explained) return null;
    explained = true;
    return 'location-needed';
  }
  return toScan && !support.locationOn ? 'location-off' : null;
}

/** What the plugin's refusal to set up Bluetooth means on Android; null: said as on iOS. */
export function problemOfSetup(message: string, support: BluetoothSupport): AndroidBluetoothProblem | null {
  if (/not supported|not available/i.test(message)) return 'bluetooth-missing';
  return /denied/i.test(message) && support.locationToScan ? 'location-denied' : null;
}

/** A device's ID as its MAC, as the app writes one; null for anything else. */
export function macOfDevice(deviceId: string): string | null {
  const bytes = parseMac(deviceId);
  return bytes ? formatMac(bytes) : null;
}

const SHORT_NAME = 0x08;
const COMPLETE_NAME = 0x09;

/**
 * The name in a raw advertisement (parts of a length, a type and their
 * data). The system's own name for the device is there only once Android has
 * kept it, which it may not have at the first sight of a cube.
 */
export function advertisedName(raw: DataView | undefined): string | null {
  if (!raw) return null;
  let short: string | null = null;
  for (let at = 0; at + 1 < raw.byteLength;) {
    const length = raw.getUint8(at);
    if (length === 0 || at + 1 + length > raw.byteLength) break;
    const type = raw.getUint8(at + 1);
    if (type === SHORT_NAME || type === COMPLETE_NAME) {
      const name = new TextDecoder().decode(new Uint8Array(raw.buffer, raw.byteOffset + at + 2, length - 1)).replace(/\0+$/, '').trim();
      if (name && type === COMPLETE_NAME) return name;
      short ??= name || null;
    }
    at += 1 + length;
  }
  return short;
}

// Android answers an app that starts a fifth scan within 30 seconds with
// nothing at all, and no error reaches the plugin's caller: later ones wait.
const STARTS = 4;
const WINDOW_MS = 30_000;
const MARGIN_MS = 500;
let started: number[] = [];
/** Scans one after another: a stop still on its way must not end the next one. */
let turn: Promise<void> = Promise.resolve();

/** How long the next scan has to wait, in ms. */
export function scanWait(now = performance.now()): number {
  started = started.filter((at) => now - at < WINDOW_MS + MARGIN_MS);
  return started.length < STARTS ? 0 : started[started.length - STARTS] + WINDOW_MS + MARGIN_MS - now;
}

/**
 * Starts a scan in its turn, once Android allows another. Null when it is no
 * longer wanted by then (stopped, or another asked for since): nothing is
 * left running. Otherwise a function that stops it.
 */
export function scanInTurn(start: () => Promise<void>, stop: () => Promise<void>, wanted: () => boolean): Promise<(() => Promise<void>) | null> {
  const run = turn.then(async () => {
    while (wanted() && scanWait() > 0) await new Promise((resolve) => setTimeout(resolve, Math.min(200, scanWait())));
    if (!wanted()) return null;
    started.push(performance.now());
    await start();
    if (wanted()) return stop;
    await stop();
    return null;
  });
  turn = run.then(() => {}, () => {});
  return run;
}

const LINKS_KEY = 'cfop:cube-links:v1';

/** The devices this app linked and has not let go of: on this device only. */
export function linkedDevices(): string[] {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(LINKS_KEY) ?? '[]');
    return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function noteLinked(deviceId: string, linked: boolean) {
  const others = linkedDevices().filter((id) => id !== deviceId);
  const next = linked ? [...others, deviceId].slice(-5) : others;
  try {
    if (next.length > 0) window.localStorage.setItem(LINKS_KEY, JSON.stringify(next));
    else window.localStorage.removeItem(LINKS_KEY);
  } catch { /* A link left over is then found by nobody, as without this. */ }
}
