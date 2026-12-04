// The Giiker protocol (Giiker i3 / i3s / i3SE, Xiaomi Mi Smart Cube, Hi-
// cubes). The reading of a state notification is ported from hakatashi's
// giiker (MIT License), index.js (_parseCubeValue, _parseMove, state,
// stateString):
//   https://github.com/hakatashi/giiker
//   Copyright (c) 2018 Koki Takahashi
// The license text is in LICENSE-giiker.txt next to this file.
//
// Newer firmware obscures the first 18 bytes, marking it with 0xA7 in byte
// 18: each byte has two entries of a 36-byte table added, at offsets given by
// the two halves of byte 19. That scheme is described in LKleijnen's
// giiker-supercube README; the table was worked out here from the captures of
// a Giiker i3SE in smartcube-web-bluetooth (MIT), whose moves and states are
// known (see scripts/verify-smart-cube-protocols.mts).
//
// Each notification carries the whole state and the last turn. The cube has
// no clock and needs no MAC; it cannot be told to reset. Untested on a cube.

import type { CubeCommand, CubeDriver, CubeEvent, CubeProtocol, CubeWrite, Decoded, DriverContext, DriverOptions } from '@/lib/smart-cube/cube-protocol';
import { plainWrite, sameUuid } from '@/lib/smart-cube/cube-protocol';
import { cubieFromFacelets } from '@/lib/smart-cube/facelets';

export const GIIKER_SERVICE = '0000aadb-0000-1000-8000-00805f9b34fb';
export const GIIKER_STATE_CHARACTERISTIC = '0000aadc-0000-1000-8000-00805f9b34fb';
export const GIIKER_SYSTEM_SERVICE = '0000aaaa-0000-1000-8000-00805f9b34fb';
export const GIIKER_SYSTEM_READ_CHARACTERISTIC = '0000aaab-0000-1000-8000-00805f9b34fb';
export const GIIKER_SYSTEM_WRITE_CHARACTERISTIC = '0000aaac-0000-1000-8000-00805f9b34fb';

/**
 * The table added to obscured notifications (see the top of this file). Only
 * sums of two entries count, so adding 128 to every entry changes nothing;
 * offsets reach entry 32 at most.
 */
export const GIIKER_TABLE: readonly number[] = [
  176, 81, 104, 224, 86, 137, 237, 119, 38, 26, 193, 161, 210, 126, 150, 81, 93,
  13, 236, 249, 89, 235, 88, 24, 113, 81, 214, 131, 130, 199, 2, 169, 39,
];

/** Undo the obscuring of a notification; plain ones are returned as they are. */
export function giikerPlain(raw: Uint8Array, table: readonly number[] = GIIKER_TABLE): Uint8Array {
  const out = new Uint8Array(raw);
  if (raw.length < 20 || raw[18] !== 0xa7) return out;
  const k1 = raw[19] >> 4;
  const k2 = raw[19] & 0x0f;
  for (let i = 0; i < 18; i++) out[i] = (raw[i] + table[i + k1] + table[i + k2]) & 0xff;
  return out;
}

// Faces in the cube's numbering (1-6): B D L U R F; colours likewise: blue yellow orange white red green.
const FACES = 'BDLURF';
const CORNER_COLOURS = ['DRF', 'RUF', 'ULF', 'LDF', 'RDB', 'URB', 'LUB', 'DLB'];
const EDGE_COLOURS = ['FD', 'FR', 'FU', 'FL', 'DR', 'UR', 'UL', 'DL', 'BD', 'BR', 'BU', 'BL'];
/** Facelet positions (Kociemba) of each corner and edge position's stickers, in the order of the colours above. */
const CORNER_FACELETS = [[29, 15, 26], [9, 8, 20], [6, 38, 18], [44, 27, 24], [17, 35, 51], [2, 11, 45], [36, 0, 47], [33, 42, 53]];
const EDGE_FACELETS = [[25, 28], [23, 12], [19, 7], [21, 41], [32, 16], [5, 10], [3, 37], [30, 43], [52, 34], [48, 14], [46, 1], [50, 39]];

/** The facelets string of a plain notification; null when it is not a cube's state. */
export function giikerFacelets(plain: Uint8Array): string | null {
  if (plain.length < 16) return null;
  const nibble = (i: number) => (i % 2 === 0 ? plain[i >> 1] >> 4 : plain[i >> 1] & 0x0f);
  const out = new Array<string>(54);
  [4, 13, 22, 31, 40, 49].forEach((c, f) => { out[c] = 'URFDLB'[f]; });
  for (let i = 0; i < 8; i++) {
    const piece = nibble(i);
    let twist = nibble(8 + i);
    if (piece < 1 || piece > 8 || twist < 1 || twist > 3) return null;
    if (twist !== 3 && [0, 2, 5, 7].includes(i)) twist = 3 - twist;
    const colours = CORNER_COLOURS[piece - 1];
    const turned = twist === 1 ? [1, 2, 0] : twist === 2 ? [2, 0, 1] : [0, 1, 2];
    CORNER_FACELETS[i].forEach((at, k) => { out[at] = colours[turned[k]]; });
  }
  for (let i = 0; i < 12; i++) {
    const piece = nibble(16 + i);
    if (piece < 1 || piece > 12) return null;
    const flipped = (plain[14 + (i >> 3)] >> (7 - (i % 8))) & 1;
    const colours = EDGE_COLOURS[piece - 1];
    EDGE_FACELETS[i].forEach((at, k) => { out[at] = colours[flipped ? 1 - k : k]; });
  }
  return out.join('');
}

/**
 * The turns a notification reports, newest first: a face (U R F D L B index)
 * and quarter turns clockwise (1, 2 or 3). An obscured one keeps two.
 */
export function giikerTurns(plain: Uint8Array): { face: number; amount: 1 | 2 | 3 }[] {
  const out: { face: number; amount: 1 | 2 | 3 }[] = [];
  const last = plain[18] === 0xa7 ? 18 : 20;
  for (let i = 16; i < last; i++) {
    const face = 'URFDLB'.indexOf(FACES[(plain[i] >> 4) - 1] ?? '');
    const turn = plain[i] & 0x0f;
    const amount = turn === 1 ? 1 : turn === 2 || turn === 9 ? 2 : turn === 3 ? 3 : 0;
    if (face < 0 || amount === 0) break;
    out.push({ face, amount: amount as 1 | 2 | 3 });
  }
  return out;
}

class GiikerDriver implements CubeDriver {
  readonly mac = null;
  readonly capabilities = { cubeClock: false, reset: false, streams: false };
  readonly stats = { unreadable: 0 };
  private readonly deviceName: string;
  private serial = 0;
  private facelets: string | null = null;

  constructor(options: DriverOptions) {
    this.deviceName = options.deviceName.trim();
  }

  command(ctx: DriverContext, command: CubeCommand): CubeWrite[] {
    switch (command.type) {
      case 'REQUEST_FACELETS':
        return [{ characteristic: GIIKER_STATE_CHARACTERISTIC, data: new Uint8Array(0), plain: new Uint8Array(0), read: true }];
      case 'REQUEST_BATTERY':
        return [plainWrite(GIIKER_SYSTEM_WRITE_CHARACTERISTIC, new Uint8Array([0xb5]))];
      case 'REQUEST_HARDWARE': {
        const name = /^Mi Smart/i.test(this.deviceName) ? 'Mi Smart Cube' : /^Hi-/i.test(this.deviceName) ? 'Hi- Smart Cube' : 'Giiker';
        ctx.emit([{ type: 'HARDWARE', timestamp: ctx.now(), hardwareName: name, gyroSupported: false }]);
        return [];
      }
      case 'REQUEST_RESET':
        return [];
    }
  }

  receive(_ctx: DriverContext, characteristic: string, raw: Uint8Array, t: number): Decoded {
    if (sameUuid(characteristic, GIIKER_SYSTEM_READ_CHARACTERISTIC)) {
      // The answer to a battery request: the request, then the level.
      if (raw[0] === 0xb5 && raw.length > 1) return { plain: null, valid: true, events: [{ type: 'BATTERY', timestamp: t, batteryLevel: Math.min(raw[1], 100) }] };
      return { plain: null, valid: true, events: [] };
    }
    if (raw.length < 20) return { plain: null, valid: false, events: [] };
    const plain = giikerPlain(raw);
    const facelets = giikerFacelets(plain);
    const state = facelets ? cubieFromFacelets(facelets) : null;
    if (!facelets || !state) {
      this.stats.unreadable++;
      return { plain, valid: false, events: [] };
    }
    const events: CubeEvent[] = [];
    // A notification that changes the state reports the turn that changed it.
    const [turn] = giikerTurns(plain);
    if (this.facelets !== null && facelets !== this.facelets && turn) {
      const quarters = turn.amount === 2 ? [0, 0] : [turn.amount === 3 ? 1 : 0];
      for (const direction of quarters) {
        this.serial = (this.serial + 1) & 0xffff;
        events.push({
          type: 'MOVE', serial: this.serial, timestamp: t, localTimestamp: t, cubeTimestamp: null,
          face: turn.face, direction, move: 'URFDLB'[turn.face] + (direction ? "'" : ''),
        });
      }
    }
    this.facelets = facelets;
    events.push({ type: 'FACELETS', serial: this.serial, timestamp: t, facelets, state });
    return { plain, valid: true, events };
  }
}

export const GIIKER: CubeProtocol = {
  id: 'giiker',
  service: GIIKER_SERVICE,
  notify: [
    { service: GIIKER_SERVICE, characteristic: GIIKER_STATE_CHARACTERISTIC },
    { service: GIIKER_SYSTEM_SERVICE, characteristic: GIIKER_SYSTEM_READ_CHARACTERISTIC },
  ],
  write: [
    { service: GIIKER_SYSTEM_SERVICE, characteristic: GIIKER_SYSTEM_WRITE_CHARACTERISTIC },
    { service: GIIKER_SERVICE, characteristic: GIIKER_STATE_CHARACTERISTIC },
  ],
  createDriver: (options) => new GiikerDriver(options),
};
