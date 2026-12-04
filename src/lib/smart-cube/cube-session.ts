// One smart cube connection, independent of the Bluetooth stack and of the
// protocol: the protocol's driver, one GATT operation at a time, and the
// traffic log. A transport (Web Bluetooth in the browser, the Capacitor
// plugin in the iOS app) sets up the link, feeds notifications to `receive`
// and performs the writes it is given.

import type {
  CubeCapabilities,
  CubeCommand,
  CubeDriver,
  CubeEvent,
  CubeProtocol,
  CubeWrite,
  DriverContext,
  SmartCubeBrand,
  SmartCubeProtocolId,
} from '@/lib/smart-cube/cube-protocol';
import { toHex } from '@/lib/smart-cube/cube-protocol';
import type { DeviceInfoReport } from '@/lib/smart-cube/device-info';

export interface CubeTrafficRecord {
  /** Host time in ms, from the connection's clock (performance.now() by default). */
  t: number;
  op: 'notify' | 'write' | 'read';
  /** The characteristic, when the protocol uses more than one. */
  characteristic?: string;
  /** Bytes on the air (encrypted), hex. */
  data: string;
  /** Decrypted bytes, hex. */
  plain: string;
  /** For notifications: whether the packet is one of the protocol's (undefined: not known yet). */
  valid?: boolean;
  /** For writes: the error message when the write failed. */
  error?: string;
}

export interface CubeConnectionHandlers {
  onEvent(event: CubeEvent): void;
  onTraffic?(record: CubeTrafficRecord): void;
  /** Called once when the link closes, for whatever reason. `wrongMac`: the cube never answered any MAC tried. */
  onDisconnect(reason: string, wrongMac?: boolean): void;
}

export interface CubeConnection {
  readonly deviceName: string;
  /** The MAC in use; empty when the protocol needs none. */
  readonly mac: string;
  readonly brand: SmartCubeBrand;
  readonly protocol: SmartCubeProtocolId;
  readonly capabilities: CubeCapabilities;
  readonly stats: object;
  /** What the Device Information service gave, where the transport read it (Web Bluetooth). */
  readonly deviceInfo?: DeviceInfoReport | null;
  sendCommand(command: CubeCommand): Promise<void>;
  disconnect(): void;
}

export interface CubeConnectionOptions {
  /** Host clock in ms for traffic records and move timestamps; defaults to performance.now(). */
  now?: () => number;
}

/** What a Bluetooth stack provides once the cube's characteristics are ready. */
export interface CubeTransport {
  write(characteristic: string, data: Uint8Array<ArrayBuffer>): Promise<void>;
  /** Read a characteristic's value (only for protocols that read). */
  read?(characteristic: string): Promise<Uint8Array>;
  /** Stop notifications and drop the link. Called once, by the session. */
  close(): void;
}

export interface CubeSession {
  readonly connection: CubeConnection;
  /** Hand over one notification, as received. */
  receive(characteristic: string, raw: Uint8Array): void;
  /** Let the driver send what it sends first (a hello); call once notifications are on. */
  start(): void;
  /** Close the link; `onDisconnect` is called unless `notify` is false (setup failed). */
  close(reason: string, notify?: boolean, wrongMac?: boolean): void;
}

export function startCubeSession(
  protocol: CubeProtocol,
  brand: SmartCubeBrand,
  deviceName: string,
  driver: CubeDriver,
  handlers: CubeConnectionHandlers,
  transport: CubeTransport,
  options: CubeConnectionOptions = {},
): CubeSession {
  const now = options.now ?? (() => performance.now());
  let closed = false;
  const timers = new Set<ReturnType<typeof setTimeout>>();

  const traceChar = (characteristic: string) => (protocol.notify.length + protocol.write.length > 2 ? characteristic : undefined);

  // One GATT operation at a time; overlapping writes fail on common stacks.
  let tail: Promise<void> = Promise.resolve();
  const perform = (op: CubeWrite): Promise<void> => {
    const run = tail.then(async () => {
      if (op.read) {
        if (!transport.read) return;
        const value = await transport.read(op.characteristic);
        handlers.onTraffic?.({ t: now(), op: 'read', characteristic: traceChar(op.characteristic), data: toHex(value), plain: '' });
        receive(op.characteristic, value);
        return;
      }
      const record: CubeTrafficRecord = {
        t: now(), op: 'write', characteristic: traceChar(op.characteristic), data: toHex(op.data), plain: toHex(op.plain),
      };
      if (record.characteristic === undefined) delete record.characteristic;
      try {
        await transport.write(op.characteristic, op.data);
      } catch (error) {
        record.error = error instanceof Error ? error.message : String(error);
        throw error;
      } finally {
        handlers.onTraffic?.(record);
      }
    });
    tail = run.catch(() => {});
    return run;
  };

  const close = (reason: string, notify = true, wrongMac = false) => {
    if (closed) return;
    closed = true;
    timers.forEach((timer) => clearTimeout(timer));
    timers.clear();
    transport.close();
    if (notify) handlers.onDisconnect(reason, wrongMac || undefined);
  };

  const ctx: DriverContext = {
    now,
    send: (op) => { if (!closed) perform(op).catch(() => {}); },
    emit: (events) => { if (!closed) events.forEach((e) => handlers.onEvent(e)); },
    disconnect: (reason, wrongMac) => close(reason, true, wrongMac),
    setTimeout: (fn, ms) => {
      if (closed) return;
      const timer = setTimeout(() => { timers.delete(timer); if (!closed) fn(); }, ms);
      timers.add(timer);
    },
  };

  function receive(characteristic: string, raw: Uint8Array) {
    if (closed) return;
    const t = now();
    let decoded;
    try {
      decoded = driver.receive(ctx, characteristic, raw, t);
    } catch {
      // A corrupt packet that passed the structural check; it stays in the traffic log.
      handlers.onTraffic?.({ t, op: 'notify', characteristic: traceChar(characteristic), data: toHex(raw), plain: '', valid: false });
      return;
    }
    const record: CubeTrafficRecord = {
      t, op: 'notify', characteristic: traceChar(characteristic), data: toHex(raw),
      plain: decoded.plain ? toHex(decoded.plain) : '', valid: decoded.valid,
    };
    if (record.characteristic === undefined) delete record.characteristic;
    if (record.valid === undefined) delete record.valid;
    handlers.onTraffic?.(record);
    if (closed) return;
    decoded.events.forEach((e) => handlers.onEvent(e));
  }

  return {
    receive,
    close,
    start: () => { if (!closed) driver.start?.(ctx); },
    connection: {
      deviceName,
      get mac() { return driver.mac ?? ''; },
      brand,
      protocol: protocol.id,
      capabilities: driver.capabilities,
      stats: driver.stats ?? {},
      sendCommand: async (command) => {
        const ops = driver.command(ctx, command);
        // The last one decides: a read's answer or a write's result.
        await Promise.all(ops.map((op) => perform(op)));
      },
      disconnect: () => close('disconnected from the page'),
    },
  };
}
