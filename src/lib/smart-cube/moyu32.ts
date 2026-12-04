// MoYu's protocol for the WeiLong V10 AI and later MoYu AI cubes (advertised
// as WCU_MY32 / WCU_MY33). Written here from Luke Burong's description:
//   https://github.com/lukeburong/weilong-v10-ai-protocol (README, July 2025)
// It encrypts as GAN Gen2 does (gan-gen4.ts's cipher) with MoYu's root key.
// Captures from smartcube-web-bluetooth (MIT) settled what the description
// leaves open: a move packet's times are ms since the turn before, newest
// first, and its five moves are newest first. The order of the eight
// stickers within a face in a state report is not described and no capture
// shows it; it is read here row by row as each face is seen with U (or, for
// U and D, B and F) on top, the centre skipped. Untested on a cube.

import type { CubeCommand, CubeDriver, CubeEvent, CubeProtocol, CubeWrite, Decoded, DriverContext, DriverOptions } from '@/lib/smart-cube/cube-protocol';
import { cubieFromFacelets } from '@/lib/smart-cube/facelets';
import { GanGen4Cipher, parseMac, type CubeRootKey } from '@/lib/smart-cube/gan-gen4';

export const MOYU32_SERVICE = '0783b03e-7735-b5a0-1760-a305d2795cb0';
export const MOYU32_NOTIFY_CHARACTERISTIC = '0783b03e-7735-b5a0-1760-a305d2795cb1';
export const MOYU32_WRITE_CHARACTERISTIC = '0783b03e-7735-b5a0-1760-a305d2795cb2';

const hexBytes = (hex: string) => (hex.match(/../g) ?? []).map((b) => parseInt(b, 16));
export const MOYU32_ROOT_KEY: CubeRootKey = {
  key: hexBytes('15773a5c670e2d1f17672a139b675257'),
  iv: hexBytes('11232625862a2c3b55067f317e672157'),
};

const INFO = 0xa1;
const STATE = 0xa3;
const BATTERY = 0xa4;
const MOVE = 0xa5;
const GYRO = 0xab;
const GYRO_SWITCH = 0xac;
const KNOWN = [INFO, STATE, BATTERY, MOVE, GYRO, GYRO_SWITCH];

/** How long one MAC tried waits for the cube's answer. */
const PROBE_MS = 1500;

/** Moves 0-11: F F' B B' U U' D D' L L' R R'. */
const MOVE_FACES = 'FBUDLR';
/** Sticker colours 0-5, as faces of the cube's frame. */
const COLOUR_FACES = 'FBUDLR';
/** Faces in a state report, in order. */
const REPORT_FACES = 'FBUDLR';
/** Kociemba index of each face's first sticker. */
const FACE_BASE: Record<string, number> = { U: 0, R: 9, F: 18, D: 27, L: 36, B: 45 };
/** Positions within a face, read row by row without the centre. */
const RING = [0, 1, 2, 3, 5, 6, 7, 8];

/**
 * MACs a MoYu cube is likely to have, from its advertised name: CF:30:16, a
 * model byte (00 seen on WCU_MY32, 01 on the 2x2 WCU_MY22, 02 on WCU_MY33)
 * and the last two bytes, which the name ends with.
 */
export function moyuMacCandidates(name: string): string[] {
  const m = name.trim().match(/^WCU_MY(\d)(\d)_([0-9A-F]{2})([0-9A-F]{2})$/i);
  if (!m) return [];
  const tail = `${m[3]}:${m[4]}`.toUpperCase();
  const first = m[1] === '3' && m[2] === '3' ? '02' : '00';
  return [first, ...['00', '01', '02'].filter((b) => b !== first)].map((b) => `CF:30:16:${b}:${tail}`);
}

class Bits {
  private readonly bits: string;
  constructor(bytes: Uint8Array) {
    this.bits = Array.from(bytes, (b) => b.toString(2).padStart(8, '0')).join('');
  }
  get(start: number, length: number) {
    return parseInt(this.bits.slice(start, start + length), 2);
  }
}

/** The facelets string of a state report's 48 stickers; null when they are not a cube's. */
export function moyuFacelets(plain: Uint8Array): string | null {
  const bits = new Bits(plain);
  const out = Array.from({ length: 54 }, (_v, i) => 'URFDLB'[Math.floor(i / 9)]);
  for (let f = 0; f < 6; f++) {
    for (let k = 0; k < 8; k++) {
      const colour = bits.get(8 + (f * 8 + k) * 3, 3);
      if (colour > 5) return null;
      out[FACE_BASE[REPORT_FACES[f]] + RING[k]] = COLOUR_FACES[colour];
    }
  }
  const facelets = out.join('');
  return cubieFromFacelets(facelets) ? facelets : null;
}

class Moyu32Driver implements CubeDriver {
  readonly capabilities = { cubeClock: true, reset: false, streams: false };
  readonly stats = { recoveredMoves: 0, duplicateMoves: 0, unknownPackets: 0 };
  private readonly candidates: { mac: string; cipher: GanGen4Cipher }[];
  /** Candidates written to so far. */
  private tried = 0;
  private locked: { mac: string; cipher: GanGen4Cipher } | null = null;
  private pending: CubeCommand[] = [];
  private serial = -1;
  private cubeClock = 0;
  private infoEmitted = false;

  constructor(options: DriverOptions) {
    this.candidates = options.macs.flatMap((mac) => {
      const bytes = parseMac(mac);
      return bytes ? [{ mac, cipher: new GanGen4Cipher(bytes, MOYU32_ROOT_KEY) }] : [];
    });
    if (this.candidates.length === 0) throw new Error('A MoYu cube needs its MAC');
  }

  get mac() {
    return (this.locked ?? this.candidates[0]).mac;
  }

  private write(cipher: GanGen4Cipher, type: number, data: number[] = []): CubeWrite {
    const plain = new Uint8Array(20);
    plain.set([type, ...data]);
    return { characteristic: MOYU32_WRITE_CHARACTERISTIC, data: cipher.encrypt(plain), plain };
  }

  start(ctx: DriverContext) {
    this.probe(ctx);
  }

  /** Greet the cube with the next MAC; it answers only one that is its own. */
  private probe(ctx: DriverContext) {
    if (this.locked) return;
    if (this.tried >= this.candidates.length) {
      ctx.disconnect('the MoYu cube answered none of the MACs tried', true);
      return;
    }
    ctx.send(this.write(this.candidates[this.tried++].cipher, INFO));
    ctx.setTimeout(() => this.probe(ctx), PROBE_MS);
  }

  command(_ctx: DriverContext, command: CubeCommand): CubeWrite[] {
    if (!this.locked) {
      this.pending.push(command);
      return [];
    }
    const { cipher } = this.locked;
    switch (command.type) {
      case 'REQUEST_FACELETS': return [this.write(cipher, STATE)];
      case 'REQUEST_HARDWARE': return [this.write(cipher, INFO)];
      case 'REQUEST_BATTERY': return [this.write(cipher, BATTERY)];
      case 'REQUEST_RESET': return [];
    }
  }

  receive(ctx: DriverContext, _characteristic: string, raw: Uint8Array, t: number): Decoded {
    if (raw.length < 16) return { plain: null, valid: false, events: [] };
    if (!this.locked) {
      // The first answer to a greeting names the MAC that works.
      for (const candidate of this.candidates.slice(0, this.tried)) {
        const plain = candidate.cipher.decrypt(raw);
        if (plain[0] === INFO && String.fromCharCode(...plain.slice(1, 5)) === 'WCU_') {
          this.locked = candidate;
          const events = this.decode(ctx, plain, t);
          const pending = this.pending;
          this.pending = [];
          pending.forEach((command) => this.command(ctx, command).forEach((w) => ctx.send(w)));
          return { plain, valid: true, events };
        }
      }
      return { plain: this.candidates[0].cipher.decrypt(raw), events: [] };
    }
    const plain = this.locked.cipher.decrypt(raw);
    if (!KNOWN.includes(plain[0])) {
      this.stats.unknownPackets++;
      return { plain, valid: false, events: [] };
    }
    return { plain, valid: true, events: this.decode(ctx, plain, t) };
  }

  private decode(ctx: DriverContext, plain: Uint8Array, t: number): CubeEvent[] {
    const bits = new Bits(plain);
    switch (plain[0]) {
      case INFO: {
        if (this.infoEmitted) return [];
        this.infoEmitted = true;
        const name = String.fromCharCode(...plain.slice(1, 9)).replace(/\0+$/, '');
        return [{
          type: 'HARDWARE', timestamp: t, hardwareName: name,
          hardwareVersion: `${plain[9]}.${plain[10]}`, softwareVersion: `${plain[11]}.${plain[12]}`,
          gyroSupported: bits.get(105, 1) === 1,
        }];
      }
      case BATTERY:
        return [{ type: 'BATTERY', timestamp: t, batteryLevel: Math.min(plain[1], 100) }];
      case STATE: {
        const facelets = moyuFacelets(plain);
        const serial = plain[19];
        if (this.serial === -1) this.serial = serial;
        const state = facelets ? cubieFromFacelets(facelets) : null;
        return facelets && state ? [{ type: 'FACELETS', serial, timestamp: t, facelets, state }] : [];
      }
      case MOVE: {
        // Moves count only once a state report has set the serial.
        if (this.serial === -1) return [];
        const serial = plain[11];
        const count = (serial - this.serial) & 0xff;
        if (count === 0) {
          this.stats.duplicateMoves++;
          return [];
        }
        this.serial = serial;
        // More turns missed than a packet carries: ask for the state again.
        if (count > 5) ctx.send(this.write(this.locked!.cipher, STATE));
        const events: CubeEvent[] = [];
        // Older turns missed in between come from the packet's history (five turns).
        for (let i = Math.min(count, 5) - 1; i >= 0; i--) {
          const code = bits.get(96 + i * 5, 5);
          if (code > 11) continue;
          this.cubeClock += bits.get(8 + i * 16, 16);
          if (i > 0) this.stats.recoveredMoves++;
          const face = 'URFDLB'.indexOf(MOVE_FACES[code >> 1]);
          const direction = code & 1;
          events.push({
            type: 'MOVE', serial: (serial - i) & 0xff, timestamp: t,
            localTimestamp: i === 0 ? t : null, cubeTimestamp: this.cubeClock,
            face, direction, move: ('URFDLB'[face] + (direction ? "'" : '')),
          });
        }
        return events;
      }
      case GYRO: {
        const view = new DataView(plain.buffer, plain.byteOffset + 1, 16);
        const part = (i: number) => view.getInt32(i * 4, true) / 2 ** 30;
        // Sent as (w, x, -z, y).
        return [{
          type: 'GYRO', timestamp: t,
          quaternion: { w: part(0), x: part(1), z: -part(2), y: part(3) },
          velocity: { x: 0, y: 0, z: 0 },
        }];
      }
      default:
        return [];
    }
  }
}

export const MOYU32: CubeProtocol = {
  id: 'moyu32',
  service: MOYU32_SERVICE,
  notify: [{ service: MOYU32_SERVICE, characteristic: MOYU32_NOTIFY_CHARACTERISTIC }],
  write: [{ service: MOYU32_SERVICE, characteristic: MOYU32_WRITE_CHARACTERISTIC }],
  createDriver: (options) => new Moyu32Driver(options),
};
