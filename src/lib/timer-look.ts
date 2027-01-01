// A trial on this branch only, not for main: how +2 and DNF are set on a solve timed by hand, just made. `1`: a flag
// at the digits' upper right that opens the choice; `2`: the choice itself under the averages. Chosen on the screen
// (TimerLookSwitch) and kept on the device.

export const TIMER_LOOKS = ['1', '2'] as const;
export type TimerLook = (typeof TIMER_LOOKS)[number];

const KEY = 'cfop:timer-penalty';
const listeners = new Set<() => void>();
let look: TimerLook | null = null;

export const getServerSnapshot = (): TimerLook => '1';
export function getSnapshot(): TimerLook {
  if (look === null) {
    try {
      look = TIMER_LOOKS.find((name) => name === localStorage.getItem(KEY)) ?? '1';
    } catch {
      look = '1';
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
