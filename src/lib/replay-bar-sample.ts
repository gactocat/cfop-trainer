// MOCK-UP ONLY: which look of the replay's line is shown, kept on the device so every solve's page follows it.
import type { ReplayBarLook } from '@/components/ReplayControls';

const KEY = 'cfop:sample-replay-bar:v1';
export const LOOK_CHOICES: readonly ReplayBarLook[] = ['now', 'a', 'b', 'c', 'd'];
const FIRST: ReplayBarLook = 'a';
const listeners = new Set<() => void>();
let value: ReplayBarLook | null = null;

export function getLook(): ReplayBarLook {
  if (value === null) {
    let stored: string | null = null;
    try { stored = localStorage.getItem(KEY); } catch { /* not readable: the first */ }
    value = LOOK_CHOICES.find((look) => look === stored) ?? FIRST;
  }
  return value;
}
export const getServerLook = () => FIRST;

export function setLook(look: ReplayBarLook) {
  value = look;
  try { localStorage.setItem(KEY, look); } catch { /* kept for this visit */ }
  for (const listener of listeners) listener();
}

export function subscribeLook(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
