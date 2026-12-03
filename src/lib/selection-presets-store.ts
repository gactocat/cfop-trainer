import { createLocalStore } from '@/lib/local-store';

// Named sets of cases for the random trainer ("saved selections"), one store
// per practice (PLL, F2L). Same shape as the other localStorage stores, built
// by a factory because the two practices only differ in id type and key.

export interface SelectionPreset<Id extends string> {
  id: string;
  name: string;
  ids: Id[];
  createdAt: string;
}

export interface SelectionPresetsStore<Id extends string> {
  getSnapshot: () => SelectionPreset<Id>[];
  getServerSnapshot: () => SelectionPreset<Id>[];
  subscribe: (listener: () => void) => () => void;
  // Saves the set under `name`; a set with the same name is replaced.
  save: (name: string, ids: Iterable<Id>) => SelectionPreset<Id>;
  // Gives the set `presetId` this name and these cases. Another set already
  // under the name is replaced by it.
  update: (presetId: string, name: string, ids: Iterable<Id>) => void;
  remove: (presetId: string) => void;
  // The set last loaded or saved on this list, which later changes to the
  // selection belong to. Kept in memory for the visit, not saved: after a
  // reload the set whose cases are the selection takes its place.
  getCurrent: () => string | null;
  getServerCurrent: () => string | null;
  setCurrent: (presetId: string | null) => void;
}

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function createSelectionPresetsStore<Id extends string>(
  storageKey: string,
  isValidId: (value: unknown) => value is Id,
): SelectionPresetsStore<Id> {
  const EMPTY: SelectionPreset<Id>[] = [];

  const normalize = (raw: unknown): SelectionPreset<Id> | null => {
    if (typeof raw !== 'object' || raw === null) return null;
    const p = raw as Partial<SelectionPreset<Id>>;
    if (typeof p.id !== 'string' || typeof p.name !== 'string' || !Array.isArray(p.ids)) return null;
    return {
      id: p.id,
      name: p.name,
      ids: p.ids.filter(isValidId),
      createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date(0).toISOString(),
    };
  };

  const store = createLocalStore<SelectionPreset<Id>[]>(storageKey, EMPTY, (raw) =>
    Array.isArray(raw) ? raw.map(normalize).filter((p): p is SelectionPreset<Id> => p !== null) : EMPTY,
  );
  const { getSnapshot } = store;
  const write = (next: SelectionPreset<Id>[]) => store.mutate(() => next);
  let current: string | null = null;
  const setCurrent = (presetId: string | null) => {
    if (presetId === current) return;
    current = presetId;
    store.notify();
  };
  return {
    ...store,
    save: (name, ids) => {
      const trimmed = name.trim();
      const prev = getSnapshot();
      const existing = prev.find((p) => p.name === trimmed);
      const preset: SelectionPreset<Id> = {
        id: existing?.id ?? newId(),
        name: trimmed,
        ids: [...new Set(ids)],
        createdAt: existing?.createdAt ?? new Date().toISOString(),
      };
      write(existing ? prev.map((p) => (p.id === preset.id ? preset : p)) : [...prev, preset]);
      setCurrent(preset.id);
      return preset;
    },
    update: (presetId, name, ids) => {
      const trimmed = name.trim();
      const prev = getSnapshot();
      if (!trimmed || !prev.some((p) => p.id === presetId)) return;
      write(prev
        .filter((p) => p.id === presetId || p.name !== trimmed)
        .map((p) => (p.id === presetId ? { ...p, name: trimmed, ids: [...new Set(ids)] } : p)));
      setCurrent(presetId);
    },
    remove: (presetId) => {
      const prev = getSnapshot();
      if (!prev.some((p) => p.id === presetId)) return;
      write(prev.filter((p) => p.id !== presetId));
      if (current === presetId) setCurrent(null);
    },
    getCurrent: () => current,
    getServerCurrent: () => null,
    setCurrent,
  };
}
