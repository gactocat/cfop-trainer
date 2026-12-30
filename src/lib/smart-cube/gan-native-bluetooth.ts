// iOS app transport for smart cubes, over @capacitor-community/bluetooth-le.
// WKWebView has no Web Bluetooth, so the app scans and connects through the
// plugin; the protocols and the session are the same as in the browser.
// Loaded only in the app (the store imports it on demand), so web bundles do
// not carry it.

import { BleClient } from '@capacitor-community/bluetooth-le';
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

export interface FoundCube {
  /** CoreBluetooth's identifier for the cube, stable for this app installation. */
  deviceId: string;
  name: string;
  /** Read from the advertisement, when the cube included it (GAN cubes). */
  mac: string | null;
}

/** Why Bluetooth cannot be used right now. */
export type NativeBluetoothProblem = 'bluetooth-off' | 'bluetooth-denied' | 'bluetooth-unavailable';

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

/** Ask for Bluetooth (the first call shows iOS's permission prompt) and check it is on. */
export async function ensureBluetooth(): Promise<void> {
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

/**
 * Scan for the cubes the app knows, by name. `onFound` is called for each
 * advertisement (the same cube repeats, and a GAN cube's MAC may come in a
 * later one). Resolves with a function that stops the scan.
 */
export async function scanCubes(onFound: (cube: FoundCube) => void): Promise<() => Promise<void>> {
  await ensureBluetooth();
  // Cubes do not all advertise a service, so the scan takes every device and keeps the names it knows.
  await BleClient.requestLEScan({ allowDuplicates: true }, (result) => {
    const name = result.localName ?? result.device.name;
    const family = cubeFamily(name);
    if (!name || !family) return;
    // GAN puts the MAC at the end of its manufacturer data.
    const mac = family.mac === 'advertised' ? macFromCompanyData(result.manufacturerData) : null;
    onFound({ deviceId: result.device.deviceId, name, mac });
  });
  return () => BleClient.stopLEScan().catch(() => {});
}

/** Whether iOS still knows a cube connected before, so it can connect without a scan. */
export async function isKnownCube(deviceId: string): Promise<boolean> {
  await ensureBluetooth();
  const devices = await BleClient.getDevices([deviceId]).catch(() => []);
  return devices.some((d) => d.deviceId === deviceId);
}

const CONNECT_TIMEOUT_MS = 10000;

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
 */
export function releaseLeftoverCubes(): Promise<number> {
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
  await BleClient.connect(
    deviceId,
    () => session?.close('the Bluetooth link dropped (peripheral disconnected)'),
    { timeout: CONNECT_TIMEOUT_MS },
  );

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
    throw error;
  }

  const chosen = protocol;
  const serviceOf = (uuid: string) => [...chosen.write, ...chosen.notify].find((c) => sameUuid(c.characteristic, uuid))?.service ?? chosen.service;
  const opened = startCubeSession(chosen, brand, cube.name, driver, handlers, {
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

/** Open this app's page in iOS Settings, where Bluetooth can be allowed again. */
export function openAppSettings(): Promise<void> {
  return BleClient.openAppSettings();
}
