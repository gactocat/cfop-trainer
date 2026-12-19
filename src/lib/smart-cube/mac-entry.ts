// Reading the MAC typed on the web's MAC step. A cube's name ends with the
// last hex digits of its MAC (GANi4_B5F0 ends B5:F0); with four of them the
// field holds the last two bytes already and only the first four are typed.
// A whole MAC typed or pasted is taken as it is, and so is the Manufacturer
// Data the browser's Bluetooth page shows for a GAN cube, which holds the MAC.
// Pure, so it can be checked.

import { nameMacSuffix } from '@/lib/smart-cube/device-info';
import { GAN_CIC_LIST, formatMac, macFromManufacturerData, parseMac } from '@/lib/smart-cube/gan-gen4';

/** How the MAC was written, for analytics (never the MAC itself). */
export type MacFormat = 'colons' | 'dashes' | 'plain' | 'mixed' | 'manufacturer_data' | 'invalid';

export interface MacEntry {
  /**
   * The whole MAC, AA:BB:CC:DD:EE:FF, or null when what is typed is not one
   * (yet), or is Manufacturer Data whose MAC does not end as the name does.
   */
  mac: string | null;
  format: MacFormat;
  /** Whether the MAC ends as the cube's name does; null without a MAC or a name that gives none. */
  tailMatches: boolean | null;
}

/** The last two bytes the field holds for this cube ("B5:F0"), or null when its name gives fewer than four digits. */
export function macTailFromName(name: string | null | undefined): string | null {
  const suffix = nameMacSuffix(name ?? '');
  return suffix && suffix.length === 4 ? `${suffix.slice(0, 2)}:${suffix.slice(2)}` : null;
}

function formatOf(text: string): MacFormat {
  const colons = text.includes(':');
  const dashes = text.includes('-');
  const spaces = /\s/.test(text);
  if (Number(colons) + Number(dashes) + Number(spaces) > 1) return 'mixed';
  if (colons) return 'colons';
  if (dashes) return 'dashes';
  return spaces ? 'mixed' : 'plain';
}

/** The first four bytes, as parseMac reads six: separated, or eight digits alone. */
function parseHead(text: string): Uint8Array | null {
  const plain = /^[0-9a-f]{8}$/i.test(text) ? text.match(/../g) : null;
  const parts = plain ?? text.split(/[:\-\s]+/).filter(Boolean);
  if (parts.length !== 4 || parts.some((p) => !/^[0-9a-f]{1,2}$/i.test(p))) return null;
  return new Uint8Array(parts.map((p) => parseInt(p, 16)));
}

/** A company identifier as the Bluetooth page writes it (0x0001), or four digits alone. */
const COMPANY_ID = /^(0x[0-9a-f]{1,4}|[0-9a-f]{4})$/i;

/**
 * The MAC in the Manufacturer Data that chrome://bluetooth-internals shows
 * for a GAN cube: a company identifier, then the data, as
 * "0x0001 0x000000f0b5d7f517c8..." (several joined by " | "). Its data is
 * read as the app reads the advertisement itself (macFromManufacturerData:
 * bytes 3 to 8, in reverse order), so f0 b5 d7 f5 17 c8 is C8:17:F5:D7:B5:F0.
 * Spaces, colons, line breaks and 0x anywhere are allowed, and the data alone
 * too. Null when no entry is under GAN's identifiers or has bytes enough.
 */
export function macFromManufacturerText(text: string): string | null {
  for (const entry of text.split('|')) {
    const tokens = entry.split(/[\s,;:\-]+/).map((t) => t.replace(/(\.|…)+$/, '')).filter((t) => /^(0x)?[0-9a-f]+$/i.test(t));
    const hasId = tokens.length > 1 && COMPANY_ID.test(tokens[0]);
    if (hasId && !GAN_CIC_LIST.includes(parseInt(tokens[0].replace(/^0x/i, ''), 16))) continue;
    const hex = tokens.slice(hasId ? 1 : 0).map((t) => t.replace(/^0x/i, '')).join('');
    if (hex.length < 18 || hex.length % 2 !== 0) continue;
    const bytes = new Uint8Array(hex.match(/../g)!.map((p) => parseInt(p, 16)));
    const mac = macFromManufacturerData(new DataView(bytes.buffer));
    if (mac) return mac;
  }
  return null;
}

/**
 * What is typed in the field, for the cube with this name: a whole MAC,
 * (when the name gives its last two bytes) the first four bytes, or the
 * Bluetooth page's Manufacturer Data.
 */
export function readMacEntry(typed: string, name: string | null | undefined): MacEntry {
  const text = typed.trim().replace(/[:\-\s]+$/, '');
  const tail = macTailFromName(name);
  let bytes = parseMac(text);
  if (!bytes && tail) {
    const head = parseHead(text);
    if (head) bytes = new Uint8Array([...head, ...parseMac(`00:00:00:00:${tail}`)!.slice(4)]);
  }
  const suffix = nameMacSuffix(name ?? '');
  const endsAsName = (mac: string) => (suffix ? mac.replace(/:/g, '').endsWith(suffix) : null);
  if (!bytes) {
    // Manufacturer Data is taken only when its MAC ends as the name does.
    const mac = macFromManufacturerText(text);
    if (!mac) return { mac: null, format: 'invalid', tailMatches: null };
    const tailMatches = endsAsName(mac);
    return { mac: tailMatches === false ? null : mac, format: 'manufacturer_data', tailMatches };
  }
  const mac = formatMac(bytes);
  return { mac, format: formatOf(text), tailMatches: endsAsName(mac) };
}
