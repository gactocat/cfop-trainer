// Times as the screen shows them. Developer mode can show times scaled for
// screenshots (dev-mode-settings.ts): recognition at one percent (50 to
// 150) and execution at another. Every time the app writes or draws goes
// through here, so a screen cannot miss it. Records keep the times
// measured; links and posts carry the times shown (solve/shown-link.ts).
//
// The formatters scale every time by Exec's percent: a time that is not
// split (a hand-timed solve, practice without recognition) counts as
// execution. A recognition time is handed to them already in Exec's terms
// (`recogInExec`, its time times Recog's percent over Exec's), or with the
// formatters' `recog` option. A cube solve's record is shown with each
// stage's recognition so stretched (solve/shown-solve.ts), so its stages,
// its time (their sum), the recognition's share, TPS, averages and replays
// all follow from it.
//
// The scales are 1 on the server, in workers and in scripts, and on the
// client until DevMode sets them after hydration, so the first render
// matches the prerendered page. A share image's payload is scaled on the
// device before the server draws it (share-image/shown.ts).
//
// Components re-render when they change through useT, which every screen
// that writes a time uses.

export interface ShownScales {
  recog: number;
  exec: number;
}

const ONE: ShownScales = { recog: 1, exec: 1 };
let scales: ShownScales = ONE;
const listeners = new Set<() => void>();

/** The scales times are shown at: 1 and 1, or developer mode's choice. The same object until they change. */
export const getShownScales = (): ShownScales => scales;
export const getShownScalesServer = (): ShownScales => ONE;

export function subscribeShownScales(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const valid = (value: number) => (Number.isFinite(value) && value > 0 ? value : 1);

/** Set by DevMode only. */
export function setShownScales(next: ShownScales) {
  const recog = valid(next.recog);
  const exec = valid(next.exec);
  if (recog === scales.recog && exec === scales.exec) return;
  scales = recog === 1 && exec === 1 ? ONE : { recog, exec };
  listeners.forEach((listener) => listener());
}

/** A time in ms as shown, as execution (a DNF's Infinity stays one). */
export const shownMs = (ms: number): number => ms * scales.exec;
/** A recognition time in ms as shown. */
export const shownRecogMs = (ms: number): number => ms * scales.recog;
/** A time in seconds as shown, as execution. */
export const shownSeconds = (seconds: number): number => seconds * scales.exec;
/** Moves per second of execution as shown: the moves over the time shown. */
export const shownTps = (tps: number): number => tps / scales.exec;
/** A replay's pace, so its execution takes the time shown: the clock and the cube keep together. */
export const shownPace = (speed: number): number => speed / scales.exec;
/** How much longer recognition is in the time handed to the formatters: Recog's scale over Exec's. */
export const recogStretch = (): number => scales.recog / scales.exec;
/** A recognition time in Exec's terms, for the formatters (which scale by Exec's). */
export const recogInExec = (ms: number): number => ms * recogStretch();

/** TPS as the app writes it, to the hundredth; `none` for none. */
export function formatTps(tps: number | null | undefined, none = '-'): string {
  return tps == null || !Number.isFinite(tps) ? none : shownTps(tps).toFixed(2);
}
