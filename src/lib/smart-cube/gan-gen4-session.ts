// One GAN Gen4 connection: the generic session (cube-session.ts) with the Gen4
// protocol, for the test cube, the /dev/gan-i4 spike and the checks, which
// speak Gen4 only. The store connects every protocol through cube-session.ts.

import type { GanGen4Stats } from '@/lib/smart-cube/gan-gen4';
import { GAN_GEN4, MAC_FORMAT_ERROR } from '@/lib/smart-cube/gan-protocols';
import {
  startCubeSession,
  type CubeConnection,
  type CubeConnectionHandlers,
  type CubeConnectionOptions,
  type CubeTrafficRecord,
} from '@/lib/smart-cube/cube-session';

export type GanTrafficRecord = CubeTrafficRecord;
export type GanConnectionHandlers = CubeConnectionHandlers;
export type GanConnectionOptions = CubeConnectionOptions;
export type GanGen4Connection = CubeConnection & { readonly stats: GanGen4Stats };

/** What a Bluetooth stack provides once the cube's characteristics are ready. */
export interface GanGen4Transport {
  /** Write encrypted bytes to the command characteristic. */
  write(data: Uint8Array<ArrayBuffer>): Promise<void>;
  /** Stop notifications and drop the link. Called once, by the session. */
  close(): void;
}

export interface GanGen4Session {
  readonly connection: GanGen4Connection;
  /** Hand over one notification from the state characteristic, as received. */
  receive(raw: Uint8Array): void;
  /** Close the link; `onDisconnect` is called unless `notify` is false (setup failed). */
  close(reason: string, notify?: boolean): void;
}

export { MAC_FORMAT_ERROR };
export const NOT_GEN4_ERROR = 'The GAN Gen4 service was not found; this cube may use another protocol generation';

export function startGanGen4Session(
  deviceName: string,
  mac: string,
  handlers: GanConnectionHandlers,
  transport: GanGen4Transport,
  options: GanConnectionOptions = {},
): GanGen4Session {
  const driver = GAN_GEN4.createDriver({ deviceName, macs: [mac] });
  const session = startCubeSession(GAN_GEN4, 'gan', deviceName, driver, handlers, {
    write: (_characteristic, data) => transport.write(data),
    close: () => transport.close(),
  }, options);
  const state = GAN_GEN4.notify[0].characteristic;
  return {
    connection: session.connection as GanGen4Connection,
    receive: (raw) => session.receive(state, raw),
    close: (reason, notify) => session.close(reason, notify),
  };
}
