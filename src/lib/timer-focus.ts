// While the timer is held or running, everything but the timer steps aside
// (the practice's title bar and options too, and the footer and the page's
// header icons through an attribute on <html>; the header's back button and
// title stay), so the solver sees little else.
// Set by useHoldTimer and the smart cube solve, read where those parts are.

let focused = false;
const listeners = new Set<() => void>();

export const getTimerFocus = () => focused;
export const getTimerFocusServerSnapshot = () => false;
export function subscribeTimerFocus(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function setTimerFocus(value: boolean) {
  if (value === focused) return;
  focused = value;
  if (typeof document !== 'undefined') document.documentElement.toggleAttribute('data-timer-focus', value);
  listeners.forEach((listener) => listener());
}
