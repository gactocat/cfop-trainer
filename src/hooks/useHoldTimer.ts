'use client';

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { eventTime, HOLD_MS, heldLongEnough, holdStep, momentOf, type HoldInput, type HoldPhase } from '@/lib/hold-timer';
import { timerHaptic } from '@/lib/haptics';
import { canWriteData } from '@/lib/persistence';
import { setTimerFocus } from '@/lib/timer-focus';
import { useScreenHidden } from '@/components/KeptScreen';
import { TIMER_LEAVE_ATTR } from '@/lib/header-slots';

type TrainerState = 'idle' | 'running' | 'stopped';

const typing = (target: EventTarget | null) => {
  const element = target as (HTMLElement & { isContentEditable?: boolean }) | null;
  const tag = element?.tagName;
  // A control that takes Space itself (a drill's guide band, DrillGuide) keeps it.
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!element?.isContentEditable || !!element?.closest?.('[data-own-space]');
};
/** How near the screen's side a touch may be the edge swipe back (CSS px). */
const EDGE = 24;
const isSpace = (event: KeyboardEvent) => event.code === 'Space' || event.key === ' ';

/**
 * Hold to start, let go to go, press to stop (see hold-timer.ts), from a
 * finger or the mouse on the press area (`pressProps`), or Space. While the
 * timer runs, a press anywhere stops it. Escape drops a hold or a running
 * attempt. The times are the presses' own: `onStart` is given when the hold
 * was let go and `onStop` when the press that stops was made (momentOf),
 * however late a busy page hands them over. While armed or running, everything but the timer steps aside
 * (timer-focus.ts).
 */
export function useHoldTimer({ active: wanted, state, pressOnNext, onStart, onStop, onAbort, onNext }: {
  active: boolean;
  /** The trainer's own state: running and stopped come from it. */
  state: TrainerState;
  /** On the result screen, Space goes on and starts holding at once. */
  pressOnNext: boolean;
  /** `at`: the start's or the stop's moment, performance.now() time. */
  onStart: (at: number) => void;
  onStop: (at: number) => void;
  onAbort: () => void;
  onNext: () => void;
}): {
  phase: HoldPhase;
  pressProps: {
    onPointerDown: (event: ReactPointerEvent) => void;
    onContextMenu: (event: { preventDefault: () => void }) => void;
  };
} {
  // Behind a page of its own (KeptScreen), the screen takes no presses or keys.
  const hidden = useScreenHidden();
  const active = wanted && !hidden;
  const [press, setPress] = useState<'idle' | 'pressed' | 'armed'>('idle');
  // A hold left over when the timer is switched off (the press on the last
  // result that ends a round) must not come back with it.
  if (!active && press !== 'idle') setPress('idle');
  const phase: HoldPhase = !active ? 'idle' : state === 'running' ? 'running' : state === 'stopped' ? 'stopped' : press;
  const phaseRef = useRef(phase);
  useEffect(() => { phaseRef.current = phase; });
  const callbacks = useRef({ pressOnNext, onStart, onStop, onAbort, onNext });
  useEffect(() => { callbacks.current = { pressOnNext, onStart, onStop, onAbort, onNext }; });
  // The finger holding, so a second one does not count as letting go.
  const pointerRef = useRef<number | null>(null);
  // When the hold began, by the press's own time (null: it has none to go by).
  const pressedAtRef = useRef<number | null>(null);

  /** `timeStamp`: the press's or release's event's own. */
  const input = useCallback((what: HoldInput, timeStamp = 0) => {
    const previous = phaseRef.current;
    const now = performance.now();
    const at = eventTime(timeStamp, now);
    const { phase: next, effect } = holdStep(previous, what, {
      pressOnNext: callbacks.current.pressOnNext,
      longEnough: what === 'release' ? heldLongEnough(pressedAtRef.current, at) : null,
    });
    phaseRef.current = next;
    if (next === 'pressed' && previous !== 'pressed') pressedAtRef.current = at;
    if (next === 'armed' && previous !== 'armed') timerHaptic('ready');
    if (effect === 'start' || effect === 'stop') timerHaptic(effect);
    setPress(next === 'pressed' || next === 'armed' ? next : 'idle');
    if (effect === 'start') callbacks.current.onStart(momentOf(timeStamp, now, pressedAtRef.current));
    else if (effect === 'stop') callbacks.current.onStop(momentOf(timeStamp, now));
    else if (effect === 'abort') callbacks.current.onAbort();
    else if (effect === 'next') callbacks.current.onNext();
  }, []);

  // Held long enough: letting go now starts. Shown by this timer, from the
  // press's own time; decided by the release's (heldLongEnough).
  useEffect(() => {
    if (phase !== 'pressed') return;
    const since = pressedAtRef.current === null ? 0 : performance.now() - pressedAtRef.current;
    const timer = setTimeout(() => input('held'), Math.max(0, Math.min(HOLD_MS, HOLD_MS - since)));
    return () => clearTimeout(timer);
  }, [phase, input]);

  // Space holds and lets go; Escape drops a hold or the attempt (and only
  // then, so on other screens it still closes or takes back as before).
  useEffect(() => {
    if (!active) return;
    const blocked = (event: KeyboardEvent) =>
      typing(event.target) || !canWriteData() || !!document.querySelector('[data-app-overlay]');
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!['pressed', 'armed', 'running'].includes(phaseRef.current) || blocked(event)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        input('cancel');
        return;
      }
      if (!isSpace(event) || blocked(event)) return;
      event.preventDefault();
      if (!event.repeat) input('press', event.timeStamp);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (!isSpace(event) || typing(event.target)) return;
      // In a dialog, Space presses its buttons (the switch, Close) on the way
      // up; no hold can have begun under it.
      if (document.querySelector('[data-app-overlay]') && !['pressed', 'armed'].includes(phaseRef.current)) return;
      event.preventDefault();
      input('release', event.timeStamp);
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [active, input]);

  // Letting go of the press area (wherever the finger ends up), and, while
  // running, a press anywhere to stop.
  const holding = phase === 'pressed' || phase === 'armed';
  const running = phase === 'running';
  useEffect(() => {
    if (!holding && !running) return;
    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== pointerRef.current) return;
      pointerRef.current = null;
      input(event.type === 'pointercancel' ? 'cancel' : 'release', event.timeStamp);
    };
    const stop = (timeStamp: number) => {
      input('press', timeStamp);
      // The result appears under the finger: the click that ends this press
      // must not land on its Next or Undo.
      const swallow = (click: MouseEvent) => { click.preventDefault(); click.stopPropagation(); };
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, true), 700);
    };
    // A touch from the screen's side edge may be the swipe back (the iOS
    // app's, the browser's): it stops on lifting, and when the system takes
    // it for the swipe (pointercancel), it stops nothing, so leaving drops
    // the attempt unrecorded. The time still ends as it touched the screen.
    let edgeTouch: { id: number; timeStamp: number } | null = null;
    const onDown = (event: PointerEvent) => {
      if (!event.isPrimary) return;
      // The header's back button leaves instead (the attempt goes unrecorded).
      if ((event.target as Element | null)?.closest?.(`[${TIMER_LEAVE_ATTR}]`)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.pointerType === 'touch' && (event.clientX < EDGE || event.clientX > window.innerWidth - EDGE)) {
        edgeTouch = { id: event.pointerId, timeStamp: event.timeStamp };
        return;
      }
      stop(event.timeStamp);
    };
    const onEdgeEnd = (event: PointerEvent) => {
      if (event.pointerId !== edgeTouch?.id) return;
      const { timeStamp } = edgeTouch;
      edgeTouch = null;
      if (event.type === 'pointerup') stop(timeStamp);
    };
    if (holding) {
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    } else {
      window.addEventListener('pointerdown', onDown, true);
      window.addEventListener('pointerup', onEdgeEnd, true);
      window.addEventListener('pointercancel', onEdgeEnd, true);
    }
    return () => {
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerup', onEdgeEnd, true);
      window.removeEventListener('pointercancel', onEdgeEnd, true);
    };
  }, [holding, running, input]);

  // Everything but the timer steps aside while armed or running.
  const focus = phase === 'armed' || phase === 'running';
  useEffect(() => {
    setTimerFocus(focus);
    return () => setTimerFocus(false);
  }, [focus]);

  return {
    phase,
    pressProps: {
      onPointerDown: (event) => {
        if (!event.isPrimary || event.button !== 0 || phaseRef.current !== 'idle') return;
        // No text selection, callout or magnifier from a long press.
        event.preventDefault();
        pointerRef.current = event.pointerId;
        // The browser's own event: React's puts Date.now() for a missing time.
        input('press', event.nativeEvent.timeStamp);
      },
      onContextMenu: (event) => event.preventDefault(),
    },
  };
}
