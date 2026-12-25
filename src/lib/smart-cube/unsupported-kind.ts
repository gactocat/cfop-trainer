// What a device the app could not connect is, for analytics: one name from a
// fixed list, never the device's name, MAC, UUIDs or anything it sent. GAN's
// first cubes, timers and robots all use the short service FFF0 (as QiYi's
// cubes do), so they are told apart by the characteristics in it and by the
// model in Device Information. What is known of each, with sources:
// docs/smart-cube.md, "GAN devices". Pure: the transport reads the values.

import type { SmartCubeProtocolId } from '@/lib/smart-cube/cube-protocol';
import { sameUuid } from '@/lib/smart-cube/cube-protocol';
import { CUBE_FAMILIES } from '@/lib/smart-cube/protocols';
import { QIYI_SERVICE } from '@/lib/smart-cube/qiyi';

const short = (id: string) => `0000${id}-0000-1000-8000-00805f9b34fb`;

/** GAN's first cubes, timers and robots, and QiYi's cubes. */
export const FFF0_SERVICE = QIYI_SERVICE;
/**
 * Services any device may have (Generic Access, Battery), asked for besides
 * the protocols' own and Device Information: the browser hides a service the
 * page did not name, so a device whose own is unknown still shows these, and
 * is told from one that shows nothing.
 */
export const IDENTIFY_SERVICES: readonly string[] = [short('1800'), short('180f')];

export type UnsupportedKind =
  /** The first generation (GAN356 i, 2018). */
  | 'gan_gen1'
  | 'gan_timer'
  | 'gan_robot'
  /** FFF0 with characteristics that fit none of the above. */
  | 'fff0_other'
  /** FFF0, but its characteristics could not be read (or not in time). */
  | 'fff0_unread'
  /** A protocol the app knows, on a cube whose name says another brand. */
  | SmartCubeProtocolId
  /** Only common services show: its own is one the app does not know (the browser does not say which). */
  | 'unknown_service'
  /** The browser shows no service at all. */
  | 'none_visible'
  /** The services could not be read. */
  | 'read_failed'
  /** Not connected: its name is none the app knows, or it gave none. */
  | 'unknown_name';

/** One characteristic of FFF0 and what it allows. */
export interface SeenCharacteristic {
  uuid: string;
  notify: boolean;
  write: boolean;
}

export interface SeenServices {
  /** The services the browser shows; null when they could not be read. */
  services: readonly string[] | null;
  /** FFF0's characteristics; null when not read. */
  fff0?: readonly SeenCharacteristic[] | null;
  /** Device Information's model string; null when not read. */
  model?: string | null;
}

function fff0Kind(characteristics: readonly SeenCharacteristic[] | null | undefined, model: string | null | undefined): UnsupportedKind {
  if (/^GAN RobotCube/i.test(model ?? '')) return 'gan_robot';
  if (/^GAN CubeTimer/i.test(model ?? '')) return 'gan_timer';
  if (!characteristics) return 'fff0_unread';
  const at = (id: string) => characteristics.find((c) => sameUuid(c.uuid, short(id)));
  const [f2, f3, f5, f6, f7, f8] = ['fff2', 'fff3', 'fff5', 'fff6', 'fff7', 'fff8'].map(at);
  // QiYi's cubes have FFF4 to FFF7 and talk on FFF6.
  if (f6?.notify && !f2) return 'qiyi';
  // The timers report on FFF5 and keep their times in FFF2.
  if (f2 && f5?.notify && !f6) return 'gan_timer';
  // The robots take their moves on FFF3.
  if (f2 && f3?.write && !f5?.notify && (f8 || !(f6 && f7))) return 'gan_robot';
  // The first cubes are read from FFF2, FFF5, FFF6 and FFF7.
  if (f2 && f5 && f6 && f7 && !f3?.write && !f8) return 'gan_gen1';
  return 'fff0_other';
}

/** The kind from what was read of a device that has none of the protocols its name goes with. */
export function unsupportedKind({ services, fff0, model }: SeenServices): UnsupportedKind {
  if (!services) return 'read_failed';
  const has = (uuid: string) => services.some((s) => sameUuid(s, uuid));
  // FFF0 is also QiYi's: looked into before it is taken for one.
  if (has(FFF0_SERVICE)) return fff0Kind(fff0, model);
  const known = CUBE_FAMILIES.flatMap((f) => f.protocols).find((p) => has(p.service));
  if (known) return known.id;
  if (services.length === 0) return 'none_visible';
  return 'unknown_service';
}
