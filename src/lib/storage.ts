import { readStoredValue } from '@/lib/persistence';
import { listPresets, starDefaultPresets } from '@/lib/algorithm-presets';
import { createLocalStore } from '@/lib/local-store';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { PLL_IDS, type AlgorithmRecord, type PllId } from '@/types/pll';
import { splitAuf } from '@/lib/auf-from-algorithm';

const STORAGE_KEY = 'pll-app:algorithms:v1';

function nowIso(): string {
  return new Date().toISOString();
}

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

// Migrate legacy `isFavorite` to `isStarred` when loading existing data.
function normalizeRecord(raw: unknown): AlgorithmRecord | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Partial<AlgorithmRecord> & { isFavorite?: boolean };
  if (!r.id || !r.pllId || !r.algorithm) return null;
  return {
    id: r.id,
    pllId: r.pllId,
    auf: r.auf ?? 'U0',
    algorithm: r.algorithm,
    times: Array.isArray(r.times) ? r.times : [],
    isStarred: typeof r.isStarred === 'boolean' ? r.isStarred : !!r.isFavorite,
    createdAt: r.createdAt ?? new Date(0).toISOString(),
    updatedAt: r.updatedAt ?? new Date(0).toISOString(),
    ...(typeof r.v === 'number' ? { v: r.v } : {}),
  };
}

export const { getSnapshot, getServerSnapshot, subscribe, mutate } = createLocalStore<AlgorithmRecord[]>(
  STORAGE_KEY,
  [],
  (raw) => Array.isArray(raw)
    ? raw.map(normalizeRecord).filter((r): r is AlgorithmRecord => r !== null)
    : [],
  { normalize: enforceStarInvariant },
);

// Enforce: each PLL with at least one algorithm has exactly one starred entry.
// Preserves an existing star if there is one; otherwise stars the first record.
export function enforceStarInvariant(records: AlgorithmRecord[]): AlgorithmRecord[] {
  const byPll = new Map<PllId, AlgorithmRecord[]>();
  for (const r of records) {
    const list = byPll.get(r.pllId) ?? [];
    list.push(r);
    byPll.set(r.pllId, list);
  }
  const fixedIds = new Map<string, boolean>();
  for (const [, list] of byPll) {
    if (list.length === 0) continue;
    const stars = list.filter((r) => r.isStarred);
    let starredId: string;
    if (stars.length === 1) {
      starredId = stars[0].id;
    } else if (stars.length === 0) {
      starredId = list[0].id;
    } else {
      // Multiple stars: keep the most recently updated one.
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
  ids: PLL_IDS,
  caseOf: (r: AlgorithmRecord) => r.pllId,
  presets: (id: PllId) => PRESET_ALGORITHMS[id].map((alg) => splitAuf(alg)),
};

// Lists every PLL's preset algorithms: all of them on a first visit (storage
// key never written), and once the ones a list from before lacks (see
// lib/algorithm-presets.ts). A leading "(U)" / "(U2)" / "(U')" goes to the
// AUF field. An explicit `[]` is treated as an intentional clear and left alone.
// A case whose star was never chosen gets its default star (starDefaultPresets).
export function listPresetAlgorithms(): void {
  if (typeof window === 'undefined') return;
  const now = nowIso();
  const listed = listPresets(readStoredValue(STORAGE_KEY) === null ? null : getSnapshot(), {
    ...PRESETS,
    create: (pllId, { auf, rest }) => ({
      id: newId(), pllId, auf, algorithm: rest, times: [], isStarred: false, createdAt: now, updatedAt: now,
    }),
  });
  const records = enforceStarInvariant(listed ?? getSnapshot());
  const next = starDefaultPresets(records, PRESETS) ?? listed;
  if (next) mutate(() => next);
}

/** Nothing stored yet: the presets are listed a moment after the list is first read (listPresetAlgorithms). */
export const presetsUnlisted = (): boolean => readStoredValue(STORAGE_KEY) === null;
