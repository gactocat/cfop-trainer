// A solve from a scramble goes from the scramble (turn it on the cube) to the
// timer (inspection, a press held to get ready, the solve) and the result
// (time, figures, stages; Try again or Next), all in one frame
// (components/SolveTimer.tsx). Where it is and what the frame shows follow from
// the solve's state, worked out here so the moves between them can be checked
// on their own (scripts/verify-solve.mts). They are the same for every kind of
// solve; only what the result lists differs.

import { toneOf, type HoldPhase } from '@/lib/hold-timer';

export type SolveScreen = 'scramble' | 'timer' | 'result';

export interface SolveFlow {
  /** A result is on screen (until Retry, Next or Undo). */
  result: boolean;
  /** The solve is being timed (by hand or by the cube). */
  timing: boolean;
  /** performance.now() when the inspection began (by a tap without a cube, by the cube reaching the scramble with one); null without one. */
  inspectionSince: number | null;
  /** The press on the screen, without a cube (see hold-timer.ts). */
  hold: HoldPhase;
  /** With a cube: it is in the scrambled state, waiting for its first turn. */
  cubeReady: boolean;
}

/**
 * The screen a solve is on. The timer takes over as soon as there is
 * something to time: a press held (red, then green), the inspection, a
 * cube ready to start, or the solve.
 */
export function solveScreenOf(flow: SolveFlow): SolveScreen {
  if (flow.result) return 'result';
  if (flow.timing || flow.inspectionSince !== null || flow.cubeReady) return 'timer';
  return flow.hold === 'pressed' || flow.hold === 'armed' || flow.hold === 'running' ? 'timer' : 'scramble';
}

/**
 * What the frame of a solve, a practice or a drill shows (its `data-stage`):
 * waiting (`rest`, or `armed` with a smart cube set up, whose first turn
 * starts it), the inspection, a press held too briefly to start (`held`, red),
 * one that starts when let go (`ready`, green), the time running, the result.
 */
export type TimerStage = 'rest' | 'armed' | 'inspection' | 'held' | 'ready' | 'timing' | 'result';

/** A press held during the inspection shows as held; the inspection counts on under it. */
export function timerStageOf({ result, timing, inspecting = false, hold, cubeReady }: { result: boolean; timing: boolean; inspecting?: boolean; hold: HoldPhase; cubeReady: boolean }): TimerStage {
  if (result) return 'result';
  if (timing) return 'timing';
  const tone = toneOf(hold);
  if (tone !== 'plain') return tone;
  return inspecting ? 'inspection' : cubeReady ? 'armed' : 'rest';
}

/**
 * Whether a press on the screen (a tap, a click, Space) stops the attempt
 * being timed. A solve timed by hand stops on a press; one the smart cube
 * times stops only when the cube is done (or on DNF), so touching the
 * screen mid-solve cannot end it. When the cube no longer times it (it
 * dropped, or came back with a fresh attempt), a press stops it again so it
 * can always be ended.
 */
export function pressStops(timing: 'hand' | 'cube' | null, cubeTiming: boolean): boolean {
  if (timing === 'hand') return true;
  return timing === 'cube' && !cubeTiming;
}
