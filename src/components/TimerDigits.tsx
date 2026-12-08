'use client';

import localFont from 'next/font/local';
import type { TimerTone } from '@/lib/hold-timer';
import { formatSolveTime, timerParts } from '@/lib/solve/solve-stats';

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

const TONE: Record<TimerTone | 'replay', string> = {
  held: 'text-rose-600 dark:text-rose-400',
  ready: 'text-emerald-600 dark:text-emerald-400',
  plain: 'text-zinc-900 dark:text-zinc-50',
  /** A replay's clock on the way, a shade lighter than the time recorded (ReplayClock). */
  replay: 'text-zinc-500 dark:text-zinc-400',
};

const SIZE = { sm: 'text-[2.5rem] sm:text-[3rem]', md: 'text-[3rem] sm:text-[4rem]', lg: 'text-[4rem] sm:text-[6rem]' } as const;

/** A time as the figures write it ("1.780", "1:02.350"), split before the fraction as timerParts is. */
function textParts(text: string): { whole: string; fraction: string } {
  const point = text.lastIndexOf('.');
  return { whole: text.slice(0, point), fraction: text.slice(point) };
}

// The big timer, the same wherever a timer runs (practice and solves) and
// where the result's time takes its place: the time to the thousandth
// ("12.345", "1:02.345") in seven segments, the thousandths a size smaller on
// the same baseline, in figures of one width so nothing shifts as it runs.
// Red while a press is held too briefly to start, green once letting go
// starts, plain while running and after.
//
// `ms` is the time; `text` stands in for it where there is none to show (a
// DNF, or the inspection's count, in the same segments at the same size).
// `suffix` follows the time (the + of a +2).
// `mean` shows a mean as the figures do, rounded to the thousandth, at
// `size` 'md', a step smaller, where it heads a card (a session's mean).
// `figure` is a time already written as the figures write it (the Stats
// page's Best Time, at `size` 'sm'), split before its fraction the same way.
// It is one of the parts a press near which starts the timer (SolveFrame's pressNear).
export function TimerDigits({ ms, text, figure, suffix, tone = 'plain', mean = false, size = 'lg' }: {
  ms?: number;
  text?: string;
  figure?: string;
  suffix?: string;
  tone?: TimerTone | 'replay';
  mean?: boolean;
  size?: keyof typeof SIZE;
}) {
  const parts = figure !== undefined ? textParts(figure)
    : ms === undefined ? null : mean ? textParts(formatSolveTime(ms, { average: true })) : timerParts(ms);
  return (
    <div data-ui="TimerDigits" data-press-near aria-live="off" className={`inline-flex transition-colors ${TONE[tone]}`}>
      <span className={`leading-none tabular-nums ${segments.className} ${SIZE[size]}`}>
        {/* The point sits in the gap before the thousandths, as on a display. */}
        {parts ? <>{parts.whole}<span className="ml-[0.1em] text-[0.7em]">{parts.fraction}</span></> : text}
        {suffix && <span className="text-[0.7em]">{suffix}</span>}
      </span>
    </div>
  );
}
