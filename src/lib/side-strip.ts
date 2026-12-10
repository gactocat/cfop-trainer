// iPhone Duo's side strip: the iOS app's vertical status bar, down one side
// of the screen with the clock and the Dynamic Island. The app's native side
// (TrainerViewController.updateSideStrip) reads its place and where the clock
// and the island end, and sends it again as either changes (a turn, the
// phone opened or folded, Split View, a Live Activity). Null everywhere
// else: other phones, an iPad, an iPhone Duo's inner screen held upright,
// iOS before 27.1, and the website, which never asks.
//
// While there is one, <html> carries data-side-strip (its side), which the
// header's height in globals.css follows (--app-header), and SideStrip.tsx
// sets the header's icons down it.

import { isNativeApp, NativeBridge } from './native';

export type SideStrip = {
  side: 'left' | 'right';
  /** The bar's place across the screen, in CSS pixels. */
  x: number;
  width: number;
  /**
   * Where the buttons go down the bar: the room the clock and the island
   * leave, at the bar's top end or (the outer screen on one side) its foot.
   */
  top: number;
  bottom: number;
};

let strip: SideStrip | null = null;
// Known at once on the website (never one); in the app once it has answered.
let known = false;
const listeners = new Set<() => void>();

export const getSideStrip = () => strip;
export const getSideStripServerSnapshot = (): SideStrip | null => null;
export const isSideStripKnown = () => known;
export function subscribeSideStrip(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function read(value: unknown): SideStrip | null {
  if (!value || typeof value !== 'object') return null;
  const { side, x, width, top, bottom } = value as Record<string, unknown>;
  if ((side !== 'left' && side !== 'right') || [x, width, top, bottom].some((n) => typeof n !== 'number' || !Number.isFinite(n))) return null;
  const strip = { side, x, width, top, bottom } as SideStrip;
  return strip.width > 0 && strip.bottom > strip.top ? strip : null;
}

function apply(value: unknown) {
  const next = read(value);
  const same = next === strip || (next && strip && next.side === strip.side && next.x === strip.x && next.width === strip.width && next.top === strip.top && next.bottom === strip.bottom);
  known = true;
  if (!same) {
    strip = next;
    if (next) document.documentElement.setAttribute('data-side-strip', next.side);
    else document.documentElement.removeAttribute('data-side-strip');
  }
  listeners.forEach((listener) => listener());
}

let started = false;
/** Asks the app for the strip and follows it (once; nothing on the website). */
export function startSideStrip() {
  if (started || typeof window === 'undefined') return;
  started = true;
  if (!isNativeApp()) {
    known = true;
    listeners.forEach((listener) => listener());
    return;
  }
  void NativeBridge.addListener('sideStrip', (event) => apply(event.strip)).catch(() => {});
  // An app from before the strip has no such call: none, as on any phone.
  NativeBridge.sideStrip().then((event) => apply(event.strip), () => apply(null));
}
