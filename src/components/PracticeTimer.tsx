'use client';

import { useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useAutoNext } from '@/hooks/useAutoNext';
import { useT } from '@/hooks/useT';
import { HOLD_MS, toneOf, type HoldPhase } from '@/lib/hold-timer';
import type { PracticeResult } from '@/lib/practice-log';
import { practiceReplay, type PracticeReplay } from '@/lib/practice-replay';
import { formatTps } from '@/lib/shown-time';
import type { CubeHolding } from '@/lib/smart-cube/holding';
import type { TrainerPractice } from '@/lib/smart-cube/trainer-session';
import { timerStageOf } from '@/lib/solve/solve-screen';
import { formatSolveTime, formatTimerTime } from '@/lib/solve/solve-stats';
import { useSlotGuide, useSlotStep, type CaseCube } from './CubeSlot';
import { Figure, Figures } from './Figure';
import { PracticeRuns } from './PracticeRuns';
import { ALGORITHM_ICON, AlgorithmMoves, CaseFigure, Controls, PERSONAL_BEST, Timeline, usePlayer } from './PracticeResult';
import { ReplayClock, ReplayClockContext } from './ReplayClock';
import { AverageItems, JudgedTime } from './SolveEvaluation';
import { SolveScale } from './SolveScale';
import { TimerBadge } from './SolveRecords';
import { ScrambleMoves, useCubeProblem, useNow } from './SolveScreens';
import { runningDigitsEm, TimerDigits, timerDigitsEm } from './TimerDigits';
import { useTimerLook } from './TimerLook';
import { RingFill, RingWhole, TimerRing } from './TimerRing';
import { NextAction, ResultDigits, ResultRows, RingProblem, TimerFrame, UnderTime } from './SolveTimer';
import { buttonClass, GUIDE, KeyHint, Panel } from './ui';
import type { CubeGuide } from './VirtualCube';

// A practice in the solve's places (SolveTimer.tsx): the panel, the case's 3D cube, whose player stays from
// the case to its result, the timer's ring, and in its room the result's rows.
// The panel has the setup, or without one says what comes there, and after the
// attempt the case with its algorithm. One lap of the ring is the practice's own
// average. The replay, which every attempt has, stands where a smart cube's solve
// has its own.

/** What a practice has to compare with: a case's own ao5, or the session's mean; in seconds. */
export interface PracticeStats { kind: 'ao5' | 'mean'; average: number | null }

/** One lap without an average yet: a case takes seconds, not a solve's minute. */
const FIRST_LAP_MS = 10_000;
const lapOf = ({ average }: PracticeStats) => (average !== null && average > 0 ? average * 1000 : FIRST_LAP_MS);

/** The panel of a practice without a setup, before its result: its controls, and what will be in it. */
export function LaterPanel({ action, lead }: { action?: ReactNode; /** Where a round is and what it deals from. */ lead?: ReactNode }) {
  const { t } = useT();
  return (
    <Panel title={<><span className="shrink-0">{t('practice.result.algorithm')}</span>{lead}</>} icon={ALGORITHM_ICON} action={<div className="flex min-h-8 shrink-0 items-center">{action}</div>} className="@container w-full">
      <p data-ui="PracticeTimer.later" className={`flex min-h-12 items-center justify-center text-center ${GUIDE}`}>{t('practice.algorithm.later')}</p>
    </Panel>
  );
}

const replayOf = (result: PracticeResult, holding: CubeHolding) => practiceReplay({
  holding: result.cube?.holding ?? holding, solution: result.solution, seconds: result.seconds, recognitionMs: result.recognitionMs, cube: result.cube,
});

/** The algorithm as practised, the move the cube is at lit where no line under it has the moves. */
function FollowedMoves({ replay }: { replay: PracticeReplay }) {
  return <AlgorithmMoves replay={replay} at={useSlotStep()} follow={!replay.timed} />;
}

/** The same in the setup's letters and place, so only the words change; where no line under it has the moves, those made dimmed and the next underlined, as a setup's. */
function PanelMoves({ replay }: { replay: PracticeReplay }) {
  const at = useSlotStep();
  const made = replay.moves.slice(0, Math.max(0, at)).filter((m) => !m.extra).length;
  return <ScrambleMoves tokens={replay.expected} done={replay.timed || made === 0 || made >= replay.expected.length ? null : made} />;
}

/** Characters of its longest line, about: one line up to 24, else two (timer-digits.css). */
const lineOf = (length: number) => (length <= 24 ? length : Math.ceil(length / 2) + 2);

/** The case solved and its algorithm, as tall as the setup it takes the place of. Named in the title's row, but where the header names the case (`named`). */
function AlgorithmPanel({ practice, holding, result, replay, action, named = false }: { practice: TrainerPractice; holding: CubeHolding; result: PracticeResult; replay: PracticeReplay | null; action?: ReactNode; named?: boolean }) {
  const { t } = useT();
  const digits = useTimerLook() !== 'ring';
  const figure = <CaseFigure practice={practice} holding={result.cube?.holding ?? holding} solution={result.solution} className={digits ? 'td-case' : 'size-12'} />;
  const title = digits && named ? t('practice.result.algorithm') : <span data-ui="PracticeResult.case">{result.name}</span>;
  return (
    <Panel title={title} icon={ALGORITHM_ICON} action={<div className="flex min-h-8 shrink-0 items-center">{action}</div>} className="@container w-full">
      {digits ? (
        <div className="td-moves tc-come" data-long={result.solution.length > 40 || undefined} data-short={result.solution.length <= 24 || undefined} style={{ '--line': lineOf(result.solution.length) } as CSSProperties}>
          {figure}
          <div className="min-w-0 flex-1">{replay ? <PanelMoves replay={replay} /> : <ScrambleMoves tokens={result.solution.split(' ')} />}</div>
        </div>
      ) : (
        <div className="tc-come flex min-h-12 items-center gap-part">
          {figure}
          <div className="min-w-0 flex-1">
            {replay ? <FollowedMoves replay={replay} /> : <p translate="no" className="font-mono text-note leading-5 break-words text-faint">{result.solution}</p>}
          </div>
        </div>
      )}
    </Panel>
  );
}

/** When an attempt was made and how it was timed, as a solve's (RecordLead). */
function AttemptLead({ result }: { result: PracticeResult }) {
  const { intl } = useT();
  const written = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(intl, options).format(new Date(result.at));
  return (
    <div data-ui="PracticeResult.recorded" className="flex items-center gap-pair text-note text-faint">
      <span className="td-when tabular-nums">{written({ dateStyle: 'medium', timeStyle: 'short' })}</span>
      <span aria-hidden className="td-when-short hidden tabular-nums">{written({ month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
      <TimerBadge record={{ timer: result.cube ? 'cube' : 'hand' }} />
    </div>
  );
}

/** The ring filling while the attempt runs, from when the trainer began to count. */
function RunningMeter({ elapsed, lapMs }: { elapsed: number; lapMs: number }) {
  const [since] = useState(() => performance.now() - elapsed * 1000);
  return <RingFill ms={lapMs} since={since} steps={60} className="to-running" />;
}

/** The recognition over the digits: counting from `since` until the first turn, then as it was. */
function Recognition({ since, ms }: { since: number | null; ms: number | null }) {
  const { t } = useT();
  const now = useNow(since !== null && ms === null);
  if (since === null && ms === null) return null;
  return <span className="text-note text-faint">{t('trainer.cube.recognition')} <span className="font-mono tabular-nums">{formatSolveTime(ms ?? Math.max(0, now - since!), { recog: true })}</span></span>;
}

/** Next (Retry with one case), as wide as its row; with a cube and "Next case by itself" a line fills along its foot. */
export function NextAttempt({ label, autoNext, onNext }: { label: string; autoNext: { seconds: number | null; armed: boolean; paused: boolean }; onNext: () => void }) {
  const bar = useRef<HTMLSpanElement>(null);
  const waiting = useAutoNext({ ...autoNext, onNext, bar });
  return (
    <button type="button" data-ui="PracticeResult.next" onClick={onNext} className={`${buttonClass('primary')} relative overflow-hidden`}>
      {label}
      <KeyHint>Space</KeyHint>
      {waiting && (
        <span aria-hidden data-ui="PracticeResult.autoNext" className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-emerald-900/25 dark:bg-emerald-950/40">
          <span ref={bar} className="block h-full origin-left bg-white/85" style={{ transform: 'scaleX(0)' }} />
        </span>
      )}
    </button>
  );
}

interface AttemptProps {
  practice: TrainerPractice;
  result: PracticeResult;
  stats: PracticeStats | null;
  pb: boolean;
  /** When it was made, where no row over the panel says so. */
  lead?: ReactNode;
  corner?: ReactNode;
  actions?: ReactNode;
}

/** The attempt's time with the average under it, its figures and buttons, and Share. */
function AttemptRows({ result, stats, pb, lead, corner, actions }: AttemptProps) {
  const { t } = useT();
  const ms = result.seconds * 1000;
  const average = stats?.average != null ? { ms: stats.average * 1000, best: false, previous: null } : null;
  return (
    <ResultRows next={actions} lead={lead} corner={corner}
      time={<ResultDigits em={timerDigitsEm({ ms })}><JudgedTime judgement={pb ? PERSONAL_BEST : null} fresh><ReplayClock ms={ms} size="inherit" /></JudgedTime></ResultDigits>}
      averages={average && <UnderTime><AverageItems items={[[stats!.kind === 'ao5' ? 'ao5' : t('trainer.session.mean'), average]]} /></UnderTime>}
      table={(
        <Figures fill>
          <Figure label={t('solve.moves')} value={result.moveCount ?? '-'} />
          <Figure label="TPS" value={formatTps(result.tps)} />
          {result.recognitionMs != null && <Figure label={t('trainer.cube.recognition')} value={formatTimerTime(result.recognitionMs, { recog: true })} />}
        </Figures>
      )} />
  );
}

function PlayedAttempt({ replay, ...props }: AttemptProps & { replay: PracticeReplay }) {
  const player = usePlayer(replay);
  useSlotGuide(player.guide, player.toggle, player.current < 0 ? -1 : player.step);
  return (
    <ReplayClockContext.Provider value={player.clock}>
      <AttemptRows {...props} />
      <div className="tc-replay tc-come">
        <div className="flex w-full flex-col items-center gap-item">
          {replay.timed ? <PracticeRuns player={player} practice={props.practice} /> : <Timeline player={player} practice={props.practice} />}
          <Controls player={player} />
        </div>
      </div>
    </ReplayClockContext.Provider>
  );
}

function useReplayOf(result: PracticeResult | null, holding: CubeHolding) {
  return useMemo(() => result && replayOf(result, holding), [result, holding]);
}

/** The practice's screen from the case to its result. */
export function PracticeTimer({ practice, holding, by, label, of, view, guide = null, head, ready, running, elapsed, hold, onPress, onStop, recognition = null, says, stats, named = false, result }: {
  practice: TrainerPractice;
  holding: CubeHolding;
  by: 'hand' | 'cube';
  label: string;
  /** The case's cube, one player until the practice changes. */
  of: CaseCube | null;
  /** The case as set up: a view of it turned by dragging goes back with the next. */
  view: string;
  /** The smart cube as it is, its setup's next move turning. */
  guide?: CubeGuide | null;
  /** The panel before the result. */
  head: ReactNode;
  /** By hand, a case is there to start on; with a smart cube, a turn starts. */
  ready: boolean;
  running: boolean;
  /** Seconds, as the trainer times it. */
  elapsed: number;
  hold: HoldPhase;
  /** A press on the disc (nothing outside it starts). */
  onPress?: (event: ReactPointerEvent) => void;
  /** A press anywhere, where it stops what the cube cannot. */
  onStop?: (event: ReactPointerEvent) => void;
  /** Recognition, where it is timed: counting since then, or as it was. */
  recognition?: { since: number | null; ms: number | null } | null;
  /** On the ring's line in place of the next action: what the cube is waited for, or a button that begins the case again. */
  says?: ReactNode;
  stats: PracticeStats;
  /** The header says which case it is (a case's own practice). */
  named?: boolean;
  result: { result: PracticeResult; pb: boolean; again?: ReactNode; corner: ReactNode; actions?: ReactNode } | null;
}) {
  const { t } = useT();
  const look = useTimerLook();
  const digits = look !== 'ring';
  const problem = useCubeProblem();
  const replay = useReplayOf(result?.result ?? null, holding);
  const tone = toneOf(hold);
  const stage = timerStageOf({ result: result !== null, timing: running, hold, cubeReady: by === 'cube' && ready });
  const away = stage === 'timing' || stage === 'held' || stage === 'ready';
  const next = by === 'cube' ? (stage === 'timing' ? null : ready ? [t('timer.turn'), t('timer.turn')] : [t('timer.setup'), t('timer.setup')])
    : !ready ? null : stage === 'rest' ? [t('timer.hold'), t('timer.hold.key')] : stage === 'ready' ? [t('timer.release'), t('timer.release')] : null;
  return (
    <TimerFrame by={by} stage={stage} label={label} replay={!!replay} away={away} guide={guide} view={view} of={of} onStop={onStop}
      head={result ? <AlgorithmPanel practice={practice} holding={holding} result={result.result} replay={replay} action={look === 'c' ? <div className="flex items-center gap-item">{result.corner}{result.again}</div> : result.again} named={named} /> : head}>
      {result ? (() => {
        const props = { practice, stats, ...result, lead: digits && <AttemptLead result={result.result} />, corner: look !== 'c' && result.corner };
        return replay ? <PlayedAttempt key={result.result.key} {...props} replay={replay} /> : <AttemptRows key={result.result.key} {...props} />;
      })() : (
        <div className="tc-timer">
          <TimerRing label={next ? next[1] : label} track down={stage === 'held' || stage === 'ready'}
            onPress={onPress && ((event) => { if (!document.querySelector('[data-app-overlay]')) onPress(event); })}
            meter={(
              <>
                {stage === 'held' && <RingFill ms={HOLD_MS} className="to-held" />}
                {stage === 'ready' && <RingWhole className="to-ready" />}
                {stage === 'timing' && <RunningMeter elapsed={elapsed} lapMs={lapOf(stats)} />}
              </>
            )}>
            <div className="tc-over">{recognition && <Recognition key={recognition.since} {...recognition} />}</div>
            <div className="tc-digits" style={{ '--digits-em': runningDigitsEm(elapsed * 1000) } as CSSProperties}><TimerDigits size="inherit" tone={tone} ms={running ? elapsed * 1000 : 0} /></div>
            <div className="tc-line">{stage === 'rest' && problem ? <RingProblem text={problem} /> : says || (next && <NextAction key={next[0]} touch={next[0]} keys={next[1]} />)}</div>
          </TimerRing>
        </div>
      )}
    </TimerFrame>
  );
}

/** An attempt's page (a case's time, the session's, one shared): the same places, what goes with the page over them. */
export function PracticeResultPage({ label, practice, holding, result, named, actions, lead, corner, nav }: {
  label: string;
  practice: TrainerPractice;
  holding: CubeHolding;
  result: PracticeResult;
  /** The header says which case it is. */
  named?: boolean;
  /** Under the figures: the way to practise the case on a shared attempt. */
  actions?: ReactNode;
  /** At the top left, over the panel (when the time was recorded). */
  lead?: ReactNode;
  /** At the top right, over the panel (Share and Delete on a recorded attempt). */
  corner?: ReactNode;
  /** The times beside this one (RecordNeighbours), in a row over the lead and the corner. */
  nav?: ReactNode;
}) {
  const digits = useTimerLook() !== 'ring';
  const replay = useReplayOf(result, holding);
  const when = lead ?? (digits && corner ? <AttemptLead result={result} /> : null);
  const held = result.cube?.holding ?? holding;
  const props = { practice, result, stats: null, pb: false, actions };
  return (
    <SolveScale value>
      <TimerFrame by={result.cube ? 'cube' : 'hand'} stage="result" className={`td-opened ${actions ? '' : 'tc-page'}`} label={label} replay={!!replay} over={nav} when={(when || corner) && <>{when ?? <span />}{corner}</>} guide={null}
        of={{ id: `${practice}:${held}`, practice, holding: held }}
        head={<AlgorithmPanel practice={practice} holding={holding} result={result} replay={replay} named={named} />}>
        {replay ? <PlayedAttempt key={result.key} {...props} replay={replay} /> : <AttemptRows {...props} />}
      </TimerFrame>
    </SolveScale>
  );
}
