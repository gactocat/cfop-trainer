// Seeking a replay on its timeline (ReplayControls, a practice's
// timelines): from where a pointer is over the line to the time there, and
// from the time to the step the cube stands at. A press lands between two
// moves more often than on one, so the replay also keeps the time itself
// (HeldPlace): the line's knob and the clock stand there, the cube as it was
// at that time (its last move made), as it is when playing. See
// hooks/useReplaySeek.ts, scripts/verify-replay-seek.mts.

/** As near an end of the line (px, half the knob), a press is on the end: the knob still covers the pointer. */
export const SEEK_END_PX = 6;

/**
 * The time sought (ms), while the replay stands there; null when it stands
 * at a move's own time, stepped or played to. Outside React's state, so a
 * drag draws only the line and the clock again each frame, the rest of the
 * result only when the cube's step changes.
 */
export interface HeldPlace {
  get: () => number | null;
  set: (ms: number | null) => void;
  /** The knob is in the hand: the clock goes with it, at the very start too. */
  inHand: () => boolean;
  hold: (on: boolean) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createHeldPlace(): HeldPlace {
  let held: number | null = null;
  let hand = false;
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((listener) => listener());
  return {
    get: () => held,
    set: (ms) => {
      if (ms === held) return;
      held = ms;
      tell();
    },
    inHand: () => hand,
    hold: (on) => {
      if (on === hand) return;
      hand = on;
      tell();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

/** The step the cube stands at at `ms`: the moves made by then. `times` are when each step was reached, the start's first. */
export function stepAtTime(times: readonly number[], ms: number): number {
  if (ms <= times[0]) return 0;
  let step = 0;
  while (step < times.length - 1 && times[step + 1] <= ms) step++;
  return step;
}

/**
 * How many of the window's pixels one of `element.getBoundingClientRect()`'s
 * is. A result grows with the window by CSS `zoom` (--solve-zoom), and a
 * pointer's clientX is always in the window's pixels: the box is too where
 * zoom is standardised, but in the element's own, unzoomed ones in an older
 * WebKit. Sizes such as clientWidth are unzoomed everywhere, so they are
 * never set against a clientX.
 */
export function boxScale(element: HTMLElement): number {
  let zoom = 1;
  for (let e: HTMLElement | null = element; e; e = e.parentElement) zoom *= Number.parseFloat(getComputedStyle(e).zoom) || 1;
  if (Math.abs(zoom - 1) < 0.001 || !element.offsetWidth) return 1;
  const drawn = element.getBoundingClientRect().width / element.offsetWidth;
  return Math.abs(drawn - 1) < Math.abs(drawn - zoom) ? zoom : 1;
}

/** How far along `element` (0 to 1) a pointer at `clientX` is, held inside it, its last few pixels the end's. */
export function shareAt(element: HTMLElement, clientX: number, scale: number): number {
  const box = element.getBoundingClientRect();
  const width = box.width * scale;
  const x = clientX - box.left * scale;
  if (x <= SEEK_END_PX) return 0;
  if (x >= width - SEEK_END_PX) return 1;
  return x / width;
}
