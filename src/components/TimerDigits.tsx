'use client';

import localFont from 'next/font/local';
import type { TimerTone } from '@/lib/hold-timer';
import { formatSolveTime, timerParts } from '@/lib/solve/solve-stats';

// Seven segments, as a stopwatch's display draws them: DSEG7 Classic Bold, in
// which the text DNF is a low d and n and a high F, with DSEG14's + (seven
// segments have none), kept to the characters the timer shows (3 KB;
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
  plain: 'text-body',
  /** A replay's clock on the way, a shade lighter than the time recorded (ReplayClock). */
  replay: 'text-faint',
};

// `inherit` takes the size of what holds it (a result's time fitted to its column, SolveScreens).
const SIZE = { sm: 'text-[2.5rem] sm:text-[3rem]', md: 'text-[3rem] sm:text-[4rem]', lg: 'text-[4rem] sm:text-[6rem]', inherit: '' } as const;

/** The face's advances in em: a digit, a letter or the + one width, the colon narrower, the point none. */
const ADVANCE = { char: 0.8161, ':': 0.2, '.': 0 } as const;
const advance = (text: string) => [...text].reduce((sum, c) => sum + (c === ':' || c === '.' ? ADVANCE[c] : ADVANCE.char), 0);

/** How wide TimerDigits draws `ms` (or `text`, with `suffix`) at 1em, in em: the fraction and the suffix at 0.7em, the gap before the fraction 0.1 of that. */
export function timerDigitsEm({ ms, text, suffix }: { ms?: number; text?: string; suffix?: string }): number {
  const parts = ms === undefined ? null : timerParts(ms);
  const body = parts ? advance(parts.whole) + 0.7 * (0.1 + advance(parts.fraction)) : advance(text ?? '');
  return body + (suffix ? 0.7 * advance(suffix) : 0);
}

/**
 * How wide the digits are kept room for while a time runs, in em: as wide as one under a minute, under ten, or over, by
 * the longer of the time so far and the one `expected` (the solver's own average), so a solver of a minute and more has
 * the digits at one size from the start and no other sees them change before a minute.
 */
export function runningDigitsEm(ms: number, expected = 0): number {
  const longest = Math.max(ms, expected);
  return timerDigitsEm({ ms: longest >= 600_000 ? 754_567 : longest >= 60_000 ? 83_456 : 12_345 });
}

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
    <div data-ui="TimerDigits" aria-live="off" translate="no" className={`inline-flex transition-colors ${TONE[tone]}`}>
      <span className={`leading-none tabular-nums ${segments.className} ${SIZE[size]}`}>
        {/* The point sits in the gap before the thousandths, as on a display. */}
        {parts ? <>{parts.whole}<span className="ml-[0.1em] text-[0.7em]">{parts.fraction}</span></> : text}
        {suffix && <span className="text-[0.7em]">{suffix}</span>}
      </span>
    </div>
  );
}
