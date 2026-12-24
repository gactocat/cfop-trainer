import { canWriteData, readStoredValue, subscribeData, writeStoredValue } from '@/lib/persistence';

// The same cached useSyncExternalStore contract for all practice stores.
// Decoders retain each practice's persisted schema and legacy migrations.
export function createLocalStore<T>(
  storageKey: string,
  empty: T,
  decode: (raw: unknown) => T,
  options: {
    missing?: () => T;
    encode?: (value: T) => unknown;
    normalize?: (value: T) => T;
  } = {},
) {
  let cached: T | null = null;
  /** The stored text `cached` was read from or written as. */
  let from: string | null = null;
  const listeners = new Set<() => void>();
  const encoded = (value: T) => JSON.stringify(options.encode ? options.encode(value) : value);
  subscribeData(() => {
    const before = cached;
    if (before !== null) {
      const text = readText();
      if (text !== null && text === from) return;
      cached = null;
      // The same content keeps its identity, so what depends on it does not begin again.
      if (text !== null && from !== null) { const next = getSnapshot(); if (encoded(next) === encoded(before)) cached = before; }
      if (cached === before) return;
    }
    listeners.forEach((listener) => listener());
  });
  const readText = () => { try { return readStoredValue(storageKey); } catch { return null; } };
  const read = (): T => {
    try {
      const raw = readStoredValue(storageKey);
      from = raw;
      return raw === null ? (options.missing?.() ?? empty) : decode(JSON.parse(raw));
    } catch {
      return options.missing?.() ?? empty;
    }
  };
  const getSnapshot = (): T => {
    if (typeof window === 'undefined') return empty;
    if (cached === null) cached = read();
    return cached;
  };
  const mutate = (updater: (prev: T) => T): void => {
    if (!canWriteData()) throw new Error('Storage is read-only');
    const prev = getSnapshot();
    const updated = updater(prev);
    const next = options.normalize ? options.normalize(updated) : updated;
    if (next === prev) return;
    if (typeof window !== 'undefined') {
      writeStoredValue(storageKey, encoded(next));
      from = readText();
    }
    cached = next;
    listeners.forEach((listener) => listener());
  };
  return {
    getSnapshot,
    getServerSnapshot: () => empty,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    mutate,
    // Tells the listeners of a change kept beside the stored value.
    notify: () => listeners.forEach((listener) => listener()),
  };
}
