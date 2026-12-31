'use client';

import { useMemo, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useShownSolve } from '@/hooks/useSolves';
import { useSolveSettings } from '@/hooks/useSolveSettings';
import { useT } from '@/hooks/useT';
import { useTimerSample } from '@/hooks/useTimerSample';
import { HOLD_MS, toneOf, type HoldPhase } from '@/lib/hold-timer';
import { inspectionCall, inspectionCalls, inspectionShown, type InspectionSeconds } from '@/lib/solve/inspection';
import { recordReplay } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { NO_EVALUATION, type Average } from '@/lib/solve/solve-evaluation';
import { countedMs, formatSolveTime, formatTimerTime, solveStats } from '@/lib/solve/solve-stats';
import { setTimerSample, TIMER_SAMPLES, type TimerSampleId, type TimerWay } from '@/lib/timer-sample';
import { CubeBoxContext, CubeSlotContext, SlotCube, useCubeSlot, type CaseCube } from './CubeSlot';
import { Figure, Figures } from './Figure';
import { BestValue, EvaluationFreshContext, JudgedTime, StageEvaluationContext, useEvalPreview, useSolveEvaluation } from './SolveEvaluation';
import { ResultBody, ScrambleHead, SolveFigures, useNow, useSolveFigures, type SolveFigureName } from './SolveScreens';
import { SolveScale } from './SolveScale';
import { ReplayClock } from './ReplayClock';
import { TimerDigits, timerDigitsEm } from './TimerDigits';
import { OutlineFill, OutlineWhole, TimerRing } from './TimerOutline';
import { CARD, GUIDE, NOTICE_TEXT } from './ui';
import type { CubeGuide } from './VirtualCube';
import './timer-samples.css';

// SAMPLE, this branch only: a solve's screen with the timer as a round button
// under today's scramble and its 3D cube, and the result in the same frame.
// The card, the scramble's panel (ScrambleHead) and the 3D cube are today's;
// new are the button in its ring and the rows under the cube.
//
// One frame (SampleFrame) from the scramble to the result: the panel and the
// cube, whose player stays (CubeSlot), keep their places, and only what differs
// comes or goes. By hand the timer is a button (TimerRing): its disc is the area
// that starts (nothing outside it does; a running timer stops anywhere). The
// ring round it is the only meter: the inspection used up, the hold filling,
// then the solve, one lap as long as the solver's own average (useLapMs); past
// it the ring stays whole and quiet. One line on the disc says the next action.
// With a smart cube nothing is pressed, so the ring has no disc.
//
// The round thing is the timer's alone: as it stops it goes, and its room holds
// the time, the figures and what can be done with the solve, each row as wide as
// the panel, Next where the thumb was. Two ways. `1`: the time in the middle, a
// table of figures, then +2, DNF and Next. `2`: the time beside the averages,
// the buttons, then the table. With a smart cube the replay stands over the time
// as today where the window has room for it, else after the rows; the stages
// follow.
//
// What starts, stops and counts is ModeSolve's and its hooks', as today.

const SWITCH = {
  en: { name: 'Result', 1: '1', 2: '2', today: "Today's screen" },
  ja: { name: '結果', 1: '1', 2: '2', today: 'いまの画面' },
};

// Short, for one line in the ring. In English and Japanese until a way is chosen; then these go to messages.<locale>.ts.
export const WORDS = {
  en: { inspect: 'Tap to inspect', hold: 'Hold to start', inspectKey: 'Space to inspect', holdKey: 'Hold Space to start', release: 'Release to start', scramble: 'Scramble it', turn: 'First turn starts' },
  ja: { inspect: 'タップで開始', hold: '長押しでスタート', inspectKey: 'Space で開始', holdKey: 'Space 長押しでスタート', release: '離すとスタート', scramble: 'キューブを回す', turn: '回すとスタート' },
};

/** The branch's switch in the header: what stands under the ring once a solve is over, or today's screen; away while timing, as the header's icons are. */
export function TimerSampleSwitch() {
  const sample = useTimerSample();
  const { locale } = useT();
  const words = SWITCH[locale === 'ja' ? 'ja' : 'en'];
  return (
    <span data-ui="TimerSampleSwitch" className="relative inline-flex h-control items-center justify-center rounded-control border border-dashed border-zinc-400 px-item text-note font-medium text-body dark:border-zinc-500">
      {words.name}
      <select aria-label={words.name} value={sample} className="absolute -inset-y-1.5 inset-x-0 w-full cursor-pointer text-lead opacity-0" onChange={({ target }) => setTimerSample(target.value as TimerSampleId)}>
        {TIMER_SAMPLES.map((id) => <option key={id} value={id}>{words[id]}</option>)}
      </select>
    </span>
  );
}

/** The digits of an attempt, the inspection's name over them: the one part drawn again for each frame. */
function AttemptTime({ timingSince, inspectionSince, inspectionSeconds, hold, shownMs = (ms) => ms }: {
  /** The running time as shown (a cube's solve as developer mode scales it). */
  shownMs?: (elapsed: number) => number;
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
  const late = inspected !== null && inspected >= inspectionCalls(inspectionSeconds)[1];
  return (
    <>
      <div data-ui="TimerHead.label" data-running={timingSince !== null || undefined} className="tc-over">
        {shown && <span className={`text-note font-medium ${late ? NOTICE_TEXT : 'text-faint'}`}>{t('solve.inspection')}</span>}
        <span className="sr-only" aria-live="polite">{call !== null && t('solve.inspection.call', { seconds: call })}</span>
      </div>
      <div className="tc-digits">
        {shown
          ? <TimerDigits size="inherit" tone={toneOf(hold)} text={'seconds' in shown ? String(shown.seconds) : shown.penalty === 'plus2' ? '+2' : 'DNF'} />
          : <TimerDigits size="inherit" tone={toneOf(hold)} ms={timingSince === null ? 0 : shownMs(Math.max(0, now - timingSince))} />}
      </div>
    </>
  );
}

/**
 * The frame every moment of a solve is in, and a solve's page in the records:
 * `over` (a record's neighbours, when it was made), the panel with the moves
 * (`head`), the one cube, and `children` (the ring with its rows, what follows).
 */
export function SampleFrame({ way, by, stage, label, className = '', replay = false, over, head, away = false, guide, of, onStop, children }: {
  way: TimerWay;
  by: 'hand' | 'cube';
  stage: string;
  label: string;
  className?: string;
  /** A result whose cube is stepped through its solve: it stays in view over the stages. */
  replay?: boolean;
  over?: ReactNode;
  head: ReactNode;
  /** The scramble leaves while a solve is under way, as today. */
  away?: boolean;
  guide: CubeGuide | null;
  /** A practice's case, on its cube. */
  of?: CaseCube | null;
  onStop?: (event: ReactPointerEvent) => void;
  children: ReactNode;
}) {
  const slot = useCubeSlot();
  const box = useRef<HTMLDivElement>(null);
  const still = stage !== 'result';
  return (
    <CubeSlotContext.Provider value={slot}>
    <CubeBoxContext.Provider value={box}>
      <section data-ui="SolveFrame" data-sample={way} data-by={by} data-stage={stage} data-replay={replay || undefined} data-practice={of !== undefined || undefined} data-solve-scaled data-solve-fit="set" aria-label={label}
        onPointerDown={onStop} onContextMenu={still ? (event) => event.preventDefault() : undefined}
        className={`${CARD} tc relative mx-auto w-full max-w-3xl p-surface max-[360px]:p-item landscape:max-w-6xl large:max-w-none large:border-transparent large:bg-transparent large:px-0 large:[zoom:var(--solve-zoom)] ${still ? 'select-none touch-none [-webkit-touch-callout:none]' : ''} ${className}`}>
        {over && <div className="tc-over-all">{over}</div>}
        <SlotCube slot={slot} box={box} guide={guide} of={of} />
        <div className={`tc-head ${away ? 'tc-gone' : ''}`} aria-hidden={away || undefined}>{head}</div>
        <div className="tc-side">{children}</div>
      </section>
    </CubeBoxContext.Provider>
    </CubeSlotContext.Provider>
  );
}

/** One of the solver's averages: as of the solve judged (its Best tag), else as it stands. */
function AverageValue({ name, evaluated, ms }: { name: 'ao5' | 'ao12'; evaluated?: Average | null; ms: number | null }) {
  const value = formatSolveTime(evaluated === undefined ? ms : evaluated?.ms ?? null, { average: true });
  return evaluated?.best ? <BestValue ui={`ResultTime.${name}Best`}>{value}</BestValue> : value;
}

/** The time beside the averages (`2`). */
export function Averages({ lines }: { lines: readonly (readonly [name: ReactNode, value: ReactNode])[] }) {
  return (
    <dl data-ui="ResultTime.averages" translate="no" className="tc-averages">
      {lines.map(([name, value], i) => (
        <div key={i} className="contents">
          <dt className="text-note font-medium text-faint">{name}</dt>
          <dd className="text-right font-mono text-lead font-semibold tabular-nums text-body">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A result's time, as large as today's, or as its row has room for (`em`: its width at 1em). */
export function SampleTime({ em, over, children }: { em: number; over?: ReactNode; children: ReactNode }) {
  return (
    <div data-ui="TimerSample.last" className="tc-time" style={{ '--digits-em': em } as CSSProperties}>
      {over && <span className="tc-time-over font-mono text-note tabular-nums text-faint">{over}</span>}
      {children}
    </div>
  );
}

const MOVE_FIGURES: readonly SolveFigureName[] = ['moves', 'tps'];
const MORE_FIGURES: readonly SolveFigureName[] = ['inspection', 'cross'];

/** Under the ring: the solver's averages and best, or in their place `row` (a smart cube's DNF, what it is waited for). */
function WaitingFoot({ solves, row, away }: { solves?: readonly SolveRecord[]; row?: ReactNode; away: boolean }) {
  const { t } = useT();
  const { ao5, ao12, best } = useMemo(() => solveStats((solves ?? []).map(countedMs)), [solves]);
  return (
    <WaitingRow row={row} away={away}>
      <Figure label="ao5" value={<AverageValue name="ao5" ms={ao5} />} />
      <Figure label="ao12" value={<AverageValue name="ao12" ms={ao12} />} />
      <Figure label={t('solve.records.best')} value={formatSolveTime(best)} />
    </WaitingRow>
  );
}

/** One row of figures under the ring; while timing they leave, as the scramble does, and `row` has their place. */
export function WaitingRow({ row, away, children }: { row?: ReactNode; away: boolean; children: ReactNode }) {
  const gone = away || !!row;
  return (
    <div data-ui="TimerSample.foot" className="tc-foot">
      <div className={`tc-table tc-fade ${gone ? 'tc-gone' : ''}`} aria-hidden={gone || undefined}><Figures fill>{children}</Figures></div>
      {row && <div className="tc-row">{row}</div>}
    </div>
  );
}

/**
 * A result's rows from edge to edge, in the timer's room: the time, its
 * figures and the buttons (`1`), or the time with the averages beside it, the
 * buttons and the figures (`2`), then when it was made and Share.
 */
export function ResultRows({ way, time, averages, table, buttons, lead, corner }: {
  way: TimerWay;
  time: ReactNode;
  averages: ReactNode;
  table: ReactNode;
  buttons?: ReactNode;
  lead?: ReactNode;
  corner?: ReactNode;
}) {
  const row = buttons && <div data-ui="TimerSample.buttons" className="tc-buttons">{buttons}</div>;
  const figures = table && <div className="tc-table">{table}</div>;
  return (
    <div data-ui="ResultTime" className="tc-timer tc-result">
      {way === '2' && averages ? <div className="tc-beside">{time}{averages}</div> : time}
      {way === '2' ? <>{row}{figures}</> : row && figures ? <div className="tc-lines">{figures}{row}</div> : figures || row}
      {(lead || corner) && <div data-ui="ResultHead" className="tc-date">{lead ?? <span />}{corner}</div>}
    </div>
  );
}

/** The table without the averages (`2`): a smart cube's figures, or by hand the best single and the inspection. */
function OtherFigures({ record, best }: { record: SolveRecord; best: string | null }) {
  const { t } = useT();
  const figures = useSolveFigures(record);
  return (
    <Figures fill>
      {record.timer === 'hand' && best && <Figure label={t('solve.records.best')} value={best} />}
      {figures}
    </Figures>
  );
}

/** The last third of the table (`1`): a smart cube's Moves and TPS, or the inspection when there was one, else the best single. */
function OwnFigures({ record, best }: { record: SolveRecord; best: string | null }) {
  const { t } = useT();
  const figures = useSolveFigures(record);
  const named = (names: readonly SolveFigureName[]) => figures.filter((figure) => names.includes(figure.key as SolveFigureName));
  const moves = named(MOVE_FIGURES);
  if (moves.length > 0) return moves;
  const inspection = named(['inspection']);
  return inspection.length > 0 ? inspection : best && <Figure label={t('solve.records.best')} value={best} />;
}

/** A finished solve in the frame: its time and rows, then what a smart cube's has besides. */
function ResultSide({ way, record: measured, history, arrive, lead, corner, penalty, actions }: {
  way: TimerWay;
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
  const record = useShownSolve(measured);
  const evaluation = useSolveEvaluation(record, history, arrive ? 'then' : 'now');
  const preview = useEvalPreview();
  const fresh = arrive || preview !== 'none';
  const { frame } = useSolveSettings(record.event);
  const stats = useMemo(() => solveStats((history ?? []).map(countedMs)), [history]);
  // A shared solve's page has no solves to average.
  const averaged = !!evaluation;
  const best = averaged ? formatSolveTime(stats.best) : null;
  const average = (name: 'ao5' | 'ao12') => <AverageValue name={name} evaluated={evaluation?.[name]} ms={stats[name]} />;
  const digits = record.penalty === 'dnf' ? { text: 'DNF' } : record.penalty === 'plus2' ? { ms: record.ms + 2000, suffix: '+' as const } : { ms: record.ms };
  const buttons = penalty || actions ? <>{penalty}{actions}</> : null;
  return (
    <StageEvaluationContext.Provider value={evaluation ?? NO_EVALUATION}>
      <EvaluationFreshContext.Provider value={fresh}>
        <ResultBody record={record} fallback={frame} flat={false}>
          <ResultRows way={way} buttons={buttons} lead={lead} corner={corner}
            time={(
              <SampleTime em={timerDigitsEm(digits)} over={record.penalty === 'dnf' && record.ms > 0 && `(${formatTimerTime(record.ms)})`}>
                <JudgedTime judgement={evaluation?.time ?? null} fresh={fresh}>
                  {record.penalty ? <TimerDigits size="inherit" {...digits} /> : <ReplayClock size="inherit" ms={record.ms} />}
                </JudgedTime>
              </SampleTime>
            )}
            averages={averaged && <Averages lines={[['ao5', average('ao5')], ['ao12', average('ao12')]]} />}
            table={way === '2' ? <OtherFigures record={record} best={best} /> : (
              <Figures fill>
                {averaged && <Figure label="ao5" value={average('ao5')} />}
                {averaged && <Figure label="ao12" value={average('ao12')} />}
                <OwnFigures record={record} best={best} />
              </Figures>
            )} />
          {way === '1' && <MoreFigures record={record} />}
        </ResultBody>
      </EvaluationFreshContext.Provider>
    </StageEvaluationContext.Provider>
  );
}

/** What of a smart cube's figures the table has no room for (`1`). */
function MoreFigures({ record }: { record: SolveRecord }) {
  const known = useSolveFigures(record);
  if (!known.some((figure) => figure.key === 'moves')) return null;
  return <div className="tc-extra tc-come empty:hidden"><SolveFigures record={record} only={MORE_FIGURES} /></div>;
}

const useReplays = (record: SolveRecord | null) => useMemo(() => record !== null && recordReplay(record) !== null, [record]);

/** A solve's page in the records, and a shared solve's: the same frame, what goes with the page over it. */
export function SampleSolve({ way, record, history, label, lead, corner, nav, penalty, actions, scrambleAction, arrive = false }: {
  way: TimerWay;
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
  const over = (nav || lead || corner) && (
    <div className="flex flex-col gap-part">
      {nav}
      {(lead || corner) && <div data-ui="ResultHead" className="flex min-h-control items-start justify-between gap-item">{lead ?? <span />}{corner}</div>}
    </div>
  );
  return (
    <SolveScale value>
      <SampleFrame way={way} by={record.timer} stage="result" className={actions || penalty ? '' : 'tc-page'} label={label} replay={replay} over={over} guide={null}
        head={<ScrambleHead scramble={record.scramble} tokens={record.scramble.split(' ')} done={null} lines={3} title={t('solve.scramble.section')} action={scrambleAction} />}>
        <ResultSide key={record.id} way={way} record={record} history={history} arrive={arrive} penalty={penalty} actions={actions} />
      </SampleFrame>
    </SolveScale>
  );
}

export function TimerSample({ way, className, by, status, onStop, shownMs, label, ready, inspectionOn, inspectionSince, inspectionSeconds, timingSince, hold, onPress, head, guide, history, lapMs, dnf, result }: {
  way: TimerWay;
  /** The room its parts take on a large window, as today's frame has it. */
  className: string;
  /** What starts and stops it. */
  by: 'hand' | 'cube';
  /** What the cube is waited for, in the row under the figures. */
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
  history?: readonly SolveRecord[];
  /** How long the line takes for one lap while timing. */
  lapMs: number;
  /** A smart cube's attempt under way ends with it. */
  dnf?: ReactNode;
  /** The solve just made, until Next or Try again. */
  result: { record: SolveRecord; lead: ReactNode; corner: ReactNode; penalty?: ReactNode; actions?: ReactNode } | null;
}) {
  const { locale } = useT();
  const words = WORDS[locale === 'ja' ? 'ja' : 'en'];
  const replay = useReplays(result?.record ?? null);
  const tone = toneOf(hold);
  const inspecting = inspectionSince !== null && timingSince === null;
  const cubed = by === 'cube';
  const stage = result ? 'result' : timingSince !== null ? 'timing' : tone !== 'plain' ? tone : inspecting ? 'inspection' : cubed && ready ? 'armed' : 'rest';
  const away = stage !== 'rest' && stage !== 'result';
  const next = cubed ? (stage === 'timing' ? null : ready ? [words.turn, words.turn] : [words.scramble, words.scramble])
    : !ready ? null : stage === 'rest' && inspectionOn ? [words.inspect, words.inspectKey] : stage === 'rest' || stage === 'inspection' ? [words.hold, words.holdKey] : stage === 'ready' ? [words.release, words.release] : null;
  const meter = useMemo(() => (
    <>
      {inspecting && <OutlineFill ms={inspectionSeconds * 1000} since={inspectionSince ?? undefined} lateMs={inspectionCalls(inspectionSeconds)[1]} steps={inspectionSeconds} className={stage === 'inspection' ? '' : 'invisible'} />}
      {stage === 'held' && <OutlineFill ms={HOLD_MS} className="to-held" />}
      {stage === 'ready' && <OutlineWhole className="to-ready" />}
      {stage === 'timing' && <OutlineFill ms={lapMs} since={timingSince ?? undefined} steps={60} className="to-running" />}
    </>
  ), [inspecting, inspectionSeconds, inspectionSince, stage, timingSince, lapMs]);
  return (
    <SampleFrame way={way} by={by} stage={stage} label={label} className={className} replay={replay} head={head} away={away} guide={guide} onStop={onStop}>
      {result ? <ResultSide key={result.record.id} way={way} history={history} arrive {...result} /> : (
        <div className="tc-timer">
          <TimerRing label={next ? next[1] : label} meter={meter} track down={stage === 'held' || stage === 'ready'}
            onPress={onPress && ((event) => { if (!document.querySelector('[data-app-overlay]')) onPress(event); })}>
            <AttemptTime timingSince={timingSince} inspectionSince={inspectionSince} inspectionSeconds={inspectionSeconds} hold={hold} shownMs={shownMs} />
            <div className="tc-line">
              {next && (
                <p key={next[0]} data-ui="TimerSample.next" className={`tc-next ${GUIDE}`}>
                  <span className="keyboard:hidden">{next[0]}</span><span className="hidden keyboard:inline">{next[1]}</span>
                </p>
              )}
            </div>
          </TimerRing>
          <WaitingFoot solves={history} away={away} row={dnf || (!away && status && <span className="text-read font-medium text-secondary">{status}</span>)} />
        </div>
      )}
    </SampleFrame>
  );
}
