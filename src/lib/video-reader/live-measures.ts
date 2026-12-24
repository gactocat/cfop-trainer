// What a solve in front of the camera says about the phone it was read on
// (docs/camera-solve.md, "The measurements"). Pure.

import { FRAMES_PER_SECOND } from '@/lib/video-frames/frame-source';
import { LIVE_STEPS, type LiveStep } from '@/lib/video-reader/live-reader';

export interface Spread { median: number; most: number }

/** The median, and what 95 % stay below. */
export function spreadOf(values: readonly number[]): Spread {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (part: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))] ?? 0;
  return { median: at(0.5), most: at(0.95) };
}

export interface CameraMeasures {
  frames: number;
  perSecond: number;
  /** ms between two frames at most. */
  longestGap: number;
  /** Of the 15 a second there should be. */
  missed: number;
}

/** From the frames' own times (s), in order. */
export function cameraMeasures(times: readonly number[]): CameraMeasures {
  const seconds = times.length > 1 ? times[times.length - 1] - times[0] : 0;
  let longest = 0;
  for (let i = 1; i < times.length; i++) longest = Math.max(longest, times[i] - times[i - 1]);
  return {
    frames: times.length,
    perSecond: seconds ? (times.length - 1) / seconds : 0,
    longestGap: longest * 1000,
    missed: Math.max(0, Math.round(seconds * FRAMES_PER_SECOND) + 1 - times.length),
  };
}

export type ReadingMeasures = Record<LiveStep | 'all', Spread>;

/** ms a frame, each step and together. */
export function readingMeasures(looks: readonly Record<LiveStep, number>[]): ReadingMeasures {
  const steps = LIVE_STEPS.map((step) => [step, spreadOf(looks.map((ms) => ms[step]))] as const);
  return { ...Object.fromEntries(steps), all: spreadOf(looks.map((ms) => LIVE_STEPS.reduce((sum, step) => sum + ms[step], 0))) } as ReadingMeasures;
}
