// What every smart cube protocol provides, whatever the brand: the events the
// store reads (in the shape GAN cubes report them), the commands it sends, and
// a driver that turns notifications into events and commands into bytes.
// Transports (Web Bluetooth, the iOS plugin) and the session (cube-session.ts)
// work with any driver; the protocols are listed in protocols.ts.

import type { GanCubeCommand, GanCubeEvent } from '@/lib/smart-cube/gan-gen4';

export type SmartCubeBrand = 'gan' | 'moyu' | 'qiyi' | 'giiker' | 'gocube';
export type SmartCubeProtocolId = 'gen2' | 'gen3' | 'gen4' | 'moyu32' | 'qiyi' | 'giiker' | 'gocube';

/** Events in GAN's shape. A cube without a clock gives `cubeTimestamp: null`. */
export type CubeEvent = GanCubeEvent;
export type CubeCommand = GanCubeCommand;

export interface CubeCapabilities {
  /** The cube keeps time itself; otherwise turns carry the time they arrived. */
  cubeClock: boolean;
  /** Its own state can be set to solved (Mark as solved). */
  reset: boolean;
  /**
   * It sends something at least once a second on its own (gyro or state),
   * so silence means the link is gone. Otherwise the store asks for the
   * battery when the cube has been quiet for a while.
   */
  streams: boolean;
}

/** One GATT operation a driver asks for. `read` reads the characteristic instead of writing. */
export interface CubeWrite {
  characteristic: string;
  /** Bytes on the air (encrypted where the protocol encrypts). */
  data: Uint8Array<ArrayBuffer>;
  /** The same bytes before encryption, for the traffic log. */
  plain: Uint8Array;
  read?: boolean;
}

export interface DriverContext {
  /** Host clock, ms. */
  now(): number;
  /** Queue a write (or read); fire and forget. */
  send(write: CubeWrite): void;
  /** Hand over events that did not come with a notification (a timer, a command answered here). */
  emit(events: CubeEvent[]): void;
  /** End the link. `wrongMac`: no MAC tried made the cube answer. */
  disconnect(reason: string, wrongMac?: boolean): void;
  setTimeout(fn: () => void, ms: number): void;
}

export interface Decoded {
  /** Decrypted bytes, when the protocol encrypts; null when they could not be. */
  plain: Uint8Array | null;
  /** Whether it is a packet of this protocol; undefined while that cannot be told yet. */
  valid?: boolean;
  events: CubeEvent[];
}

export interface CubeDriver {
  /** The MAC in use (the one that worked, when several were tried); null when the protocol needs none. */
  readonly mac: string | null;
  readonly capabilities: CubeCapabilities;
  readonly stats?: object;
  /** Called once the link is up and notifications are on. */
  start?(ctx: DriverContext): void;
  receive(ctx: DriverContext, characteristic: string, raw: Uint8Array, t: number): Decoded;
  /** The GATT operations for a command; an empty list when the protocol has none for it. */
  command(ctx: DriverContext, command: CubeCommand): CubeWrite[];
}

/** A GATT characteristic of a protocol, with its service. */
export interface CubeCharacteristic {
  service: string;
  characteristic: string;
}

export interface CubeProtocol {
  id: SmartCubeProtocolId;
  /** The service that tells this protocol apart once connected. */
  service: string;
  /** Characteristics to subscribe to. */
  notify: readonly CubeCharacteristic[];
  /** Characteristics written (or read); the first is the command characteristic. */
  write: readonly CubeCharacteristic[];
  /** No more than one GATT operation at a time (true for every cube so far). */
  createDriver(options: DriverOptions): CubeDriver;
}

export interface DriverOptions {
  deviceName: string;
  /** MACs to try, the most likely first; empty when the protocol needs none. */
  macs: readonly string[];
  /**
   * The MACs are guesses (read from the Device Information service): a
   * protocol that encrypts tries each and keeps the one whose data reads,
   * instead of taking the first.
   */
  probe?: boolean;
}

/** Any service the protocol uses. */
export function protocolServices(protocol: CubeProtocol): string[] {
  return [...new Set([protocol.service, ...protocol.notify.map((c) => c.service), ...protocol.write.map((c) => c.service)])];
}

export const sameUuid = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The service of one of the protocol's characteristics. */
export function serviceOf(protocol: CubeProtocol, characteristic: string): string {
  const found = [...protocol.notify, ...protocol.write].find((c) => sameUuid(c.characteristic, characteristic));
  return found?.service ?? protocol.service;
}

export const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** A write of plain bytes the protocol sends as they are. */
export const plainWrite = (characteristic: string, bytes: Uint8Array): CubeWrite => ({
  characteristic, data: new Uint8Array(bytes), plain: bytes,
});
