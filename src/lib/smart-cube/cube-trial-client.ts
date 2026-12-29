// The Android trial build's view of the smart cube's transport
// (cube-trial.ts): the Bluetooth plugin's client as it is, writing down each
// call that matters, how long it took and how it failed; every device a scan
// sees; and what the cube sends first. Loaded by gan-native-bluetooth.ts in a
// trial build only.

import type { BleClient as Client, ScanResult } from '@capacitor-community/bluetooth-le';
import type { SmartCubeProtocolId } from '@/lib/smart-cube/cube-protocol';
import type { CubeConnectionHandlers } from '@/lib/smart-cube/cube-session';
import { advertisedName } from '@/lib/smart-cube/android-bluetooth';
import { noteTrial } from '@/lib/smart-cube/cube-trial';
import { cubeFamily } from '@/lib/smart-cube/protocols';

const hex = (data: DataView) => Array.from(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), (b) => b.toString(16).padStart(2, '0')).join('');
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Every device a scan sees, once, and again when it says more. */
let seen = new Map<string, string>();
function noteFound(result: ScanResult) {
  const name = advertisedName(result.rawAdvertisement) ?? result.localName ?? result.device.name;
  const makers = Object.entries(result.manufacturerData ?? {}).map(([id, data]) => `${id}=${hex(data)}`).join(' ');
  const text = `name ${name ? `"${name}"` : '(none)'}, services ${result.uuids?.join(' ') || '(none)'}, maker data ${makers || '(none)'}`;
  if (seen.get(result.device.deviceId) === text) return;
  seen.set(result.device.deviceId, text);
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

/** What the cube sends: the first packets and any failed write, then counts, and how the link ends. */
export function tellingHandlers(handlers: CubeConnectionHandlers, protocol: SmartCubeProtocolId, macs: readonly string[]): CubeConnectionHandlers {
  noteTrial(`protocol ${protocol}, MACs to try: ${macs.join(' ') || '(none needed)'}`);
  let packets = 0;
  let good = 0;
  let bad = 0;
  const events = new Set<string>();
  return {
    onEvent: (event) => {
      if (event.type === 'HARDWARE') noteTrial(`cube says: ${JSON.stringify(event)}`);
      else if (!events.has(event.type)) noteTrial(`first ${event.type}`);
      events.add(event.type);
      handlers.onEvent(event);
    },
    onTraffic: (record) => {
      if (record.op === 'notify') {
        packets++;
        if (record.valid) good++;
        else if (record.valid === false) bad++;
        const judged = record.valid === undefined ? 'not judged' : record.valid ? 'valid' : 'INVALID';
        if (packets <= 5) noteTrial(`packet ${packets}: ${judged}, ${record.data}`);
        else if (packets === 20 || packets === 100) noteTrial(`${packets} packets: ${good} valid, ${bad} invalid`);
      } else if (record.error) noteTrial(`${record.op} failed: ${record.error}`);
      handlers.onTraffic?.(record);
    },
    onDisconnect: (reason, wrongMac) => {
      noteTrial(`link ended: ${reason}${wrongMac ? ' (no MAC tried was right)' : ''}; ${packets} packets, ${good} valid, ${bad} invalid`);
      handlers.onDisconnect(reason, wrongMac);
    },
  };
}
