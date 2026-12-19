/// <reference types="web-bluetooth" />
// A Web Bluetooth device in the checks: the GATT calls the browser transport
// makes, over one test cube, logged in order. `advertising` follows the link
// as a GAN cube's does: a linked cube does not advertise, so no other app
// can find it.
import { TestCube } from '@/lib/smart-cube/test-cube';

export interface FakeWebCube {
  device: BluetoothDevice;
  log: string[];
  readonly connected: boolean;
  readonly advertising: boolean;
  cube: TestCube;
  /** stopNotifications never answers (a cube that no longer replies). */
  stopHangs: boolean;
  /** The cube stops sending, as one that has gone out of range does before the link times out. */
  silence(): void;
  /** Out of reach: connecting fails. */
  away: boolean;
}

export interface FakeWebCubeOptions {
  /** The cube also has GAN Gen2's service (its notifications are the Gen4 ones, which Gen2 cannot read). */
  gen2Service?: boolean;
  /** This many lookups of the Gen4 service fail as a link not ready yet does (NetworkError). */
  gen4LookupFailures?: number;
  /** The browser cannot list the services (getPrimaryServices fails), so each is asked for. */
  noServiceList?: boolean;
  /** How many connects stay pending until disconnect() cancels them, as a GATT connect can on macOS. */
  connectHangs?: number;
  /** The MAC the cube advertises, read by watchAdvertisements (Chrome with its flag); none: no watchAdvertisements. */
  advertisedMac?: string;
  /**
   * The Device Information service (0x180A): its System ID as read (hex), or
   * 'blocklisted' (the browser refuses the read), and its firmware string.
   * Absent: the cube has no such service. Serial Number is always refused,
   * as Web Bluetooth's blocklist does.
   */
  deviceInfo?: { systemId?: string | 'blocklisted'; firmware?: string };
}

const GEN4_SERVICE = '00000010-0000-fff7-fff6-fff5fff4fff0';
const GEN2_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dc4179';
const GEN2_STATE = '28be4cb6-cd67-11e9-a32f-2a2ae2dbcce4';
const GEN2_COMMAND = '28be4a4a-cd67-11e9-a32f-2a2ae2dbcce4';

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function fakeWebCube(name = 'GAN12 ui fake', options: FakeWebCubeOptions = {}): FakeWebCube {
  let gen4LookupFailures = options.gen4LookupFailures ?? 0;
  let connectHangs = options.connectHangs ?? 0;
  let cancelPending: (() => void) | null = null;
  const log: string[] = [];
  const cube = new TestCube();
  let connected = false;
  let link: ReturnType<TestCube['attach']> | null = null;
  const device = new EventTarget() as EventTarget & { name: string; id: string; gatt: unknown };
  const state = new EventTarget() as EventTarget & Record<string, unknown>;
  const command = new EventTarget() as EventTarget & Record<string, unknown>;
  const fake: FakeWebCube = {
    device: device as unknown as BluetoothDevice,
    log,
    get connected() { return connected; },
    get advertising() { return !connected; },
    cube,
    stopHangs: false,
    silence: () => { link?.detach(); },
    away: false,
  };

  const requireLink = () => {
    if (!connected) throw new DOMException('GATT Server is disconnected. Cannot perform GATT operations.', 'NetworkError');
  };
  const dropLink = () => {
    connected = false;
    link?.detach();
    link = null;
  };

  Object.assign(state, {
    uuid: '0000fff6-0000-1000-8000-00805f9b34fb',
    properties: { notify: true, write: false, writeWithoutResponse: false },
    value: null as DataView | null,
    startNotifications: async () => {
      requireLink();
      log.push('startNotifications');
      link = cube.attach((raw) => {
        state.value = new DataView(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
        state.dispatchEvent(new Event('characteristicvaluechanged'));
      });
      return state;
    },
    stopNotifications: async () => {
      requireLink();
      log.push('stopNotifications');
      if (fake.stopHangs) await new Promise(() => {});
      await delay(30);
      // The browser fails a stop that the link's end overtakes.
      requireLink();
      link?.detach();
      link = null;
      log.push('stopNotifications done');
      return state;
    },
  });
  Object.assign(command, {
    uuid: '0000fff5-0000-1000-8000-00805f9b34fb',
    properties: { notify: false, write: true, writeWithoutResponse: false },
    writeValueWithResponse: async (data: BufferSource) => {
      requireLink();
      log.push('write');
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data as ArrayBuffer);
      link?.write(bytes);
    },
  });
  const service = {
    uuid: GEN4_SERVICE,
    getCharacteristic: async (uuid: string) => {
      requireLink();
      if (uuid === state.uuid) return state;
      if (uuid === command.uuid) return command;
      throw new DOMException('No Characteristics matching UUID found in Service.', 'NotFoundError');
    },
  };
  // The same characteristics under Gen2's UUIDs: a driver that picks Gen2 reads Gen4 packets as noise.
  const gen2 = {
    uuid: GEN2_SERVICE,
    getCharacteristic: async (uuid: string) => {
      requireLink();
      if (uuid === GEN2_STATE) return state;
      if (uuid === GEN2_COMMAND) return command;
      throw new DOMException('No Characteristics matching UUID found in Service.', 'NotFoundError');
    },
  };
  const services: { uuid: string; getCharacteristic(uuid: string): Promise<unknown> }[] = options.gen2Service ? [gen2, service] : [service];
  if (options.deviceInfo) {
    const info = options.deviceInfo;
    const readable = (bytes: Uint8Array) => ({ readValue: async () => { requireLink(); log.push('readDeviceInfo'); return new DataView(bytes.buffer); } });
    services.push({
      uuid: '0000180a-0000-1000-8000-00805f9b34fb',
      getCharacteristic: async (uuid: string) => {
        requireLink();
        const refused = () => { throw new DOMException(`getCharacteristic(s) called with blocklisted UUID. https://goo.gl/4NeimX`, 'SecurityError'); };
        if (uuid.startsWith('00002a25')) refused();
        if (uuid.startsWith('00002a23') && info.systemId !== undefined) {
          if (info.systemId === 'blocklisted') refused();
          return readable(Uint8Array.from((info.systemId as string).match(/../g)!, (h) => parseInt(h, 16)));
        }
        if (uuid.startsWith('00002a26') && info.firmware !== undefined) return readable(new TextEncoder().encode(info.firmware));
        throw new DOMException('No Characteristics matching UUID found in Service.', 'NotFoundError');
      },
    });
  }
  const gatt = {
    device,
    get connected() { return connected; },
    connect: async () => {
      log.push('connect');
      if (connectHangs > 0) {
        connectHangs--;
        await new Promise<never>((_resolve, reject) => {
          cancelPending = () => reject(new DOMException('Connection attempt was aborted.', 'AbortError'));
        });
      }
      await delay(10);
      if (fake.away) throw new DOMException('Bluetooth Device is no longer in range.', 'NetworkError');
      connected = true;
      return gatt;
    },
    disconnect: () => {
      log.push('disconnect');
      cancelPending?.();
      cancelPending = null;
      if (!connected) return;
      dropLink();
      device.dispatchEvent(new Event('gattserverdisconnected'));
    },
    getPrimaryService: async (uuid: string) => {
      requireLink();
      if (uuid === service.uuid && gen4LookupFailures > 0) {
        gen4LookupFailures--;
        throw new DOMException('GATT operation failed for unknown reason.', 'NetworkError');
      }
      const found = services.find((s) => s.uuid === uuid);
      if (found) return found;
      throw new DOMException('No Services matching UUID found in Device.', 'NotFoundError');
    },
    getPrimaryServices: async () => {
      requireLink();
      if (options.noServiceList) throw new DOMException('GATT operation failed for unknown reason.', 'NetworkError');
      return services;
    },
  };
  Object.assign(device, { name, id: 'fake-web-cube', gatt });
  if (options.advertisedMac) {
    // GAN's manufacturer data: company 0x0001 (one of GAN_CIC_LIST), then the MAC reversed in the last 6 of 9 bytes.
    const mac = options.advertisedMac.split(':').map((h) => parseInt(h, 16));
    const data = new DataView(new Uint8Array([0x00, 0x00, 0x00, ...mac.reverse()]).buffer);
    Object.assign(device, {
      watchAdvertisements: async ({ signal }: { signal?: AbortSignal } = {}) => {
        log.push('watchAdvertisements');
        const timer = setTimeout(() => {
          if (connected) return;
          device.dispatchEvent(Object.assign(new Event('advertisementreceived'), { manufacturerData: new Map([[0x0001, data]]) }));
        }, 50);
        signal?.addEventListener('abort', () => clearTimeout(timer));
      },
    });
  }
  return fake;
}
