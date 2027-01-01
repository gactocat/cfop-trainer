'use client';

import { useMemo, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useShownSolve } from '@/hooks/useSolves';
import { useSolveSettings } from '@/hooks/useSolveSettings';
import { FIRST_LAP_MS } from '@/hooks/useLapMs';
import { useT } from '@/hooks/useT';
import { HOLD_MS, toneOf, type HoldPhase } from '@/lib/hold-timer';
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
import { TimerLookSwitch, useTimerLook } from './TimerLook';
import { RingFill, RingWhole, TimerRing } from './TimerRing';
import { CARD, GUIDE, NOTICE_TEXT } from './ui';
import type { CubeGuide } from './VirtualCube';
import './solve-timer.css';
import './timer-digits.css';

// A solve's screen: the scramble in its panel, the 3D cube, and under it the
// timer as a round button, then the result in the same frame.
//
// One frame (TimerFrame) from the scramble to the result: the panel and the
// cube, whose player stays (CubeSlot), keep their places, and only what differs
// comes or goes. By hand the timer is a button (TimerRing): its disc is the area
// that starts (nothing outside it does; a running timer stops anywhere). The
// ring round it is the only meter: the inspection used up, the hold filling,
// then the solve, one lap as long as the solver's own average (useLapMs); past
// it the ring stays whole and quiet. One line on the disc says the next action.
// With a smart cube nothing is pressed, so the ring has no disc.
//
// The round thing is the timer's alone: as it stops it goes, and its room holds
// the result, each row as wide as the panel: the time with the averages under
// it, a smart cube's figures (by hand the inspection alone, small over the
// time), then +2, DNF and Next where the thumb was. With a smart cube the replay
// stands over the time where the window has room for it, else after the rows;
// the stages follow. A solve's page in the records and a shared solve's are the
// same frame (SolveResult), as are a practice (PracticeTimer.tsx) and the drills
// with a timer (drills/DrillTimer.tsx).
//
// What starts, stops and counts is ModeSolve's and its hooks'.

/** The next action, in one line on the disc: by touch, and where a keyboard is likely (`key`). Its words are messages' `timer.…`. */
export function NextAction({ touch, keys = touch }: { touch: string; keys?: string }) {
  return (
    <p data-ui="TimerRing.next" className={`tc-next ${GUIDE}`}>
      <span className="keyboard:hidden">{touch}</span><span className="hidden keyboard:inline">{keys}</span>
    </p>
  );
}

/** Why the smart cube is not connected, on the ring's line in place of the next action: two lines at most, the whole of it in its tooltip and in the smart cube dialog. */
export function RingProblem({ text }: { text: string }) {
  return <p data-ui="TimerRing.problem" role="alert" title={text} className={`line-clamp-2 text-read leading-5 ${NOTICE_TEXT}`}>{text}</p>;
}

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
      <div data-ui="TimerRing.label" className="tc-over">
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
 * `over` (a record's neighbours), `when` it was made, the panel with the moves
 * (`head`), the one cube, and `children` (the ring with its rows, what follows).
 */
export function TimerFrame({ by, stage, label, className = '', replay = false, tall = false, over, when, head, away = false, guide, view = '', of, cover, onStop, children }: {
  by: 'hand' | 'cube';
  stage: string;
  label: string;
  className?: string;
  /** A result whose cube is stepped through its solve: it stays in view over the stages. */
  replay?: boolean;
  /** A smart cube's solve, with its stages: in two columns the right one begins at the top. */
  tall?: boolean;
  over?: ReactNode;
  /** A page's row on when it was made, and what can be done with it. */
  when?: ReactNode;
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
  const still = stage !== 'result';
  const look = useTimerLook() !== 'ring' ? 'td w-full' : `${CARD} tc w-full p-surface max-[360px]:p-item`;
  return (
    <CubeSlotContext.Provider value={slot}>
    <CubeBoxContext.Provider value={box}>
      <section data-ui="SolveFrame" data-by={by} data-stage={stage} data-replay={replay || undefined} data-practice={of !== undefined || undefined} data-solve-scaled data-solve-fit="set" aria-label={label}
        onPointerDown={onStop} onContextMenu={still ? (event) => event.preventDefault() : undefined}
        className={`${look} ${tall ? 'tc-tall' : ''} relative mx-auto ${still ? 'select-none touch-none [-webkit-touch-callout:none]' : ''} ${className}`}>
        <TimerLookSwitch />
        {over && <div className="tc-over-all">{over}</div>}
        {when && <div data-ui="ResultHead" className="tc-when">{when}</div>}
        <SlotCube slot={slot} box={box} guide={guide} still={stage === 'held' || stage === 'ready' || stage === 'timing'} view={stage === 'result' ? 'result' : view} of={of} cover={cover} />
        <div className={`tc-head ${away ? 'tc-gone' : ''}`} aria-hidden={away || undefined}>{head}</div>
        <div className="tc-side">{children}</div>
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
 * A result's rows from edge to edge, in the timer's room: the time with its
 * averages, the figures of this attempt, the buttons, then when it was made and
 * Share. `over`: small and quiet over the time (a DNF's time measured, the
 * inspection of a solve by hand). In the digits' look no button is wider than its
 * words: +2 and DNF (`penalty`) under the time they belong to, and Next (`next`)
 * in the last row with the date and Share (timer-digits.css, `data-row`).
 */
export function ResultRows({ over, time, averages, table, buttons, penalty, next, lead, corner }: {
  over?: ReactNode;
  time: ReactNode;
  averages?: ReactNode;
  table?: ReactNode;
  /** What is asked after a drill, in a row of its own. */
  buttons?: ReactNode;
  penalty?: ReactNode;
  next?: ReactNode;
  lead?: ReactNode;
  corner?: ReactNode;
}) {
  const look = useTimerLook();
  const ring = look === 'ring';
  const pressed = buttons || (ring && (penalty || next) && <>{penalty}{next}</>);
  return (
    <div data-ui="ResultTime" className="tc-timer tc-result">
      <div className="tc-judged">
        {over && <p data-ui="ResultTime.over" className="tc-time-over text-note font-medium text-faint">{over}</p>}
        {time}
        {averages}
      </div>
      {(table || pressed) && (
        <div className="tc-lines">
          {table && <div className="tc-table">{table}</div>}
          {pressed && <div data-ui="ResultTime.buttons" className="tc-buttons">{pressed}</div>}
        </div>
      )}
      {ring ? (lead || corner) && <div data-ui="ResultHead" className="tc-date">{lead ?? <span />}{corner}</div> : (penalty || next || lead || corner) && (
        <div data-ui="ResultHead" data-row={look} data-penalty={penalty ? '' : undefined} className="td-last">
          {penalty && <div className="td-penalty">{penalty}</div>}
          <div className="td-lead">{lead}</div>
          {corner && <div className="td-share">{corner}</div>}
          {next && <div data-ui="ResultTime.buttons" className="td-next">{next}</div>}
        </div>
      )}
    </div>
  );
}

/** The averages under the time. */
export function UnderTime({ children }: { children: ReactNode }) {
  return <div className="tc-average text-read font-medium empty:hidden">{children}</div>;
}

/** A finished solve in the frame: its time and rows, then what a smart cube's has besides. */
function ResultSide({ record: measured, history, arrive, lead, corner, penalty, actions }: {
  record: SolveRecord;
  history?: readonly SolveRecord[];
  /** Just stopped: its marks play their moment, its Best tags are as of the solve. */
  arrive: boolean;
  /** When it was made and its star, and what can be done with it (Share): the last row. */
  lead?: ReactNode;
  corner?: ReactNode;
  penalty?: ReactNode;
  actions?: ReactNode;
}) {
  const { t } = useT();
  const record = useShownSolve(measured);
  const evaluation = useSolveEvaluation(record, history, arrive ? 'then' : 'now');
  const preview = useEvalPreview();
  const fresh = arrive || preview !== 'none';
  const { frame } = useSolveSettings(record.event);
  const digits = record.penalty === 'dnf' ? { text: 'DNF' } : record.penalty === 'plus2' ? { ms: record.ms + 2000, suffix: '+' as const } : { ms: record.ms };
  const byHand = record.timer === 'hand';
  const inspection = byHand && record.inspectionMs !== undefined && <>{t('solve.inspection')} <span className="font-mono tabular-nums">{formatInspection(record.inspectionMs)}</span></>;
  const measuredTime = record.penalty === 'dnf' && record.ms > 0 && <span className="font-mono tabular-nums">({formatTimerTime(record.ms)})</span>;
  return (
    <StageEvaluationContext.Provider value={evaluation ?? NO_EVALUATION}>
      <EvaluationFreshContext.Provider value={fresh}>
        <ResultBody record={record} fallback={frame}>
          <ResultRows penalty={penalty} next={actions} lead={lead} corner={corner}
            over={(inspection || measuredTime) && <>{inspection}{inspection && measuredTime && ' '}{measuredTime}</>}
            time={(
              <ResultDigits em={timerDigitsEm(digits)}>
                <JudgedTime judgement={evaluation?.time ?? null} fresh={fresh}>
                  {record.penalty ? <TimerDigits size="inherit" {...digits} /> : <ReplayClock size="inherit" ms={record.ms} />}
                </JudgedTime>
              </ResultDigits>
            )}
            averages={evaluation && <UnderTime><AverageLine ao5={evaluation.ao5} ao12={evaluation.ao12} /></UnderTime>}
            table={!byHand && <SolveFigures record={record} />} />
        </ResultBody>
      </EvaluationFreshContext.Provider>
    </StageEvaluationContext.Provider>
  );
}

const useReplays = (record: SolveRecord | null) => useMemo(() => record !== null && recordReplay(record) !== null, [record]);

/** A solve's page in the records, and a shared solve's: the same frame, what goes with the page over it. */
export function SolveResult({ record, history, label, lead, corner, nav, penalty, actions, scrambleAction, arrive = false }: {
  record: SolveRecord;
  history?: readonly SolveRecord[];
  label: string;
  lead?: ReactNode;
  corner?: ReactNode;
  nav?: ReactNode;
  penalty?: ReactNode;
  actions?: ReactNode;
  scrambleAction?: ReactNode;
  arrive?: boolean;
}) {
  const { t } = useT();
  const replay = useReplays(record);
  return (
    <SolveScale value>
      <TimerFrame by={record.timer} stage="result" className={`td-opened ${actions || penalty ? '' : 'tc-page'}`} label={label} replay={replay} tall={record.timer === 'cube'} over={nav} when={(lead || corner) && <>{lead ?? <span />}{corner}</>} guide={null}
        head={<ScrambleHead scramble={record.scramble} tokens={record.scramble.split(' ')} done={null} lines={3} title={t('solve.scramble.section')} action={scrambleAction} />}>
        <ResultSide key={record.id} record={record} history={history} arrive={arrive} penalty={penalty} actions={actions} />
      </TimerFrame>
    </SolveScale>
  );
}

export function SolveTimer({ by, status, onStop, shownMs, label, ready, inspectionOn, inspectionSince, inspectionSeconds, timingSince, hold, onPress, head, guide, scramble, history, lapMs, dnf, result }: {
  /** What starts and stops it. */
  by: 'hand' | 'cube';
  /** What the cube is waited for, on the ring's line. */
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
  /** How long the line takes for one lap while timing. */
  lapMs: number;
  /** A smart cube's attempt under way ends with it. */
  dnf?: ReactNode;
  /** The solve just made, until Next or Try again. */
  result: { record: SolveRecord; lead: ReactNode; corner: ReactNode; penalty?: ReactNode; actions?: ReactNode } | null;
}) {
  const { t } = useT();
  const problem = useCubeProblem();
  const replay = useReplays(result?.record ?? null);
  const inspecting = inspectionSince !== null && timingSince === null;
  const cubed = by === 'cube';
  const stage = timerStageOf({ result: result !== null, timing: timingSince !== null, inspecting, hold, cubeReady: cubed && ready });
  const away = stage !== 'rest' && stage !== 'result';
  const next = cubed ? (stage === 'timing' ? null : ready ? [t('timer.turn'), t('timer.turn')] : [t('timer.scramble'), t('timer.scramble')])
    : !ready ? null : stage === 'rest' && inspectionOn ? [t('timer.inspect'), t('timer.inspect.key')] : stage === 'rest' || stage === 'inspection' ? [t('timer.hold'), t('timer.hold.key')] : stage === 'ready' ? [t('timer.release'), t('timer.release')] : null;
  const meter = useMemo(() => (
    <>
      {inspecting && <RingFill ms={inspectionSeconds * 1000} since={inspectionSince ?? undefined} lateMs={inspectionCalls(inspectionSeconds)[1]} steps={inspectionSeconds} className={stage === 'inspection' ? '' : 'invisible'} />}
      {stage === 'held' && <RingFill ms={HOLD_MS} className="to-held" />}
      {stage === 'ready' && <RingWhole className="to-ready" />}
      {stage === 'timing' && <RingFill ms={lapMs} since={timingSince ?? undefined} steps={60} className="to-running" />}
    </>
  ), [inspecting, inspectionSeconds, inspectionSince, stage, timingSince, lapMs]);
  return (
    <TimerFrame by={by} stage={stage} label={label} replay={replay} tall={result?.record.timer === 'cube'} head={head} away={away} guide={guide} view={scramble ?? ''} onStop={onStop}>
      {result ? <ResultSide key={result.record.id} history={history} arrive {...result} /> : (
        <div className="tc-timer">
          <TimerRing label={next ? next[1] : label} meter={meter} track down={stage === 'held' || stage === 'ready'}
            onPress={onPress && ((event) => { if (!document.querySelector('[data-app-overlay]')) onPress(event); })}>
            <AttemptTime timingSince={timingSince} inspectionSince={inspectionSince} inspectionSeconds={inspectionSeconds} hold={hold} shownMs={shownMs} usualMs={lapMs === FIRST_LAP_MS ? 0 : 1.1 * lapMs} />
            <div className="tc-line">
              {dnf || (stage === 'rest' && problem ? <RingProblem text={problem} /> : !away && status ? <span className="text-read font-medium text-secondary">{status}</span> : next && <NextAction key={next[0]} touch={next[0]} keys={next[1]} />)}
            </div>
          </TimerRing>
        </div>
      )}
    </TimerFrame>
  );
}
