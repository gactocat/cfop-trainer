// The Android trial build's view of the smart cube's transport
// (cube-trial.ts): the Bluetooth plugin's client as it is, writing down each
// call that matters, how long it took and how it failed; every device a scan
// sees; and what the cube sends first. Loaded by gan-native-bluetooth.ts in a
// trial build only.

import type { BleClient as Client, ScanResult } from '@capacitor-community/bluetooth-le';
import type { CubeEvent, SmartCubeProtocolId } from '@/lib/smart-cube/cube-protocol';
import type { CubeConnectionHandlers, CubeTrafficRecord } from '@/lib/smart-cube/cube-session';
import { advertisedName } from '@/lib/smart-cube/android-bluetooth';
import { noteTrial } from '@/lib/smart-cube/cube-trial';
import { cubeFamily } from '@/lib/smart-cube/protocols';

type MoveEvent = Extract<CubeEvent, { type: 'MOVE' }>;

const hex = (data: DataView) => Array.from(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), (b) => b.toString(16).padStart(2, '0')).join('');
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Every device a scan sees, once, and again when it says something new, a few times at most (some change what they say all the time). */
const TOLD_PER_DEVICE = 4;
let seen = new Map<string, Set<string>>();
function noteFound(result: ScanResult) {
  const name = advertisedName(result.rawAdvertisement) ?? result.localName ?? result.device.name;
  const makers = Object.entries(result.manufacturerData ?? {}).map(([id, data]) => `${id}=${hex(data)}`).join(' ');
  const text = `name ${name ? `"${name}"` : '(none)'}, services ${result.uuids?.join(' ') || '(none)'}, maker data ${makers || '(none)'}`;
  const told = seen.get(result.device.deviceId) ?? new Set();
  if (told.has(text) || told.size >= TOLD_PER_DEVICE) return;
  seen.set(result.device.deviceId, told.add(text));
  noteTrial(`${cubeFamily(name) ? 'CUBE ' : ''}found ${result.device.deviceId}: ${text}, signal ${result.rssi ?? '?'}`);
}

/** The calls written down (not every write), and what is said of their answers. */
const TOLD: Record<string, (answer: unknown) => string> = {
  initialize: () => 'allowed and set up',
  isEnabled: (on) => `${on}`,
  requestLEScan: () => 'started',
  stopLEScan: () => 'stopped',
  connect: () => 'connected',
  disconnect: () => 'done',
  requestConnectionPriority: () => 'asked for',
  startNotifications: () => 'on',
  stopNotifications: () => 'off',
  getServices: (services) => (services as Awaited<ReturnType<typeof Client.getServices>>)
    .map((s) => `${s.uuid} [${s.characteristics.map((c) => c.uuid).join(' ')}]`).join('; ') || '(none)',
};

export function tellingClient(client: typeof Client): typeof Client {
  return new Proxy(client, {
    get(target, key) {
      const method = Reflect.get(target, key) as unknown;
      if (typeof method !== 'function') return method;
      const said = typeof key === 'string' ? TOLD[key] : undefined;
      if (!said) return method.bind(target);
      return async (...args: unknown[]) => {
        const words = args.filter((arg) => arg !== undefined && typeof arg !== 'function').map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' ');
        const from = performance.now();
        if (key === 'requestLEScan') {
          seen = new Map();
          const onResult = args[1] as ((result: ScanResult) => void) | undefined;
          args[1] = (result: ScanResult) => { noteFound(result); onResult?.(result); };
        }
        if (key === 'connect') noteTrial(`connect ${words} ...`);
        try {
          const answer: unknown = await (method as (...given: unknown[]) => Promise<unknown>).apply(target, args);
          noteTrial(`${String(key)} ${words}: ${said(answer)} (${Math.round(performance.now() - from)} ms)`);
          return answer;
        } catch (error) {
          noteTrial(`${String(key)} ${words}: FAILED after ${Math.round(performance.now() - from)} ms: ${messageOf(error)}`);
          throw error;
        }
      };
    },
  });
}

/** Invalid packets told one by one, per connection. */
const TOLD_INVALID = 8;
/** Gen4's answers to the question for the hardware that the reader leaves aside. 0xff holds the cube's address: never written out. */
const GEN4_ASIDE = ['ff', 'f6', 'f5'];

/** Why a packet is not valid: its length and first byte, never what is in it. */
function whyInvalid(record: CubeTrafficRecord, protocol: SmartCubeProtocolId): string {
  const length = `${record.data.length / 2} bytes`;
  if (!record.plain) return `${length}, too short or not to be read`;
  const kind = record.plain.slice(0, 2);
  const why = protocol !== 'gen4' ? 'not one of the protocol\'s packets'
    : GEN4_ASIDE.includes(kind) ? 'an answer the reader does not use, about the hardware'
      : kind === '01' ? 'a turn of a face there is not'
        : 'a kind the reader does not know';
  return `${length}, first byte 0x${kind}: ${why}`;
}

/** What a write asks of a Gen4 cube; null for other protocols. */
function asked(plain: string, protocol: SmartCubeProtocolId): string | null {
  if (protocol !== 'gen4') return null;
  const byte = (i: number) => parseInt(plain.slice(2 * i, 2 * i + 2), 16);
  switch (byte(0)) {
    case 0xdd: return byte(3) === 0xed ? 'its state' : byte(3) === 0xef ? 'its battery' : null;
    case 0xdf: return 'its hardware';
    case 0xd1: return `turns that did not arrive: ${byte(4)} up to number ${byte(2)}`;
    case 0xd2: return 'counting itself solved';
    default: return null;
  }
}

/** Turns on one line, at most, and the pause that ends a line. */
const TURNS_A_LINE = 20;
const PAUSE_MS = 1000;

/**
 * What the cube sends and is asked: the first packets, each of the first
 * invalid ones with its reason, every turn (in runs), what is asked of it,
 * any failed write, then counts, and how the link ends.
 */
export function tellingHandlers(handlers: CubeConnectionHandlers, protocol: SmartCubeProtocolId, macs: readonly string[]): CubeConnectionHandlers {
  noteTrial(`protocol ${protocol}, MACs to try: ${macs.join(' ') || '(none needed)'}`);
  let packets = 0;
  let good = 0;
  let bad = 0;
  const kinds = new Map<string, number>();
  const events = new Set<string>();
  const counts = () => {
    const which = [...kinds].slice(0, 6).map(([kind, count]) => `${kind} ${count}`).join(', ');
    return `${packets} packets: ${good} valid, ${bad} invalid${which ? ` (${which})` : ''}`;
  };

  let run: MoveEvent[] = [];
  let pause: ReturnType<typeof setTimeout> | undefined;
  let lastSerial: number | null = null;
  const tellRun = () => {
    clearTimeout(pause);
    if (run.length === 0) return;
    const timed = run.filter((turn) => turn.localTimestamp !== null);
    const [from, to] = [timed[0], timed.at(-1)];
    const here = from && to ? Math.round(to.timestamp - from.timestamp) : null;
    const byCube = from?.cubeTimestamp != null && to?.cubeTimestamp != null ? to.cubeTimestamp - from.cubeTimestamp : null;
    const late = run.length - timed.length;
    noteTrial(`turns ${run.map((turn) => turn.move).join(' ')} (${run.length}, number ${run[0].serial} to ${run.at(-1)!.serial}`
      + `${here === null ? '' : `, ${byCube === null ? '' : `${byCube} ms by the cube, `}${here} ms here`}${late > 0 ? `, ${late} of them asked for again` : ''})`);
    run = [];
  };
  const noteTurn = (turn: MoveEvent) => {
    const missing = lastSerial === null ? 0 : ((turn.serial - lastSerial) & 0xff) - 1;
    if (missing > 0 && protocol === 'gen4') {
      tellRun();
      noteTrial(`${missing} turns never arrived, after number ${lastSerial}`);
    }
    lastSerial = turn.serial;
    run.push(turn);
    clearTimeout(pause);
    if (run.length >= TURNS_A_LINE) tellRun();
    else pause = setTimeout(tellRun, PAUSE_MS);
  };

  return {
    onEvent: (event) => {
      if (event.type === 'HARDWARE') noteTrial(`cube says: ${JSON.stringify(event)}`);
      else if (!events.has(event.type)) noteTrial(`first ${event.type}`);
      events.add(event.type);
      if (event.type === 'MOVE') noteTurn(event);
      handlers.onEvent(event);
    },
    onTraffic: (record) => {
      if (record.op === 'notify') {
        packets++;
        if (record.valid) good++;
        else if (record.valid === false) {
          bad++;
          const kind = record.plain ? `0x${record.plain.slice(0, 2)}` : 'unread';
          kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
          if (bad <= TOLD_INVALID) noteTrial(`packet ${packets} INVALID: ${whyInvalid(record, protocol)}`);
        }
        const judged = record.valid === undefined ? 'not judged' : record.valid ? 'valid' : 'INVALID';
        const address = protocol === 'gen4' && record.plain.startsWith('ff');
        if (packets <= 5 && !address) noteTrial(`packet ${packets}: ${judged}, ${record.data}`);
        else if (packets === 20 || packets === 100 || packets % 1000 === 0) noteTrial(counts());
      } else if (record.error) noteTrial(`${record.op} failed: ${record.error}`);
      else if (record.op === 'write') {
        const what = asked(record.plain, protocol);
        if (what) noteTrial(`asked the cube for ${what}`);
      }
      handlers.onTraffic?.(record);
    },
    onDisconnect: (reason, wrongMac) => {
      tellRun();
      noteTrial(`link ended: ${reason}${wrongMac ? ' (no MAC tried was right)' : ''}; ${counts()}`);
      handlers.onDisconnect(reason, wrongMac);
    },
  };
}
