// QiYi's protocol (QiYi AI Smart Cube "QY-QYSC", XMD Tornado V4 AI), written
// here from Simon Schwartz's description (MIT License):
//   https://codeberg.org/Flying-Toast/qiyi_smartcube_protocol (README)
// The license text is in LICENSE-qiyi-smartcube-protocol.txt next to this file.
// AES-128-ECB with a fixed key, a CRC-16/MODBUS at the end of each message,
// an App Hello carrying the cube's MAC, and acknowledgements the cube waits
// for. Untested on a cube.

import { decryptBlock128, encryptBlock128, expandKey128 } from '@/lib/smart-cube/aes128';
import type { CubeCommand, CubeDriver, CubeEvent, CubeProtocol, CubeWrite, Decoded, DriverContext, DriverOptions } from '@/lib/smart-cube/cube-protocol';
import { cubieFromFacelets } from '@/lib/smart-cube/facelets';
import { parseMac, SOLVED_FACELETS } from '@/lib/smart-cube/gan-gen4';

export const QIYI_SERVICE = '0000fff0-0000-1000-8000-00805f9b34fb';
export const QIYI_CHARACTERISTIC = '0000fff6-0000-1000-8000-00805f9b34fb';

const KEY = expandKey128(new Uint8Array([87, 177, 249, 171, 205, 90, 232, 167, 156, 185, 140, 231, 87, 140, 81, 8]));

const CUBE_HELLO = 0x02;
const STATE_CHANGE = 0x03;
const SYNC_CONFIRMATION = 0x04;
const CURRENT_STATE = 0x05;

/** How long one MAC tried waits for the Cube Hello. */
const PROBE_MS = 1500;
/** The cube's clock counts in units of 1.6 ms. */
const TICK_MS = 1.6;

/** Turns 1-12, seen with white on top and green in front: L' L R' R D' D U' U F' F B' B. */
const TURN_FACES = 'LRDUFB';
/** Sticker colours 0-5 as faces: orange, red, yellow, white, green, blue. */
const COLOUR_FACES = 'LRDUFB';

export function crc16modbus(bytes: Uint8Array): number {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
  }
  return crc;
}

/** A message with its length and checksum, padded with zeros to whole blocks. */
export function qiyiMessage(body: number[]): Uint8Array {
  const length = body.length + 4;
  const head = new Uint8Array([0xfe, length, ...body]);
  const crc = crc16modbus(head);
  const out = new Uint8Array(Math.ceil(length / 16) * 16);
  out.set(head);
  out[length - 2] = crc & 0xff;
  out[length - 1] = crc >> 8;
  return out;
}

export function qiyiEncrypt(plain: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(plain.length);
  for (let i = 0; i + 16 <= plain.length; i += 16) out.set(encryptBlock128(KEY, plain.subarray(i, i + 16)), i);
  return out;
}

export function qiyiDecrypt(raw: Uint8Array): Uint8Array {
  const out = new Uint8Array(raw.length - (raw.length % 16));
  for (let i = 0; i + 16 <= raw.length; i += 16) out.set(decryptBlock128(KEY, raw.subarray(i, i + 16)), i);
  return out;
}

/** Whether a decrypted message is whole: its marker, its length and its checksum. */
export function isValidQiyiMessage(plain: Uint8Array): boolean {
  if (plain.length < 16 || plain[0] !== 0xfe) return false;
  const length = plain[1];
  if (length < 5 || length > plain.length) return false;
  const crc = crc16modbus(plain.subarray(0, length - 2));
  return plain[length - 2] === (crc & 0xff) && plain[length - 1] === crc >> 8;
}

/** The facelets string of a 27-byte cube state (54 stickers, low nibble first). */
export function qiyiFacelets(state: Uint8Array): string | null {
  let out = '';
  for (let i = 0; i < 54; i++) {
    const byte = state[i >> 1];
    const colour = i % 2 === 0 ? byte & 0x0f : byte >> 4;
    if (colour > 5) return null;
    out += COLOUR_FACES[colour];
  }
  return out;
}

/** The 27 bytes of a cube state from a facelets string. */
export function qiyiState(facelets: string): number[] {
  const out = new Array<number>(27).fill(0);
  for (let i = 0; i < 54; i++) {
    const colour = COLOUR_FACES.indexOf(facelets[i]);
    out[i >> 1] |= i % 2 === 0 ? colour : colour << 4;
  }
  return out;
}

/**
 * MACs a QiYi cube is likely to have: its name ends with the last two bytes,
 * and the first four were CC:A3:00:00 on a QiYi AI and CC:A6:00:00 on an XMD
 * Tornado V4 in the captures at hand.
 */
export function qiyiMacCandidates(name: string): string[] {
  const m = name.trim().match(/([0-9A-F]{2})([0-9A-F]{2})$/i);
  if (!m) return [];
  const tail = `${m[1]}:${m[2]}`.toUpperCase();
  const prefixes = /^XMD/i.test(name.trim()) ? ['CC:A6', 'CC:A3'] : ['CC:A3', 'CC:A6'];
  return prefixes.map((p) => `${p}:00:00:${tail}`);
}

class QiyiDriver implements CubeDriver {
  readonly capabilities = { cubeClock: true, reset: true, streams: false };
  readonly stats = { recoveredMoves: 0, duplicateMoves: 0, solvedGlitches: 0 };
  private readonly macs: string[];
  private readonly deviceName: string;
  private tried = 0;
  private helloed = false;
  private pending: CubeCommand[] = [];
  /** Moves delivered, which the state reports are counted against. */
  private serial = 0;
  /** Cube time (ticks) of the last turn delivered. */
  private lastTurn = -1;
  private hardwareSent = false;

  constructor(options: DriverOptions) {
    this.macs = options.macs.filter((mac) => parseMac(mac));
    this.deviceName = options.deviceName;
    if (this.macs.length === 0) throw new Error('A QiYi cube needs its MAC');
  }

  get mac() {
    return this.macs[Math.max(0, this.helloed ? this.tried - 1 : 0)];
  }

  private write(body: number[]): CubeWrite {
    const plain = qiyiMessage(body);
    return { characteristic: QIYI_CHARACTERISTIC, data: qiyiEncrypt(plain), plain };
  }

  start(ctx: DriverContext) {
    this.probe(ctx);
  }

  /** The App Hello with the next MAC (reversed); the cube answers only its own. */
  private probe(ctx: DriverContext) {
    if (this.helloed) return;
    if (this.tried >= this.macs.length) {
      ctx.disconnect('the QiYi cube answered none of the MACs tried', true);
      return;
    }
    const mac = [...parseMac(this.macs[this.tried++])!].reverse();
    ctx.send(this.write([0x00, 0x6b, 0x01, 0x00, 0x00, 0x22, 0x06, 0x00, 0x02, 0x08, 0x00, ...mac]));
    ctx.setTimeout(() => this.probe(ctx), PROBE_MS);
  }

  command(ctx: DriverContext, command: CubeCommand): CubeWrite[] {
    if (!this.helloed) {
      this.pending.push(command);
      return [];
    }
    switch (command.type) {
      case 'REQUEST_FACELETS':
      case 'REQUEST_BATTERY':
        // The current state carries the battery level too.
        return [this.write([0x05, 0x05, 0x05, 0x05, 0x05])];
      case 'REQUEST_HARDWARE':
        // No such message: the model is the name it advertises.
        ctx.emit([this.hardware(ctx.now())]);
        return [];
      case 'REQUEST_RESET':
        return [this.write([0x04, 0x17, 0x88, 0x8b, 0x31, ...qiyiState(SOLVED_FACELETS), 0x00, 0x00])];
    }
  }

  private hardware(t: number): CubeEvent {
    this.hardwareSent = true;
    const name = this.deviceName.trim();
    return { type: 'HARDWARE', timestamp: t, hardwareName: /^XMD/i.test(name) ? 'XMD Tornado V4 AI' : 'QiYi AI Smart Cube', gyroSupported: false };
  }

  private faceletsEvent(facelets: string | null, t: number): CubeEvent[] {
    const state = facelets ? cubieFromFacelets(facelets) : null;
    return facelets && state ? [{ type: 'FACELETS', serial: this.serial, timestamp: t, facelets, state }] : [];
  }

  private moveEvent(code: number, tick: number, t: number, live: boolean): CubeEvent | null {
    if (code < 1 || code > 12) return null;
    const face = 'URFDLB'.indexOf(TURN_FACES[(code - 1) >> 1]);
    const direction = code % 2 === 1 ? 1 : 0;
    this.serial = (this.serial + 1) & 0xffff;
    this.lastTurn = tick;
    return {
      type: 'MOVE', serial: this.serial, timestamp: t, localTimestamp: live ? t : null,
      cubeTimestamp: Math.round(tick / TICK_MS), face, direction, move: 'URFDLB'[face] + (direction ? "'" : ''),
    };
  }

  receive(ctx: DriverContext, _characteristic: string, raw: Uint8Array, t: number): Decoded {
    if (raw.length < 16) return { plain: null, valid: false, events: [] };
    const plain = qiyiDecrypt(raw);
    // The Tornado V4's gyro reports: 0xCC, their length, no checksum. Not read here.
    if (plain[0] === 0xcc && plain[1] === plain.length) return { plain, valid: true, events: [] };
    if (!isValidQiyiMessage(plain)) return { plain, valid: false, events: [] };
    const opcode = plain[2];
    const view = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
    const tick = view.getUint32(3, false);
    const ack = () => ctx.send(this.write([...plain.subarray(2, 7)]));
    const events: CubeEvent[] = [];

    if (opcode === CUBE_HELLO) {
      ack();
      const first = !this.helloed;
      this.helloed = true;
      // Turns after this, by the cube's clock, are new.
      if (this.lastTurn === -1) this.lastTurn = tick;
      if (first && !this.hardwareSent) events.push(this.hardware(t));
      events.push(...this.faceletsEvent(qiyiFacelets(plain.subarray(7, 34)), t));
      events.push({ type: 'BATTERY', timestamp: t, batteryLevel: Math.min(plain[35], 100) });
      if (first) {
        const pending = this.pending;
        this.pending = [];
        pending.forEach((command) => this.command(ctx, command).forEach((w) => ctx.send(w)));
      }
      return { plain, valid: true, events };
    }
    if (opcode === STATE_CHANGE && plain[1] >= 94) {
      if (plain[91] === 1) ack();
      if (this.lastTurn !== -1 && tick <= this.lastTurn) {
        this.stats.duplicateMoves++;
        return { plain, valid: true, events };
      }
      if (this.lastTurn !== -1) {
        // Turns lost in between are in the history: eleven of them, oldest first.
        for (let i = 0; i < 11; i++) {
          const at = 36 + i * 5;
          const past = view.getUint32(at, false);
          if (past === 0xffffffff || past <= this.lastTurn || past >= tick) continue;
          const move = this.moveEvent(plain[at + 4], past, t, false);
          if (move) {
            events.push(move);
            this.stats.recoveredMoves++;
          }
        }
      }
      const move = this.moveEvent(plain[34], tick, t, true);
      if (move) events.push(move);
      // A solved cube asks for an acknowledgement; after fast slices the state it
      // sends with it may be wrong, so solved it is.
      if (plain[91] === 1) {
        if (qiyiFacelets(plain.subarray(7, 34)) !== SOLVED_FACELETS) this.stats.solvedGlitches++;
        events.push(...this.faceletsEvent(SOLVED_FACELETS, t));
      } else {
        events.push(...this.faceletsEvent(qiyiFacelets(plain.subarray(7, 34)), t));
      }
      events.push({ type: 'BATTERY', timestamp: t, batteryLevel: Math.min(plain[35], 100) });
      return { plain, valid: true, events };
    }
    if (opcode === SYNC_CONFIRMATION || opcode === CURRENT_STATE) {
      events.push(...this.faceletsEvent(qiyiFacelets(plain.subarray(7, 34)), t));
      events.push({ type: 'BATTERY', timestamp: t, batteryLevel: Math.min(plain[35], 100) });
      return { plain, valid: true, events };
    }
    // Other messages (gyro on the Tornado V4) are the cube's but not read here.
    return { plain, valid: true, events };
  }
}

export const QIYI: CubeProtocol = {
  id: 'qiyi',
  service: QIYI_SERVICE,
  notify: [{ service: QIYI_SERVICE, characteristic: QIYI_CHARACTERISTIC }],
  write: [{ service: QIYI_SERVICE, characteristic: QIYI_CHARACTERISTIC }],
  createDriver: (options) => new QiyiDriver(options),
};
