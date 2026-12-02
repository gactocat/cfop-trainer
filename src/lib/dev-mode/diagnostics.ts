// What the app did behind the screen, for developer notes: events that fix
// something without a word to the person using it (a cube drawn again, the
// scramble worker started again), and the state of the screen a note is
// written on. Events are kept only while developer mode is on, in
// localStorage (so a note written after a reload still has them) and the
// console; nobody else sees or keeps anything.
//
// A screen registers what it would tell a developer (registerNoteContext),
// read when a note is begun (DevNoteLayer), so a note on an empty cube says
// which case, settings and cube it was.

import { getDevModeSnapshot } from '@/lib/dev-mode/dev-mode-settings';
import { playerHealth } from '@/lib/player-watch';

export interface DiagnosticEvent {
  /** ISO time. */
  at: string;
  /** What happened, e.g. `cube-redrawn`. */
  kind: string;
  page: string;
  detail: Record<string, unknown>;
}

export const DIAGNOSTICS_KEY = 'cfop:diagnostics:v1';
/** Events kept, newest last. */
const KEPT = 30;
/** Events a note carries, newest last. */
const IN_NOTE = 10;

function readEvents(): DiagnosticEvent[] {
  try {
    const raw = window.localStorage.getItem(DIAGNOSTICS_KEY);
    const value: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(value) ? (value as DiagnosticEvent[]) : [];
  } catch {
    return [];
  }
}

/** Keep an event, in developer mode only. */
export function noteDiagnostic(kind: string, detail: Record<string, unknown> = {}): void {
  if (typeof window === 'undefined' || !getDevModeSnapshot()) return;
  const event: DiagnosticEvent = { at: new Date().toISOString(), kind, page: window.location.pathname, detail };
  console.warn(`[diagnostic] ${kind}`, detail);
  try {
    window.localStorage.setItem(DIAGNOSTICS_KEY, JSON.stringify([...readEvents(), event].slice(-KEPT)));
  } catch { /* the console has it */ }
}

const contexts = new Map<string, () => unknown>();

/** What a screen tells a note written while it is shown; returns the way to stop. */
export function registerNoteContext(name: string, read: () => unknown): () => void {
  contexts.set(name, read);
  return () => { if (contexts.get(name) === read) contexts.delete(name); };
}

/** The screens' state and the latest events, for a note (developer mode). */
export function readNoteContext(): { screen: Record<string, unknown>; events: DiagnosticEvent[] } {
  const screen: Record<string, unknown> = {};
  for (const [name, read] of contexts) {
    try {
      screen[name] = read();
    } catch (error) {
      screen[name] = { error: String(error) };
    }
  }
  return { screen, events: readEvents().slice(-IN_NOTE) };
}

/** What a note keeps of the context, at most (the note's target is limited to 16 KiB in all). */
const CONTEXT_CHARS = 9000;

export interface NoteContext {
  screen: Record<string, unknown>;
  /** Every cubing.js player on the page: its mark, size and whether it shows its cube (player-watch.ts). */
  players: { ui: string | null; size: [number, number]; drawn: boolean | null; reason: string }[];
  events: DiagnosticEvent[];
  /** Set when the context was cut down to fit. */
  cut?: true;
}

/** The context a note keeps, as the screen is now. */
export async function collectNoteContext(): Promise<NoteContext> {
  const { screen, events } = readNoteContext();
  const players = await Promise.all([...document.querySelectorAll('twisty-player')].map(async (player) => {
    const rect = player.getBoundingClientRect();
    const health = await playerHealth(player as HTMLElement).catch((error) => ({ drawn: null, reason: String(error) }));
    return {
      ui: player.closest('[data-ui]')?.getAttribute('data-ui') ?? null,
      size: [Math.round(rect.width), Math.round(rect.height)] as [number, number],
      drawn: health.drawn,
      reason: health.reason,
    };
  }));
  let context: NoteContext = { screen, players, events };
  // Fewer events first, then the players and the screen as text cut short.
  while (JSON.stringify(context).length > CONTEXT_CHARS && context.events.length > 0) {
    context = { ...context, events: context.events.slice(1), cut: true };
  }
  if (JSON.stringify(context).length > CONTEXT_CHARS) {
    context = { screen: { text: JSON.stringify(screen).slice(0, CONTEXT_CHARS / 2) }, players: players.slice(0, 8), events: [], cut: true };
  }
  return context;
}
