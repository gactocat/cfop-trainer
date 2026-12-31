'use client';

import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useHeaderSlot } from '@/hooks/useHeaderSlot';
import { useT } from '@/hooks/useT';
import { HEADER_ACTIONS_ID } from '@/lib/header-slots';
import { HOLD_MS, toneOf, type HoldPhase } from '@/lib/hold-timer';
import type { TimerWay } from '@/lib/timer-sample';
import { useNow } from '../SolveScreens';
import { TimerDigits } from '../TimerDigits';
import { OutlineFill, OutlineWhole, TimerRing } from '../TimerOutline';
import { NextAction, SampleFrame, TimerSampleSwitch } from '../TimerSamples';
import type { CubeGuide } from '../VirtualCube';

// SAMPLE, this branch only: the drills with a timer in the solve's new places
// (TimerSamples.tsx): the setup's or the scramble's panel, the 3D cube, and the
// round button that starts. A drill's own result stays as it is.

/** One lap of the ring without earlier attempts to average. */
const FIRST_LAP_MS = 10_000;
/** One lap: the mean of the drill's latest dozen like it. */
export function drillLapMs(times: readonly number[]): number {
  const latest = times.filter((ms) => ms > 0).slice(-12);
  return latest.length ? latest.reduce((sum, ms) => sum + ms, 0) / latest.length : FIRST_LAP_MS;
}

/** The branch's switch, in a drill's header. */
export function DrillSampleSwitch() {
  const actions = useHeaderSlot(HEADER_ACTIONS_ID);
  return actions && createPortal(<div className="ml-auto flex shrink-0 items-center"><TimerSampleSwitch /></div>, actions);
}

function Digits({ timingSince, inspectionSince, limitMs, hold }: { timingSince: number | null; inspectionSince: number | null; limitMs: number; hold: HoldPhase }) {
  const since = timingSince ?? inspectionSince;
  const now = useNow(since !== null);
  const gone = since === null ? 0 : Math.max(0, now - since);
  const counted = timingSince === null && inspectionSince !== null && toneOf(hold) === 'plain';
  return (
    <div className="tc-digits">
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
          {inspectionSince !== null && limitMs > 0 && !timing && <OutlineFill ms={limitMs} since={inspectionSince} steps={limitMs / 1000} className={held || armed ? 'invisible' : ''} />}
          {held && <OutlineFill ms={HOLD_MS} className="to-held" />}
          {armed && <OutlineWhole className="to-ready" />}
          {timing && <OutlineFill ms={lapMs} since={timingSince} steps={60} className="to-running" />}
        </>
      )}>
      <div className="tc-over" />
      <Digits timingSince={timingSince} inspectionSince={inspectionSince} limitMs={limitMs} hold={hold} />
      <div className="tc-line">{next && <NextAction key={next[0]} touch={next[0]} keys={next[1]} />}</div>
    </TimerRing>
  );
}

/** A drill's screen from its setup to the stop. `over`: its guide band and its controls, over the panel; `result`: what is asked after it, in the timer's place. */
export function DrillSample({ way, frame, over, head, guide, cover, onStop, row, result, ...ring }: RingProps & {
  way: TimerWay;
  /** What the frame is called. */
  frame: string;
  over?: ReactNode;
  head: ReactNode;
  guide: CubeGuide | null;
  /** In the cube's place, over it (a drill done without looking). */
  cover?: ReactNode;
  onStop?: (event: ReactPointerEvent) => void;
  row?: ReactNode;
  result?: ReactNode;
}) {
  const tone = toneOf(ring.hold);
  const timing = ring.timingSince !== null;
  const stage = result ? 'result' : timing ? 'timing' : tone !== 'plain' ? tone : ring.inspectionSince != null ? 'inspection' : ring.by === 'cube' && ring.ready ? 'armed' : 'rest';
  return (
    <SampleFrame way={way} by={ring.by} stage={stage} label={frame} className={`tc-drill ${over ? 'tc-drill-over' : ''}`} over={over} head={head}
      away={timing || tone !== 'plain'} guide={guide} cover={cover} onStop={onStop}>
      <div className={`tc-timer ${result ? 'tc-result' : ''}`}>
        {result ?? (
          <>
            <DrillRing {...ring} />
            <div className="flex min-h-control w-full items-center justify-center text-center">{row}</div>
          </>
        )}
      </div>
    </SampleFrame>
  );
}
