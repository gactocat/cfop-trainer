'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { placeFloating, useDismiss } from '@/hooks/useFloating';
import { useT } from '@/hooks/useT';
import { REPLAY_SPEEDS, type ReplaySpeed } from '@/lib/replay-speed-store';
import { selectionHaptic } from '@/lib/haptics';

/** Px between two paces on the slider, and from its ends to the first and last (half a finger). */
const STOP = 32;
const END = 22;
const TOP = REPLAY_SPEEDS.length - 1;
const HEIGHT = END * 2 + STOP * TOP;
/** Where a pace's stop is, from the slider's top: the fastest at the top. */
const stopY = (index: number) => END + (TOP - index) * STOP;

/**
 * A replay's pace (replay-speed-store): a small quiet chip with the pace
 * among the replay's ghost buttons; pressed, a vertical slider over it in a
 * bubble (as a video player's volume) that snaps to the paces and changes it
 * as it is dragged, the pace beside its thumb. It closes on a press outside,
 * Escape, scrolling or resizing. The bubble is fixed to the window, in the
 * body (in an open dialog's top layer), so nothing around the chip moves and
 * the cube does not cut it; while it is open it holds the timers and the
 * step keys back (data-app-overlay), so its arrows only change the pace.
 */
export function ReplaySpeedControl({ speed, setSpeed, className = '' }: {
  speed: ReplaySpeed;
  setSpeed: (speed: ReplaySpeed) => void;
  className?: string;
}) {
  const { t } = useT();
  const id = useId();
  const label = t('solve.steps.speed');
  const button = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLDivElement>(null);
  // Where its bubble goes while it is open.
  const [host, setHost] = useState<HTMLElement | null>(null);
  const hide = useCallback(() => setHost(null), []);
  useDismiss(!!host, [button, bubble], button, hide, () => true);
  useLayoutEffect(() => {
    if (!host || !bubble.current || !button.current) return;
    placeFloating(bubble.current, button.current, 'above');
    slider.current?.focus({ preventScroll: true });
  }, [host]);

  const index = Math.max(0, REPLAY_SPEEDS.indexOf(speed));
  // The pace last picked, so a drag's moves before the next render tick once per stop.
  const picked = useRef(speed);
  useEffect(() => { picked.current = speed; }, [speed]);
  const pick = (to: number) => {
    const next = REPLAY_SPEEDS[Math.max(0, Math.min(TOP, to))];
    if (next === picked.current) return;
    picked.current = next;
    selectionHaptic();
    setSpeed(next);
  };
  const pickAt = (event: PointerEvent<HTMLDivElement>) => {
    const y = event.clientY - event.currentTarget.getBoundingClientRect().top;
    pick(Math.round(TOP - (y - END) / STOP));
  };
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const to = { ArrowUp: index + 1, ArrowRight: index + 1, PageUp: index + 1, ArrowDown: index - 1, ArrowLeft: index - 1, PageDown: index - 1, Home: 0, End: TOP }[event.key];
    if (event.key === 'Enter') {
      hide();
      button.current?.focus();
    } else if (to === undefined) return;
    else pick(to);
    event.preventDefault();
    event.stopPropagation();
  };
  const y = stopY(index);

  return (
    <>
      {/* The chip a finger's 44 px tall; the bubble holds the slider. */}
      <button ref={button} type="button" data-ui="ReplaySpeed" aria-expanded={!!host} aria-controls={host ? id : undefined} title={label}
        onClick={() => setHost(host ? null : (button.current?.closest('dialog') ?? document.body))}
        className={`group inline-flex h-11 shrink-0 cursor-pointer items-center rounded-md focus-visible:outline-2 focus-visible:outline-emerald-600 ${className}`}>
        <span className="sr-only">{label}: </span>
        <span data-press-face className="inline-flex h-7 min-w-10 items-center justify-center rounded-full border border-zinc-200 px-2.5 text-xs font-medium tabular-nums text-zinc-600 transition-colors group-hover:bg-zinc-100 group-aria-expanded:border-emerald-600 group-aria-expanded:text-zinc-900 dark:border-zinc-800 dark:text-zinc-300 dark:group-hover:bg-zinc-800 dark:group-aria-expanded:border-emerald-500 dark:group-aria-expanded:text-zinc-50">
          {speed}×
        </span>
      </button>
      {host && createPortal(
        <div ref={bubble} id={id} data-ui="ReplaySpeed.bubble" data-app-overlay
          style={{ left: 0, top: 0, visibility: 'hidden' }}
          onBlur={(event) => { if (!bubble.current?.contains(event.relatedTarget) && event.relatedTarget !== button.current) hide(); }}
          className="fixed z-[70] rounded-lg border border-zinc-200 bg-white p-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-800">
          {/* All of it a slider: a press anywhere on it takes the nearest pace, a drag follows the finger. */}
          <div ref={slider} role="slider" tabIndex={0} aria-label={label} aria-orientation="vertical"
            aria-valuemin={REPLAY_SPEEDS[0]} aria-valuemax={REPLAY_SPEEDS[TOP]} aria-valuenow={speed} aria-valuetext={`${speed}×`}
            data-ui="ReplaySpeed.slider"
            onKeyDown={onKey}
            onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); pickAt(event); }}
            onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) pickAt(event); }}
            style={{ height: HEIGHT }}
            className="relative w-20 cursor-pointer touch-none select-none rounded-md focus-visible:outline-2 focus-visible:outline-emerald-600">
            {/* The rail, filled from the slowest up to the pace, a dot at each pace. */}
            <span aria-hidden className="absolute left-[22px] w-1 -translate-x-1/2 rounded-full bg-zinc-200 dark:bg-zinc-700" style={{ top: END, bottom: END }} />
            <span aria-hidden className="absolute left-[22px] w-1 -translate-x-1/2 rounded-full bg-emerald-600 dark:bg-emerald-500" style={{ top: y, bottom: END }} />
            {REPLAY_SPEEDS.map((v, i) => (
              <span key={v} aria-hidden style={{ top: stopY(i) }}
                className={`absolute left-[22px] size-1.5 -translate-1/2 rounded-full ${i <= index ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-zinc-300 dark:bg-zinc-600'}`} />
            ))}
            <span aria-hidden style={{ top: y }}
              className="absolute left-[22px] size-5 -translate-1/2 rounded-full border-2 border-emerald-600 bg-white shadow-sm dark:bg-zinc-900" />
            <span aria-hidden style={{ top: y }}
              className="absolute left-10 -translate-y-1/2 text-sm font-medium tabular-nums text-zinc-900 dark:text-zinc-50">
              {speed}×
            </span>
          </div>
        </div>,
        host,
      )}
    </>
  );
}
