// What a press looks like: while a finger or the mouse is down on something
// that acts, it carries `data-pressed`, and globals.css draws it a step
// darker (a step lighter in dark), dimmed (`press-dim`, words alone) or a
// little smaller too (`press-shrink`, a tile, a case's card, a record's row).
//
// CSS :active cannot do this on a phone: WebKit sets it the moment a finger
// lands, so a row lights up under a finger that only meant to scroll. Here a
// touch waits a moment first (as iOS's own lists do) and gives up as soon as
// the finger moves or the page scrolls; a tap still shows the press for a
// moment at least, after it lifts. The mouse presses at once. A link whose page
// has to come from the network stays pressed until it has (lib/move-under-way.ts).
//
// Opt-outs and redirections, all in markup:
// - `press-none` (class): never shows a press.
// - `data-press-face` on a descendant: the press is drawn there (a button
//   whose drawn chip is inside a larger touch area).
// - `data-press-up` on the control: the press is drawn on its nearest
//   `data-press-face` ancestor (a row a stretched button covers).

import { pressedElement } from './page-motion';
import { controlAt, drawPress, erasePress, faceOf } from './pressed-look';

/** How long a touch rests before it shows, so a scroll's start does not (iOS waits about 150 ms). */
const TOUCH_DELAY_MS = 90;
/** The least a touch's press shows, lifted or not, so it never blinks. */
const TAP_SHOW_MS = 110;
/** How far a finger may drift and still press (px). */
const SLOP = 8;
/** A touch this soon after a scroll only stops the scroll; it does not press. */
const AFTER_SCROLL_MS = 120;

interface Press {
  face: Element;
  control: Element;
  pointerId: number;
  touch: boolean;
  x: number;
  y: number;
  shown: boolean;
  /** When the press was first drawn. */
  shownAt: number;
  timer: number | null;
}

let press: Press | null = null;
let lastScroll = 0;
let lingering: { face: Element; timer: number } | null = null;

function clearLingering() {
  if (!lingering) return;
  window.clearTimeout(lingering.timer);
  erasePress(lingering.face);
  lingering = null;
}

function show(p: Press) {
  if (p.timer !== null) window.clearTimeout(p.timer);
  p.timer = null;
  p.shown = true;
  p.shownAt = performance.now();
  drawPress(p.face);
}

function end(lift: boolean) {
  const p = press;
  if (!p) return;
  press = null;
  const waiting = p.timer !== null;
  if (p.timer !== null) window.clearTimeout(p.timer);
  // A tap that lifted before its wait, or just after the press showed: it
  // shows (on) until it has been seen for TAP_SHOW_MS, so it never blinks.
  const left = waiting ? TAP_SHOW_MS : TAP_SHOW_MS - (performance.now() - p.shownAt);
  if (lift && p.touch && (waiting || p.shown) && left > 0 && p.face.isConnected) {
    clearLingering();
    const face = p.face;
    drawPress(face);
    lingering = { face, timer: window.setTimeout(() => { erasePress(face); lingering = null; }, left) };
    return;
  }
  if (p.shown) erasePress(p.face);
}

function onPointerDown(event: PointerEvent) {
  end(false);
  if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
  const touch = event.pointerType !== 'mouse';
  if (touch && performance.now() - lastScroll < AFTER_SCROLL_MS) return;
  const control = controlAt(pressedElement(event));
  if (!control) return;
  clearLingering();
  press = { face: faceOf(control), control, pointerId: event.pointerId, touch, x: event.clientX, y: event.clientY, shown: false, shownAt: 0, timer: null };
  if (touch) {
    const p = press;
    p.timer = window.setTimeout(() => { if (press === p) show(p); }, TOUCH_DELAY_MS);
  } else {
    show(press);
  }
}

function onPointerMove(event: PointerEvent) {
  const p = press;
  if (!p || event.pointerId !== p.pointerId) return;
  if (p.touch) {
    if (Math.hypot(event.clientX - p.x, event.clientY - p.y) > SLOP) end(false);
    return;
  }
  // The mouse let off the control: no press until it comes back, as a button does.
  const box = p.control.getBoundingClientRect();
  const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
  if (inside !== p.shown) {
    p.shown = inside;
    if (inside) drawPress(p.face);
    else erasePress(p.face);
  }
}

function onPointerUp(event: PointerEvent) {
  if (press && event.pointerId === press.pointerId) end(true);
}

function onCancel() {
  end(false);
}

function onScroll() {
  lastScroll = performance.now();
  if (press?.touch) end(false);
}

/** Starts drawing presses; returns its stop. Once, from the root layout. */
export function startPressFeedback(): () => void {
  const capture = { capture: true, passive: true } as const;
  document.addEventListener('pointerdown', onPointerDown, capture);
  document.addEventListener('pointermove', onPointerMove, capture);
  document.addEventListener('pointerup', onPointerUp, capture);
  document.addEventListener('pointercancel', onCancel, capture);
  document.addEventListener('scroll', onScroll, capture);
  window.addEventListener('blur', onCancel);
  return () => {
    end(false);
    clearLingering();
    document.removeEventListener('pointerdown', onPointerDown, capture);
    document.removeEventListener('pointermove', onPointerMove, capture);
    document.removeEventListener('pointerup', onPointerUp, capture);
    document.removeEventListener('pointercancel', onCancel, capture);
    document.removeEventListener('scroll', onScroll, capture);
    window.removeEventListener('blur', onCancel);
  };
}
