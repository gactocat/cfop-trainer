// Reading the MAC typed on the web's MAC step. A cube's name ends with the
// last hex digits of its MAC (GANi4_B5F0 ends B5:F0); with four of them the
// field holds the last two bytes already and only the first four are typed.
// A whole MAC typed or pasted is taken as it is. Pure, so it can be checked.

import { nameMacSuffix } from '@/lib/smart-cube/device-info';
import { formatMac, parseMac } from '@/lib/smart-cube/gan-gen4';

/** How the MAC was written, for analytics (never the MAC itself). */
export type MacFormat = 'colons' | 'dashes' | 'plain' | 'mixed' | 'invalid';

export interface MacEntry {
  /** The whole MAC, AA:BB:CC:DD:EE:FF, or null when what is typed is not one (yet). */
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

/**
 * What is typed in the field, for the cube with this name: a whole MAC, or
 * (when the name gives its last two bytes) the first four bytes.
 */
export function readMacEntry(typed: string, name: string | null | undefined): MacEntry {
  const text = typed.trim().replace(/[:\-\s]+$/, '');
  const tail = macTailFromName(name);
  let bytes = parseMac(text);
  if (!bytes && tail) {
    const head = parseHead(text);
    if (head) bytes = new Uint8Array([...head, ...parseMac(`00:00:00:00:${tail}`)!.slice(4)]);
  }
  if (!bytes) return { mac: null, format: 'invalid', tailMatches: null };
  const mac = formatMac(bytes);
  const suffix = nameMacSuffix(name ?? '');
  return {
    mac,
    format: formatOf(text),
    tailMatches: suffix ? mac.replace(/:/g, '').endsWith(suffix) : null,
  };
}
