'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { boxScale, createHeldPlace, shareAt, stepAtTime, type HeldPlace } from '@/lib/replay-seek';

/** A timeline's press or drag, in shares of its length (0 to 1). */
export interface SeekHandlers {
  start: (share: number) => void;
  move: (share: number) => void;
  /** Let go. */
  end: () => void;
  /** Taken away (the page scrolls, a swipe back from the screen's edge): as it was before. */
  cancel: () => void;
}

export interface ReplaySeek extends SeekHandlers {
  /** The time sought, while it stands there. */
  held: HeldPlace;
  /** That time when it is past the start and short of the end: where a play goes on from. */
  sought: () => number | null;
}

/**
 * Seeking a replay to any time on its line. `times` are when each step was
 * reached (the start's first), `live` when (performance.now) its clock read
 * 0 while it plays. The cube goes to the step of that time by `place`, and
 * the time is kept in `held`; whatever else moves the replay clears it. One
 * that was playing waits while it is held and plays on from where it is let
 * go (`lead`: the clock's 0 for a play from the start, after its moment on
 * the first cube); one at rest stays at rest.
 */
export function useReplaySeek({ times, step, live, pace, lead, setLive, place }: {
  times: readonly number[];
  step: number;
  live: number | null;
  pace: number;
  lead: () => number;
  setLive: (origin: number | null) => void;
  place: (step: number) => void;
}): ReplaySeek {
  const [held] = useState(createHeldPlace);
  const from = useRef<{ ms: number; step: number; live: boolean } | null>(null);
  const at = useRef(0);
  const first = times[0];
  const end = times[times.length - 1];
  const stand = (ms: number, to: number) => {
    at.current = ms;
    held.set(ms);
    place(to);
  };
  const goTo = (share: number) => {
    const ms = share >= 1 ? end : first + share * (end - first);
    stand(ms, stepAtTime(times, ms));
  };
  const release = () => {
    if (from.current?.live && at.current < end) {
      if (at.current <= first) held.set(null);
      setLive(at.current <= first ? lead() : performance.now() - at.current / pace);
    }
    from.current = null;
    held.hold(false);
  };
  return {
    held,
    sought: () => {
      const ms = held.get();
      return ms !== null && ms > first && ms < end ? ms : null;
    },
    start: (share) => {
      const now = live !== null ? Math.min(end, Math.max(first, (performance.now() - live) * pace)) : held.get() ?? times[step];
      from.current = { ms: now, step, live: live !== null };
      setLive(null);
      held.hold(true);
      goTo(share);
    },
    move: goTo,
    end: release,
    cancel: () => {
      if (from.current) stand(from.current.ms, from.current.step);
      release();
    },
  };
}

/** How far a finger goes along the line before it seeks, and across it before it is the page's. */
const ALONG_PX = 4;
const ACROSS_PX = 10;
/** A finger resting this long on the line takes the knob, before it moves or lifts. */
const REST_MS = 140;
/** A touch from this near the window's sides may be a swipe back or forward. */
const EDGE_PX = 24;

/**
 * Presses and drags on a timeline (`line`, its whole length), the mouse,
 * a finger and a pen alike. The mouse seeks as it is pressed and follows,
 * outside the line too, until it is let go. A finger may mean to scroll the
 * page: it seeks once it moves along the line, rests or lifts, and moving
 * across it first it is the page's (the line has `touch-pan-y`); once along,
 * the page no longer takes it. On a button inside the line (a move) a press
 * is the button's, and only a drag seeks. Moves are taken once a frame.
 */
export function useSeekGesture(line: RefObject<HTMLElement | null>, handlers: SeekHandlers) {
  const latest = useRef(handlers);
  useEffect(() => { latest.current = handlers; });
  useEffect(() => {
    const element = line.current;
    if (!element) return;
    let press: {
      id: number; x: number; y: number; at: number; scale: number;
      /** A finger or a pen, which may scroll the page. */
      touch: boolean; button: boolean; edge: boolean;
      /** Seeking; and, a finger's, for good (it moved along the line). */
      on: boolean; along: boolean;
    } | null = null;
    let dragged = false;
    let frame = 0;
    let rest = 0;
    const share = () => shareAt(element, press!.at, press!.scale);
    const start = () => {
      if (!press || press.on) return;
      window.clearTimeout(rest);
      press.on = true;
      press.scale = boxScale(element);
      try {
        element.setPointerCapture(press.id);
      } catch {
        // Lifted already: its end comes all the same.
      }
      latest.current.start(share());
    };
    const stop = () => {
      window.clearTimeout(rest);
      cancelAnimationFrame(frame);
      frame = 0;
      press = null;
    };
    const follow = (x: number, y: number) => {
      if (!press) return;
      press.at = x;
      if (!press.along) {
        const [dx, dy] = [Math.abs(x - press.x), Math.abs(y - press.y)];
        if (dx >= ALONG_PX && dx > dy) {
          press.along = true;
          dragged = true;
          start();
        } else if (!press.on && press.touch && dy >= ACROSS_PX) return stop();
        else if (press.touch || press.button) return;
      }
      if (!frame) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (press?.on) latest.current.move(share());
        });
      }
    };
    const onDown = (event: PointerEvent) => {
      if (press || !event.isPrimary || event.button !== 0 || (event.pointerType === 'mouse' && event.ctrlKey)) return;
      const touch = event.pointerType !== 'mouse';
      dragged = false;
      press = {
        id: event.pointerId, x: event.clientX, y: event.clientY, at: event.clientX, scale: 1, touch,
        button: !!(event.target as Element | null)?.closest?.('button'),
        edge: event.clientX < EDGE_PX || event.clientX > window.innerWidth - EDGE_PX, on: false, along: false,
      };
      if (press.button) return;
      if (touch) rest = window.setTimeout(start, REST_MS);
      else start();
    };
    const onMove = (event: PointerEvent) => {
      if (press?.id === event.pointerId) follow(event.clientX, event.clientY);
    };
    const onUp = (event: PointerEvent) => {
      if (press?.id !== event.pointerId) return;
      press.at = event.clientX;
      // A tap.
      if (!press.on && !press.button) start();
      const on = press.on;
      if (on) latest.current.move(share());
      stop();
      if (on) latest.current.end();
    };
    const onCancel = (event: PointerEvent) => {
      if (press?.id !== event.pointerId) return;
      const { on } = press;
      stop();
      if (on) latest.current.cancel();
    };
    // Once a finger drags along the line, moving off it does not scroll the page
    // (WebKit may start to, touch-action or not). Never from the screen's edge.
    const onTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!press || event.touches.length !== 1) return;
      follow(touch.clientX, touch.clientY);
      if (press?.along && !press.edge && event.cancelable) event.preventDefault();
    };
    // A drag does not select the text it passes over (WebKit's would, though the line's own cannot be selected),
    // and a press leaves the focus where it is: the slider's ring is the keyboard's (iOS draws it on a tap).
    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== 0 || (event.target as Element | null)?.closest?.('button')) return;
      event.preventDefault();
    };
    // The click after a drag begun on a move's button is not a press on it.
    const onClick = (event: MouseEvent) => {
      if (!dragged) return;
      dragged = false;
      event.stopPropagation();
      event.preventDefault();
    };
    element.addEventListener('pointerdown', onDown);
    element.addEventListener('pointermove', onMove);
    element.addEventListener('pointerup', onUp);
    element.addEventListener('pointercancel', onCancel);
    element.addEventListener('touchmove', onTouchMove, { passive: false });
    element.addEventListener('mousedown', onMouseDown);
    element.addEventListener('click', onClick, true);
    return () => {
      stop();
      element.removeEventListener('pointerdown', onDown);
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('pointerup', onUp);
      element.removeEventListener('pointercancel', onCancel);
      element.removeEventListener('touchmove', onTouchMove);
      element.removeEventListener('mousedown', onMouseDown);
      element.removeEventListener('click', onClick, true);
    };
  }, [line]);
}
