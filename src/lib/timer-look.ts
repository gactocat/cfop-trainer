// A trial on this branch only, not for main: how the last row of a result in the digits' look stands. `a`: the
// date, Next in the middle and Share at the end; `b`: Share and Next side by side, the date under them; `c`: Share
// in the panel's head. Chosen on the screen (TimerLookSwitch) and kept on the device. `ring`, the timer with its
// round button, is not offered: it is there to be measured against.

export const TIMER_LOOKS = ['a', 'b', 'c', 'ring'] as const;
export type TimerLook = (typeof TIMER_LOOKS)[number];

const KEY = 'cfop:timer-last-row';
const listeners = new Set<() => void>();
let look: TimerLook | null = null;

export const getServerSnapshot = (): TimerLook => 'a';
export function getSnapshot(): TimerLook {
  if (look === null) {
    try {
      look = TIMER_LOOKS.find((name) => name === localStorage.getItem(KEY)) ?? 'a';
    } catch {
      look = 'a';
    }
  }
  return look;
}
export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function setTimerLook(next: TimerLook) {
  look = next;
  try {
    localStorage.setItem(KEY, next);
  } catch { /* kept for this visit alone */ }
  listeners.forEach((listener) => listener());
}
