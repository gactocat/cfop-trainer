// Times as the screen shows them. Developer mode can show every time scaled
// (50 to 150 %, for screenshots; dev-mode-settings.ts): every time the app
// writes or draws goes through here, so a screen cannot miss it. Only what
// is shown changes; records, links and posts keep the times measured.
//
// The scale is 1 on the server, in workers and in scripts, and on the
// client until DevMode sets it after hydration, so the first render matches
// the prerendered page. A share image's payload is scaled on the device
// before the server draws it (share-image/shown.ts).
//
// Components re-render when it changes through useT, which every screen
// that writes a time uses.

let scale = 1;
const listeners = new Set<() => void>();

/** The scale times are shown at: 1, or developer mode's choice. */
export const getShownScale = () => scale;
export const getShownScaleServer = () => 1;

export function subscribeShownScale(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Set by DevMode only. */
export function setShownScale(next: number) {
  const value = Number.isFinite(next) && next > 0 ? next : 1;
  if (value === scale) return;
  scale = value;
  listeners.forEach((listener) => listener());
}

/** A time in ms as shown (a DNF's Infinity stays one). */
export const shownMs = (ms: number): number => ms * scale;
/** A time in seconds as shown. */
export const shownSeconds = (seconds: number): number => seconds * scale;
/** Moves per second as shown: the moves over the time shown. */
export const shownTps = (tps: number): number => tps / scale;
/** A replay's pace, so it takes the time shown: the clock and the cube keep together. */
export const shownPace = (speed: number): number => speed / scale;

/** TPS as the app writes it, to the hundredth; `none` for none. */
export function formatTps(tps: number | null | undefined, none = '-'): string {
  return tps == null || !Number.isFinite(tps) ? none : shownTps(tps).toFixed(2);
}
