'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { moveForKey } from '@/lib/smart-cube/test-cube';
import { getSnapshot as getCube, subscribeTurns } from '@/lib/smart-cube-store';

const subscribeVisibility = (listener: () => void) => {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
};
const pageVisible = () => document.visibilityState !== 'hidden';

/**
 * A result's wait before the next case by itself: after `seconds`, `onNext`
 * runs as Next does. It is for this result only: anything done on the
 * screen (a press, a key, a wheel or a drag) stops it for good, except a
 * press or key that turns the developer cube. A turn of the cube starts
 * the wait again, so the case comes once the cube rests (a last AUF or
 * setting the cube down does not race it). It pauses while `paused` or the
 * page is out of sight, and goes on from where it was. `bar` is filled
 * along with it (scaleX), drawn by the browser so it does not flicker.
 * Returns whether it is waiting (the bar is shown).
 */
export function useAutoNext({ seconds, armed, paused, onNext, bar }: {
  /** The wait, or null when the result waits for Next. */
  seconds: number | null;
  /** On the result with a cube connected. */
  armed: boolean;
  paused: boolean;
  onNext: () => void;
  bar: RefObject<HTMLElement | null>;
}): boolean {
  const [stopped, setStopped] = useState(false);
  const [restarts, setRestarts] = useState(0);
  const visible = useSyncExternalStore(subscribeVisibility, pageVisible, () => true);
  const waiting = seconds !== null && armed && !stopped;
  const running = waiting && !paused && visible;
  const full = (seconds ?? 0) * 1000;
  const left = useRef(full);
  const counted = useRef(-1);
  const drawn = useRef<Animation | null>(null);
  const next = useRef(onNext);
  useEffect(() => { next.current = onNext; });

  // Anything done on the result keeps it.
  useEffect(() => {
    if (!waiting) return;
    const stop = (event: Event) => {
      if (event.type === 'pointerdown' && (event.target as Element | null)?.closest?.('[data-ui="TestCubePanel"]')) return;
      // The developer cube's keys turn it (TestCubePanel), as its buttons do.
      if (event instanceof KeyboardEvent && getCube().virtual && !event.ctrlKey && !event.metaKey && !event.altKey && moveForKey(event.key)) return;
      setStopped(true);
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;
    for (const type of events) window.addEventListener(type, stop, { capture: true, passive: true });
    return () => { for (const type of events) window.removeEventListener(type, stop, { capture: true }); };
  }, [waiting]);

  // A turn starts the wait again.
  useEffect(() => {
    if (!waiting) return;
    return subscribeTurns(() => setRestarts((n) => n + 1));
  }, [waiting]);

  useEffect(() => {
    if (!running) return;
    if (counted.current !== restarts) {
      counted.current = restarts;
      left.current = full;
    }
    const startedAt = performance.now();
    const timer = window.setTimeout(() => next.current(), Math.max(0, left.current));
    drawn.current?.cancel();
    const animation = bar.current?.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: full, fill: 'forwards' }) ?? null;
    if (animation) animation.currentTime = full - left.current;
    drawn.current = animation;
    return () => {
      window.clearTimeout(timer);
      left.current -= performance.now() - startedAt;
      // Paused, the bar stays where it was; a new run draws it again from there.
      animation?.pause();
    };
  }, [running, restarts, full, bar]);

  return waiting;
}
