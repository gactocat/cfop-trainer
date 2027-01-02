'use client';

import { useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useSmartCube } from '@/hooks/useSmartCube';
import { useShownSolve } from '@/hooks/useSolves';
import { useSolveSettings } from '@/hooks/useSolveSettings';
import { useT } from '@/hooks/useT';
import { toneOf, type HoldPhase } from '@/lib/hold-timer';
import { inspectionCall, inspectionCalls, inspectionShown, type InspectionSeconds } from '@/lib/solve/inspection';
import { recordReplay } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { timerStageOf } from '@/lib/solve/solve-screen';
import { NO_EVALUATION } from '@/lib/solve/solve-evaluation';
import { formatInspection, formatTimerTime } from '@/lib/solve/solve-stats';
import { CubeBoxContext, CubeSlotContext, SlotCube, useCubeSlot, type CaseCube } from './CubeSlot';
import { AverageLine, EvaluationFreshContext, JudgedTime, StageEvaluationContext, useEvalPreview, useSolveEvaluation } from './SolveEvaluation';
import { ResultBody, ScrambleHead, SolveFigures, useCubeProblem, useNow } from './SolveScreens';
import { SolveScale } from './SolveScale';
import { ReplayClock } from './ReplayClock';
import { runningDigitsEm, TimerDigits, timerDigitsEm } from './TimerDigits';
import { NextAction, TimerFace, TimerProblem } from './TimerFace';
import { PenaltySwitch } from './SolvePenalty';
import { TimerMotion } from './TimerMotion';
import { motionStyle } from '@/lib/timer-motion';
import { NOTICE_TEXT } from './ui';
import type { CubeGuide } from './VirtualCube';
import './solve-timer.css';

// A solve's screen: the scramble in its panel, the 3D cube, and under it the
// digits, then the result in the same frame.
//
// One frame (TimerFrame) from the scramble to the result: the cube, whose player
// stays (CubeSlot), and the digits keep their places, and only what differs comes
// or goes, in one motion (TimerMotion). By hand a hold on the room under the cube
// starts (TimerFace; nothing outside it does) and a press anywhere stops; one line
// under the digits says what to do now. With a smart cube nothing is pressed.
//
// As it stops, the digits are the result's: the averages under them, by hand the
// inspection after those and the penalty as the time is pressed (PenaltySwitch), a
// smart cube's figures, and Next alone in the foot. The record's own line (RecordLine)
// comes over the panel, which stands that much lower then, seen by no one: it was away
// while the time ran. A smart cube's replay and stages follow. A solve's page in the
// records and a shared solve's are the same frame (SolveResult), as are a practice
// (PracticeTimer.tsx) and the drills with a timer (drills/DrillTimer.tsx).
//
// What starts, stops and counts is ModeSolve's and its hooks'.

/** The digits of an attempt, the inspection's name over them: the one part drawn again for each frame. */
function AttemptTime({ timingSince, inspectionSince, inspectionSeconds, hold, shownMs = (ms) => ms, usualMs = 0 }: {
  /** The running time as shown (a cube's solve as developer mode scales it). */
  shownMs?: (elapsed: number) => number;
  /** What a solve takes this solver, 0 where that is not known. */
  usualMs?: number;
  timingSince: number | null;
  inspectionSince: number | null;
  inspectionSeconds: InspectionSeconds;
  hold: HoldPhase;
}) {
  const { t } = useT();
  const now = useNow(timingSince !== null || inspectionSince !== null);
  const inspected = inspectionSince === null || timingSince !== null ? null : Math.max(0, now - inspectionSince);
  const shown = inspected === null ? null : inspectionShown(inspected, inspectionSeconds);
  const call = inspected === null ? null : inspectionCall(inspected, inspectionSeconds);
  const ran = timingSince === null ? 0 : shownMs(Math.max(0, now - timingSince));
  const late = inspected !== null && inspected >= inspectionCalls(inspectionSeconds)[1];
  return (
    <>
      <div data-ui="TimerFace.label" className="tc-over">
        {shown && <span className={`text-note font-medium ${late ? NOTICE_TEXT : 'text-faint'}`}>{t('solve.inspection')}</span>}
        <span className="sr-only" aria-live="polite">{call !== null && t('solve.inspection.call', { seconds: call })}</span>
      </div>
      <div className="tc-digits" style={{ '--digits-em': runningDigitsEm(ran, usualMs) } as CSSProperties}>
        {shown
          ? <TimerDigits size="inherit" tone={toneOf(hold)} text={'seconds' in shown ? String(shown.seconds) : shown.penalty === 'plus2' ? '+2' : 'DNF'} />
          : <TimerDigits size="inherit" tone={toneOf(hold)} ms={ran} />}
      </div>
    </>
  );
}

/**
 * The frame every moment of a solve is in, and a solve's page in the records:
 * `over` (a record's neighbours), the record's own `line`, the panel with the moves
 * (`head`), the one cube, and `children` (the digits or the result's rows, what follows).
 * `shows`, `says`: what it shows and what it says to do, in words that change with them
 * alone: where given, each change is a motion (TimerMotion), on a record's `page` only one of the record itself.
 */
export function TimerFrame({ by, stage, label, className = '', replay = false, tall = false, page = false, over, line, head, away = false, guide, view = '', of, cover, onStop, shows, says = '', shown = null, children }: {
  page?: boolean;
  shows?: string;
  says?: string;
  /** The result on show. */
  shown?: string | null;
  by: 'hand' | 'cube';
  stage: string;
  label: string;
  className?: string;
  /** A result whose cube is stepped through its solve: it stays in view over the stages. */
  replay?: boolean;
  /** A smart cube's solve, with its stages: in two columns the right one begins at the top. */
  tall?: boolean;
  over?: ReactNode;
  /** A result's record, over the panel: when it was made and what can be done with it (RecordLine). */
  line?: ReactNode;
  head: ReactNode;
  /** The scramble leaves while a solve is under way. */
  away?: boolean;
  guide: CubeGuide | null;
  /** What the cube shows, the scramble or the case: a view turned by dragging goes back as it changes. */
  view?: string;
  /** A practice's case, on its cube. */
  of?: CaseCube | null;
  /** In the cube's place, which stays under it out of sight. */
  cover?: ReactNode;
  onStop?: (event: ReactPointerEvent) => void;
  children: ReactNode;
}) {
  const slot = useCubeSlot();
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLElement>(null);
  const still = stage !== 'result';
  return (
    <CubeSlotContext.Provider value={slot}>
    <CubeBoxContext.Provider value={box}>
      <section ref={frame} style={motionStyle as CSSProperties} data-ui="SolveFrame" data-motion={shows !== undefined || undefined} data-by={by} data-stage={stage} data-replay={replay || undefined} data-practice={of !== undefined || undefined} data-solve-scaled aria-label={label}
        onPointerDown={onStop} onContextMenu={still ? (event) => event.preventDefault() : undefined}
        className={`tc w-full ${tall ? 'tc-tall' : ''} relative mx-auto ${still ? 'select-none touch-none [-webkit-touch-callout:none]' : ''} ${className}`}>
        {over && <div className="tc-over-all">{over}</div>}
        {line && <div data-ui="ResultHead" className="tc-when">{line}</div>}
        <SlotCube slot={slot} box={box} guide={guide} still={stage === 'held' || stage === 'ready' || stage === 'timing'} view={stage === 'result' ? 'result' : view} of={of} cover={cover} />
        <div className={`tc-head ${away ? 'tc-away' : ''}`} aria-hidden={away || undefined}>{head}</div>
        <div className="tc-side">{children}</div>
        {shows !== undefined && <TimerMotion key={page ? shown : 'timer'} frame={frame} shows={shows} moment={`${stage} ${says}`} result={shown} />}
      </section>
    </CubeBoxContext.Provider>
    </CubeSlotContext.Provider>
  );
}

/** A result's time, as large as its row has room for (`em`: its width at 1em). */
export function ResultDigits({ em, children }: { em: number; children: ReactNode }) {
  return <div data-ui="ResultTime.digits" className="tc-time" style={{ '--digits-em': em } as CSSProperties}>{children}</div>;
}

/**
 * A result's rows, in the timer's room: the time with its averages, the
 * figures of this attempt, and alone in the foot the way on (`next`). `over`:
 * small and quiet over the time (a DNF's time measured). `penalty`: what the time opens as it is pressed (PenaltySwitch). What belongs to the record is over the panel (RecordLine).
 */
export function ResultRows({ over, penalty, time, averages, table, buttons, next }: {
  over?: ReactNode;
  penalty?: ReactNode;
  time: ReactNode;
  averages?: ReactNode;
  table?: ReactNode;
  /** What is asked after a drill, in a row of its own. */
  buttons?: ReactNode;
  next?: ReactNode;
}) {
  return (
    <div data-ui="ResultTime" className="tc-timer tc-result">
      <div className="tc-judged">
        {over && <p data-ui="ResultTime.over" className="tc-time-over text-note font-medium text-faint">{over}</p>}
        {time}
        {penalty}
        {averages}
      </div>
      {(table || buttons) && (
        <div className="tc-lines">
          {table && <div className="tc-table">{table}</div>}
          {buttons && <div data-ui="ResultTime.buttons" className="tc-buttons">{buttons}</div>}
        </div>
      )}
      {next && <div data-ui="ResultTime.buttons" className="tc-next">{next}</div>}
    </div>
  );
}

/** The averages under the time. */
export function UnderTime({ children }: { children: ReactNode }) {
  return <div className="tc-average text-read font-medium empty:hidden">{children}</div>;
}

/** A finished solve in the frame: its time and rows, then what a smart cube's has besides. */
function ResultSide({ record: measured, history, arrive, penalty = false, actions }: {
  record: SolveRecord;
  history?: readonly SolveRecord[];
  /** Just stopped: its marks play their moment, its Best tags are as of the solve. */
  arrive: boolean;
  /** +2 and DNF can be set here. */
  penalty?: boolean;
  actions?: ReactNode;
}) {
  const record = useShownSolve(measured);
  const evaluation = useSolveEvaluation(record, history, arrive ? 'then' : 'now');
  const preview = useEvalPreview();
  // The marks' moment is played once for a solve: not again as a penalty is taken off its time.
  const [first] = useState(record.penalty);
  const [marked, setMarked] = useState(false);
  const [spent, setSpent] = useState(false);
  if (!marked && (evaluation?.time || evaluation?.ao5?.best || evaluation?.ao12?.best)) setMarked(true);
  if (marked && !spent && record.penalty !== first) setSpent(true);
  const fresh = (arrive && !spent) || preview !== 'none';
  const { frame } = useSolveSettings(record.event);
  // Where it can be set, the penalty is said there: no + after the digits, which stay in the middle.
  const digits = record.penalty === 'dnf' ? { text: 'DNF' } : record.penalty === 'plus2' ? { ms: record.ms + 2000, ...(penalty ? {} : { suffix: '+' }) } : { ms: record.ms };
  const byHand = record.timer === 'hand';
  const inspection = byHand && record.inspectionMs !== undefined ? formatInspection(record.inspectionMs) : null;
  const measuredTime = record.penalty === 'dnf' && record.ms > 0 && <span className="font-mono tabular-nums">({formatTimerTime(record.ms)})</span>;
  return (
    <StageEvaluationContext.Provider value={evaluation ?? NO_EVALUATION}>
      <EvaluationFreshContext.Provider value={fresh}>
        <ResultBody record={record} fallback={frame}>
          <ResultRows next={actions}
            over={measuredTime}
            penalty={penalty && <PenaltySwitch record={measured} em={timerDigitsEm(digits)} />}
            time={(
              <ResultDigits em={timerDigitsEm(digits)}>
                <JudgedTime judgement={evaluation?.time ?? null} fresh={fresh}>
                  {record.penalty ? <TimerDigits size="inherit" {...digits} /> : <ReplayClock size="inherit" ms={record.ms} />}
                </JudgedTime>
              </ResultDigits>
            )}
            averages={<UnderTime><AverageLine ao5={evaluation?.ao5 ?? null} ao12={evaluation?.ao12 ?? null} inspection={inspection} /></UnderTime>}
            table={!byHand && <SolveFigures record={record} />} />
        </ResultBody>
      </EvaluationFreshContext.Provider>
    </StageEvaluationContext.Provider>
  );
}

const useReplays = (record: SolveRecord | null) => useMemo(() => record !== null && recordReplay(record) !== null, [record]);

/** A solve's page in the records, and a shared solve's: the same frame, what goes with the page over it. */
export function SolveResult({ record, history, label, line, nav, scrambleAction, penalty = false }: {
  record: SolveRecord;
  history?: readonly SolveRecord[];
  label: string;
  line?: ReactNode;
  nav?: ReactNode;
  scrambleAction?: ReactNode;
  /** +2 and DNF can be set here: one's own record, timed by hand. */
  penalty?: boolean;
}) {
  const { t } = useT();
  const replay = useReplays(record);
  return (
    <SolveScale value>
      <TimerFrame page by={record.timer} stage="result" className="tc-opened tc-page" label={label} shows={`${record.id} ${record.penalty}`} shown={record.id} replay={replay} tall={record.timer === 'cube'} over={nav} line={line} guide={null}
        head={<ScrambleHead scramble={record.scramble} tokens={record.scramble.split(' ')} done={null} lines={3} title={t('solve.scramble.section')} action={scrambleAction} />}>
        <ResultSide key={record.id} record={record} history={history} arrive={false} penalty={penalty} />
      </TimerFrame>
    </SolveScale>
  );
}

export function SolveTimer({ by, moves, status, onStop, shownMs, label, ready, inspectionOn, inspectionSince, inspectionSeconds, timingSince, hold, onPress, head, guide, scramble, history, usualMs, dnf, result }: {
  /** What starts and stops it. */
  by: 'hand' | 'cube';
  /** The moves in the panel until a result has it: the scramble, or the way to it. */
  moves: string;
  /** What the cube is waited for, in place of what to do now. */
  status?: ReactNode;
  /** A press anywhere, where it stops what the cube cannot (its link gone). */
  onStop?: (event: ReactPointerEvent) => void;
  shownMs?: (elapsed: number) => number;
  label: string;
  /** There is a scramble, so a press starts; with a smart cube, it is scrambled, so a turn does. */
  ready: boolean;
  inspectionOn: boolean;
  inspectionSince: number | null;
  inspectionSeconds: InspectionSeconds;
  timingSince: number | null;
  hold: HoldPhase;
  onPress?: (event: ReactPointerEvent) => void;
  /** The scramble in its panel (ScrambleHead). */
  head: ReactNode;
  /** What the cube shows until a result has it. */
  guide: CubeGuide | null;
  scramble: string | null;
  history?: readonly SolveRecord[];
  /** What a solve takes this solver, 0 where that is not known. */
  usualMs: number;
  /** A smart cube's attempt under way ends with it. */
  dnf?: ReactNode;
  /** The solve just made, until Next or Try again. */
  result: { record: SolveRecord; line: ReactNode; penalty: boolean; actions?: ReactNode } | null;
}) {
  const { t } = useT();
  const problem = useCubeProblem();
  const { status: link, battery } = useSmartCube();
  const replay = useReplays(result?.record ?? null);
  const inspecting = inspectionSince !== null && timingSince === null;
  const cubed = by === 'cube';
  const stage = timerStageOf({ result: result !== null, timing: timingSince !== null, inspecting, hold, cubeReady: cubed && ready });
  const away = stage !== 'rest' && stage !== 'result';
  const next = cubed ? (stage === 'timing' ? null : ready ? [t('timer.turn'), t('timer.turn')] : [t('timer.scramble'), t('timer.scramble')])
    : !ready ? null : stage === 'rest' && inspectionOn ? [t('timer.inspect'), t('timer.inspect.key')] : stage === 'rest' || stage === 'inspection' ? [t('timer.hold'), t('timer.hold.key')] : stage === 'ready' ? [t('timer.release'), t('timer.release')] : null;
  return (
    <TimerFrame by={by} stage={stage} label={label} replay={replay} tall={result?.record.timer === 'cube'} line={result?.line} head={head} away={away} guide={guide} view={scramble ?? ''} onStop={onStop}
      shown={result?.record.id ?? null}
      // A result has its own scramble, whatever comes next meanwhile; the cube's sign in the panel changes as it connects and as its battery is known.
      shows={[result ? `${result.record.id} ${result.record.penalty}` : moves, by, result ? '' : `${link} ${battery === null}`].join('|')}
      says={result ? '' : [problem, next?.[0], typeof status === 'string' ? status : !!status].join('|')}>
      {result ? <ResultSide key={result.record.id} record={result.record} history={history} arrive penalty={result.penalty} actions={result.actions} /> : (
        <div className="tc-timer">
          <TimerFace label={next ? next[1] : label} onPress={onPress}>
            <AttemptTime timingSince={timingSince} inspectionSince={inspectionSince} inspectionSeconds={inspectionSeconds} hold={hold} shownMs={shownMs} usualMs={1.1 * usualMs} />
            <div className="tc-line">
              {dnf || (stage === 'rest' && problem ? <TimerProblem text={problem} /> : !away && status ? <span className="text-read font-medium text-secondary">{status}</span> : next && <NextAction key={next[0]} touch={next[0]} keys={next[1]} />)}
            </div>
          </TimerFace>
        </div>
      )}
    </TimerFrame>
  );
}
