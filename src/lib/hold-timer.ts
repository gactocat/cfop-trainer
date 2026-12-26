// The timer without a smart cube, as cube timer apps run it: hold to get
// ready, let go to start, press again to stop. Pure, so the moves between
// states can be checked on their own (scripts/verify-practice.mts).

/** How long a press must last before letting go starts the timer. */
export const HOLD_MS = 300;

/**
 * idle: waiting. pressed: held, not long enough yet. armed: held long enough;
 * letting go starts. running: timing. stopped: the result is on screen.
 * What letting go does is decided by the press's and release's own times
 * where there are any (heldLongEnough), since a busy page is late with 'held'.
 */
export type HoldPhase = 'idle' | 'pressed' | 'armed' | 'running' | 'stopped';

/** press / release: a finger, the mouse or Space. held: HOLD_MS passed since the press. cancel: Escape, or the touch was taken away. */
export type HoldInput = 'press' | 'release' | 'held' | 'cancel';

/** How far an event's time may lie ahead of the clock (both are rounded) and behind it (a page busy that long). */
const AHEAD_MS = 50;
const BEHIND_MS = 10_000;

/**
 * When a press or release happened, by its event (`timeStamp`), or null where
 * the browser gives something that cannot be one: `now` is performance.now()
 * as the event is handled, the same clock, and never much before it.
 */
export function eventTime(timeStamp: number, now: number): number | null {
  return timeStamp > 0 && timeStamp <= now + AHEAD_MS && timeStamp >= now - BEHIND_MS ? timeStamp : null;
}

/**
 * Whether a hold was long enough, by the times of its press and its release.
 * A busy page can hand over the release before the timer of HOLD_MS has run,
 * or that timer before a release that came earlier; the times do not change.
 * null: no times to go by (iOS's on-screen keyboard gives a key's release the
 * time of its press), so 'held' tells.
 */
export function heldLongEnough(pressedAt: number | null, releasedAt: number | null): boolean | null {
  return pressedAt === null || releasedAt === null || releasedAt <= pressedAt ? null : releasedAt - pressedAt >= HOLD_MS;
}

/** What the trainer does on the way: start or stop timing, drop the attempt, or go on from the result. */
export type HoldEffect = 'start' | 'stop' | 'abort' | 'next' | null;

export function holdStep(
  phase: HoldPhase,
  input: HoldInput,
  /** On the result screen, a press goes on and starts holding at once (no setup to make first). */
  { pressOnNext = false, longEnough = null }: {
    pressOnNext?: boolean;
    /** For a release: whether the hold was long enough by its events' times (heldLongEnough). null: 'held' tells. */
    longEnough?: boolean | null;
  } = {},
): { phase: HoldPhase; effect: HoldEffect } {
  const stay = { phase, effect: null };
  switch (phase) {
    case 'idle':
      return input === 'press' ? { phase: 'pressed', effect: null } : stay;
    case 'pressed':
      if (input === 'held') return { phase: 'armed', effect: null };
      if (input === 'release') return longEnough ? { phase: 'running', effect: 'start' } : { phase: 'idle', effect: null };
      if (input === 'cancel') return { phase: 'idle', effect: null };
      return stay;
    case 'armed':
      if (input === 'release') return longEnough === false ? { phase: 'idle', effect: null } : { phase: 'running', effect: 'start' };
      if (input === 'cancel') return { phase: 'idle', effect: null };
      return stay;
    case 'running':
      if (input === 'press') return { phase: 'stopped', effect: 'stop' };
      if (input === 'cancel') return { phase: 'idle', effect: 'abort' };
      return stay;
    case 'stopped':
      return input === 'press' ? { phase: pressOnNext ? 'pressed' : 'idle', effect: 'next' } : stay;
  }
}

/** The timer digits' colour: red while held too briefly to start, green once letting go starts, otherwise plain (running too). */
export type TimerTone = 'held' | 'ready' | 'plain';

export const toneOf = (phase: HoldPhase): TimerTone => (phase === 'pressed' ? 'held' : phase === 'armed' ? 'ready' : 'plain');
