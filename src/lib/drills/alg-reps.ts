// The algorithm repeat drill: one algorithm turned a few times in a row,
// to take out the stops in it (a regrip) and even out its speed. On a
// smart cube each reported quarter turn is followed through the
// algorithm's moves as a setup's are (setup-guide.ts): a move is done when
// its quarters add up, a turn that does not fit is a mistake. Each move's
// start and end are kept on the cube's clock, and a gap before a move
// well over the usual one is a stop (as a practice's runs are split,
// practice-runs.ts), with more room on a cube without a clock, whose
// times carry Bluetooth's delay (docs/smart-cube.md).
//
// Pure: no React, no storage.

import type { Face } from '@/lib/smart-cube/cube-state';
import type { Frame } from '@/lib/smart-cube/holding';
import { advanceGuide, GUIDE_START, planSetup, type GuideProgress, type SetupPlan } from '@/lib/smart-cube/setup-guide';

export const REP_COUNTS = [3, 5, 10] as const;
export type RepCount = (typeof REP_COUNTS)[number];
export const DEFAULT_REPS: RepCount = 5;
export const isRepCount = (n: unknown): n is RepCount => REP_COUNTS.includes(n as RepCount);

/** A reported quarter turn on the cube's clock. */
export interface RepQuarter {
  face: Face;
  amount: 1 | 3;
  cubeTime: number;
}

/** A move's first quarter and the one that finished it, cube clock (ms). */
export interface StepTime { start: number; end: number }

export interface DoneRep {
  steps: StepTime[];
  /** A turn that did not fit the algorithm was made in it. */
  broken: boolean;
}

export interface RepTrack {
  algorithm: string;
  reps: number;
  plan: SetupPlan;
  progress: GuideProgress;
  /** The current repetition's moves done. */
  steps: StepTime[];
  /** When the move under way began. */
  current: number | null;
  done: DoneRep[];
  /** A mistake in the current repetition: the turns are not followed until the drill is told to go on or start over. */
  broken: boolean;
}

/** The moves of `algorithm` from the cube held as `frame`; null when it cannot be read or has none. */
export function planRep(algorithm: string, frame: Frame): SetupPlan | null {
  const plan = planSetup(algorithm, frame);
  return plan && plan.steps.length > 0 ? plan : null;
}

export function startTrack(algorithm: string, frame: Frame, reps: number): RepTrack | null {
  const plan = planRep(algorithm, frame);
  return plan && { algorithm, reps, plan, progress: GUIDE_START, steps: [], current: null, done: [], broken: false };
}

export const trackDone = (track: RepTrack) => track.done.length >= track.reps;

/** The next repetition, from how the last one leaves the cube held. */
function nextRep(track: RepTrack, finished: DoneRep): RepTrack {
  const done = [...track.done, finished];
  const plan = planRep(track.algorithm, track.plan.finalFrame) ?? track.plan;
  return { ...track, plan, progress: GUIDE_START, steps: [], current: null, done, broken: false };
}

/** One quarter turn followed: a move begun or done, a repetition done, or a mistake. */
export function trackQuarter(track: RepTrack, q: RepQuarter): RepTrack {
  if (track.broken || trackDone(track)) return track;
  const progress = advanceGuide(track.plan, track.progress, q.face, q.amount);
  if (progress.wrong.length > 0) return { ...track, progress, broken: true };
  const current = track.current ?? q.cubeTime;
  if (progress.step === track.progress.step) return { ...track, progress, current };
  const steps = [...track.steps, { start: current, end: q.cubeTime }];
  if (progress.step >= track.plan.steps.length) return nextRep(track, { steps, broken: false });
  return { ...track, progress, steps, current: null };
}

/** After a mistake: that repetition kept as broken, and the next one begun from the next turn. */
export const goOnTrack = (track: RepTrack): RepTrack => nextRep(track, { steps: track.steps, broken: true });

/** A gap (ms) before a move this long, against the usual gap, is a stop. */
export function stopGap(usualMs: number, cubeClock: boolean): number {
  return Math.max(usualMs * 2, usualMs + (cubeClock ? 150 : 250));
}

export interface RepStop {
  /** The move it came before (0 for the first, after the last repetition). */
  before: number;
  ms: number;
  /** When it began, ms from the repetition's first move (negative before it). */
  at: number;
}

export interface ReadRep {
  /** First move's start to the last's end, ms; null for a broken one. */
  ms: number | null;
  broken: boolean;
  steps: StepTime[];
  stops: RepStop[];
}

export interface RepReading {
  reps: ReadRep[];
  moves: number;
  /** The usual gap between moves (the median), ms. */
  usualMs: number;
  stopMs: number;
  /** Over the repetitions done without a mistake. */
  meanMs: number | null;
  /** Their standard deviation, ms. */
  spreadMs: number | null;
  tps: number | null;
  stopCount: number;
  longest: { rep: number; before: number; ms: number } | null;
  /** Per move: the repetitions that stopped before it. */
  stopsBefore: number[];
  /** First move to last, ms. */
  totalMs: number;
  broken: number;
}

const median = (values: readonly number[]) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** The repetitions read: each one's time, its stops (the gap before a repetition's first move counts as before move 1), and the whole. */
export function readReps(done: readonly DoneRep[], moves: number, cubeClock: boolean): RepReading {
  const gaps = done.filter((r) => !r.broken).flatMap((r) => r.steps.slice(1).map((s, i) => s.start - r.steps[i].end));
  const usualMs = Math.max(40, median(gaps) ?? 100);
  const stopMs = stopGap(usualMs, cubeClock);
  const stopsBefore = Array.from({ length: moves }, () => 0);
  let longest: RepReading['longest'] = null;
  const reps: ReadRep[] = done.map((rep, r) => {
    const steps = rep.steps;
    if (steps.length === 0) return { ms: null, broken: true, steps, stops: [] };
    const origin = steps[0].start;
    const stops: RepStop[] = [];
    const previous = done[r - 1]?.steps;
    if (previous?.length && !done[r - 1].broken) {
      const lead = steps[0].start - previous[previous.length - 1].end;
      if (lead >= stopMs) stops.push({ before: 0, ms: lead, at: -lead });
    }
    steps.slice(1).forEach((s, i) => {
      const gap = s.start - steps[i].end;
      if (gap >= stopMs) stops.push({ before: i + 1, ms: gap, at: steps[i].end - origin });
    });
    if (!rep.broken) {
      for (const stop of stops) {
        stopsBefore[stop.before]++;
        if (!longest || stop.ms > longest.ms) longest = { rep: r, before: stop.before, ms: stop.ms };
      }
    }
    return { ms: rep.broken ? null : steps[steps.length - 1].end - origin, broken: rep.broken, steps, stops };
  });
  const times = reps.flatMap((r) => (r.ms === null ? [] : [r.ms]));
  const meanMs = times.length ? times.reduce((a, b) => a + b, 0) / times.length : null;
  const spreadMs = meanMs === null ? null : Math.sqrt(times.reduce((a, t) => a + (t - meanMs) ** 2, 0) / times.length);
  const firstStep = done.find((r) => r.steps.length)?.steps[0];
  const lastRep = [...done].reverse().find((r) => r.steps.length);
  const totalMs = firstStep && lastRep ? lastRep.steps[lastRep.steps.length - 1].end - firstStep.start : 0;
  return {
    reps,
    moves,
    usualMs,
    stopMs,
    meanMs,
    spreadMs,
    tps: meanMs ? moves / (meanMs / 1000) : null,
    stopCount: reps.filter((r) => !r.broken).reduce((a, r) => a + r.stops.length, 0),
    longest,
    stopsBefore,
    totalMs,
    broken: reps.filter((r) => r.broken).length,
  };
}
