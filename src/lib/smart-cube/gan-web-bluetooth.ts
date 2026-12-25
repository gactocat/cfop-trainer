/// <reference types="web-bluetooth" />
// Web Bluetooth transport for smart cubes. The protocols live in their own
// modules (protocols.ts lists them) and the session in cube-session.ts, shared
// with the iOS app's transport.
//
// Flow: requestCube() from a click handler, then resolve the MAC if the cube's
// protocol needs one (typed in, or watchGanMac() where Chrome exposes
// advertisements), then connectCube().

import type { CubeProtocol, SmartCubeBrand } from '@/lib/smart-cube/cube-protocol';
import { sameUuid } from '@/lib/smart-cube/cube-protocol';
import {
  startCubeSession,
  type CubeConnection,
  type CubeConnectionHandlers,
  type CubeConnectionOptions,
} from '@/lib/smart-cube/cube-session';
import { GAN_CIC_LIST, macFromManufacturerData, parseMac } from '@/lib/smart-cube/gan-gen4';
import {
  MAC_FORMAT_ERROR,
  NOT_GEN4_ERROR,
  type GanConnectionHandlers,
  type GanConnectionOptions,
  type GanGen4Connection,
  type GanTrafficRecord,
} from '@/lib/smart-cube/gan-gen4-session';
import { GAN_GEN4 } from '@/lib/smart-cube/gan-protocols';
import {
  DEVICE_INFO_CHARACTERISTICS,
  DEVICE_INFO_SERVICE,
  deviceInfoError,
  deviceInfoValue,
  type DeviceInfoReport,
} from '@/lib/smart-cube/device-info';
import { CUBE_NAME_PREFIXES, CUBE_SERVICES } from '@/lib/smart-cube/protocols';
import { FFF0_SERVICE, IDENTIFY_SERVICES, unsupportedKind, type SeenServices, type UnsupportedKind } from '@/lib/smart-cube/unsupported-kind';

export interface WebBluetoothSupport {
  secureContext: boolean;
  bluetooth: boolean;
  /** Chrome exposes this only with chrome://flags/#enable-experimental-web-platform-features. */
  watchAdvertisements: boolean;
}

/** None of the protocols tried has its service on the cube. */
export const UNSUPPORTED_ERROR = 'The cube has none of the services the app knows; it may use a protocol the app does not support';

/** UNSUPPORTED_ERROR, with what the device is: known a little later, and never rejected. */
export class UnsupportedCubeError extends Error {
  readonly kind: Promise<UnsupportedKind>;
  constructor(kind: Promise<UnsupportedKind>) {
    super(UNSUPPORTED_ERROR);
    this.kind = kind;
  }
}

// BluetoothDevice is only typed as an interface, but browsers expose the constructor.
const bluetoothDeviceProto = () =>
  (globalThis as { BluetoothDevice?: { prototype: Partial<BluetoothDevice> } }).BluetoothDevice?.prototype;

export function webBluetoothSupport(): WebBluetoothSupport {
  const hasWindow = typeof window !== 'undefined';
  return {
    secureContext: hasWindow && window.isSecureContext,
    bluetooth: typeof navigator !== 'undefined' && 'bluetooth' in navigator,
    watchAdvertisements: hasWindow && typeof bluetoothDeviceProto()?.watchAdvertisements === 'function',
  };
}

/**
 * Open the browser's device chooser, listing the cubes whose names start
 * with `prefixes` (every cube the app knows by default). Must be called from
 * a user gesture.
 */
export function requestCube(prefixes: readonly string[] = CUBE_NAME_PREFIXES): Promise<BluetoothDevice> {
  return navigator.bluetooth.requestDevice({
    filters: prefixes.map((namePrefix) => ({ namePrefix })),
    // Device Information: some cubes' MAC can be read there (device-info.ts).
    // The rest tell what an unsupported device is. None of these changes which devices are listed.
    optionalServices: [...CUBE_SERVICES, DEVICE_INFO_SERVICE, ...IDENTIFY_SERVICES],
    // Needed to read a GAN cube's MAC from its advertisements.
    optionalManufacturerData: GAN_CIC_LIST,
  });
}

/** The /dev/gan-i4 spike's name for requestCube. */
export const requestGanCube = requestCube;

function macFromAdvertisement(data: BluetoothManufacturerData | DataView): string | null {
  // Bluefy hands over the raw manufacturer data instead of a Map.
  if (data instanceof DataView) {
    return macFromManufacturerData(new DataView(data.buffer, data.byteOffset + 2, Math.max(0, data.byteLength - 2)));
  }
  for (const id of GAN_CIC_LIST) {
    const value = data.get(id);
    if (value) return macFromManufacturerData(value);
  }
  return null;
}

/**
 * Read a GAN cube's MAC from its advertisements, before connecting (a
 * connected cube may stop advertising). Resolves null when the browser does
 * not support it or nothing arrives within the timeout.
 */
export function watchGanMac(device: BluetoothDevice, timeoutMs = 5000): Promise<string | null> {
  return new Promise((resolve) => {
    if (typeof device.watchAdvertisements !== 'function') {
      resolve(null);
      return;
    }
    const abort = new AbortController();
    let done = false;
    const finish = (mac: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      device.removeEventListener('advertisementreceived', onAdvertisement);
      abort.abort();
      resolve(mac);
    };
    const onAdvertisement = (event: Event) => {
      const mac = macFromAdvertisement((event as BluetoothAdvertisingEvent).manufacturerData);
      if (mac) finish(mac);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    device.addEventListener('advertisementreceived', onAdvertisement);
    device.watchAdvertisements({ signal: abort.signal }).catch(() => finish(null));
  });
}

export type { GanConnectionHandlers, GanConnectionOptions, GanGen4Connection, GanTrafficRecord };

/** How long a link's end waits for the cube to confirm that notifications stopped. */
const STOP_NOTIFICATIONS_MS = 1000;

// Links being released, by device: connecting again waits for the release,
// so its disconnect cannot end the new link.
const releasing = new WeakMap<BluetoothDevice, Promise<void>>();

/**
 * End a link: stop notifications, then disconnect. Other GAN clients
 * (smartcube-web-bluetooth, csTimer) wait for the stop before disconnecting,
 * and some stacks keep the link up while notifications are on (Chrome on
 * Windows); a linked cube does not advertise, so other apps cannot find it.
 * The disconnect comes even when the stop fails or does not answer.
 */
function release(device: BluetoothDevice, notifying: readonly BluetoothRemoteGATTCharacteristic[]): Promise<void> {
  const done = (async () => {
    if (!device.gatt?.connected) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.all(notifying.map((c) => c.stopNotifications().catch(() => {}))),
      new Promise<void>((resolve) => { timer = setTimeout(resolve, STOP_NOTIFICATIONS_MS); }),
    ]);
    clearTimeout(timer);
    device.gatt?.disconnect();
  })();
  releasing.set(device, done);
  void done.finally(() => { if (releasing.get(device) === done) releasing.delete(device); });
  return done;
}

/** The cube does not have this service (or it is not one the page may use). */
const missingService = (error: unknown) =>
  error instanceof DOMException && (error.name === 'NotFoundError' || error.name === 'SecurityError');

/**
 * The first of `protocols` whose service the cube has, picked from the cube's
 * service list as the iOS transport does, so a GAN Gen4 cube is never taken
 * for Gen3 or Gen2. Where the list cannot be read, each service is asked for
 * in turn; only a missing service moves on to the next protocol, and any other
 * failure (a link not ready yet) ends the attempt instead of falling through
 * to a protocol the cube does not speak.
 */
async function pickProtocol(
  server: BluetoothRemoteGATTServer,
  protocols: readonly CubeProtocol[],
  services: Map<string, BluetoothRemoteGATTService>,
): Promise<{ protocol: CubeProtocol | null; listed: BluetoothRemoteGATTService[] | null }> {
  // Null: the list could not be read. The browser says "not found" when it has none to show.
  let list: BluetoothRemoteGATTService[] | null = null;
  try {
    if (typeof server.getPrimaryServices === 'function') list = await server.getPrimaryServices();
  } catch (error) {
    // Some stacks fail the full list; ask for each below.
    if (missingService(error)) list = [];
  }
  const listed = list ?? [];
  for (const candidate of protocols) {
    const found = listed.find((s) => sameUuid(s.uuid, candidate.service));
    if (found) {
      services.set(candidate.service, found);
      return { protocol: candidate, listed: list };
    }
  }
  for (const candidate of protocols) {
    try {
      services.set(candidate.service, await server.getPrimaryService(candidate.service));
      return { protocol: candidate, listed: list };
    } catch (error) {
      if (!missingService(error)) throw error;
    }
  }
  return { protocol: null, listed: list };
}

/** A cube that needs a MAC, none given and none found in its Device Information. */
export class MacNeededError extends Error {
  readonly deviceInfo: DeviceInfoReport | null;
  constructor(deviceInfo: DeviceInfoReport | null) {
    super('The cube needs its MAC');
    this.deviceInfo = deviceInfo;
  }
}

export interface WebCubeOptions extends CubeConnectionOptions {
  /** Read the Device Information service even when no MAC is to be guessed (developer mode's monitor shows it). */
  readDeviceInfo?: boolean;
  /**
   * With no MACs given: the MACs to guess from the Device Information read;
   * the driver tries each and keeps the one whose data reads.
   */
  guessMacs?: (report: DeviceInfoReport) => string[];
}

/** Each read gives up after this long, so a cube that does not answer one cannot hold the connection. */
const DEVICE_INFO_READ_MS = 1000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error('timed out')), ms); }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * How long the link may take to come up. On macOS a GATT connect can stay
 * pending with no end (seen on a GAN i4 right after the link that asked for
 * its MAC was closed), which left the dialog connecting with nothing said;
 * now it ends as a failure, which a typed MAC's attempt tries once more.
 * A setting so the checks can shorten it.
 */
export const gattTiming = { connectMs: 12_000 };

/** device.gatt.connect(), given up (and the pending connect cancelled) after gattTiming.connectMs. */
async function connectGatt(gatt: BluetoothRemoteGATTServer): Promise<BluetoothRemoteGATTServer> {
  try {
    return await withTimeout(gatt.connect(), gattTiming.connectMs);
  } catch (error) {
    if (error instanceof Error && error.message === 'timed out') {
      gatt.disconnect();
      throw new Error('GATT connect timed out');
    }
    throw error;
  }
}

/** How long finding out what an unsupported device is may take in all. A setting so the checks can shorten it. */
export const identifyTiming = { totalMs: 2000 };

// Devices being identified, by device: connecting again ends it first.
const identifying = new WeakMap<BluetoothDevice, () => void>();

/**
 * What a device with none of its protocols' services is, for analytics, and
 * then the end of its link. Runs after the failure has been told: it settles
 * with what it has read when the time is up, the page is hidden (or closed)
 * or the device is connected again, and any failure is a kind of its own.
 */
function identifyAndRelease(
  device: BluetoothDevice,
  server: BluetoothRemoteGATTServer,
  listed: BluetoothRemoteGATTService[] | null,
): Promise<UnsupportedKind> {
  const seen: SeenServices = { services: listed?.map((s) => s.uuid) ?? null };
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      removeEventListener('visibilitychange', onHidden);
      identifying.delete(device);
      try {
        server.disconnect();
      } catch {
        // Already gone.
      }
      let kind: UnsupportedKind = 'read_failed';
      try {
        kind = unsupportedKind(seen);
      } catch {
        // Left as a failed read.
      }
      resolve(kind);
    };
    const onHidden = () => { if (document.hidden) finish(); };
    const timer = setTimeout(finish, identifyTiming.totalMs);
    addEventListener('visibilitychange', onHidden);
    identifying.set(device, finish);
    void (async () => {
      let fff0 = listed?.find((s) => sameUuid(s.uuid, FFF0_SERVICE));
      if (!listed) {
        fff0 = await server.getPrimaryService(FFF0_SERVICE);
        seen.services = [FFF0_SERVICE];
      }
      // Only FFF0 is shared by several kinds of device.
      if (!fff0) return;
      // The model first: where there is one it settles a timer or a robot.
      seen.model = await readModel(server).catch(() => null);
      seen.fff0 = (await fff0.getCharacteristics()).map((c) => ({
        uuid: c.uuid, notify: c.properties.notify || c.properties.indicate, write: c.properties.write || c.properties.writeWithoutResponse,
      }));
    })().catch(() => {}).then(finish);
  });
}

/** The model in the device's Device Information. */
async function readModel(server: BluetoothRemoteGATTServer): Promise<string | null> {
  const { uuid } = DEVICE_INFO_CHARACTERISTICS.find((c) => c.key === 'model')!;
  const read = async () => (await (await server.getPrimaryService(DEVICE_INFO_SERVICE)).getCharacteristic(uuid)).readValue();
  const value = await withTimeout(read(), DEVICE_INFO_READ_MS);
  return deviceInfoValue(new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength))).text ?? null;
}

/** What the cube's Device Information service gives, each value or why it could not be read. Never throws. */
export async function readDeviceInfo(server: BluetoothRemoteGATTServer): Promise<DeviceInfoReport> {
  let service: BluetoothRemoteGATTService;
  try {
    service = await withTimeout(server.getPrimaryService(DEVICE_INFO_SERVICE), DEVICE_INFO_READ_MS);
  } catch (error) {
    return { service: deviceInfoError(error), values: {} };
  }
  const report: DeviceInfoReport = { values: {} };
  for (const { key, uuid } of DEVICE_INFO_CHARACTERISTICS) {
    try {
      const value = await withTimeout((async () => (await service.getCharacteristic(uuid)).readValue())(), DEVICE_INFO_READ_MS);
      report.values[key] = deviceInfoValue(new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength)));
    } catch (error) {
      report.values[key] = { error: deviceInfoError(error) };
    }
  }
  return report;
}

/**
 * Connect a cube chosen with requestCube(), as the first of `protocols` whose
 * service it has. `macs` are the MACs to try (the protocol's driver decides
 * what it needs).
 */
export async function connectCube(
  device: BluetoothDevice,
  brand: SmartCubeBrand,
  protocols: readonly CubeProtocol[],
  macs: readonly string[],
  handlers: CubeConnectionHandlers,
  options: WebCubeOptions = {},
): Promise<CubeConnection> {
  if (!device.gatt) throw new Error('This device has no GATT server');
  const { readDeviceInfo: wantInfo, guessMacs, ...sessionOptions } = options;
  let deviceInfo: DeviceInfoReport | null = null;

  identifying.get(device)?.();
  await releasing.get(device);
  const server = await connectGatt(device.gatt);
  let protocol: CubeProtocol | null = null;
  const characteristics = new Map<string, BluetoothRemoteGATTCharacteristic>();
  let driver;
  try {
    const services = new Map<string, BluetoothRemoteGATTService>();
    const picked = await pickProtocol(server, protocols, services);
    protocol = picked.protocol;
    if (!protocol) throw new UnsupportedCubeError(identifyAndRelease(device, server, picked.listed));
    for (const { service, characteristic } of [...protocol.write, ...protocol.notify]) {
      if (characteristics.has(characteristic)) continue;
      let gattService = services.get(service);
      if (!gattService) {
        gattService = await server.getPrimaryService(service);
        services.set(service, gattService);
      }
      characteristics.set(characteristic, await gattService.getCharacteristic(characteristic));
    }
    const guessing = macs.length === 0 && !!guessMacs;
    if (wantInfo || guessing) deviceInfo = await readDeviceInfo(server);
    const guessed = guessing && deviceInfo ? guessMacs(deviceInfo) : [];
    try {
      driver = protocol.createDriver({ deviceName: device.name ?? '', macs: guessed.length > 0 ? guessed : macs, probe: guessed.length > 0 });
    } catch (error) {
      // A protocol that encrypts with the MAC, and none to use.
      if (macs.length === 0 && guessed.length === 0 && error instanceof Error && /MAC/.test(error.message)) throw new MacNeededError(deviceInfo);
      throw error;
    }
  } catch (error) {
    // Do not leave a half-set-up link open (an unsupported device's ends once it is identified).
    if (!(error instanceof UnsupportedCubeError)) server.disconnect();
    throw error;
  }

  const notifying = protocol.notify.map((c) => characteristics.get(c.characteristic)!);
  const listeners = notifying.map((char) => {
    const listener = (event: Event) => {
      const value = (event.target as BluetoothRemoteGATTCharacteristic).value;
      if (value) session.receive(char.uuid, new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength)));
    };
    return { char, listener };
  });
  const onGattDisconnected = () => session.close('the Bluetooth link dropped (gattserverdisconnected)');
  const find = (uuid: string) => characteristics.get(uuid) ?? [...characteristics.values()].find((c) => sameUuid(c.uuid, uuid));

  const session = startCubeSession(protocol, brand, device.name ?? brand, driver, handlers, {
    write: async (uuid, data) => {
      const char = find(uuid);
      if (!char) throw new Error(`No characteristic ${uuid}`);
      const { write: withResponse, writeWithoutResponse } = char.properties;
      if (writeWithoutResponse && !withResponse) await char.writeValueWithoutResponse(data);
      else await char.writeValueWithResponse(data);
    },
    read: async (uuid) => {
      const value = await find(uuid)!.readValue();
      return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
    },
    close: () => {
      device.removeEventListener('gattserverdisconnected', onGattDisconnected);
      listeners.forEach(({ char, listener }) => char.removeEventListener('characteristicvaluechanged', listener));
      void release(device, notifying);
    },
  }, sessionOptions);
  Object.assign(session.connection, { deviceInfo });

  device.addEventListener('gattserverdisconnected', onGattDisconnected);
  try {
    for (const { char, listener } of listeners) {
      char.addEventListener('characteristicvaluechanged', listener);
      await char.startNotifications();
    }
  } catch (error) {
    session.close('notifications could not start', false);
    throw error;
  }
  session.start();
  return session.connection;
}

/** Connect a Gen4 cube chosen with requestCube(), using its MAC for the keys (the /dev/gan-i4 spike). */
export async function connectGanGen4(
  device: BluetoothDevice,
  mac: string,
  handlers: GanConnectionHandlers,
  options: GanConnectionOptions = {},
): Promise<GanGen4Connection> {
  if (!parseMac(mac)) throw new Error(MAC_FORMAT_ERROR);
  try {
    return await connectCube(device, 'gan', [GAN_GEN4], [mac], handlers, options) as GanGen4Connection;
  } catch (error) {
    throw error instanceof Error && error.message === UNSUPPORTED_ERROR ? new Error(NOT_GEN4_ERROR) : error;
  }
}
