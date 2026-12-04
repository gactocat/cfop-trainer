/// <reference types="web-bluetooth" />
// A GoCube behind Web Bluetooth in the checks: a cube of another protocol than
// the test cube's, with no MAC and no clock. It answers the GoCube requests
// (state, battery, reset) and reports its turns, as the protocol's
// description has it (lib/smart-cube/gocube.ts).
import { SOLVED, applyTurn, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { toKociembaFacelets } from '@/lib/smart-cube/gan-gen4';
import { GOCUBE_NOTIFY_CHARACTERISTIC, GOCUBE_SERVICE, GOCUBE_WRITE_CHARACTERISTIC, gocubeFacelets } from '@/lib/smart-cube/gocube';

export interface FakeGoCube {
  device: BluetoothDevice;
  log: string[];
  readonly connected: boolean;
  state: CubeState;
  turn(face: Face, amount: 1 | 3): void;
}

const COLOURS = 'BFUDRL';

/** Where each byte of a state message lands in a facelets string, found by changing one sticker at a time. */
function stateLayout(): number[] {
  const solved = new Uint8Array(60);
  for (let f = 0; f < 6; f++) solved.fill(f, f * 9, f * 9 + 9);
  const base = gocubeFacelets(solved)!;
  const layout: number[] = [];
  for (let at = 0; at < 54; at++) {
    if (at % 9 === 0) { layout.push(-1); continue; }
    const probe = solved.slice();
    probe[at] = (probe[at] + 1) % 6;
    const read = gocubeFacelets(probe)!;
    layout.push([...read].findIndex((c, i) => c !== base[i]));
  }
  return layout;
}

function frame(type: number, payload: number[]): Uint8Array {
  const body = [0x2a, payload.length + 4, type, ...payload];
  return Uint8Array.from([...body, body.reduce((a, b) => a + b, 0) & 0xff, 0x0d, 0x0a]);
}

export function fakeWebGoCube(): FakeGoCube {
  const layout = stateLayout();
  const log: string[] = [];
  let connected = false;
  let notifying = false;
  const device = new EventTarget() as EventTarget & Record<string, unknown>;
  const notify = new EventTarget() as EventTarget & Record<string, unknown>;
  const write = new EventTarget() as EventTarget & Record<string, unknown>;
  const fake: FakeGoCube = {
    device: device as unknown as BluetoothDevice,
    log,
    get connected() { return connected; },
    state: SOLVED,
    turn(face, amount) {
      fake.state = applyTurn(fake.state, face, amount);
      send(frame(0x01, [COLOURS.indexOf(face) * 2 + (amount === 3 ? 1 : 0), 0]));
    },
  };
  const send = (bytes: Uint8Array) => {
    if (!notifying) return;
    queueMicrotask(() => {
      notify.value = new DataView(bytes.buffer);
      notify.dispatchEvent(new Event('characteristicvaluechanged'));
    });
  };
  const stateMessage = () => {
    const s = fake.state;
    const facelets = toKociembaFacelets([...s.cp], [...s.co], [...s.ep], [...s.eo]);
    const payload = new Array<number>(60).fill(0);
    for (let at = 0; at < 54; at++) {
      payload[at] = at % 9 === 0 ? at / 9 : COLOURS.indexOf(facelets[layout[at]]);
    }
    return frame(0x02, payload);
  };
  Object.assign(notify, {
    uuid: GOCUBE_NOTIFY_CHARACTERISTIC,
    properties: { notify: true, write: false, writeWithoutResponse: false },
    value: null,
    startNotifications: async () => { log.push('startNotifications'); notifying = true; return notify; },
    stopNotifications: async () => { log.push('stopNotifications'); notifying = false; return notify; },
  });
  Object.assign(write, {
    uuid: GOCUBE_WRITE_CHARACTERISTIC,
    properties: { notify: false, write: true, writeWithoutResponse: true },
    writeValueWithResponse: async (data: Uint8Array) => {
      const byte = data[0];
      log.push(`write ${byte.toString(16)}`);
      if (byte === 0x33) send(stateMessage());
      else if (byte === 0x32) send(frame(0x05, [64]));
      else if (byte === 0x35) fake.state = SOLVED;
    },
  });
  const service = {
    uuid: GOCUBE_SERVICE,
    getCharacteristic: async (uuid: string) => {
      if (uuid === GOCUBE_NOTIFY_CHARACTERISTIC) return notify;
      if (uuid === GOCUBE_WRITE_CHARACTERISTIC) return write;
      throw new DOMException('No Characteristics matching UUID found in Service.', 'NotFoundError');
    },
  };
  const gatt = {
    device,
    get connected() { return connected; },
    connect: async () => { log.push('connect'); connected = true; return gatt; },
    disconnect: () => {
      log.push('disconnect');
      if (!connected) return;
      connected = false;
      notifying = false;
      device.dispatchEvent(new Event('gattserverdisconnected'));
    },
    getPrimaryService: async (uuid: string) => {
      if (uuid === GOCUBE_SERVICE) return service;
      throw new DOMException('No Services matching UUID found in Device.', 'NotFoundError');
    },
  };
  Object.assign(device, { name: 'GoCube', id: 'fake-gocube', gatt });
  return fake;
}
