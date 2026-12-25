/// <reference types="web-bluetooth" />
// A Web Bluetooth device made of the services given, in the checks: it lists
// them, hands out their characteristics and answers reads, and says nothing
// by itself. As in the browser, only the services the page asked for in
// requestDevice (`allowed`) show.

const LONG = '-0000-1000-8000-00805f9b34fb';
/** A 16-bit UUID in full; a full one as it is. */
export const uuid = (id: string) => (id.length === 4 ? `0000${id}${LONG}` : id);

export interface FakeCharacteristic { notify?: boolean; write?: boolean; value?: Uint8Array }
export type FakeServices = Record<string, Record<string, FakeCharacteristic>>;

export interface FakeGattOptions {
  /** The error that listing the services gives. */
  listFails?: 'NetworkError' | 'NotFoundError';
  /** Listing a service's characteristics fails, or never answers. */
  characteristics?: 'fail' | 'hang';
  /** Reading a value never answers. */
  readHangs?: boolean;
  /** The link drops as a service's characteristics are listed. */
  dropsWhileRead?: boolean;
}

export interface FakeGatt {
  device: BluetoothDevice;
  log: string[];
  readonly connected: boolean;
  /** The services the page may use, set by the chooser. */
  allowed: readonly string[] | null;
}

export function fakeGatt(name: string | undefined, services: FakeServices, options: FakeGattOptions = {}): FakeGatt {
  const log: string[] = [];
  let connected = false;
  const device = new EventTarget();
  const fake: FakeGatt = { device: device as unknown as BluetoothDevice, log, get connected() { return connected; }, allowed: null };
  const requireLink = () => {
    if (!connected) throw new DOMException('GATT Server is disconnected.', 'NetworkError');
  };
  const missing = () => new DOMException('No Services matching UUID found in Device.', 'NotFoundError');
  const drop = () => {
    if (!connected) return;
    connected = false;
    device.dispatchEvent(new Event('gattserverdisconnected'));
  };
  const made = Object.entries(services).map(([id, content]) => {
    const characteristics = Object.entries(content).map(([cid, c]) => Object.assign(new EventTarget(), {
      uuid: uuid(cid),
      properties: { notify: !!c.notify, indicate: false, read: !c.notify, write: !!c.write, writeWithoutResponse: false },
      value: null,
      startNotifications: async () => { requireLink(); },
      stopNotifications: async () => { requireLink(); },
      writeValueWithResponse: async () => { requireLink(); },
      readValue: async () => {
        requireLink();
        log.push(`read ${cid}`);
        if (options.readHangs) await new Promise(() => {});
        return new DataView((c.value ?? new Uint8Array(20)).slice().buffer);
      },
    }));
    return {
      uuid: uuid(id),
      getCharacteristic: async (wanted: string) => {
        requireLink();
        const found = characteristics.find((c) => c.uuid === wanted);
        if (!found) throw new DOMException('No Characteristics matching UUID found in Service.', 'NotFoundError');
        return found;
      },
      getCharacteristics: async () => {
        requireLink();
        log.push(`characteristics ${id}`);
        if (options.dropsWhileRead) drop();
        if (options.characteristics === 'hang') await new Promise(() => {});
        if (options.characteristics === 'fail' || options.dropsWhileRead) throw new DOMException('GATT operation failed.', 'NetworkError');
        return characteristics;
      },
    };
  });
  const visible = () => made.filter((s) => !fake.allowed || fake.allowed.includes(s.uuid));
  const gatt = {
    device,
    get connected() { return connected; },
    connect: async () => { log.push('connect'); connected = true; return gatt; },
    disconnect: () => { log.push('disconnect'); drop(); },
    getPrimaryService: async (wanted: string) => {
      requireLink();
      const found = visible().find((s) => s.uuid === wanted);
      if (!found) throw missing();
      return found;
    },
    getPrimaryServices: async () => {
      requireLink();
      if (options.listFails) throw new DOMException('Listing failed.', options.listFails);
      if (visible().length === 0) throw missing();
      return visible();
    },
  };
  Object.assign(device, { name, id: 'fake-gatt', gatt });
  return fake;
}
