// How the solve records list is shown: its order (newest first, or fastest
// first) and whether it shows only favourites. One choice for every kind of
// solve, kept on this device only, like the practice options: it is how
// this screen is looked at, not data, so it never enters the account.
const STORAGE_KEY = 'cfop:solve-records-view:v1';

export type SolveRecordsOrder = 'date' | 'time';

export interface SolveRecordsView {
  order: SolveRecordsOrder;
  favoritesOnly: boolean;
}

const DEFAULTS: SolveRecordsView = { order: 'date', favoritesOnly: false };

let cached: SolveRecordsView | null = null;
const listeners = new Set<() => void>();

export function getSnapshot(): SolveRecordsView {
  if (typeof window === 'undefined') return DEFAULTS;
  if (cached === null) {
    try {
      const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<SolveRecordsView> | null;
      cached = { order: raw?.order === 'time' ? 'time' : 'date', favoritesOnly: raw?.favoritesOnly === true };
    } catch {
      cached = DEFAULTS;
    }
  }
  return cached;
}
export const getServerSnapshot = () => DEFAULTS;
export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function setSolveRecordsView(patch: Partial<SolveRecordsView>) {
  cached = { ...getSnapshot(), ...patch };
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cached)); } catch { /* Kept for this visit only. */ }
  listeners.forEach((listener) => listener());
}
