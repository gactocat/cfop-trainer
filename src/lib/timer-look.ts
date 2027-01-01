// A trial on this branch only, not for main: which look the timer has, its round button (`ring`) or the
// digits alone, with a result's +2 and DNF under the time (`digits`) or at the edge, Next across from them
// (`edges`). Chosen on the screen (TimerLookSwitch) and kept on the device.

export const TIMER_LOOKS = ['digits', 'ring', 'edges'] as const;
export type TimerLook = (typeof TIMER_LOOKS)[number];

const KEY = 'cfop:timer-look';
const listeners = new Set<() => void>();
let look: TimerLook | null = null;

export const getServerSnapshot = (): TimerLook => 'digits';
export function getSnapshot(): TimerLook {
  if (look === null) {
    try {
      look = TIMER_LOOKS.find((name) => name === localStorage.getItem(KEY)) ?? 'digits';
    } catch {
      look = 'digits';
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
