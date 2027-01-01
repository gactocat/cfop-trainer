'use client';

import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import { HOLD_MS, toneOf, type HoldPhase } from '@/lib/hold-timer';
import { timerStageOf } from '@/lib/solve/solve-screen';
import { useCubeProblem, useNow } from '../SolveScreens';
import { runningDigitsEm, TimerDigits } from '../TimerDigits';
import { RingFill, RingWhole, TimerRing } from '../TimerRing';
import { NextAction, RingProblem, TimerFrame } from '../SolveTimer';
import type { CubeGuide } from '../VirtualCube';

// The drills with a timer in the solve's places
// (SolveTimer.tsx): the setup's or the scramble's panel, the 3D cube, and the
// round button that starts. A drill's own result stays as it is.

/** One lap of the ring without earlier attempts to average. */
const FIRST_LAP_MS = 10_000;
/** One lap: the mean of the drill's latest dozen like it. */
export function drillLapMs(times: readonly number[]): number {
  const latest = times.filter((ms) => ms > 0).slice(-12);
  return latest.length ? latest.reduce((sum, ms) => sum + ms, 0) / latest.length : FIRST_LAP_MS;
}

function Digits({ timingSince, inspectionSince, limitMs, hold }: { timingSince: number | null; inspectionSince: number | null; limitMs: number; hold: HoldPhase }) {
  const since = timingSince ?? inspectionSince;
  const now = useNow(since !== null);
  const gone = since === null ? 0 : Math.max(0, now - since);
  const counted = timingSince === null && inspectionSince !== null && toneOf(hold) === 'plain';
  return (
    <div className="tc-digits" style={{ '--digits-em': runningDigitsEm(timingSince === null ? 0 : gone) } as CSSProperties}>
      {counted ? <TimerDigits size="inherit" text={String(limitMs > 0 ? Math.max(0, Math.ceil((limitMs - gone) / 1000)) : Math.floor(gone / 1000))} />
        : <TimerDigits size="inherit" tone={toneOf(hold)} ms={timingSince === null ? 0 : gone} />}
    </div>
  );
}

interface RingProps {
  by: 'hand' | 'cube';
  label: string;
  /** There is something to start on; with a smart cube, it is set up. */
  ready: boolean;
  /** A smart cube is set up as a case, not scrambled. */
  setUp?: boolean;
  /** The first press starts an inspection. */
  inspect?: boolean;
  inspectionSince?: number | null;
  /** The inspection's length; 0: as long as one likes. */
  limitMs?: number;
  timingSince: number | null;
  hold: HoldPhase;
  lapMs: number;
  onPress?: (event: ReactPointerEvent) => void;
}

/** The round button of a drill: what it is waiting for, the inspection, the hold and the time. */
export function DrillRing({ by, label, ready, setUp = false, inspect = false, inspectionSince = null, limitMs = 0, timingSince, hold, lapMs, onPress }: RingProps) {
  const { t } = useT();
  const tone = toneOf(hold);
  const timing = timingSince !== null;
  const held = !timing && tone === 'held';
  const armed = !timing && tone === 'ready';
  const next: string[] | null = timing || held ? null
    : by === 'cube' ? (ready ? [t('timer.turn')] : [t(setUp ? 'timer.setup' : 'timer.scramble')])
      : !ready ? null : armed ? [t('timer.release')] : inspect ? [t('timer.inspect'), t('timer.inspect.key')] : [t('timer.hold'), t('timer.hold.key')];
  return (
    <TimerRing label={next?.[1] ?? next?.[0] ?? label} track down={held || armed} onPress={onPress && ((event) => { if (!document.querySelector('[data-app-overlay]')) onPress(event); })}
      meter={(
        <>
          {inspectionSince !== null && limitMs > 0 && !timing && <RingFill ms={limitMs} since={inspectionSince} steps={limitMs / 1000} className={held || armed ? 'invisible' : ''} />}
          {held && <RingFill ms={HOLD_MS} className="to-held" />}
          {armed && <RingWhole className="to-ready" />}
          {timing && <RingFill ms={lapMs} since={timingSince} steps={60} className="to-running" />}
        </>
      )}>
      <div className="tc-over" />
      <Digits timingSince={timingSince} inspectionSince={inspectionSince} limitMs={limitMs} hold={hold} />
      <div className="tc-line">{next && <NextAction key={next[0]} touch={next[0]} keys={next[1]} />}</div>
    </TimerRing>
  );
}

/** A drill's screen from its setup to the stop. `over`: its guide band and its controls, over the panel; `result`: what is asked after it (ResultRows), in the timer's place. */
export function DrillTimer({ frame, over, head, guide, view, cover, onStop, row, result, ...ring }: RingProps & {
  /** What the frame is called. */
  frame: string;
  over?: ReactNode;
  head: ReactNode;
  guide: CubeGuide | null;
  /** Its scramble or setup: a view of the cube turned by dragging goes back with the next. */
  view: string;
  /** In the cube's place, over it (a drill done without looking). */
  cover?: ReactNode;
  onStop?: (event: ReactPointerEvent) => void;
  row?: ReactNode;
  result?: ReactNode;
}) {
  const problem = useCubeProblem();
  const timing = ring.timingSince !== null;
  const stage = timerStageOf({ result: Boolean(result), timing, inspecting: ring.inspectionSince != null, hold: ring.hold, cubeReady: ring.by === 'cube' && ring.ready });
  return (
    <TimerFrame by={ring.by} stage={stage} label={frame} className={`tc-drill ${over ? 'tc-drill-over' : ''}`} over={over} head={head}
      away={stage === 'timing' || stage === 'held' || stage === 'ready'} guide={guide} view={view} cover={cover} onStop={onStop}>
      {result || (
        <div className="tc-timer">
          <DrillRing {...ring} />
          <div className="flex min-h-10 w-full items-center justify-center text-center">{stage === 'rest' && problem ? <RingProblem text={problem} /> : row}</div>
        </div>
      )}
    </TimerFrame>
  );
}
