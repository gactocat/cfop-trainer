// The apps' transport for smart cubes, over @capacitor-community/bluetooth-le.
// Neither web view has Web Bluetooth, so the app scans and connects through
// the plugin; the protocols and the session are the same as in the browser.
// Loaded only in the app (the store imports it on demand), so web bundles do
// not carry it. What only Android needs is in android-bluetooth.ts and done
// behind `isAndroidApp()`: iOS goes on as it was written for.

import { BleClient as Plugin, ConnectionPriority, ScanMode, type ScanResult } from '@capacitor-community/bluetooth-le';
import { isAndroidApp } from '@/lib/native';
import {
  advertisedName, bluetoothSupport, linkedDevices, noteLinked, problemBefore, problemOfSetup, scanInTurn, scanWait,
  type AndroidBluetoothProblem, type BluetoothSupport,
} from '@/lib/smart-cube/android-bluetooth';
import type { CubeProtocol, SmartCubeBrand } from '@/lib/smart-cube/cube-protocol';
import { sameUuid } from '@/lib/smart-cube/cube-protocol';
import {
  startCubeSession,
  type CubeConnection,
  type CubeConnectionHandlers,
  type CubeConnectionOptions,
  type CubeSession,
} from '@/lib/smart-cube/cube-session';
import { macFromCompanyData } from '@/lib/smart-cube/gan-gen4';
import { CUBE_PRIMARY_SERVICES, cubeFamily } from '@/lib/smart-cube/protocols';

/** The plugin's client; in the Android trial build one that writes down what happens (cube-trial.ts). */
let BleClient = Plugin;
let tellHandlers: typeof import('@/lib/smart-cube/cube-trial-client').tellingHandlers | null = null;

export interface FoundCube {
  /** CoreBluetooth's identifier for the cube, stable for this app installation; on Android its MAC. */
  deviceId: string;
  name: string;
  /** Read from the advertisement, when the cube included it (GAN cubes). */
  mac: string | null;
}

/** Why Bluetooth cannot be used right now. */
export type NativeBluetoothProblem = 'bluetooth-off' | 'bluetooth-denied' | 'bluetooth-unavailable' | AndroidBluetoothProblem;

export class NativeBluetoothError extends Error {
  // A plain field, not a parameter property, so the Node checks can load this module.
  readonly problem: NativeBluetoothProblem;
  constructor(problem: NativeBluetoothProblem, message: string) {
    super(message);
    this.problem = problem;
  }
}

/** None of the protocols tried has its service on the cube. */
export const UNSUPPORTED_ERROR = 'The cube has none of the services the app knows; it may use a protocol the app does not support';

let ready: Promise<void> | null = null;
// Bluetooth is set up (and cubes connected) only once leftovers are released: see releaseLeftoverCubes.
let leftovers: Promise<number> = Promise.resolve(0);

/** Ask for Bluetooth (the first call shows the system's permission prompt) and check it is on. */
export async function ensureBluetooth(toScan = false): Promise<void> {
  if (isAndroidApp()) return ensureAndroidBluetooth(toScan);
  // Setting up anew replaces the plugin's manager that holds any leftover link.
  await leftovers;
  ready ??= BleClient.initialize().catch((error: unknown) => {
    // Let a later attempt ask again, e.g. after the user allowed it in Settings.
    ready = null;
    const message = error instanceof Error ? error.message : String(error);
    throw new NativeBluetoothError(/denied|unauthori[sz]ed/i.test(message) ? 'bluetooth-denied' : 'bluetooth-unavailable', message);
  });
  await ready;
  if (!(await BleClient.isEnabled())) throw new NativeBluetoothError('bluetooth-off', 'Bluetooth is off');
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * The same on Android, where more can be in the way: no Bluetooth at all,
 * and on Android 10 and 11 the location, explained before the system asks.
 */
async function ensureAndroidBluetooth(toScan: boolean): Promise<void> {
  await leftovers;
  if (process.env.NEXT_PUBLIC_CUBE_TRIAL === '1' && !tellHandlers) {
    const { tellingClient, tellingHandlers } = await import('@/lib/smart-cube/cube-trial-client');
    BleClient = tellingClient(Plugin);
    tellHandlers = tellingHandlers;
  }
  const support: BluetoothSupport = await bluetoothSupport();
  const before = problemBefore(support, toScan);
  if (before) throw new NativeBluetoothError(before, 'before Bluetooth was set up');
  ready ??= BleClient.initialize({ androidNeverForLocation: true }).catch((error: unknown) => {
    ready = null;
    const message = messageOf(error);
    throw new NativeBluetoothError(problemOfSetup(message, support) ?? (/denied/i.test(message) ? 'bluetooth-denied' : 'bluetooth-unavailable'), message);
  });
  await ready;
  if (!(await BleClient.isEnabled())) throw new NativeBluetoothError('bluetooth-off', 'Bluetooth is off');
  // Allowed just now: whether it is also switched on was not asked yet.
  if (toScan && support.locationToScan && !support.locationAllowed && !(await bluetoothSupport()).locationOn) {
    throw new NativeBluetoothError('location-off', 'location is off');
  }
}

/** A scan on Android: at full speed (it lasts seconds, with the dialog open), and held back when there were too many. */
const scanOnAndroid = (onResult: (result: ScanResult) => void, wanted: () => boolean) => scanInTurn(
  () => BleClient.requestLEScan({ allowDuplicates: true, scanMode: ScanMode.SCAN_MODE_LOW_LATENCY }, onResult),
  () => BleClient.stopLEScan().catch(() => {}),
  wanted,
);

/**
 * Scan for the cubes the app knows, by name. `onFound` is called for each
 * advertisement (the same cube repeats, and a GAN cube's MAC may come in a
 * later one). Resolves with a function that stops the scan. On Android the
 * scan may have to wait; `wanted` says whether it is still asked for then.
 */
export async function scanCubes(onFound: (cube: FoundCube) => void, wanted: () => boolean = () => true): Promise<() => Promise<void>> {
  await ensureBluetooth(true);
  const android = isAndroidApp();
  // Cubes do not all advertise a service, so the scan takes every device and keeps the names it knows.
  const onResult = (result: ScanResult) => {
    const name = (android ? advertisedName(result.rawAdvertisement) : null) ?? result.localName ?? result.device.name;
    const family = cubeFamily(name);
    if (!name || !family) return;
    // GAN puts the MAC at the end of its manufacturer data.
    const mac = family.mac === 'advertised' ? macFromCompanyData(result.manufacturerData) : null;
    onFound({ deviceId: result.device.deviceId, name, mac });
  };
  if (android) return (await scanOnAndroid(onResult, wanted)) ?? (async () => {});
  await BleClient.requestLEScan({ allowDuplicates: true }, onResult);
  return () => BleClient.stopLEScan().catch(() => {});
}

/** Whether iOS still knows a cube connected before, so it can connect without a scan. Android connects by the address, known or not. */
export async function isKnownCube(deviceId: string): Promise<boolean> {
  await ensureBluetooth();
  const devices = await BleClient.getDevices([deviceId]).catch(() => []);
  return devices.some((d) => d.deviceId === deviceId);
}

const CONNECT_TIMEOUT_MS = 10000;
/** Android: the first try is shorter, as a second one follows it. */
const FIRST_TRY_MS = 8000;
/** Android: how long the cube is looked for between the two. */
const LOOK_MS = 6000;

/** Android: sees the cube advertise, so the system has fresh word of it to connect with. */
async function lookFor(deviceId: string): Promise<boolean> {
  // Not worth a wait: without a scan the second try may still work.
  if (scanWait() > 0) return true;
  let see: (seen: boolean) => void = () => {};
  const seen = new Promise<boolean>((resolve) => { see = resolve; });
  const stop = await scanOnAndroid((result) => { if (result.device.deviceId === deviceId) see(true); }, () => true);
  const timer = setTimeout(() => see(false), LOOK_MS);
  const found = await seen;
  clearTimeout(timer);
  await stop?.();
  return found;
}

/**
 * Connects on Android. A first try there often fails at once (GATT status
 * 133) or runs out of time, for a cube not seen lately above all: the cube is
 * then looked for with a scan and tried once more. A high connection priority
 * brings its turns in every 11 to 15 ms rather than 30 to 50.
 */
async function connectOnAndroid(deviceId: string, onDrop: () => void) {
  noteLinked(deviceId, true);
  try {
    try {
      await BleClient.connect(deviceId, onDrop, { timeout: FIRST_TRY_MS });
    } catch (error) {
      if (!(await lookFor(deviceId))) throw error;
      await BleClient.connect(deviceId, onDrop, { timeout: CONNECT_TIMEOUT_MS });
    }
  } catch (error) {
    noteLinked(deviceId, false);
    throw error;
  }
  await BleClient.requestConnectionPriority(deviceId, ConnectionPriority.CONNECTION_PRIORITY_HIGH).catch(() => {});
}

// Links being released, by device: connecting again waits for the release,
// so its disconnect cannot end the new link (the plugin runs calls in order,
// and the disconnect is queued only once the stop has finished).
const releasing = new Map<string, Promise<void>>();

/**
 * End a link: stop notifications, then disconnect (CoreBluetooth's
 * cancelPeripheralConnection), even when the stop fails. A linked cube does
 * not advertise, so other apps cannot find it until this is done.
 */
function release(deviceId: string, protocol: CubeProtocol): Promise<void> {
  const done = (async () => {
    for (const { service, characteristic } of protocol.notify) {
      await BleClient.stopNotifications(deviceId, service, characteristic).catch(() => {});
    }
    await BleClient.disconnect(deviceId).catch(() => {});
    if (isAndroidApp()) noteLinked(deviceId, false);
  })();
  releasing.set(deviceId, done);
  void done.finally(() => { if (releasing.get(deviceId) === done) releasing.delete(deviceId); });
  return done;
}

/**
 * Disconnect cubes the plugin still holds for an earlier page. The plugin
 * lives as long as the app and the page does not: iOS ends the web view's
 * process (in the background, for one) and Capacitor loads the page again,
 * while the link stays up. The new page knows nothing of it, so no button
 * could end it, and the cube, still linked, stays hidden from other apps.
 * Only a plugin that an earlier page set up can hold such a link; on a fresh
 * launch the call fails before Bluetooth is set up, so no permission prompt
 * appears. Cubes linked to other apps are not this app's to end and stay.
 * On Android the plugin lists every linked device (a watch, earphones), so
 * only the cubes this app noted as its own are let go; and a scan still
 * running from the earlier page is stopped.
 */
export function releaseLeftoverCubes(): Promise<number> {
  if (isAndroidApp()) {
    leftovers = (async () => {
      const devices = linkedDevices();
      if (devices.length > 0) await BleClient.stopLEScan().catch(() => {});
      for (const deviceId of devices) {
        await BleClient.disconnect(deviceId).catch(() => {});
        noteLinked(deviceId, false);
      }
      return devices.length;
    })();
    return leftovers;
  }
  leftovers = (async () => {
    const devices = await BleClient.getConnectedDevices([...CUBE_PRIMARY_SERVICES]).catch(() => []);
    await Promise.all(devices.map((d) => BleClient.disconnect(d.deviceId).catch(() => {})));
    return devices.length;
  })();
  return leftovers;
}

/** Connect a found cube as the first of `protocols` whose service it has; `macs` are the MACs to try. */
export async function connectNativeCube(
  cube: { deviceId: string; name: string },
  brand: SmartCubeBrand,
  protocols: readonly CubeProtocol[],
  macs: readonly string[],
  handlers: CubeConnectionHandlers,
  options: CubeConnectionOptions = {},
): Promise<CubeConnection> {
  await ensureBluetooth();
  const { deviceId } = cube;
  await releasing.get(deviceId);
  let session: CubeSession | null = null;
  const onDrop = () => session?.close('the Bluetooth link dropped (peripheral disconnected)');
  if (isAndroidApp()) await connectOnAndroid(deviceId, onDrop);
  else await BleClient.connect(deviceId, onDrop, { timeout: CONNECT_TIMEOUT_MS });

  let protocol: CubeProtocol | undefined;
  const withResponse = new Map<string, boolean>();
  let driver;
  try {
    const services = await BleClient.getServices(deviceId);
    protocol = protocols.find((p) => services.some((s) => sameUuid(s.uuid, p.service)));
    if (!protocol) throw new Error(UNSUPPORTED_ERROR);
    for (const { service, characteristic } of [...protocol.write, ...protocol.notify]) {
      const found = services.find((s) => sameUuid(s.uuid, service))?.characteristics.find((c) => sameUuid(c.uuid, characteristic));
      if (!found) throw new Error(UNSUPPORTED_ERROR);
      withResponse.set(characteristic, !(found.properties.writeWithoutResponse && !found.properties.write));
    }
    driver = protocol.createDriver({ deviceName: cube.name, macs });
  } catch (error) {
    // Do not leave a half-set-up link open.
    await BleClient.disconnect(deviceId).catch(() => {});
    if (isAndroidApp()) noteLinked(deviceId, false);
    throw error;
  }

  const chosen = protocol;
  const serviceOf = (uuid: string) => [...chosen.write, ...chosen.notify].find((c) => sameUuid(c.characteristic, uuid))?.service ?? chosen.service;
  const opened = startCubeSession(chosen, brand, cube.name, driver, tellHandlers?.(handlers, chosen.id, macs) ?? handlers, {
    write: async (uuid, data) => {
      const value = new DataView(data.buffer, data.byteOffset, data.byteLength);
      if (withResponse.get(uuid) ?? true) await BleClient.write(deviceId, serviceOf(uuid), uuid, value);
      else await BleClient.writeWithoutResponse(deviceId, serviceOf(uuid), uuid, value);
    },
    read: async (uuid) => {
      const value = await BleClient.read(deviceId, serviceOf(uuid), uuid);
      return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
    },
    close: () => { void release(deviceId, chosen); },
  }, options);
  session = opened;

  try {
    for (const { service, characteristic } of chosen.notify) {
      await BleClient.startNotifications(deviceId, service, characteristic, (value) => {
        opened.receive(characteristic, new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength)));
      });
    }
  } catch (error) {
    opened.close('notifications could not start', false);
    throw error;
  }
  opened.start();
  return opened.connection;
}

/** Open this app's page in the system's settings, where Bluetooth can be allowed again. */
export function openAppSettings(): Promise<void> {
  return BleClient.openAppSettings();
}

/** Android: open the system's own page where Bluetooth, or the location, is switched on. */
export function openSwitchSettings(which: 'bluetooth' | 'location'): Promise<void> {
  return which === 'location' ? BleClient.openLocationSettings() : BleClient.openBluetoothSettings();
}
