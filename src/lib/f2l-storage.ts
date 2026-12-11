import { readStoredValue } from '@/lib/persistence';
import { listPresets, starDefaultPresets } from '@/lib/algorithm-presets';
import { createLocalStore } from '@/lib/local-store';
import { F2L_PRESET_ALGORITHMS } from '@/data/f2l-preset-algorithms';
import { splitF2LAuf } from '@/lib/f2l-auf';
import { F2L_IDS, type F2LAlgorithmRecord, type F2LId } from '@/types/f2l';
import type { Auf } from '@/types/pll';

const VALID_AUFS: Auf[] = ['U0', 'U', 'U2', "U'"];

const STORAGE_KEY = 'pll-app:f2l-algorithms:v1';

function nowIso(): string {
  return new Date().toISOString();
}

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function normalizeRecord(raw: unknown): F2LAlgorithmRecord | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Partial<F2LAlgorithmRecord>;
  if (!r.id || !r.f2lId || !r.algorithm) return null;
  // Records written before AUF existed have no `auf` and keep the leading U
  // turn in the body. Migrate them by splitting that turn off on read.
  let auf: Auf;
  let algorithm: string;
  if (r.auf && VALID_AUFS.includes(r.auf)) {
    auf = r.auf;
    algorithm = r.algorithm;
  } else {
    const split = splitF2LAuf(r.algorithm);
    auf = split.auf;
    algorithm = split.rest;
  }
  return {
    id: r.id,
    f2lId: r.f2lId,
    auf,
    algorithm,
    times: Array.isArray(r.times) ? r.times : [],
    isStarred: typeof r.isStarred === 'boolean' ? r.isStarred : false,
    createdAt: r.createdAt ?? new Date(0).toISOString(),
    updatedAt: r.updatedAt ?? new Date(0).toISOString(),
    ...(typeof r.v === 'number' ? { v: r.v } : {}),
  };
}

export const { getSnapshot, getServerSnapshot, subscribe, mutate } = createLocalStore<F2LAlgorithmRecord[]>(
  STORAGE_KEY,
  [],
  (raw) => Array.isArray(raw)
    ? raw.map(normalizeRecord).filter((r): r is F2LAlgorithmRecord => r !== null)
    : [],
  { normalize: enforceStarInvariant },
);

// Mirrors the PLL invariant: each F2L case with at least one algorithm has
// exactly one starred entry. Promotes the first algorithm if none is starred,
// keeps the most recently updated one if multiple are.
export function enforceStarInvariant(
  records: F2LAlgorithmRecord[],
): F2LAlgorithmRecord[] {
  const byCase = new Map<F2LId, F2LAlgorithmRecord[]>();
  for (const r of records) {
    const list = byCase.get(r.f2lId) ?? [];
    list.push(r);
    byCase.set(r.f2lId, list);
  }
  const fixedIds = new Map<string, boolean>();
  for (const [, list] of byCase) {
    if (list.length === 0) continue;
    const stars = list.filter((r) => r.isStarred);
    let starredId: string;
    if (stars.length === 1) {
      starredId = stars[0].id;
    } else if (stars.length === 0) {
      starredId = list[0].id;
    } else {
      const winner = stars.reduce((a, b) => (a.updatedAt > b.updatedAt ? a : b));
      starredId = winner.id;
    }
    for (const r of list) fixedIds.set(r.id, r.id === starredId);
  }
  let changed = false;
  const next = records.map((r) => {
    const want = fixedIds.get(r.id) ?? r.isStarred;
    if (want === r.isStarred) return r;
    changed = true;
    return { ...r, isStarred: want };
  });
  return changed ? next : records;
}

const PRESETS = {
  ids: F2L_IDS,
  caseOf: (r: F2LAlgorithmRecord) => r.f2lId,
  presets: (id: F2LId) => F2L_PRESET_ALGORITHMS[id].map((alg) => splitF2LAuf(alg)),
};

// Lists every F2L case's preset algorithms: all of them on a first visit
// (storage key never written), and once the ones a list from before lacks
// (see lib/algorithm-presets.ts). A leading U turn goes to the AUF field. An
// explicit `[]` is treated as an intentional clear and left alone. A case
// whose star was never chosen gets its default star (starDefaultPresets).
export function listPresetAlgorithms(): void {
  if (typeof window === 'undefined') return;
  const now = nowIso();
  const listed = listPresets(readStoredValue(STORAGE_KEY) === null ? null : getSnapshot(), {
    ...PRESETS,
    create: (f2lId, { auf, rest }) => ({
      id: newId(), f2lId, auf, algorithm: rest, times: [], isStarred: false, createdAt: now, updatedAt: now,
    }),
  });
  const records = enforceStarInvariant(listed ?? getSnapshot());
  const next = starDefaultPresets(records, PRESETS) ?? listed;
  if (next) mutate(() => next);
}

/** Nothing stored yet: the presets are listed a moment after the list is first read (listPresetAlgorithms). */
export const presetsUnlisted = (): boolean => readStoredValue(STORAGE_KEY) === null;
