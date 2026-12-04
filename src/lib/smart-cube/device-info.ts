// The Bluetooth Device Information service (0x180A), read where a cube's MAC
// is not otherwise known: some chips put their MAC in the System ID (an
// EUI-64, often with FF:FE or 00:00 in the middle) or in a string. Pure: the
// transport reads the values, this module turns them into MACs to try.

import { formatMac } from '@/lib/smart-cube/gan-gen4';

export const DEVICE_INFO_SERVICE = '0000180a-0000-1000-8000-00805f9b34fb';

/** The characteristics read, by name. Serial Number is on Web Bluetooth's blocklist; it is tried and reported as such. */
export const DEVICE_INFO_CHARACTERISTICS = [
  { key: 'systemId', uuid: '00002a23-0000-1000-8000-00805f9b34fb', text: false },
  { key: 'model', uuid: '00002a24-0000-1000-8000-00805f9b34fb', text: true },
  { key: 'serial', uuid: '00002a25-0000-1000-8000-00805f9b34fb', text: true },
  { key: 'firmware', uuid: '00002a26-0000-1000-8000-00805f9b34fb', text: true },
  { key: 'hardware', uuid: '00002a27-0000-1000-8000-00805f9b34fb', text: true },
  { key: 'software', uuid: '00002a28-0000-1000-8000-00805f9b34fb', text: true },
  { key: 'manufacturer', uuid: '00002a29-0000-1000-8000-00805f9b34fb', text: true },
  { key: 'pnpId', uuid: '00002a50-0000-1000-8000-00805f9b34fb', text: false },
] as const;

export type DeviceInfoKey = (typeof DEVICE_INFO_CHARACTERISTICS)[number]['key'];

/** One characteristic's read: its bytes (hex) and text where printable, or why it could not be read. */
export interface DeviceInfoValue {
  hex?: string;
  text?: string;
  error?: string;
}

/** What the service gave. `service` is the reason when the service itself could not be used. */
export interface DeviceInfoReport {
  service?: string;
  values: Partial<Record<DeviceInfoKey, DeviceInfoValue>>;
}

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));

/** A read value as reported: hex always, text when every byte is printable. */
export function deviceInfoValue(bytes: Uint8Array): DeviceInfoValue {
  const trimmed = bytes.subarray(0, bytes.length - [...bytes].reverse().findIndex((b) => b !== 0));
  const text = trimmed.length > 0 && trimmed.every((b) => b >= 0x20 && b <= 0x7e) ? String.fromCharCode(...trimmed) : undefined;
  return text === undefined ? { hex: toHex(bytes) } : { hex: toHex(bytes), text };
}

/** Why a read failed, short enough to show: the DOMException's name, or the message. */
export function deviceInfoError(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'SecurityError') return 'blocklisted';
    if (error.name === 'NotFoundError') return 'absent';
    if (error.name === 'NotSupportedError') return 'not readable';
    return error.name;
  }
  return error instanceof Error ? error.message.slice(0, 80) : String(error);
}

/** Not all zeros or ones, and not holding an EUI-64's FF:FE filler (a slice taken across it). */
const usable = (mac: Uint8Array) => mac.length === 6 && !mac.every((b) => b === 0) && !mac.every((b) => b === 0xff)
  && !mac.some((b, i) => i > 0 && ((mac[i - 1] === 0xff && b === 0xfe) || (mac[i - 1] === 0xfe && b === 0xff)));

/**
 * MACs that the values could hold, most likely first. System ID (8 bytes, in
 * either order): the 3 bytes either side of a 2-byte middle (the EUI-64 of a
 * MAC, FF:FE or 00:00 inserted), or its first or last 6. A 6-byte value as
 * it is. Text: any 12 hex digits, with or without separators. Each also
 * reversed, since stacks disagree on byte order.
 */
export function macCandidatesFromDeviceInfo(report: DeviceInfoReport | null | undefined): string[] {
  const out: string[] = [];
  const add = (bytes: Uint8Array) => {
    for (const mac of [bytes, bytes.slice().reverse()]) {
      if (!usable(mac)) continue;
      const formatted = formatMac(mac);
      if (!out.includes(formatted)) out.push(formatted);
    }
  };
  for (const [key, value] of Object.entries(report?.values ?? {}) as [DeviceInfoKey, DeviceInfoValue][]) {
    if (!value || (!value.hex && !value.text)) continue;
    const bytes = fromHex(value.hex ?? '');
    if (key === 'systemId' && bytes.length === 8) {
      for (const s of [bytes, bytes.slice().reverse()]) {
        add(new Uint8Array([...s.subarray(0, 3), ...s.subarray(5, 8)]));
      }
      for (const s of [bytes, bytes.slice().reverse()]) {
        add(s.subarray(0, 6));
        add(s.subarray(2, 8));
      }
    } else if (bytes.length === 6) {
      add(bytes);
    }
    for (const match of value.text?.matchAll(/(?:[0-9a-f]{2}[:\-\s]?){5}[0-9a-f]{2}/gi) ?? []) {
      add(fromHex(match[0].replace(/[:\-\s]/g, '')));
    }
  }
  return out;
}

/**
 * The hex digits a cube's name ends with, which are the end of its MAC
 * (GANi4_B5F0, GAN12ui--B3C, QY-QYSC-S-A0E6), or null when it ends otherwise.
 */
export function nameMacSuffix(name: string): string | null {
  const match = /[\s_-]([0-9a-f]{3,4})$/i.exec(name.trim());
  return match ? match[1].toUpperCase() : null;
}

/** The candidates that agree with the end of the cube's name (all of them when the name gives none). */
export function macsMatchingName(macs: readonly string[], name: string): string[] {
  const suffix = nameMacSuffix(name);
  if (!suffix) return [...macs];
  return macs.filter((mac) => mac.replace(/:/g, '').toUpperCase().endsWith(suffix));
}
