// Best single and averages of a list of solve times, as the WCA counts them.
// A +2 adds two seconds; a DNF counts as slower than any time (Infinity).
// An average drops 5 % of its times at each end, rounded up, and means the
// rest: the best and the worst of an ao5 or an ao12, three of each of an
// ao50, five of an ao100, 500 of an ao10000. DNFs are dropped as the worst; with more DNFs than
// are dropped the average is a DNF too. Times are milliseconds, newest first.

import { shownMs, shownRecogMs } from '@/lib/shown-time';
import type { Penalty } from '@/lib/solve/solve-record';

/** A DNF, as a time: slower than any. */
export const DNF = Infinity;

/** The time that counts: +2 adds two seconds, a DNF is DNF. */
export function countedMs({ ms, penalty }: { ms: number; penalty?: Penalty }): number {
  return penalty === 'dnf' ? DNF : penalty === 'plus2' ? ms + 2000 : ms;
}

/** How many of the best and of the worst an average of `n` drops: 5 % each, rounded up (one for ao5 and ao12, three for ao50, five for ao100). */
export const averageTrim = (n: number): number => Math.ceil(n / 20);

/**
 * Mean of the latest `n` times without the best and the worst (averageTrim
 * of each); null with fewer than `n`, DNF with more DNFs than are dropped.
 */
export function averageOf(times: readonly number[], n: number, from = 0): number | null {
  const trim = averageTrim(n);
  if (times.length - from < n || n < 3) return null;
  const middle = times.slice(from, from + n).sort((a, b) => a - b).slice(trim, n - trim);
  if (middle.some((t) => t === DNF)) return DNF;
  return middle.reduce((sum, t) => sum + t, 0) / middle.length;
}

/** The best average of `n` consecutive times anywhere in the list (DNF when every one is). */
export function bestAverageOf(times: readonly number[], n: number): number | null {
  let best: number | null = null;
  for (let from = 0; from + n <= times.length; from++) {
    const average = averageOf(times, n, from)!;
    if (best === null || average < best) best = average;
  }
  return best;
}

/**
 * bestAverageOf for each of `sizes`, in one go and light with many times (an
 * ao10000 of 20,000): the times are ranked once, and each size's window then
 * slides over them, one time in and one out, in a Fenwick tree by rank that
 * gives the sum of its `k` fastest in log(times) steps. The value given is
 * averageOf's own, of the window found.
 */
export function bestAveragesOf(times: readonly number[], sizes: readonly number[]): (number | null)[] {
  const count = times.length;
  if (!sizes.some((n) => n >= 3 && n <= count)) return sizes.map(() => null);
  const order = Array.from(times, (_, i) => i).sort((a, b) => (times[a] === times[b] ? a - b : times[a] < times[b] ? -1 : 1));
  // A time's place among all, from 1; no two share one.
  const rank = new Int32Array(count);
  order.forEach((i, at) => { rank[i] = at + 1; });
  let top = 1;
  while (top * 2 <= count) top *= 2;
  const held = new Int32Array(count + 1);
  const sums = new Float64Array(count + 1);
  const put = (i: number, sign: 1 | -1) => {
    // A DNF is never in a sum asked for; its place still counts.
    const ms = times[i] === DNF ? 0 : sign * times[i];
    for (let at = rank[i]; at <= count; at += at & -at) {
      held[at] += sign;
      sums[at] += ms;
    }
  };
  const fastest = (k: number) => {
    let at = 0;
    let sum = 0;
    for (let step = top; step > 0; step >>= 1) {
      if (at + step > count || held[at + step] > k) continue;
      at += step;
      k -= held[at];
      sum += sums[at];
    }
    return sum;
  };
  return sizes.map((n) => {
    if (n < 3 || n > count) return null;
    held.fill(0);
    sums.fill(0);
    const trim = averageTrim(n);
    let dnfs = 0;
    let best = DNF;
    let from = -1;
    for (let i = 0; i < count; i++) {
      put(i, 1);
      if (times[i] === DNF) dnfs++;
      if (i >= n) {
        put(i - n, -1);
        if (times[i - n] === DNF) dnfs--;
      }
      if (i < n - 1 || dnfs > trim) continue;
      const middle = fastest(n - trim) - fastest(trim);
      if (middle < best) {
        best = middle;
        from = i - n + 1;
      }
    }
    return from < 0 ? DNF : averageOf(times, n, from);
  });
}

export interface SolveStats {
  count: number;
  /** The fastest time that is not a DNF; null when there is none. */
  best: number | null;
  ao5: number | null;
  ao12: number | null;
  bestAo5: number | null;
  bestAo12: number | null;
}

/** Figures for counted times (see countedMs), newest first. */
export function solveStats(times: readonly number[]): SolveStats {
  const finished = times.filter((t) => t !== DNF);
  return {
    count: times.length,
    best: finished.length ? Math.min(...finished) : null,
    ao5: averageOf(times, 5),
    ao12: averageOf(times, 12),
    bestAo5: bestAverageOf(times, 5),
    bestAo12: bestAverageOf(times, 12),
  };
}

// Every time below is written as shown (shown-time.ts): scaled in developer
// mode, as execution, or as recognition with `recog` (a recognition time on
// its own: a practice's). `asIs` writes the time given, already shown or to
// be kept as measured (a post's text, a link's title).

interface Shown {
  asIs?: boolean;
  recog?: boolean;
}
const shown = (ms: number, { asIs = false, recog = false }: Shown) => (asIs ? ms : recog ? shownRecogMs(ms) : shownMs(ms));

/**
 * A time as the app writes it: seconds to the thousandth, minutes when
 * longer ("1:05.320"), DNF as "DNF". Singles are cut as a timer is, with a
 * hair added so a sum like 1.23 s (1229.9999…) still shows as 1.230;
 * averages are rounded to the millisecond. Null shows as a dash.
 */
export function formatSolveTime(ms: number | null, { average = false, ...how }: { average?: boolean } & Shown = {}): string {
  if (ms === DNF) return 'DNF';
  if (ms === null || !Number.isFinite(ms)) return '-';
  ms = shown(ms, how);
  const total = average ? Math.round(ms) : Math.floor(ms + 1e-6);
  const minutes = Math.floor(total / 60000);
  const rest = total - minutes * 60000;
  const seconds = `${Math.floor(rest / 1000)}.${String(rest % 1000).padStart(3, '0')}`;
  return minutes > 0 ? `${minutes}:${seconds.padStart(6, '0')}` : seconds;
}

/**
 * A time and the recognition and execution that make it, each written with
 * its unit ("4.893s"; `unit` '' for none) and adding up as written: execution is what is left of
 * the time once both are rounded (means end between two milliseconds).
 */
export function formatSplit({ ms, recognitionMs }: { ms: number; recognitionMs: number }, unit = 's'): { time: string; recognition: string; execution: string } {
  const [time, recognition] = [Math.round(shown(ms, {})), Math.round(shown(recognitionMs, {}))];
  const write = (value: number) => `${formatSolveTime(value, { asIs: true })}${unit}`;
  return { time: write(time), recognition: write(recognition), execution: write(Math.max(0, time - recognition)) };
}

/**
 * A time as the big timer shows it, in two parts so the thousandths can be
 * drawn smaller: seconds (minutes when longer, "1:02") and the thousandths
 * (".345"), cut rather than rounded as a timer is. The time is the
 * milliseconds kept (a solve's, or a practice's seconds times 1000), with a
 * hair added so a sum like 1.23 s (1229.9999…) still shows as .230.
 */
export function timerParts(ms: number, how: Shown = {}): { whole: string; fraction: string } {
  ms = shown(ms, how);
  const total = Number.isFinite(ms) ? Math.max(0, Math.floor(ms + 1e-6)) : 0;
  const minutes = Math.floor(total / 60000);
  const rest = total - minutes * 60000;
  const seconds = Math.floor(rest / 1000);
  return {
    whole: minutes > 0 ? `${minutes}:${String(seconds).padStart(2, '0')}` : String(seconds),
    fraction: `.${String(rest % 1000).padStart(3, '0')}`,
  };
}

/**
 * A time to the thousandth in one piece, as the big timer shows it
 * ("12.345", "1:02.345"): the result's times beside the timer (a DNF's time
 * measured, the recognition, a stage's figures on its own page).
 */
export function formatTimerTime(ms: number, how: Shown = {}): string {
  const { whole, fraction } = timerParts(ms, how);
  return `${whole}${fraction}`;
}

/**
 * A solve's time as a post or a link's card gives it: 12.345, 15.872+ with
 * +2, DNF. Always as measured: what is passed on is never scaled.
 */
export function formatShareTime({ ms, penalty }: { ms: number; penalty?: Penalty }): string {
  if (penalty === 'dnf') return 'DNF';
  return penalty === 'plus2' ? `${formatTimerTime(ms + 2000, { asIs: true })}+` : formatTimerTime(ms, { asIs: true });
}

/**
 * A time in the stages table: seconds to the tenth with their unit ("4.4s",
 * "62.3s" past a minute), cut as a timer is, with the same hair as
 * timerParts.
 */
export function formatStageTime(ms: number, how: Shown = {}): string {
  ms = shown(ms, how);
  const total = Number.isFinite(ms) ? Math.max(0, Math.floor(ms + 1e-6)) : 0;
  const tenths = Math.floor(total / 100);
  return `${Math.floor(tenths / 10)}.${tenths % 10}s`;
}

/** The inspection in whole seconds with their unit, cut as a timer is ("8s"), as the stages' times carry theirs. Never scaled: the inspection is WCA's 15 seconds. */
export const formatInspection = (ms: number): string => `${Math.floor(Math.max(0, ms) / 1000)}s`;

/** A solve's time with its penalty: "8.900+" for a +2 (two seconds added), "DNF" for a DNF. */
export function formatRecordTime(record: { ms: number; penalty?: Penalty }): string {
  if (record.penalty === 'dnf') return 'DNF';
  if (record.penalty === 'plus2') return `${formatSolveTime(record.ms + 2000)}+`;
  return formatSolveTime(record.ms);
}
