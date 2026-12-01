'use client';

import localFont from 'next/font/local';
import type { TimerTone } from '@/lib/hold-timer';
import { timerParts } from '@/lib/solve/solve-stats';

// Seven segments, as a stopwatch's display draws them: DSEG7 Classic Bold,
// with DSEG14's + and DNF, kept to the characters the timer shows (3 KB;
// scripts/timer-font.py). Blocked rather than swapped while it loads, so the
// digits never show in another face at another width, and preloaded on the
// pages with a timer. Its line box is the digits' height (ascent 1, descent 0).
const segments = localFont({
  src: '../fonts/timer-segments.woff2',
  weight: '700',
  display: 'block',
  adjustFontFallback: false,
  fallback: ['ui-monospace', 'monospace'],
});

const TONE: Record<TimerTone, string> = {
  held: 'text-rose-600 dark:text-rose-400',
  ready: 'text-emerald-600 dark:text-emerald-400',
  plain: 'text-zinc-900 dark:text-zinc-50',
};

// The big timer, the same wherever a timer runs (practice and solves) and
// where the result's time takes its place: the time to the thousandth
// ("12.345", "1:02.345") in seven segments, the thousandths a size smaller on
// the same baseline, in figures of one width so nothing shifts as it runs.
// Red while a press is held too briefly to start, green once letting go
// starts, plain while running and after.
//
// `ms` is the time; `text` stands in for it where there is none to show (a
// DNF, or the inspection's count, which is not the timer and so keeps the
// app's figures: `timer` false). `suffix` follows the time (the + of a +2).
// `undone` strikes out a time taken back. `size` sets the figures' size in
// place of the timer's own (a share image's time, larger and the same on
// every screen).
export function TimerDigits({ ms, text, suffix, tone = 'plain', timer = true, undone = false, size }: {
  ms?: number;
  text?: string;
  suffix?: string;
  tone?: TimerTone;
  /** False for what is not the timer (the inspection's count). */
  timer?: boolean;
  undone?: boolean;
  /** A font size class in place of the timer's own. */
  size?: string;
}) {
  const parts = ms === undefined ? null : timerParts(ms);
  return (
    <div data-ui="TimerDigits" aria-live="off" className={`inline-flex transition-colors ${TONE[tone]} ${undone ? 'opacity-50' : ''}`}>
      <span className={`relative leading-none tabular-nums ${timer
        ? `${segments.className} ${size ?? 'text-[4rem] sm:text-[6rem]'}`
        : `font-mono font-bold ${size ?? 'text-6xl sm:text-8xl'}`}`}>
        {/* The point sits in the gap before the thousandths, as on a display. */}
        {parts ? <>{parts.whole}<span className="ml-[0.1em] text-[0.7em]">{parts.fraction}</span></> : text}
        {suffix && <span className="text-[0.7em]">{suffix}</span>}
        {/* One line through the figures' middle, as a strike-through would run at two heights over two sizes. */}
        {undone && <span aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 h-[0.05em] -translate-y-1/2 rounded-full bg-current" />}
      </span>
    </div>
  );
}
