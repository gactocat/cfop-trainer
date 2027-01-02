'use client';

import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import { toneOf, type HoldPhase } from '@/lib/hold-timer';
import { timerStageOf } from '@/lib/solve/solve-screen';
import { useCubeProblem, useNow } from '../SolveScreens';
import { runningDigitsEm, TimerDigits } from '../TimerDigits';
import { NextAction, TimerFace, TimerProblem } from '../TimerFace';
import { TimerFrame } from '../SolveTimer';
import type { CubeGuide } from '../VirtualCube';

// The drills with a timer in the solve's places (SolveTimer.tsx): the setup's or the
// scramble's panel, the 3D cube, and the digits, where a hold starts. A drill's own
// result stays as it is.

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

interface FaceProps {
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
  onPress?: (event: ReactPointerEvent) => void;
}

const stageOf = ({ by, ready, inspectionSince = null, timingSince, hold }: FaceProps, result = false) =>
  timerStageOf({ result, timing: timingSince !== null, inspecting: inspectionSince !== null, hold, cubeReady: by === 'cube' && ready });

/** A drill's digits: what is waited for, the inspection, the hold and the time. */
function DrillFace({ by, label, ready, setUp = false, inspect = false, inspectionSince = null, limitMs = 0, timingSince, hold, onPress }: FaceProps) {
  const { t } = useT();
  const tone = toneOf(hold);
  const next: string[] | null = timingSince !== null || tone === 'held' ? null
    : by === 'cube' ? (ready ? [t('timer.turn')] : [t(setUp ? 'timer.setup' : 'timer.scramble')])
      : !ready ? null : tone === 'ready' ? [t('timer.release')] : inspect ? [t('timer.inspect'), t('timer.inspect.key')] : [t('timer.hold'), t('timer.hold.key')];
  return (
    <TimerFace label={next?.[1] ?? next?.[0] ?? label} onPress={onPress}>
      <div className="tc-over" />
      <Digits timingSince={timingSince} inspectionSince={inspectionSince} limitMs={limitMs} hold={hold} />
      <div className="tc-line">{next && <NextAction key={next[0]} touch={next[0]} keys={next[1]} />}</div>
    </TimerFace>
  );
}

/** The digits alone, in a drill's card with no cube (the algorithm repeat). */
export function DrillDigits(props: FaceProps) {
  return <div className="tc-alone" data-stage={stageOf(props)}><DrillFace {...props} /></div>;
}

/** A drill's screen from its setup to the stop. `over`: its guide band and its controls, over the panel; `result`: what is asked after it (ResultRows), in the timer's place. */
export function DrillTimer({ frame, over, head, guide, view, cover, onStop, row, result, ...face }: FaceProps & {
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
  const stage = stageOf(face, Boolean(result));
  return (
    <TimerFrame by={face.by} stage={stage} label={frame} className={`tc-drill ${over ? 'tc-drill-over' : ''}`} over={over} head={head}
      away={stage === 'timing' || stage === 'held' || stage === 'ready'} guide={guide} view={view} cover={cover} onStop={onStop}>
      {result || (
        <div className="tc-timer">
          <DrillFace {...face} />
          <div className="flex min-h-10 w-full items-center justify-center text-center">{stage === 'rest' && problem ? <TimerProblem text={problem} /> : row}</div>
        </div>
      )}
    </TimerFrame>
  );
}
