// Developer mode's cube monitor (/cube-monitor): what the connected smart
// cube sends and is sent, kept in memory on this device only while developer
// mode is on. Nothing here is saved or sent anywhere (it has the cube's MAC
// and name); the log leaves only by the developer copying it.
//
// Packets and turns are kept in rings of a fixed size, and listeners hear of
// them at most every FLUSH_MS, so a cube streaming for hours costs the page
// the same as one that just connected.

import type { CubeEvent } from '@/lib/smart-cube/cube-protocol';
import type { CubeTrafficRecord } from '@/lib/smart-cube/cube-session';
import type { Face } from '@/lib/smart-cube/cube-state';
import { getSnapshot as getCube, subscribe as subscribeCube, subscribeTap } from '@/lib/smart-cube-store';

export const PACKET_LIMIT = 400;
export const TURN_LIMIT = 200;
const FLUSH_MS = 200;

export interface MonitorPacket extends CubeTrafficRecord {
  seq: number;
}

export interface MonitorTurn {
  seq: number;
  /** The connection it came on (its connectedAt), so delays compare turns of one link. */
  link: number | null;
  face: Face;
  amount: 1 | 3;
  /** As the cube reported it, in its own frame: "R'". */
  reported: string;
  serial: number;
  /** Cube clock, ms; null for a cube without one or a turn recovered from the cube's history. */
  cubeTime: number | null;
  /** Host clock (performance.now()) when it arrived. */
  hostTime: number;
  /** Filled in from the cube's history after a missed packet (GAN Gen4). */
  recovered: boolean;
}

export interface MonitorGyro {
  quaternion: { x: number; y: number; z: number; w: number };
  velocity: { x: number; y: number; z: number };
  at: number;
}

export interface MonitorSnapshot {
  /** Newest last. */
  packets: readonly MonitorPacket[];
  turns: readonly MonitorTurn[];
  gyro: MonitorGyro | null;
  /** Packets seen since the monitor started (or was cleared), paused or not. */
  packetCount: number;
  /** Turns of the current connection, kept or not. */
  turnCount: number;
  paused: boolean;
  /** Packets that came while paused, not kept. */
  skipped: number;
}

const EMPTY: MonitorSnapshot = { packets: [], turns: [], gyro: null, packetCount: 0, turnCount: 0, paused: false, skipped: 0 };

let snapshot = EMPTY;
const listeners = new Set<() => void>();
let packets: MonitorPacket[] = [];
let turns: MonitorTurn[] = [];
let gyro: MonitorGyro | null = null;
let packetCount = 0;
let turnCount = 0;
let skipped = 0;
let paused = false;
let seq = 0;
let dirty = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let stop: (() => void) | null = null;

function flush() {
  flushTimer = null;
  if (!dirty) return;
  dirty = false;
  snapshot = { packets: packets.slice(), turns: turns.slice(), gyro, packetCount, turnCount, paused, skipped };
  listeners.forEach((l) => l());
}

function changed(now = false) {
  dirty = true;
  if (now) {
    if (flushTimer) clearTimeout(flushTimer);
    flush();
  } else {
    flushTimer ??= setTimeout(flush, FLUSH_MS);
  }
}

const push = <T>(ring: T[], item: T, limit: number) => {
  ring.push(item);
  if (ring.length > limit) ring.splice(0, ring.length - limit);
};

function onTraffic(record: CubeTrafficRecord) {
  packetCount++;
  if (paused) skipped++;
  else push(packets, { ...record, seq: ++seq }, PACKET_LIMIT);
  changed();
}

function onEvent(event: CubeEvent) {
  if (event.type === 'GYRO') {
    gyro = { quaternion: event.quaternion, velocity: event.velocity, at: event.timestamp };
    changed();
  } else if (event.type === 'MOVE') {
    turnCount++;
    push(turns, {
      seq: ++seq, link: getCube().connectedAt,
      face: 'URFDLB'[event.face] as Face, amount: event.direction ? 3 : 1, reported: event.move, serial: event.serial,
      cubeTime: event.cubeTimestamp, hostTime: event.localTimestamp ?? event.timestamp, recovered: event.localTimestamp === null,
    }, TURN_LIMIT);
    changed();
  }
}

/** Start listening to the cube (developer mode on). Safe to call again. */
export function startCubeMonitor() {
  if (stop) return;
  const untap = subscribeTap({ traffic: onTraffic, event: onEvent });
  // The gyro belongs to one connection.
  let link = getCube().connectedAt;
  const unsubscribe = subscribeCube(() => {
    const now = getCube().connectedAt;
    if (now === link) return;
    link = now;
    gyro = null;
    turnCount = 0;
    changed();
  });
  stop = () => { untap(); unsubscribe(); };
}

/** Stop and forget everything (developer mode off). */
export function stopCubeMonitor() {
  stop?.();
  stop = null;
  clearCubeMonitor();
}

export function clearCubeMonitor() {
  packets = [];
  turns = [];
  gyro = null;
  packetCount = 0;
  turnCount = 0;
  skipped = 0;
  changed(true);
}

export function setCubeMonitorPaused(value: boolean) {
  paused = value;
  if (!value) skipped = 0;
  changed(true);
}

export const getSnapshot = () => snapshot;
export const getServerSnapshot = () => EMPTY;
export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * How late each turn arrived, against the quickest of its connection: host
 * time less cube time, less the least of that over the connection's turns
 * (the two clocks start apart, so only the difference means anything). Null
 * for a turn without cube time.
 */
export function turnDelays(list: readonly MonitorTurn[]): (number | null)[] {
  const least = new Map<number | null, number>();
  for (const turn of list) {
    if (turn.cubeTime === null) continue;
    const gap = turn.hostTime - turn.cubeTime;
    const before = least.get(turn.link);
    if (before === undefined || gap < before) least.set(turn.link, gap);
  }
  return list.map((turn) => (turn.cubeTime === null ? null : turn.hostTime - turn.cubeTime - least.get(turn.link)!));
}
