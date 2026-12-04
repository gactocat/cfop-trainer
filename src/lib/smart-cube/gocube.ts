// The GoCube protocol (GoCube, GoCube Edge, Rubik's Connected), written here
// from oddpetersson's description (MIT License):
//   https://github.com/oddpetersson/gocube-protocol (README)
// The license text is in LICENSE-gocube-protocol.txt next to this file.
// Unencrypted messages on the Nordic UART service: '*', length, type,
// payload, checksum, CR LF. The cube has no clock and needs no MAC. Untested
// on a cube.

import type { CubeCommand, CubeDriver, CubeEvent, CubeProtocol, CubeWrite, Decoded, DriverContext, DriverOptions } from '@/lib/smart-cube/cube-protocol';
import { plainWrite } from '@/lib/smart-cube/cube-protocol';
import { cubieFromFacelets } from '@/lib/smart-cube/facelets';

export const GOCUBE_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const GOCUBE_WRITE_CHARACTERISTIC = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
export const GOCUBE_NOTIFY_CHARACTERISTIC = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';

const ROTATION = 0x01;
const STATE = 0x02;
const ORIENTATION = 0x03;
const BATTERY = 0x05;
const KNOWN = [ROTATION, STATE, ORIENTATION, BATTERY, 0x07, 0x08];

/** Colours 0-5 (blue, green, white, yellow, red, orange) as faces of the cube's frame. */
const COLOUR_FACES = 'BFUDRL';
const FACE_BASE: Record<string, number> = { U: 0, R: 9, F: 18, D: 27, L: 36, B: 45 };
/** A face's eight stickers in a state message: from the top left, clockwise. */
const CLOCKWISE: readonly (readonly [number, number])[] = [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2], [2, 1], [2, 0], [1, 0]];

/**
 * Where a sticker of a state message goes in a facelets string. The message
 * draws the cube as a net around red with white on top, so the side faces
 * are as Kociemba reads them and white and yellow are turned a quarter.
 */
function faceletIndex(face: string, row: number, col: number): number {
  const [r, c] = face === 'U' ? [2 - col, row] : face === 'D' ? [col, 2 - row] : [row, col];
  return FACE_BASE[face] + r * 3 + c;
}

/** The facelets string of a state message's 54 bytes (six faces of a centre and eight stickers). */
export function gocubeFacelets(payload: Uint8Array): string | null {
  if (payload.length < 54) return null;
  const out = new Array<string>(54);
  for (let f = 0; f < 6; f++) {
    const face = COLOUR_FACES[payload[f * 9]];
    if (!face) return null;
    out[FACE_BASE[face] + 4] = face;
    for (let k = 0; k < 8; k++) {
      const colour = COLOUR_FACES[payload[f * 9 + 1 + k]];
      if (!colour) return null;
      out[faceletIndex(face, CLOCKWISE[k][0], CLOCKWISE[k][1])] = colour;
    }
  }
  return out.join('');
}

class GoCubeDriver implements CubeDriver {
  readonly mac = null;
  readonly capabilities = { cubeClock: false, reset: true, streams: false };
  readonly stats = { badChecksums: 0 };
  private readonly deviceName: string;
  private buffer: number[] = [];
  private serial = 0;

  constructor(options: DriverOptions) {
    this.deviceName = options.deviceName.trim();
  }

  private write(byte: number): CubeWrite {
    return plainWrite(GOCUBE_WRITE_CHARACTERISTIC, new Uint8Array([byte]));
  }

  command(ctx: DriverContext, command: CubeCommand): CubeWrite[] {
    switch (command.type) {
      case 'REQUEST_FACELETS': return [this.write(0x33)];
      case 'REQUEST_BATTERY': return [this.write(0x32)];
      case 'REQUEST_RESET': return [this.write(0x35)];
      case 'REQUEST_HARDWARE': {
        const name = /^Rubik/i.test(this.deviceName) ? "Rubik's Connected" : 'GoCube';
        ctx.emit([{ type: 'HARDWARE', timestamp: ctx.now(), hardwareName: name, gyroSupported: name === 'GoCube' }]);
        return [];
      }
    }
  }

  receive(_ctx: DriverContext, _characteristic: string, raw: Uint8Array, t: number): Decoded {
    // A message may come in more than one notification.
    this.buffer.push(...raw);
    const events: CubeEvent[] = [];
    let valid: boolean | undefined;
    for (;;) {
      const start = this.buffer.indexOf(0x2a);
      if (start < 0) {
        this.buffer = [];
        break;
      }
      if (start > 0) this.buffer = this.buffer.slice(start);
      if (this.buffer.length < 2) break;
      const length = this.buffer[1];
      if (this.buffer.length < length + 2) break;
      const message = this.buffer.slice(0, length + 2);
      this.buffer = this.buffer.slice(length + 2);
      const sum = message.slice(0, length - 1).reduce((a, b) => a + b, 0) & 0xff;
      if (length < 4 || message[length - 1] !== sum || message[length] !== 0x0d || message[length + 1] !== 0x0a || !KNOWN.includes(message[2])) {
        this.stats.badChecksums++;
        valid = false;
        continue;
      }
      valid = true;
      events.push(...this.decode(message[2], Uint8Array.from(message.slice(3, length - 1)), t));
    }
    return { plain: null, valid, events };
  }

  private decode(type: number, payload: Uint8Array, t: number): CubeEvent[] {
    if (type === ROTATION) {
      const events: CubeEvent[] = [];
      for (let i = 0; i + 1 < payload.length; i += 2) {
        const face = 'URFDLB'.indexOf(COLOUR_FACES[payload[i] >> 1]);
        if (face < 0) continue;
        const direction = payload[i] & 1;
        this.serial = (this.serial + 1) & 0xffff;
        events.push({
          type: 'MOVE', serial: this.serial, timestamp: t, localTimestamp: t, cubeTimestamp: null,
          face, direction, move: 'URFDLB'[face] + (direction ? "'" : ''),
        });
      }
      return events;
    }
    if (type === STATE) {
      const facelets = gocubeFacelets(payload);
      const state = facelets ? cubieFromFacelets(facelets) : null;
      return facelets && state ? [{ type: 'FACELETS', serial: this.serial, timestamp: t, facelets, state }] : [];
    }
    if (type === BATTERY) return [{ type: 'BATTERY', timestamp: t, batteryLevel: Math.min(payload[0], 100) }];
    if (type === ORIENTATION) {
      const parts = String.fromCharCode(...payload).split('#').map(Number);
      const norm = Math.hypot(...parts);
      if (parts.length !== 4 || !Number.isFinite(norm) || norm === 0) return [];
      const [x, y, z, w] = parts.map((p) => p / norm);
      return [{ type: 'GYRO', timestamp: t, quaternion: { x, y, z, w }, velocity: { x: 0, y: 0, z: 0 } }];
    }
    return [];
  }
}

export const GOCUBE: CubeProtocol = {
  id: 'gocube',
  service: GOCUBE_SERVICE,
  notify: [{ service: GOCUBE_SERVICE, characteristic: GOCUBE_NOTIFY_CHARACTERISTIC }],
  write: [{ service: GOCUBE_SERVICE, characteristic: GOCUBE_WRITE_CHARACTERISTIC }],
  createDriver: (options) => new GoCubeDriver(options),
};
