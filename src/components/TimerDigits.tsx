'use client';

import type { TimerTone } from '@/lib/hold-timer';
import { timerParts } from '@/lib/solve/solve-stats';
import { StopwatchIcon } from './ui';

const TONE: Record<TimerTone, string> = {
  held: 'text-rose-600 dark:text-rose-400',
  ready: 'text-emerald-600 dark:text-emerald-400',
  plain: 'text-zinc-900 dark:text-zinc-50',
};

// The big timer, the same wherever a timer runs (practice and solves) and
// where the result's time takes its place: a stopwatch, then the time to
// the thousandth ("12.345", "1:02.345"), the thousandths a size smaller on
// the same baseline, in figures of one width so nothing shifts as it runs.
// Red while a press is held too briefly to start, green once letting go
// starts, plain while running and after; the stopwatch follows, fainter.
//
// `ms` is the time; `text` stands in for it where there is none to show (a
// DNF, or the inspection's count, which is not the timer and so shows alone,
// centred as before). `suffix` follows the time (the + of a +2). `undone`
// strikes out a time taken back.
export function TimerDigits({ ms, text, suffix, tone = 'plain', stopwatch = true, undone = false }: {
  ms?: number;
  text?: string;
  suffix?: string;
  tone?: TimerTone;
  /** False for what is not the timer (the inspection's count). */
  stopwatch?: boolean;
  undone?: boolean;
}) {
  const parts = ms === undefined ? null : timerParts(ms);
  return (
    <div data-ui="TimerDigits" aria-live="off"
      className={`inline-flex items-center gap-2 transition-colors sm:gap-3 ${TONE[tone]} ${undone ? 'opacity-50' : ''}`}>
      {stopwatch && <StopwatchIcon className="size-8 opacity-40 sm:size-12" />}
      <span className="relative font-mono text-6xl font-bold tabular-nums leading-none sm:text-8xl">
        {parts ? <>{parts.whole}<span className="text-[0.7em]">{parts.fraction}</span></> : text}
        {suffix}
        {/* One line through the figures' middle, as a strike-through would run at two heights over two sizes. */}
        {undone && <span aria-hidden className="pointer-events-none absolute inset-x-0 top-[49%] h-[0.05em] rounded-full bg-current" />}
      </span>
    </div>
  );
}
