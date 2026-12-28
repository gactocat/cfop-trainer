// Whether this device holds anything of its own that a new account would take
// in. If not, bringing its data in and starting fresh are the same, and the
// question is not asked (persistence.ts). What the app writes by itself, the
// preset algorithms above all, does not count; anything else, or anything
// that cannot be read, does: in doubt the question is asked.

import type { AccountData } from '@/lib/account-data';
import { listPresets, PRESETS_LISTED, type CaseAlgorithm, type PresetAlgorithm } from '@/lib/algorithm-presets';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { splitF2LAuf } from '@/lib/f2l-auf';
import { DEFAULT_PRACTICE_SETTINGS } from '@/lib/practice-settings-store';
import { F2L_PRESET_ALGORITHMS } from '@/data/f2l-preset-algorithms';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { F2L_IDS } from '@/types/f2l';
import { OLL_IDS } from '@/types/oll';
import { PLL_IDS } from '@/types/pll';

/** The ids of an algorithm list with every preset, as the app writes it on a first visit. */
function presetIds<Id extends string>(ids: readonly Id[], presets: (id: Id) => readonly PresetAlgorithm[]): Set<string> {
  type Listed = CaseAlgorithm & { caseId: Id };
  const listed = listPresets<Listed, Id>(null, {
    ids, caseOf: (record) => record.caseId, presets,
    create: (caseId, { auf, rest }) => ({ caseId, auf, algorithm: rest, times: [], isStarred: false, createdAt: '', updatedAt: '' }),
  });
  return new Set(listed!.map(({ id }) => id));
}
/** Every preset and nothing else, each as it was made: starring, editing and a time all stamp `updatedAt`. */
function isAsListed(value: unknown, ids: Set<string>): boolean {
  return Array.isArray(value) && value.length === ids.size && (value as CaseAlgorithm[]).every((record) =>
    ids.has(record.id) && record.v === PRESETS_LISTED && record.times.length === 0 && record.createdAt === record.updatedAt);
}
const isEmpty = (value: unknown) => Array.isArray(value) && value.length === 0;
/** A list's chosen cases, all of them until chosen. */
const isEvery = (value: unknown, ids: readonly string[]) => Array.isArray(value) && new Set(value).size === ids.length;

/** What each key holds when nobody changed it; the keys not here are written only by a choice. */
const UNTOUCHED: Record<string, (value: unknown) => boolean> = {
  'pll-app:algorithms:v1': (value) => isAsListed(value, presetIds(PLL_IDS, (id) => PRESET_ALGORITHMS[id].map((alg) => splitAuf(alg)))),
  'pll-app:oll-algorithms:v1': (value) => isAsListed(value, presetIds(OLL_IDS, (id) => OLL_PRESET_ALGORITHMS[id].map((alg) => splitAuf(alg)))),
  'pll-app:f2l-algorithms:v1': (value) => isAsListed(value, presetIds(F2L_IDS, (id) => F2L_PRESET_ALGORITHMS[id].map((alg) => splitF2LAuf(alg)))),
  'pll-app:random-solves:v1': isEmpty,
  'pll-app:oll-random-solves:v1': isEmpty,
  'pll-app:f2l-random-solves:v1': isEmpty,
  'pll-app:pll-selection-presets:v1': isEmpty,
  'pll-app:oll-selection-presets:v1': isEmpty,
  'pll-app:f2l-selection-presets:v1': isEmpty,
  'pll-app:pll-random-selection:v1': (value) => isEvery(value, PLL_IDS),
  'pll-app:oll-random-selection:v1': (value) => isEvery(value, OLL_IDS),
  'pll-app:f2l-random-selection:v1': (value) => isEvery(value, F2L_IDS),
  'pll-app:practice-settings:v1': (value) => typeof value === 'object' && value !== null && Object.entries(value).every(([key, setting]) =>
    setting === DEFAULT_PRACTICE_SETTINGS[key as keyof typeof DEFAULT_PRACTICE_SETTINGS]),
};

/** Whether the device's document (DATA_KEYS) has something of the person's own. */
export function hasOwnData(data: AccountData): boolean {
  return Object.entries(data).some(([key, text]) => {
    try { return !UNTOUCHED[key]?.(JSON.parse(text)); } catch { return true; }
  });
}
