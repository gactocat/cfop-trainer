// Stand-in for @capacitor-community/bluetooth-le in the checks: the parts of
// BleClient the apps' transport uses, over one test cube. `android` makes it
// answer as the plugin does there (verify-smart-cube-android.mts). Like the real client
// it runs its calls one at a time, in order. `fakeBle` lets a check see the
// calls and the link, and set up a link left over from an earlier page.
import { TestCube } from '@/lib/smart-cube/test-cube';

export interface FakeBleState {
  /** Calls in order, with "<call> done" when one that takes a while finishes. */
  log: string[];
  /** Whether the cube is linked to this app (CoreBluetooth's state for the peripheral). */
  connected: boolean;
  /** The plugin was set up by a page before this one (it outlives the web view). */
  managerAlive: boolean;
  /** stopNotifications fails, as the plugin's timeout makes it when the cube does not answer. */
  stopFails: boolean;
  cube: TestCube;
  /** The name the cube advertises. */
  name: string;
  /** The cube also has GAN Gen2's service, listed first. */
  gen2Service: boolean;
  /** The MAC in the cube's advertisement (GAN's manufacturer data), or null. */
  advertisedMac: string | null;
  /** Set: the plugin as it is on Android. */
  android: {
    /** The cube's device ID there: its Bluetooth address. */
    deviceId: string;
    /** What each scan and setting up were asked with. */
    initializedWith: unknown[];
    scannedWith: unknown[];
    /** The system knows no name for the cube yet: it is in the raw advertisement alone. */
    nameless: boolean;
    /** How many of the next connects fail as Android's do (GATT status 133). */
    connectsToFail: number;
    /** Setting up is refused with this message. */
    refuse: string | null;
    /** The cube is out of reach: a scan sees nothing. */
    away: boolean;
    enabled: boolean;
    /** Other apps' devices, which the plugin lists as linked too. */
    others: string[];
  } | null;
  /** Whether iOS lets the app use Bluetooth (its answer to the permission prompt, or the switch in Settings). */
  allowed: boolean;
  /** Bluetooth itself is on. */
  on: boolean;
}

export const FAKE_DEVICE_ID = 'FAKE-CUBE-1';
export const FAKE_DEVICE_NAME = 'GAN12 ui fake';

export const fakeBle: FakeBleState = {
  log: [], connected: false, managerAlive: false, stopFails: false, cube: new TestCube(),
  name: FAKE_DEVICE_NAME, gen2Service: false, advertisedMac: null, android: null, allowed: true, on: true,
};
/** The cube's ID as the system in use gives it. */
const cubeId = () => fakeBle.android?.deviceId ?? FAKE_DEVICE_ID;

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
let tail: Promise<unknown> = Promise.resolve();
const queue = <T,>(fn: () => Promise<T>): Promise<T> => {
  const run = tail.then(fn);
  tail = run.catch(() => {});
  return run;
};

let link: ReturnType<TestCube['attach']> | null = null;
let onDisconnect: ((deviceId: string) => void) | null = null;

function requireLink(deviceId: string) {
  if (deviceId !== cubeId()) throw new Error('Device not found.');
  if (!fakeBle.connected) throw new Error('Not connected to device.');
}

function dropLink() {
  fakeBle.connected = false;
  link?.detach();
  link = null;
  // The plugin reports the end of the link, ours included (didDisconnectPeripheral).
  const callback = onDisconnect;
  onDisconnect = null;
  callback?.(cubeId());
}

/** Reset between checks; `leftover` leaves the cube linked as a page before this one would have. */
export function resetFakeBle({ leftover = false } = {}) {
  fakeBle.log = [];
  fakeBle.stopFails = false;
  link?.detach();
  link = null;
  onDisconnect = null;
  fakeBle.cube = new TestCube();
  fakeBle.connected = leftover;
  fakeBle.managerAlive = leftover;
  fakeBle.name = FAKE_DEVICE_NAME;
  fakeBle.gen2Service = false;
  fakeBle.advertisedMac = null;
  fakeBle.android = null;
  fakeBle.allowed = true;
  fakeBle.on = true;
}

let scanTimer: ReturnType<typeof setTimeout> | null = null;

const props = (write: boolean, notify: boolean) => ({
  broadcast: false, read: false, writeWithoutResponse: false, write, notify, indicate: false,
  authenticatedSignedWrites: false, extendedProperties: false,
});

export const ScanMode = { SCAN_MODE_LOW_LATENCY: 2 };
export const ConnectionPriority = { CONNECTION_PRIORITY_HIGH: 1 };

/** A raw advertisement with flags and the cube's whole name. */
function rawAdvertisement(): DataView {
  const name = new TextEncoder().encode(fakeBle.name);
  return new DataView(new Uint8Array([2, 0x01, 6, name.length + 1, 0x09, ...name, 0, 0]).buffer);
}

export const BleClient = {
  initialize: (options?: unknown) => queue(async () => {
    fakeBle.log.push('initialize');
    fakeBle.android?.initializedWith.push(options);
    if (fakeBle.android?.refuse) throw new Error(fakeBle.android.refuse);
    fakeBle.managerAlive = true;
    // The plugin's own words (DeviceManager.swift, `.unauthorized`).
    if (!fakeBle.allowed) throw new Error('BLE permission denied');
  }),
  isEnabled: () => queue(async () => fakeBle.android?.enabled ?? (fakeBle.allowed && fakeBle.on)),
  openAppSettings: async () => { fakeBle.log.push('openAppSettings'); },
  openLocationSettings: async () => { fakeBle.log.push('openLocationSettings'); },
  openBluetoothSettings: async () => { fakeBle.log.push('openBluetoothSettings'); },
  requestConnectionPriority: (deviceId: string, priority: number) => queue(async () => {
    requireLink(deviceId);
    fakeBle.log.push(`requestConnectionPriority ${priority}`);
  }),
  requestLEScan: (options: unknown, onResult?: (result: unknown) => void) => queue(async () => {
    const { android } = fakeBle;
    if (android) {
      fakeBle.log.push('requestLEScan');
      android.scannedWith.push(options);
      if (android.away) return;
      scanTimer = setTimeout(() => {
        onResult?.({ device: { deviceId: '11:22:33:44:55:66', name: 'A watch' }, localName: 'A watch', uuids: ['180d'] });
        const known = android.nameless ? undefined : fakeBle.name;
        onResult?.({ device: { deviceId: android.deviceId, name: known }, localName: known, rawAdvertisement: rawAdvertisement() });
      }, 20);
      return;
    }
    // One advertisement soon after the scan starts, with GAN's manufacturer data (the plugin drops the company ID).
    const mac = fakeBle.advertisedMac?.split(':').map((h) => parseInt(h, 16)).reverse();
    const manufacturerData = mac ? { '1': new DataView(new Uint8Array([0, 0, 0, ...mac]).buffer) } : undefined;
    scanTimer = setTimeout(() => onResult?.({
      device: { deviceId: FAKE_DEVICE_ID, name: fakeBle.name }, localName: fakeBle.name, manufacturerData,
    }), 20);
  }),
  stopLEScan: () => queue(async () => { if (fakeBle.android) fakeBle.log.push('stopLEScan'); if (scanTimer) clearTimeout(scanTimer); scanTimer = null; }),
  getDevices: (ids: string[]) => queue(async () => ids.filter((id) => fakeBle.android || id === FAKE_DEVICE_ID).map((deviceId) => ({ deviceId, name: fakeBle.name }))),
  getConnectedDevices: () => queue(async () => {
    fakeBle.log.push('getConnectedDevices');
    if (!fakeBle.managerAlive) throw new Error('Bluetooth LE not initialized.');
    return [...(fakeBle.connected ? [cubeId()] : []), ...(fakeBle.android?.others ?? [])].map((deviceId) => ({ deviceId, name: FAKE_DEVICE_NAME }));
  }),
  connect: (deviceId: string, disconnected?: (deviceId: string) => void) => queue(async () => {
    fakeBle.log.push('connect');
    if (deviceId !== cubeId()) throw new Error('Device not found.');
    await delay(10);
    if (fakeBle.android?.away) throw new Error('Connection timeout.');
    if (fakeBle.android && fakeBle.android.connectsToFail-- > 0) throw new Error('Connection failed with status 133 (GATT_ERROR).');
    fakeBle.connected = true;
    onDisconnect = disconnected ?? null;
  }),
  getServices: (deviceId: string) => queue(async () => {
    requireLink(deviceId);
    const gen4 = {
      uuid: '00000010-0000-fff7-fff6-fff5fff4fff0',
      characteristics: [
        { uuid: '0000fff5-0000-1000-8000-00805f9b34fb', properties: props(true, false), descriptors: [] },
        { uuid: '0000fff6-0000-1000-8000-00805f9b34fb', properties: props(false, true), descriptors: [] },
      ],
    };
    const gen2 = {
      uuid: '6e400001-b5a3-f393-e0a9-e50e24dc4179',
      characteristics: [
        { uuid: '28be4a4a-cd67-11e9-a32f-2a2ae2dbcce4', properties: props(true, false), descriptors: [] },
        { uuid: '28be4cb6-cd67-11e9-a32f-2a2ae2dbcce4', properties: props(false, true), descriptors: [] },
      ],
    };
    return fakeBle.gen2Service ? [gen2, gen4] : [gen4];
  }),
  write: (deviceId: string, _service: string, _characteristic: string, value: DataView) => queue(async () => {
    requireLink(deviceId);
    fakeBle.log.push('write');
    link?.write(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
  }),
  writeWithoutResponse: (deviceId: string, service: string, characteristic: string, value: DataView) =>
    BleClient.write(deviceId, service, characteristic, value),
  startNotifications: (deviceId: string, _service: string, _characteristic: string, callback: (value: DataView) => void) => queue(async () => {
    requireLink(deviceId);
    fakeBle.log.push('startNotifications');
    link = fakeBle.cube.attach((raw) => callback(new DataView(raw.buffer, raw.byteOffset, raw.byteLength)));
  }),
  stopNotifications: (deviceId: string) => queue(async () => {
    requireLink(deviceId);
    fakeBle.log.push('stopNotifications');
    await delay(30);
    if (fakeBle.stopFails) throw new Error('Set notifications timeout.');
    link?.detach();
    link = null;
    fakeBle.log.push('stopNotifications done');
  }),
  disconnect: (deviceId: string) => queue(async () => {
    fakeBle.log.push(fakeBle.android ? `disconnect ${deviceId}` : 'disconnect');
    if (fakeBle.android && fakeBle.android.others.includes(deviceId)) return;
    if (deviceId !== cubeId()) throw new Error('Device not found.');
    if (fakeBle.connected) dropLink();
  }),
};
