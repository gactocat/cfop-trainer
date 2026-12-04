// The smart cubes the app can connect, by the name they advertise: the brand,
// the protocols to look for once connected (the first whose service the cube
// has), and where the MAC comes from. Both transports and the store read it.

import type { CubeProtocol, SmartCubeBrand } from '@/lib/smart-cube/cube-protocol';
import { protocolServices } from '@/lib/smart-cube/cube-protocol';
import { GAN_GEN2, GAN_GEN3, GAN_GEN4 } from '@/lib/smart-cube/gan-protocols';
import { GIIKER } from '@/lib/smart-cube/giiker';
import { GOCUBE } from '@/lib/smart-cube/gocube';
import { MOYU32, moyuMacCandidates } from '@/lib/smart-cube/moyu32';
import { QIYI, qiyiMacCandidates } from '@/lib/smart-cube/qiyi';

/**
 * Where a cube's MAC comes from: `advertised`, its advertisements (or typed
 * in); `name`, worked out from its name (several are tried) unless typed in;
 * `none`, not needed.
 */
export type MacSource = 'advertised' | 'name' | 'none';

export interface CubeFamily {
  brand: SmartCubeBrand;
  /** Advertised name prefixes. */
  prefixes: readonly string[];
  protocols: readonly CubeProtocol[];
  mac: MacSource;
  macCandidates?(name: string): string[];
}

export const CUBE_FAMILIES: readonly CubeFamily[] = [
  // MoYu AI 2023 speaks GAN's Gen2 with MoYu's key.
  { brand: 'moyu', prefixes: ['AiCube'], protocols: [GAN_GEN2], mac: 'advertised' },
  // Gen4 first: the cubes made now, and the i4.
  { brand: 'gan', prefixes: ['GAN', 'MG'], protocols: [GAN_GEN4, GAN_GEN3, GAN_GEN2], mac: 'advertised' },
  { brand: 'moyu', prefixes: ['WCU_MY3'], protocols: [MOYU32], mac: 'name', macCandidates: moyuMacCandidates },
  { brand: 'qiyi', prefixes: ['QY-QYSC', 'XMD-Tornado'], protocols: [QIYI], mac: 'name', macCandidates: qiyiMacCandidates },
  { brand: 'giiker', prefixes: ['Gi', 'Mi Smart', 'Hi-'], protocols: [GIIKER], mac: 'none' },
  { brand: 'gocube', prefixes: ['GoCube', 'Rubik'], protocols: [GOCUBE], mac: 'none' },
];

/** The family a cube belongs to by its advertised name; null for a cube the app does not know. */
export function cubeFamily(name: string | null | undefined): CubeFamily | null {
  const trimmed = name?.trim() ?? '';
  if (!trimmed) return null;
  return CUBE_FAMILIES.find((f) => f.prefixes.some((p) => trimmed.toLowerCase().startsWith(p.toLowerCase()))) ?? null;
}

export const CUBE_NAME_PREFIXES: readonly string[] = CUBE_FAMILIES.flatMap((f) => f.prefixes);

/** Every service of every protocol, for the browser's permission and the app's lookups. */
export const CUBE_SERVICES: readonly string[] = [...new Set(CUBE_FAMILIES.flatMap((f) => f.protocols.flatMap(protocolServices)))];

/** Each protocol's own service, by which a connected cube is recognised. */
export const CUBE_PRIMARY_SERVICES: readonly string[] = [...new Set(CUBE_FAMILIES.flatMap((f) => f.protocols.map((p) => p.service)))];

/**
 * The MACs to try for a cube: the one typed or remembered, else for a family
 * that works it out, the ones its name suggests. Empty when none is known.
 */
export function macsToTry(family: CubeFamily, name: string, known: string | null): string[] {
  if (family.mac === 'none') return [];
  if (known) return [known];
  return family.mac === 'name' ? family.macCandidates?.(name) ?? [] : [];
}

/**
 * The cube's model for analytics, never anything that names one cube: GAN
 * Gen4 reports a plain model name (GANi4); other cubes' reports and names may
 * end with part of the MAC (GAN12ui--B3C, QY-QYSC-S-A0E6), which is dropped.
 */
export function analyticsModel(protocol: string, hardwareName: string | null, deviceName: string | null): string | null {
  if (protocol === 'gen4') return hardwareName;
  const source = protocol === 'moyu32' || protocol === 'qiyi' || protocol === 'giiker' || protocol === 'gocube' ? hardwareName : deviceName;
  const name = (source ?? '').trim().replace(/[\s_-]+[0-9a-f]{3,4}$/i, '').replace(/[\s_-]+$/, '');
  return name ? name.slice(0, 32) : null;
}
