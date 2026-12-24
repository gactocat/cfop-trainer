// Whether a user's device solves go into their account, kept on this device
// per user. The first sign-in's import choice (persistence.ts) sets it, so
// choosing to import device data there brings the solves in too. Beside it,
// how far looking back for solves that older versions left on the device has
// come (lookBack in solve-library.ts).

import type { ImportDecision, LeftNote } from '@/lib/solve/solve-library';

export const SOLVE_IMPORT_KEY = 'cfop:solve-import:v1';
export const LEFT_SOLVES_KEY = 'cfop:left-solves:v1';

/** `until`: when a version that looks back first ran here; what older ones left is from before it. */
interface LeftNotes {
  until?: string;
  /** Per user, when importing was chosen at the first sign-in. */
  chosen?: Record<string, string>;
  solves?: Record<string, LeftNote>;
  practice?: Record<string, LeftNote>;
}

export function readLeftNotes(): LeftNotes {
  try {
    return (JSON.parse(window.localStorage.getItem(LEFT_SOLVES_KEY) ?? 'null') as LeftNotes | null) ?? {};
  } catch {
    return {};
  }
}

function editLeftNotes(edit: (notes: LeftNotes) => LeftNotes) {
  try { window.localStorage.setItem(LEFT_SOLVES_KEY, JSON.stringify(edit(readLeftNotes()))); } catch { /* blocked storage: looked for again next time */ }
}

export function writeLeftNote(kind: 'solves' | 'practice', userId: string, note: LeftNote) {
  editLeftNotes((notes) => ({ ...notes, [kind]: { ...notes[kind], [userId]: note } }));
}

/** Note the first run here, before this version keeps any solve. */
export function noteFirstRun(now = new Date()) {
  if (!readLeftNotes().until) editLeftNotes((notes) => ({ ...notes, until: now.toISOString() }));
}

export function rememberSolveImport(userId: string, decision: ImportDecision) {
  if (typeof window === 'undefined') return;
  // Answered for all the device has: nothing left behind to ask about besides.
  editLeftNotes((notes) => ({
    ...notes,
    solves: { ...notes.solves, [userId]: { ids: [] } },
    ...(decision === 'wanted' ? { chosen: { ...notes.chosen, [userId]: new Date().toISOString() } } : {}),
  }));
  try {
    const all = JSON.parse(window.localStorage.getItem(SOLVE_IMPORT_KEY) ?? '{}') as Record<string, ImportDecision>;
    // An import already made stays made.
    if (all[userId] === 'imported' && decision !== 'imported') return;
    all[userId] = decision;
    window.localStorage.setItem(SOLVE_IMPORT_KEY, JSON.stringify(all));
  } catch { /* blocked storage: the offer shows again next time */ }
}
