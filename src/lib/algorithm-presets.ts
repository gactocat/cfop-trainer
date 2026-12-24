// Every case's algorithms start as its preset algorithms (the lists in
// src/data), the first of them starred. Shared by the PLL, OLL and F2L
// algorithm stores. Pure, see scripts/verify-algorithm-presets.mts.

import { prefixAuf } from '@/lib/f2l-auf';
import { normalizeAlg } from '@/lib/normalize-alg';
import type { Auf, TimeRecord } from '@/types/pll';

/**
 * The version of an algorithm list that holds every preset. Lists made
 * before it held the first preset of each case only. Each record of a list
 * at this version carries it (`v`), so a list keeps saying so whatever is
 * deleted from it.
 */
export const PRESETS_LISTED = 2;

/** What the PLL, OLL and F2L algorithm records have in common. */
export interface CaseAlgorithm {
  id: string;
  auf: Auf;
  algorithm: string;
  times: TimeRecord[];
  isStarred: boolean;
  createdAt: string;
  updatedAt: string;
  /** PRESETS_LISTED once the list holds every preset; missing before. */
  v?: number;
}

/** A preset, as its AUF and its moves. */
export interface PresetAlgorithm {
  auf: Auf;
  rest: string;
}

const isListed = (records: readonly CaseAlgorithm[]) => records.some((r) => (r.v ?? 1) >= PRESETS_LISTED);

/** A record added to `records` by hand, marked as they are (so the mark outlives the presets deleted). */
export function addedTo<R extends CaseAlgorithm>(records: readonly R[], record: R): R {
  return isListed(records) ? { ...record, v: PRESETS_LISTED } : record;
}

/** Two algorithms are the same when their AUF and moves are: spaced alike, brackets aside. */
export function algorithmKey(auf: Auf, algorithm: string): string {
  return normalizeAlg(prefixAuf(auf, algorithm.replace(/[()]/g, ' ')));
}

/**
 * A listed preset's id: the same on every device, so an account whose lists
 * were first opened on two of them has each preset once (account-merge.ts).
 */
export const PRESET_ID_PREFIX = 'preset-';
const presetId = (caseId: string, key: string) =>
  `${PRESET_ID_PREFIX}${caseId}-${key.replace(/\s+/g, '').replace(/'/g, 'i').replace(/[^A-Za-z0-9]/g, '_')}`;

/**
 * The list with every case's presets, or null when there is nothing to
 * change. With nothing stored yet (`records` null), every preset of every
 * case. A list from before PRESETS_LISTED gets the presets it lacks, after
 * its own records, once: what it has stays as it was (algorithms added or
 * edited, the star, times), so a preset edited is listed again beside the
 * edit. After that a preset deleted stays deleted, and an empty list (all
 * deleted) stays empty. Each case's first record is starred by the store
 * when it has none (enforceStarInvariant), the first preset for a new one.
 */
export function listPresets<R extends CaseAlgorithm, Id extends string>(
  records: readonly R[] | null,
  { ids, caseOf, presets, create }: {
    ids: readonly Id[];
    caseOf: (record: R) => Id;
    presets: (id: Id) => readonly PresetAlgorithm[];
    /** A new, unstarred record of the preset (its id is given here). */
    create: (id: Id, preset: PresetAlgorithm) => Omit<R, 'id'>;
  },
): R[] | null {
  if (records !== null && (records.length === 0 || isListed(records))) return null;
  const known = new Set((records ?? []).map((r) => `${caseOf(r)} ${algorithmKey(r.auf, r.algorithm)}`));
  const taken = new Set((records ?? []).map((r) => r.id));
  const added: R[] = [];
  for (const id of ids) {
    for (const preset of presets(id)) {
      const key = `${id} ${algorithmKey(preset.auf, preset.rest)}`;
      if (known.has(key)) continue;
      known.add(key);
      // An id is a record's for good: one edited since keeps it, and this one gets the next.
      let own = presetId(id, algorithmKey(preset.auf, preset.rest));
      while (taken.has(own)) own += '_';
      added.push({ ...create(id, preset), id: own, v: PRESETS_LISTED } as R);
    }
  }
  return [...(records ?? []).map((r) => ({ ...r, v: PRESETS_LISTED })), ...added];
}

/**
 * The list with the star moved to each case's first preset (its default
 * star) where the owner never chose one, or null when nothing moves. A case
 * counts as never chosen when every record in it is as it was made: starring,
 * editing and recording or deleting a time all stamp `updatedAt`, so a case
 * practiced or starred by hand keeps its star, and has no times to leave
 * behind. The star must also be on a preset (one added by hand stays).
 */
export function starDefaultPresets<R extends CaseAlgorithm, Id extends string>(
  records: readonly R[],
  { ids, caseOf, presets }: {
    ids: readonly Id[];
    caseOf: (record: R) => Id;
    presets: (id: Id) => readonly PresetAlgorithm[];
  },
): R[] | null {
  const moves = new Map<string, boolean>();
  for (const id of ids) {
    const mine = records.filter((r) => caseOf(r) === id);
    const starred = mine.filter((r) => r.isStarred);
    const list = presets(id);
    if (starred.length !== 1 || list.length === 0 || mine.some((r) => r.updatedAt !== r.createdAt)) continue;
    const keys = list.map((p) => algorithmKey(p.auf, p.rest));
    if (!keys.includes(algorithmKey(starred[0].auf, starred[0].algorithm))) continue;
    const target = mine.find((r) => algorithmKey(r.auf, r.algorithm) === keys[0]);
    if (!target || target === starred[0]) continue;
    moves.set(starred[0].id, false);
    moves.set(target.id, true);
  }
  if (moves.size === 0) return null;
  return records.map((r) => (moves.has(r.id) ? { ...r, isStarred: moves.get(r.id)! } : r));
}

/** A case's presets as listPresets lists them for a new list: in order, each once. */
export function uniquePresets(presets: readonly PresetAlgorithm[]): PresetAlgorithm[] {
  const seen = new Set<string>();
  return presets.filter((p) => {
    const key = algorithmKey(p.auf, p.rest);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
