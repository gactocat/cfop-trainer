// GAN's Gen2, Gen3 and Gen4 protocols as CubeProtocols. Gen4 wraps the port in
// gan-gen4.ts unchanged. Gen2 and Gen3 are ported from Andy Fedotov's
// gan-web-bluetooth (MIT License), file src/gan-cube-protocol.ts
// (GanGen2ProtocolDriver, GanGen3ProtocolDriver) and src/gan-cube-definitions.ts
// at commit 65173e2 (release 3.0.2), as kept in smartcube-web-bluetooth:
//   https://github.com/afedotov/gan-web-bluetooth
//   Copyright (c) Andy Fedotov, https://github.com/afedotov
// The license text is in LICENSE-smartcube-web-bluetooth.txt next to this file.
//
// Changes from the original, as in gan-gen4.ts: no RxJS, synchronous drivers
// that take the arrival time, history requests fire and forget, a repeated
// serial dropped as a duplicate, a long gap flushed instead of disconnecting.
// The packet checks are written here from the fields the drivers read.

import type { CubeDriver, CubeProtocol, CubeWrite, DriverContext, DriverOptions, Decoded, CubeCommand, CubeEvent } from '@/lib/smart-cube/cube-protocol';
import {
  GAN_GEN4_COMMAND_CHARACTERISTIC,
  GAN_GEN4_SERVICE,
  GAN_GEN4_STATE_CHARACTERISTIC,
  GAN_ROOT_KEY,
  GanBitReader,
  GanGen4Cipher,
  GanGen4Driver,
  isValidGanGen4Packet,
  parseMac,
  toKociembaFacelets,
  type CubeRootKey,
  type GanDriverLink,
  type GanMoveEvent,
} from '@/lib/smart-cube/gan-gen4';
import { stateFromArrays } from '@/lib/smart-cube/cube-state';

export const MAC_FORMAT_ERROR = 'Enter the MAC as six hex pairs, e.g. AB:12:CD:34:EF:56';

export const GAN_GEN2_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dc4179';
export const GAN_GEN2_COMMAND_CHARACTERISTIC = '28be4a4a-cd67-11e9-a32f-2a2ae2dbcce4';
export const GAN_GEN2_STATE_CHARACTERISTIC = '28be4cb6-cd67-11e9-a32f-2a2ae2dbcce4';
export const GAN_GEN3_SERVICE = '8653000a-43e6-47b7-9cb0-5fc21d4ae340';
export const GAN_GEN3_COMMAND_CHARACTERISTIC = '8653000c-43e6-47b7-9cb0-5fc21d4ae340';
export const GAN_GEN3_STATE_CHARACTERISTIC = '8653000b-43e6-47b7-9cb0-5fc21d4ae340';

/** MoYu AI 2023 ("AiCube") speaks Gen2 with MoYu's root key. */
export const MOYU_AI_ROOT_KEY: CubeRootKey = {
  key: [0x05, 0x12, 0x02, 0x45, 0x02, 0x01, 0x29, 0x56, 0x12, 0x78, 0x12, 0x76, 0x81, 0x01, 0x08, 0x03],
  iv: [0x01, 0x44, 0x28, 0x06, 0x86, 0x21, 0x22, 0x28, 0x51, 0x05, 0x08, 0x31, 0x82, 0x02, 0x21, 0x06],
};

function cipherFor(options: DriverOptions, root: CubeRootKey = GAN_ROOT_KEY): { cipher: GanGen4Cipher; mac: string } {
  const mac = options.macs[0] ?? '';
  const bytes = parseMac(mac);
  if (!bytes) throw new Error(MAC_FORMAT_ERROR);
  return { cipher: new GanGen4Cipher(bytes, root), mac };
}

const sum = (arr: number[]) => arr.reduce((a, v) => a + v, 0);
const moveName = (face: number, direction: number) => ('URFDLB'.charAt(face) + " '".charAt(direction)).trim();

/** Cubie arrays from 7 corners and 11 edges, the last of each implied. */
function completeState(cp: number[], co: number[], ep: number[], eo: number[]) {
  cp.push(28 - sum(cp));
  co.push((3 - (sum(co) % 3)) % 3);
  ep.push(66 - sum(ep));
  eo.push((2 - (sum(eo) % 2)) % 2);
  return { facelets: toKociembaFacelets(cp, co, ep, eo), state: { CP: cp, CO: co, EP: ep, EO: eo } };
}

// --- Gen4 (the i4, GAN12 ui Maglev, GAN14, GAN16): the port in gan-gen4.ts as it is.

class Gen4Driver implements CubeDriver {
  readonly capabilities = { cubeClock: true, reset: true, streams: true };
  readonly mac: string;
  private readonly cipher: GanGen4Cipher;
  private readonly driver = new GanGen4Driver();

  constructor(options: DriverOptions) {
    ({ cipher: this.cipher, mac: this.mac } = cipherFor(options));
  }

  get stats() {
    return this.driver.stats;
  }

  private write(plain: Uint8Array): CubeWrite {
    return { characteristic: GAN_GEN4_COMMAND_CHARACTERISTIC, data: this.cipher.encrypt(plain), plain };
  }

  private link(ctx: DriverContext): GanDriverLink {
    return { send: (message) => ctx.send(this.write(message)), disconnect: (reason) => ctx.disconnect(reason) };
  }

  receive(ctx: DriverContext, _characteristic: string, raw: Uint8Array, t: number): Decoded {
    if (raw.length < 16) return { plain: null, valid: false, events: [] };
    const plain = this.cipher.decrypt(raw);
    const valid = isValidGanGen4Packet(plain);
    if (!valid) return { plain, valid, events: [] };
    try {
      return { plain, valid, events: this.driver.handleStateEvent(this.link(ctx), plain, t) };
    } catch {
      // A corrupt packet that passed the structural check; it stays in the traffic log.
      return { plain, valid, events: [] };
    }
  }

  command(_ctx: DriverContext, command: CubeCommand): CubeWrite[] {
    return [this.write(this.driver.createCommandMessage(command))];
  }
}

export const GAN_GEN4: CubeProtocol = {
  id: 'gen4',
  service: GAN_GEN4_SERVICE,
  notify: [{ service: GAN_GEN4_SERVICE, characteristic: GAN_GEN4_STATE_CHARACTERISTIC }],
  write: [{ service: GAN_GEN4_SERVICE, characteristic: GAN_GEN4_COMMAND_CHARACTERISTIC }],
  createDriver: (options) => ganDriver(options, (o) => new Gen4Driver(o)),
};

// --- Gen2 (GAN356 i3, i Carry, i Carry S, GAN12 ui, GAN12 ui FreePlay, GAN Mini ui FreePlay, Monster Go 3Ai, MoYu AI 2023)

const GEN2_EVENTS = [0x01, 0x02, 0x04, 0x05, 0x09, 0x0d];

/** Structural check of a decrypted Gen2 packet; a wrong MAC yields noise that fails it most of the time. */
export function isValidGanGen2Packet(message: Uint8Array): boolean {
  if (message.length < 16) return false;
  const msg = new GanBitReader(message);
  const type = msg.getBitWord(0, 4);
  if (!GEN2_EVENTS.includes(type)) return false;
  if (type === 0x02) {
    // Up to seven moves: faces 0-5.
    for (let i = 0; i < 7; i++) if (msg.getBitWord(12 + 5 * i, 4) > 5) return false;
  } else if (type === 0x04) {
    let corners = 0;
    for (let i = 0; i < 7; i++) corners += msg.getBitWord(12 + i * 3, 3);
    let edges = 0;
    for (let i = 0; i < 11; i++) edges += msg.getBitWord(47 + i * 4, 4);
    if (corners > 28 || edges > 66) return false;
  } else if (type === 0x05) {
    for (let i = 0; i < 8; i++) {
      const c = msg.getBitWord(40 + i * 8, 8);
      if (c !== 0 && (c < 0x20 || c > 0x7e)) return false;
    }
  } else if (type === 0x09) {
    if (msg.getBitWord(8, 8) > 100) return false;
  }
  return true;
}

class Gen2Driver implements CubeDriver {
  readonly capabilities = { cubeClock: true, reset: true, streams: false };
  readonly mac: string;
  readonly stats = { duplicateMoves: 0, movesBeforeSync: 0 };
  private readonly cipher: GanGen4Cipher;
  private lastSerial = -1;
  private lastMoveTimestamp = 0;
  private cubeTimestamp = 0;

  constructor(options: DriverOptions) {
    const root = /^AiCube/i.test(options.deviceName) ? MOYU_AI_ROOT_KEY : GAN_ROOT_KEY;
    ({ cipher: this.cipher, mac: this.mac } = cipherFor(options, root));
  }

  command(_ctx: DriverContext, command: CubeCommand): CubeWrite[] {
    const plain = new Uint8Array(20);
    switch (command.type) {
      case 'REQUEST_FACELETS': plain[0] = 0x04; break;
      case 'REQUEST_HARDWARE': plain[0] = 0x05; break;
      case 'REQUEST_BATTERY': plain[0] = 0x09; break;
      case 'REQUEST_RESET':
        plain.set([0x0a, 0x05, 0x39, 0x77, 0x00, 0x00, 0x01, 0x23, 0x45, 0x67, 0x89, 0xab]);
        break;
    }
    return [{ characteristic: GAN_GEN2_COMMAND_CHARACTERISTIC, data: this.cipher.encrypt(plain), plain }];
  }

  receive(ctx: DriverContext, _characteristic: string, raw: Uint8Array, t: number): Decoded {
    if (raw.length < 16) return { plain: null, valid: false, events: [] };
    const plain = this.cipher.decrypt(raw);
    if (!isValidGanGen2Packet(plain)) return { plain, valid: false, events: [] };
    const msg = new GanBitReader(plain);
    const type = msg.getBitWord(0, 4);
    const events: CubeEvent[] = [];

    if (type === 0x01) {
      const q = (v: number) => ((1 - (v >> 15) * 2) * (v & 0x7fff)) / 0x7fff;
      const v = (n: number) => (1 - (n >> 3) * 2) * (n & 0x7);
      events.push({
        type: 'GYRO', timestamp: t,
        quaternion: { w: q(msg.getBitWord(4, 16)), x: q(msg.getBitWord(20, 16)), y: q(msg.getBitWord(36, 16)), z: q(msg.getBitWord(52, 16)) },
        velocity: { x: v(msg.getBitWord(68, 4)), y: v(msg.getBitWord(72, 4)), z: v(msg.getBitWord(76, 4)) },
      });
    } else if (type === 0x02) {
      // MOVE: the latest seven turns, newest first, each with the ms since the one before.
      if (this.lastSerial === -1) {
        this.stats.movesBeforeSync++;
        return { plain, valid: true, events };
      }
      const serial = msg.getBitWord(4, 8);
      const diff = Math.min((serial - this.lastSerial) & 0xff, 7);
      if (diff === 0) this.stats.duplicateMoves++;
      this.lastSerial = serial;
      for (let i = diff - 1; i >= 0; i--) {
        const face = msg.getBitWord(12 + 5 * i, 4);
        const direction = msg.getBitWord(16 + 5 * i, 1);
        let elapsed = msg.getBitWord(47 + 16 * i, 16);
        // The cube's 16-bit counter overflowed: count host time instead.
        if (elapsed === 0) elapsed = t - this.lastMoveTimestamp;
        this.cubeTimestamp += elapsed;
        events.push({
          type: 'MOVE', serial: (serial - i) & 0xff, timestamp: t,
          // Turns recovered from the packet arrived late; only the newest has a host time.
          localTimestamp: i === 0 ? t : null,
          cubeTimestamp: this.cubeTimestamp,
          face, direction, move: moveName(face, direction),
        });
      }
      if (diff > 0) this.lastMoveTimestamp = t;
    } else if (type === 0x04) {
      const serial = msg.getBitWord(4, 8);
      if (this.lastSerial === -1) this.lastSerial = serial;
      const cp: number[] = [], co: number[] = [], ep: number[] = [], eo: number[] = [];
      for (let i = 0; i < 7; i++) {
        cp.push(msg.getBitWord(12 + i * 3, 3));
        co.push(msg.getBitWord(33 + i * 2, 2));
      }
      for (let i = 0; i < 11; i++) {
        ep.push(msg.getBitWord(47 + i * 4, 4));
        eo.push(msg.getBitWord(91 + i, 1));
      }
      events.push({ type: 'FACELETS', serial, timestamp: t, ...completeState(cp, co, ep, eo) });
    } else if (type === 0x05) {
      let name = '';
      for (let i = 0; i < 8; i++) name += String.fromCharCode(msg.getBitWord(40 + i * 8, 8));
      events.push({
        type: 'HARDWARE', timestamp: t,
        hardwareName: name.replace(/\0+$/, ''),
        hardwareVersion: `${msg.getBitWord(8, 8)}.${msg.getBitWord(16, 8)}`,
        softwareVersion: `${msg.getBitWord(24, 8)}.${msg.getBitWord(32, 8)}`,
        gyroSupported: msg.getBitWord(104, 1) === 1,
      });
    } else if (type === 0x09) {
      events.push({ type: 'BATTERY', timestamp: t, batteryLevel: Math.min(msg.getBitWord(8, 8), 100) });
    } else if (type === 0x0d) {
      ctx.disconnect('cube sent a disconnect notice (Gen2)');
    }
    return { plain, valid: true, events };
  }
}

export const GAN_GEN2: CubeProtocol = {
  id: 'gen2',
  service: GAN_GEN2_SERVICE,
  notify: [{ service: GAN_GEN2_SERVICE, characteristic: GAN_GEN2_STATE_CHARACTERISTIC }],
  write: [{ service: GAN_GEN2_SERVICE, characteristic: GAN_GEN2_COMMAND_CHARACTERISTIC }],
  createDriver: (options) => ganDriver(options, (o) => new Gen2Driver(o)),
};

// --- Gen3 (GAN356 i Carry 2)

const GEN3_EVENTS = [0x01, 0x02, 0x06, 0x07, 0x10, 0x11];
/** Gen3 move face codes, in URFDLB order (as Gen4's). */
const GEN3_FACE_CODES = [2, 32, 8, 1, 16, 4];

export function isValidGanGen3Packet(message: Uint8Array): boolean {
  if (message.length < 16) return false;
  const msg = new GanBitReader(message);
  if (msg.getBitWord(0, 8) !== 0x55 || msg.getBitWord(16, 8) === 0) return false;
  const type = msg.getBitWord(8, 8);
  if (!GEN3_EVENTS.includes(type)) return false;
  if (type === 0x01 && !GEN3_FACE_CODES.includes(msg.getBitWord(74, 6))) return false;
  return true;
}

class Gen3Driver implements CubeDriver {
  readonly capabilities = { cubeClock: true, reset: true, streams: false };
  readonly mac: string;
  readonly stats = { gapsDetected: 0, historyRequests: 0, recoveredMoves: 0, duplicateMoves: 0, overflowFlushes: 0, movesBeforeSync: 0 };
  private readonly cipher: GanGen4Cipher;
  private serial = -1;
  private lastSerial = -1;
  private lastLocalTimestamp: number | null = null;
  private moveBuffer: GanMoveEvent[] = [];
  private lastGapHead = -1;

  constructor(options: DriverOptions) {
    ({ cipher: this.cipher, mac: this.mac } = cipherFor(options));
  }

  private write(plain: Uint8Array): CubeWrite {
    return { characteristic: GAN_GEN3_COMMAND_CHARACTERISTIC, data: this.cipher.encrypt(plain), plain };
  }

  command(_ctx: DriverContext, command: CubeCommand): CubeWrite[] {
    const plain = new Uint8Array(16);
    switch (command.type) {
      case 'REQUEST_FACELETS': plain.set([0x68, 0x01]); break;
      case 'REQUEST_HARDWARE': plain.set([0x68, 0x04]); break;
      case 'REQUEST_BATTERY': plain.set([0x68, 0x07]); break;
      case 'REQUEST_RESET':
        plain.set([0x68, 0x05, 0x05, 0x39, 0x77, 0x00, 0x00, 0x01, 0x23, 0x45, 0x67, 0x89, 0xab]);
        break;
    }
    return [this.write(plain)];
  }

  private requestMoveHistory(ctx: DriverContext, serial: number, count: number) {
    // History is byte aligned and starts at an odd serial: ask for an odd
    // aligned window with an even number of moves, never across 255 -> 0
    // (the firmware fills those with D).
    if (serial % 2 === 0) serial = (serial - 1) & 0xff;
    if (count % 2 === 1) count++;
    count = Math.min(count, serial + 1);
    const plain = new Uint8Array(16);
    plain.set([0x68, 0x03, serial, 0, count, 0]);
    this.stats.historyRequests++;
    ctx.send(this.write(plain));
  }

  private evictMoveBuffer(ctx?: DriverContext): CubeEvent[] {
    const evicted: CubeEvent[] = [];
    while (this.moveBuffer.length > 0) {
      const head = this.moveBuffer[0];
      const diff = this.lastSerial === -1 ? 1 : (head.serial - this.lastSerial) & 0xff;
      if (diff === 0) {
        this.moveBuffer.shift();
        this.stats.duplicateMoves++;
      } else if (diff > 1) {
        if (head.serial !== this.lastGapHead) {
          this.lastGapHead = head.serial;
          this.stats.gapsDetected++;
        }
        if (ctx) this.requestMoveHistory(ctx, head.serial, diff);
        break;
      } else {
        evicted.push(this.moveBuffer.shift()!);
        this.lastSerial = head.serial;
      }
    }
    if (ctx && this.moveBuffer.length > 16) {
      this.stats.overflowFlushes++;
      evicted.push(...this.moveBuffer);
      this.lastSerial = this.moveBuffer[this.moveBuffer.length - 1].serial;
      this.moveBuffer = [];
    }
    return evicted;
  }

  private isSerialInRange(start: number, end: number, serial: number, closedStart = false, closedEnd = false) {
    return ((end - start) & 0xff) >= ((serial - start) & 0xff)
      && (closedStart || ((start - serial) & 0xff) > 0)
      && (closedEnd || ((end - serial) & 0xff) > 0);
  }

  private injectMissedMove(move: GanMoveEvent) {
    if (this.moveBuffer.length > 0) {
      const head = this.moveBuffer[0];
      if (this.moveBuffer.some((e) => e.serial === move.serial)) return;
      if (!this.isSerialInRange(this.lastSerial, head.serial, move.serial)) return;
      if (move.serial === ((head.serial - 1) & 0xff)) {
        this.moveBuffer.unshift(move);
        this.stats.recoveredMoves++;
      }
    } else if (this.isSerialInRange(this.lastSerial, this.serial, move.serial, false, true)) {
      this.moveBuffer.unshift(move);
      this.stats.recoveredMoves++;
    }
  }

  receive(ctx: DriverContext, _characteristic: string, raw: Uint8Array, t: number): Decoded {
    if (raw.length < 16) return { plain: null, valid: false, events: [] };
    const plain = this.cipher.decrypt(raw);
    if (!isValidGanGen3Packet(plain)) return { plain, valid: false, events: [] };
    const msg = new GanBitReader(plain);
    const type = msg.getBitWord(8, 8);
    const dataLength = msg.getBitWord(16, 8);
    const events: CubeEvent[] = [];

    if (type === 0x01) {
      if (this.lastSerial === -1) {
        this.stats.movesBeforeSync++;
        return { plain, valid: true, events };
      }
      this.lastLocalTimestamp = t;
      const cubeTimestamp = msg.getBitWord(24, 32, true);
      const serial = (this.serial = msg.getBitWord(56, 16, true));
      const direction = msg.getBitWord(72, 2);
      const face = GEN3_FACE_CODES.indexOf(msg.getBitWord(74, 6));
      if (face >= 0) {
        this.moveBuffer.push({
          type: 'MOVE', serial, timestamp: t, localTimestamp: t, cubeTimestamp, face, direction, move: moveName(face, direction),
        });
      }
      return { plain, valid: true, events: this.evictMoveBuffer(ctx) };
    }
    if (type === 0x06) {
      // MOVE_HISTORY, newest first.
      const startSerial = msg.getBitWord(24, 8);
      const count = (dataLength - 1) * 2;
      for (let i = 0; i < count; i++) {
        const face = [1, 5, 3, 0, 4, 2].indexOf(msg.getBitWord(32 + 4 * i, 3));
        const direction = msg.getBitWord(35 + 4 * i, 1);
        if (face < 0) continue;
        this.injectMissedMove({
          type: 'MOVE', serial: (startSerial - i) & 0xff, timestamp: t, localTimestamp: null, cubeTimestamp: null,
          face, direction, move: moveName(face, direction),
        });
      }
      return { plain, valid: true, events: this.evictMoveBuffer() };
    }
    if (type === 0x02) {
      const serial = (this.serial = msg.getBitWord(24, 16, true));
      // Debounced: look for missed moves only once turning has paused.
      if (this.lastSerial !== -1 && this.lastLocalTimestamp !== null && t - this.lastLocalTimestamp > 500) {
        const diff = (this.serial - this.lastSerial) & 0xff;
        // Serial 0 is skipped: a firmware bug with a state report at counter 255.
        if (diff > 0 && this.serial !== 0) {
          const head = this.moveBuffer[0];
          this.requestMoveHistory(ctx, head ? head.serial : (this.serial + 1) & 0xff, diff + 1);
        }
      }
      if (this.lastSerial === -1) this.lastSerial = serial;
      const cp: number[] = [], co: number[] = [], ep: number[] = [], eo: number[] = [];
      for (let i = 0; i < 7; i++) {
        cp.push(msg.getBitWord(40 + i * 3, 3));
        co.push(msg.getBitWord(61 + i * 2, 2));
      }
      for (let i = 0; i < 11; i++) {
        ep.push(msg.getBitWord(77 + i * 4, 4));
        eo.push(msg.getBitWord(121 + i, 1));
      }
      events.push({ type: 'FACELETS', serial, timestamp: t, ...completeState(cp, co, ep, eo) });
    } else if (type === 0x07) {
      let name = '';
      for (let i = 0; i < 5; i++) name += String.fromCharCode(msg.getBitWord(32 + i * 8, 8));
      events.push({
        type: 'HARDWARE', timestamp: t,
        hardwareName: name.replace(/\0+$/, ''),
        softwareVersion: `${msg.getBitWord(72, 4)}.${msg.getBitWord(76, 4)}`,
        hardwareVersion: `${msg.getBitWord(80, 4)}.${msg.getBitWord(84, 4)}`,
        gyroSupported: false,
      });
    } else if (type === 0x10) {
      events.push({ type: 'BATTERY', timestamp: t, batteryLevel: Math.min(msg.getBitWord(24, 8), 100) });
    } else if (type === 0x11) {
      ctx.disconnect('cube sent a disconnect notice (Gen3)');
    }
    return { plain, valid: true, events };
  }
}

export const GAN_GEN3: CubeProtocol = {
  id: 'gen3',
  service: GAN_GEN3_SERVICE,
  notify: [{ service: GAN_GEN3_SERVICE, characteristic: GAN_GEN3_STATE_CHARACTERISTIC }],
  write: [{ service: GAN_GEN3_SERVICE, characteristic: GAN_GEN3_COMMAND_CHARACTERISTIC }],
  createDriver: (options) => ganDriver(options, (o) => new Gen3Driver(o)),
};

// --- Several MACs to try (guesses from the Device Information service)

/** How long each guess is given to answer before the next is greeted. */
const PROBE_MS = 800;
/** Valid packets in a row that settle a guess (a wrong key passes the packet check about 4% of the time). */
const PROBE_STREAK = 5;

/** A muted context: a guess's driver reads packets but sends and ends nothing until it is chosen. */
const MUTED: Omit<DriverContext, 'now'> = { send() {}, emit() {}, disconnect() {}, setTimeout() {} };

/**
 * One GAN driver per MAC guessed, each fed every notification. A guess is
 * kept once its data reads: a state report that is a real cube's, after
 * another valid packet, or PROBE_STREAK valid packets in a row. Each guess
 * is greeted in turn (hardware and state asked for with its key); when none
 * reads, the link ends with `wrongMac`.
 */
class ProbingDriver implements CubeDriver {
  private readonly guesses: { mac: string; driver: CubeDriver; streak: number }[];
  private greeted = 0;
  private locked: { mac: string; driver: CubeDriver } | null = null;
  private pending: CubeCommand[] = [];

  constructor(options: DriverOptions, create: (options: DriverOptions) => CubeDriver) {
    this.guesses = options.macs.flatMap((mac) => {
      try {
        return [{ mac, driver: create({ ...options, macs: [mac], probe: false }), streak: 0 }];
      } catch {
        return [];
      }
    });
    if (this.guesses.length === 0) throw new Error(MAC_FORMAT_ERROR);
  }

  get mac() {
    return (this.locked ?? this.guesses[0]).mac;
  }

  get capabilities() {
    return (this.locked ?? this.guesses[0]).driver.capabilities;
  }

  get stats() {
    return (this.locked ?? this.guesses[0]).driver.stats;
  }

  start(ctx: DriverContext) {
    this.greet(ctx);
  }

  private greet(ctx: DriverContext) {
    if (this.locked) return;
    if (this.greeted >= this.guesses.length) {
      ctx.setTimeout(() => { if (!this.locked) ctx.disconnect('the cube read with none of the MACs guessed', true); }, PROBE_MS);
      return;
    }
    const guess = this.guesses[this.greeted++];
    for (const type of ['REQUEST_HARDWARE', 'REQUEST_FACELETS'] as const) {
      guess.driver.command(ctx, { type }).forEach((write) => ctx.send(write));
    }
    ctx.setTimeout(() => this.greet(ctx), PROBE_MS);
  }

  command(ctx: DriverContext, command: CubeCommand): CubeWrite[] {
    if (this.locked) return this.locked.driver.command(ctx, command);
    this.pending.push(command);
    return [];
  }

  receive(ctx: DriverContext, characteristic: string, raw: Uint8Array, t: number): Decoded {
    if (this.locked) return this.locked.driver.receive(ctx, characteristic, raw, t);
    const muted = { ...MUTED, now: ctx.now };
    for (const guess of this.guesses) {
      const decoded = guess.driver.receive(muted, characteristic, raw, t);
      guess.streak = decoded.valid ? guess.streak + 1 : 0;
      const realState = decoded.events.some((e) => e.type === 'FACELETS'
        && stateFromArrays([...e.state.CP], [...e.state.CO], [...e.state.EP], [...e.state.EO]) !== null);
      if ((realState && guess.streak >= 2) || guess.streak >= PROBE_STREAK) {
        this.locked = guess;
        const pending = this.pending;
        this.pending = [];
        pending.forEach((command) => guess.driver.command(ctx, command).forEach((write) => ctx.send(write)));
        return { plain: decoded.plain, valid: true, events: decoded.events };
      }
    }
    // Not known yet: neither valid nor invalid for the store's wrong-MAC count.
    return { plain: null, events: [] };
  }
}

/** A GAN driver, or one per MAC when they are guesses or several. */
function ganDriver(options: DriverOptions, create: (options: DriverOptions) => CubeDriver): CubeDriver {
  return options.probe || options.macs.length > 1 ? new ProbingDriver(options, create) : create(options);
}
