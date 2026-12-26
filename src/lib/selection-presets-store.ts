import { isStatusSet, LEARNED, LEARNING, STATUS_NAMES } from '@/lib/case-sets';
import { createLocalStore } from '@/lib/local-store';

// A list's sets of cases, one store per practice (PLL, OLL, F2L), under the
// keys the saved selections always had: a record is a set, live, its cases
// changed one by one. Learning and Learned are records too, with ids of
// their own, written once they have a case (docs/case-sets.md).

export interface SelectionPreset<Id extends string> {
  id: string;
  name: string;
  ids: Id[];
  createdAt: string;
  /** Its look (SET_COLORS, SET_ICONS). Absent: saved before sets had one, or by an older version, which drops it. */
  color?: string;
  icon?: string;
}

export interface SelectionPresetsStore<Id extends string> {
  getSnapshot: () => SelectionPreset<Id>[];
  getServerSnapshot: () => SelectionPreset<Id>[];
  subscribe: (listener: () => void) => () => void;
  /** A new set. One already under the name takes the cases and the look instead. */
  save: (name: string, ids: Iterable<Id>, look?: SetLook) => SelectionPreset<Id>;
  /** A set's name and look; its cases stay. */
  edit: (setId: string, name: string, look: SetLook) => void;
  /** Puts cases in a set, or takes them out. In Learning or Learned, they leave the other. */
  put: (setId: string, ids: Iterable<Id>, within: boolean) => void;
  remove: (setId: string) => void;
  /** Every set at once (the prototype's example). */
  replaceAll: (sets: SelectionPreset<Id>[]) => void;
}
export interface SetLook { color: string; icon: string }

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function createSelectionPresetsStore<Id extends string>(
  storageKey: string,
  isValidId: (value: unknown) => value is Id,
): SelectionPresetsStore<Id> {
  const EMPTY: SelectionPreset<Id>[] = [];

  // Fields this version does not know stay, so a newer one's are not lost here.
  const normalize = (raw: unknown): SelectionPreset<Id> | null => {
    if (typeof raw !== 'object' || raw === null) return null;
    const p = raw as Partial<SelectionPreset<Id>>;
    if (typeof p.id !== 'string' || typeof p.name !== 'string' || !Array.isArray(p.ids)) return null;
    return {
      ...p,
      id: p.id,
      name: p.name,
      ids: [...new Set(p.ids.filter(isValidId))],
      createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date(0).toISOString(),
    };
  };
  // An older version, which knows no built-in sets, may have left a case in both: it is Learned.
  const apart = (sets: SelectionPreset<Id>[]) => {
    const learned = new Set(sets.find((set) => set.id === LEARNED)?.ids);
    return sets.map((set) => (set.id === LEARNING && set.ids.some((id) => learned.has(id)) ? { ...set, ids: set.ids.filter((id) => !learned.has(id)) } : set));
  };

  const store = createLocalStore<SelectionPreset<Id>[]>(storageKey, EMPTY, (raw) =>
    Array.isArray(raw) ? apart(raw.map(normalize).filter((p): p is SelectionPreset<Id> => p !== null)) : EMPTY,
  );
  const { getSnapshot } = store;
  const write = (next: SelectionPreset<Id>[]) => store.mutate(() => next);
  return {
    ...store,
    save: (name, ids, look) => {
      const trimmed = name.trim();
      const prev = getSnapshot();
      const existing = prev.find((p) => p.name === trimmed && !isStatusSet(p.id));
      const preset: SelectionPreset<Id> = {
        ...existing,
        id: existing?.id ?? newId(),
        name: trimmed,
        ids: [...new Set(ids)],
        createdAt: existing?.createdAt ?? new Date().toISOString(),
        ...look,
      };
      write(existing ? prev.map((p) => (p.id === preset.id ? preset : p)) : [...prev, preset]);
      return preset;
    },
    edit: (setId, name, look) => {
      const trimmed = name.trim();
      const prev = getSnapshot();
      if (!trimmed || isStatusSet(setId) || !prev.some((p) => p.id === setId)) return;
      write(prev.map((p) => (p.id === setId ? { ...p, name: trimmed, ...look } : p)));
    },
    put: (setId, ids, within) => {
      const cases = [...new Set(ids)];
      const prev = getSnapshot();
      const add = (list: Id[]) => [...list, ...cases.filter((id) => !list.includes(id))];
      const drop = (list: Id[]) => (list.some((id) => cases.includes(id)) ? list.filter((id) => !cases.includes(id)) : list);
      const other = !within || !isStatusSet(setId) ? null : setId === LEARNING ? LEARNED : LEARNING;
      const next = prev.map((p) => {
        const list = p.id === setId ? (within ? add(p.ids) : drop(p.ids)) : p.id === other ? drop(p.ids) : p.ids;
        return list.length === p.ids.length ? p : { ...p, ids: list };
      });
      if (within && isStatusSet(setId) && !prev.some((p) => p.id === setId)) {
        next.push({ id: setId, name: STATUS_NAMES[setId], ids: cases, createdAt: new Date().toISOString() });
      }
      if (next.length !== prev.length || next.some((p, i) => p !== prev[i])) write(next);
    },
    remove: (setId) => {
      const prev = getSnapshot();
      if (isStatusSet(setId) || !prev.some((p) => p.id === setId)) return;
      write(prev.filter((p) => p.id !== setId));
    },
    replaceAll: write,
  };
}
