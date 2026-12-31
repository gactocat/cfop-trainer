'use client';

import { useMemo, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useShownSolve } from '@/hooks/useSolves';
import { useSolveSettings } from '@/hooks/useSolveSettings';
import { useT } from '@/hooks/useT';
import { useLapMs, useTimerSample } from '@/hooks/useTimerSample';
import { HOLD_MS, toneOf, type HoldPhase } from '@/lib/hold-timer';
import { inspectionCall, inspectionCalls, inspectionShown, type InspectionSeconds } from '@/lib/solve/inspection';
import { modeRecordStages, recordReplay } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { NO_EVALUATION, type Average, type SolveEvaluation } from '@/lib/solve/solve-evaluation';
import { countedMs, formatSolveTime, solveStats } from '@/lib/solve/solve-stats';
import { setTimerSample, TIMER_SAMPLES, type TimerSampleId, type TimerWay } from '@/lib/timer-sample';
import { CubeBoxContext, CubeSlotContext, SlotCube, useCubeSlot, type CaseCube } from './CubeSlot';
import { Figure, Figures } from './Figure';
import { BestValue, EvaluationFreshContext, StageEvaluationContext, useEvalPreview, useSolveEvaluation } from './SolveEvaluation';
import { SolveInside, SolveMeter } from './SolveMark';
import { ResultBody, ScrambleHead, SolveFigures, StatusLine, useNow, useSolveFigures, type SolveFigureName } from './SolveScreens';
import { SolveScale } from './SolveScale';
import { TimerDigits } from './TimerDigits';
import { OutlineFill, OutlineWhole, TimerRing } from './TimerOutline';
import { CARD, GUIDE, NOTICE_TEXT } from './ui';
import type { CubeGuide } from './VirtualCube';
import './timer-samples.css';

// SAMPLE, this branch only: a solve's screen with the timer as a round button
// under today's scramble and its 3D cube, and the result in the same places.
// The card, the scramble's panel (ScrambleHead) and the 3D cube are today's;
// new are the button in its ring and the rows under it, each as wide as the
// panel over it.
//
// One frame (SampleFrame) from the scramble to the result: the panel, the cube,
// whose player stays (CubeSlot), the ring and the rows keep their places, and
// only what differs comes or goes. By hand the timer is a button (TimerRing):
// its disc is the area that starts (nothing outside it does; a running timer
// stops anywhere). The ring round it is the only meter: the inspection used up,
// the hold filling, then the solve, one lap as long as the solver's own average
// (useLapMs); past it the ring stays whole and quiet. One line on the disc says
// the next action. As it stops the disc is gone, and the ring keeps what it
// showed, the time in it. With a smart cube nothing is pressed: the ring has no
// disc and is smaller, the cube larger, and the result's ring is cut where the
// stages ended; its replay and stages follow under what every result has.
//
// The rows (Foot), two ways. `1`: a table of figures, then +2, DNF and Next.
// `2`: the averages at one edge and the buttons at the other, then the table.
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

/** The solver's averages in two small lines (`2`), a dash while there are too few solves. */
function AverageLines({ ao5, ao12 }: { ao5: ReactNode; ao12: ReactNode }) {
  return (
    <span data-ui="ResultTime.averages" translate="no" className="grid grid-cols-[auto_auto] items-baseline gap-x-item text-note">
      <span className="font-medium text-faint">ao5</span><span className="font-mono tabular-nums text-body">{ao5}</span>
      <span className="font-medium text-faint">ao12</span><span className="font-mono tabular-nums text-body">{ao12}</span>
    </span>
  );
}

const MOVE_FIGURES: readonly SolveFigureName[] = ['moves', 'tps'];
const MORE_FIGURES: readonly SolveFigureName[] = ['inspection', 'cross'];

/**
 * The rows under the ring. Before a solve and while it runs, the solver's
 * averages and best; `record`: the solve shown, with its own figures and what
 * can be done with it (`penalty`, `actions`), in the same places. `row` is
 * what stands in the buttons' place before that (a smart cube's DNF, what it
 * is waited for).
 */
function Foot({ way, solves, record, evaluation, penalty, actions, row, away = false }: {
  way: TimerWay;
  solves?: readonly SolveRecord[];
  record?: SolveRecord;
  evaluation?: SolveEvaluation | null;
  penalty?: ReactNode;
  actions?: ReactNode;
  row?: ReactNode;
  /** While timing the figures leave, as the scramble does. */
  away?: boolean;
}) {
  const { t } = useT();
  const stats = useMemo(() => solveStats((solves ?? []).map(countedMs)), [solves]);
  const best = formatSolveTime(stats.best);
  const judged = (name: 'ao5' | 'ao12') => <AverageValue name={name} evaluated={record && evaluation ? evaluation[name] : undefined} ms={stats[name]} />;
  // A shared solve's page has no solves to average.
  const averaged = !record || !!evaluation;
  const fade = `tc-fade ${away ? 'tc-gone' : ''}`;
  const buttons = !!(penalty || actions);
  const come = record ? 'tc-come' : '';
  if (way === '2' && averaged && (buttons || !record)) {
    return (
      <div data-ui="TimerSample.foot" className="tc-foot">
        <div className="tc-lines">
          <div className={`tc-spread ${fade}`} aria-hidden={away || undefined}>
            <AverageLines ao5={judged('ao5')} ao12={judged('ao12')} />
            {record ? <span className={`tc-ends ${come}`}>{penalty}{actions}</span> : (
              <span translate="no" className="flex items-baseline gap-item text-note">
                <span className="font-medium text-faint">{t('solve.records.best')}</span><span className="font-mono tabular-nums text-body">{best}</span>
              </span>
            )}
          </div>
          {record ? <div className={come}><SpreadFigures record={record} best={best} /></div> : <div className="tc-row">{row}</div>}
        </div>
      </div>
    );
  }
  return (
    <div data-ui="TimerSample.foot" className="tc-foot">
      <div className="tc-lines">
        <div className={`tc-table ${fade}`} aria-hidden={away || undefined}>
          <Figures fill>
            {averaged && <Figure label="ao5" value={judged('ao5')} />}
            {averaged && <Figure label="ao12" value={judged('ao12')} />}
            {record ? <OwnFigures record={record} best={averaged ? best : null} /> : <Figure label={t('solve.records.best')} value={best} />}
          </Figures>
        </div>
        {record ? buttons && <div className={`tc-row tc-buttons ${come}`}>{penalty}{actions}</div> : <div className="tc-row">{row}</div>}
      </div>
    </div>
  );
}

/** The table under the averages and the buttons (`2`): a smart cube's figures, or by hand the best single beside the inspection; without one no table. */
function SpreadFigures({ record, best }: { record: SolveRecord; best: string }) {
  const { t } = useT();
  const figures = useSolveFigures(record);
  if (figures.length === 0) return null;
  return (
    <Figures fill>
      {record.timer === 'hand' && <Figure label={t('solve.records.best')} value={best} />}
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

/** A finished solve in the frame: its time in the ring, its rows, then what a smart cube's has besides. */
function ResultSide({ way, label, record: measured, history, arrive, lead, corner, penalty, actions }: {
  way: TimerWay;
  label: string;
  record: SolveRecord;
  history?: readonly SolveRecord[];
  /** Just stopped: its marks play their moment, its Best tags are as of the solve. */
  arrive: boolean;
  /** When it was made and its star, and what can be done with it (Share): under the rows. */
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
  // The lap the ring had: the solves before this one.
  const before = useMemo(() => {
    const at = history?.findIndex((solve) => solve.id === record.id) ?? -1;
    return history && at >= 0 ? history.slice(at + 1) : history ?? [];
  }, [history, record.id]);
  const lapMs = useLapMs(before);
  const cut = (modeRecordStages(record) ?? []).length > 0;
  return (
    <StageEvaluationContext.Provider value={evaluation ?? NO_EVALUATION}>
      <EvaluationFreshContext.Provider value={fresh}>
        <ResultBody record={record} fallback={frame} flat={false}>
          <div data-ui="ResultTime" className="tc-timer">
            <TimerRing label={label} track={!cut || record.penalty === 'dnf'} meter={<SolveMeter record={record} lapMs={history ? lapMs : record.ms} />}>
              <SolveInside record={record} evaluation={evaluation} fresh={fresh} />
            </TimerRing>
            <Foot way={way} solves={history} record={record} evaluation={evaluation} penalty={penalty} actions={actions} />
            {(lead || corner) && <div data-ui="ResultHead" className="tc-date tc-come">{lead ?? <span />}{corner}</div>}
          </div>
          {(way === '1' || !actions) && <MoreFigures record={record} />}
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
        <ResultSide key={record.id} way={way} label={label} record={record} history={history} arrive={arrive} penalty={penalty} actions={actions} />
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
      {result ? <ResultSide key={result.record.id} way={way} label={label} history={history} arrive {...result} /> : (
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
          <Foot way={way} solves={history} away={away} row={dnf || (!away && <StatusLine>{status}</StatusLine>)} />
        </div>
      )}
    </SampleFrame>
  );
}
