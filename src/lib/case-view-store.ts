import type { Practice } from '@/types/practice';

// What each list shows (docs/case-labels.md): a label's cases, by its id, or
// every case (ALL_CASES); nothing noted: the selected cases, or every case
// while there are none (all of them, until some are left out). Where one
// looks, not what one has, so it is kept on this device only, never in the
// account.

export const ALL_CASES = 'all';
export const VIEW_KEY = 'cfop:case-view:v1';
export type CaseViews = Readonly<Partial<Record<Practice, string>>>;
const NONE: CaseViews = {};
let views: CaseViews | null = null;
const listeners = new Set<() => void>();

function read(): CaseViews {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(VIEW_KEY) ?? 'null');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as CaseViews : NONE;
  } catch { return NONE; }
}
export const getCaseViews = (): CaseViews => (typeof window === 'undefined' ? NONE : views ??= read());
export const getServerCaseViews = (): CaseViews => NONE;

export function setCaseView(practice: Practice, view: string | null): void {
  const now = getCaseViews();
  if ((now[practice] ?? null) === view) return;
  const next = { ...now };
  if (view === null) delete next[practice];
  else next[practice] = view;
  views = next;
  try { localStorage.setItem(VIEW_KEY, JSON.stringify(next)); } catch { /* For this visit only. */ }
  listeners.forEach((listener) => listener());
}

function fromAnotherTab(event: StorageEvent) {
  if (event.key !== VIEW_KEY && event.key !== null) return;
  views = null;
  listeners.forEach((listener) => listener());
}
export function subscribeCaseViews(listener: () => void): () => void {
  if (listeners.size === 0) window.addEventListener('storage', fromAnotherTab);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('storage', fromAnotherTab);
  };
}
