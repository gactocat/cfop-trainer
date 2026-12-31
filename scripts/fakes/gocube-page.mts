// A GoCube behind navigator.bluetooth, for a page's init script (it is sent
// there as text, so it uses nothing of this file): it connects, answers the
// battery request (so the link counts as up), says it is solved until it is
// first turned, and turns as `__fakeCube.turn` is told, in the cube's own
// faces (white up, green in front).
export function fakeBluetooth() {
  const SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
  const WRITE = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
  const NOTIFY = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
  const frame = (type: number, payload: number[]) => {
    const body = [0x2a, payload.length + 4, type, ...payload];
    return Uint8Array.from([...body, body.reduce((a, b) => a + b, 0) & 0xff, 0x0d, 0x0a]);
  };
  const device = new EventTarget() as EventTarget & Record<string, unknown>;
  const notify = new EventTarget() as EventTarget & Record<string, unknown>;
  const write = new EventTarget() as EventTarget & Record<string, unknown>;
  let connected = false;
  let notifying = false;
  let turned = false;
  const send = (bytes: Uint8Array) => {
    if (!notifying) return;
    setTimeout(() => {
      notify.value = new DataView(bytes.buffer);
      notify.dispatchEvent(new Event('characteristicvaluechanged'));
    }, 0);
  };
  Object.assign(notify, {
    uuid: NOTIFY,
    properties: { notify: true, write: false, writeWithoutResponse: false },
    value: null,
    startNotifications: async () => { notifying = true; return notify; },
    stopNotifications: async () => { notifying = false; return notify; },
  });
  Object.assign(write, {
    uuid: WRITE,
    properties: { notify: false, write: true, writeWithoutResponse: true },
    writeValueWithResponse: async (data: Uint8Array) => {
      if (data[0] === 0x32) send(frame(0x05, [64]));
      if (data[0] === 0x33 && !turned) send(frame(0x02, [0, 1, 2, 3, 4, 5].flatMap((colour) => Array<number>(9).fill(colour))));
    },
  });
  const service = {
    uuid: SERVICE,
    getCharacteristic: async (uuid: string) => {
      if (uuid === NOTIFY) return notify;
      if (uuid === WRITE) return write;
      throw new DOMException('No Characteristics matching UUID found in Service.', 'NotFoundError');
    },
  };
  const gatt = {
    device,
    get connected() { return connected; },
    connect: async () => { connected = true; return gatt; },
    disconnect: () => {
      if (!connected) return;
      connected = false;
      notifying = false;
      device.dispatchEvent(new Event('gattserverdisconnected'));
    },
    getPrimaryService: async (uuid: string) => {
      if (uuid === SERVICE) return service;
      throw new DOMException('No Services matching UUID found in Device.', 'NotFoundError');
    },
  };
  Object.assign(device, { name: 'GoCube_fake', id: 'fake-gocube', gatt });
  Object.defineProperty(navigator, 'bluetooth', {
    configurable: true,
    value: { requestDevice: async () => device, getAvailability: async () => true },
  });
  const turn = (move: string) => {
    turned = true;
    // Its colours in its messages' order: blue, green, white, yellow, red, orange.
    const face = 'BFUDRL'.indexOf(move[0]) * 2 + (move[1] === "'" ? 1 : 0);
    for (let i = 0; i < (move[1] === '2' ? 2 : 1); i++) send(frame(0x01, [face, 0]));
  };
  (window as unknown as { __fakeCube: object }).__fakeCube = Object.assign(gatt, { turn });
}
