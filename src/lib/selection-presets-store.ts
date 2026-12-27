import { BUILT_IN_NAMES, isBuiltIn } from '@/lib/case-labels';
import { createLocalStore } from '@/lib/local-store';

// A list's labels, one store per practice (PLL, OLL, F2L), under the keys
// the saved selections always had: a record is a label and the cases that
// have it, changed one by one. Learning and Learned are records too, with ids
// of their own, written once they have a case (docs/case-labels.md).

export interface SelectionPreset<Id extends string> {
  id: string;
  name: string;
  ids: Id[];
  createdAt: string;
  /** Its look (LABEL_COLORS, LABEL_ICONS). Absent: saved before labels had one, or by an older version, which drops it. */
  color?: string;
  icon?: string;
}

export interface SelectionPresetsStore<Id extends string> {
  getSnapshot: () => SelectionPreset<Id>[];
  getServerSnapshot: () => SelectionPreset<Id>[];
  subscribe: (listener: () => void) => () => void;
  /** A new label. One already under the name takes the cases and the look instead. */
  save: (name: string, ids: Iterable<Id>, look?: LabelLook) => SelectionPreset<Id>;
  /** A label's name and look; its cases stay. */
  edit: (labelId: string, name: string, look: LabelLook) => void;
  /** Gives cases a label, or takes it off them. No other label changes. */
  put: (labelId: string, ids: Iterable<Id>, within: boolean) => void;
  remove: (labelId: string) => void;
}
export interface LabelLook { color: string; icon: string }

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

  const store = createLocalStore<SelectionPreset<Id>[]>(storageKey, EMPTY, (raw) =>
    Array.isArray(raw) ? raw.map(normalize).filter((p): p is SelectionPreset<Id> => p !== null) : EMPTY,
  );
  const { getSnapshot } = store;
  const write = (next: SelectionPreset<Id>[]) => store.mutate(() => next);
  return {
    ...store,
    save: (name, ids, look) => {
      const trimmed = name.trim();
      const prev = getSnapshot();
      const existing = prev.find((p) => p.name === trimmed && !isBuiltIn(p.id));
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
    edit: (labelId, name, look) => {
      const trimmed = name.trim();
      const prev = getSnapshot();
      if (!trimmed || isBuiltIn(labelId) || !prev.some((p) => p.id === labelId)) return;
      write(prev.map((p) => (p.id === labelId ? { ...p, name: trimmed, ...look } : p)));
    },
    put: (labelId, ids, within) => {
      const cases = [...new Set(ids)];
      const prev = getSnapshot();
      const label = prev.find((p) => p.id === labelId);
      if (!label) {
        // A built-in one's first case. An own one deleted in another tab stays deleted.
        if (within && isBuiltIn(labelId) && cases.length > 0) write([...prev, { id: labelId, name: BUILT_IN_NAMES[labelId], ids: cases, createdAt: new Date().toISOString() }]);
        return;
      }
      const next = within ? [...label.ids, ...cases.filter((id) => !label.ids.includes(id))] : label.ids.filter((id) => !cases.includes(id));
      if (next.length !== label.ids.length) write(prev.map((p) => (p === label ? { ...p, ids: next } : p)));
    },
    remove: (labelId) => {
      const prev = getSnapshot();
      if (isBuiltIn(labelId) || !prev.some((p) => p.id === labelId)) return;
      write(prev.filter((p) => p.id !== labelId));
    },
  };
}
