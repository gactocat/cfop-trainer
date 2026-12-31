// The press that stops a timer does only that. The result is drawn while the
// finger is still down, its Next, DNF and +2 where the finger is, and in
// Chromium the click that ends a touch goes to what is under it by then. So
// that click is dropped, however long the finger rests and wherever it lifts.
//
// The other fingers of the same slap (they landed while one of it was still
// down) press nothing either: a hand that slaps the screen lands in pieces,
// and a DNF nobody chose costs more than a tap made again. It is over with
// the next press made once they have all lifted, which counts at once, or,
// for a click that comes without a press (a screen reader's), once the last
// one's own click is due no more. A press whose end never comes is over with
// the next one too: a first finger (`isPrimary`) means none was down.

/** How long after the last finger lifted its click may still come (some browsers wait for a double tap), by the events' own times. */
const CLICK_MS = 700;

let over: (() => void) | null = null;

/** Called with the event that stopped the time: the press's start, or its end for one that stops on lifting. */
export function onlyStops({ type, pointerId, timeStamp }: PointerEvent) {
  over?.();
  const down = new Set(type === 'pointerdown' ? [pointerId] : []);
  let lifted = timeStamp;
  const onDown = (event: PointerEvent) => {
    if (event.isPrimary || down.size === 0) over?.();
    else down.add(event.pointerId);
  };
  const onEnd = (event: PointerEvent) => {
    if (down.delete(event.pointerId)) lifted = event.timeStamp;
  };
  const onClick = (event: MouseEvent) => {
    // A key's click, or a script's, is no finger's.
    if (event.detail === 0) return;
    if (down.size === 0 && event.timeStamp - lifted > CLICK_MS) return over?.();
    event.preventDefault();
    event.stopPropagation();
  };
  // Behind another app no finger is on this page.
  const onHidden = () => { if (document.visibilityState === 'hidden') over?.(); };
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('pointerup', onEnd, true);
  window.addEventListener('pointercancel', onEnd, true);
  window.addEventListener('click', onClick, true);
  document.addEventListener('visibilitychange', onHidden);
  over = () => {
    over = null;
    window.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('pointerup', onEnd, true);
    window.removeEventListener('pointercancel', onEnd, true);
    window.removeEventListener('click', onClick, true);
    document.removeEventListener('visibilitychange', onHidden);
  };
}

/**
 * SAMPLE, this branch only: the result's buttons come under the finger that
 * stopped the time, in the places the timer had, so a press begun this soon
 * after the stop (the second of a double tap, a palm that comes down late)
 * is no choice either: it and its click are dropped. Beside `onlyStops`,
 * which has the finger that stopped, however long it rests.
 */
const SETTLE_MS = 500;

export function pressesSettle(stoppedAt = performance.now()) {
  const dropped = new Set<number>();
  const onDown = (event: PointerEvent) => {
    // The round button is there again: the result was left (by a key), and with it what is guarded.
    if (event.timeStamp - stoppedAt >= SETTLE_MS || (event.target as Element | null)?.closest?.('[data-ui="TimerRing.area"]')) return end();
    dropped.add(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
  };
  const onClick = (event: MouseEvent) => {
    // A key's click, or a script's, is no finger's.
    if (event.detail === 0) return;
    // With no press seen since the stop, it ends one from before it (a finger that lay on the screen as a smart cube stopped the time), or is a screen reader's, much later.
    if (dropped.size === 0 && event.timeStamp - stoppedAt > SETTLE_MS + CLICK_MS) return end();
    event.preventDefault();
    event.stopPropagation();
  };
  const end = () => {
    window.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('click', onClick, true);
  };
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('click', onClick, true);
}
