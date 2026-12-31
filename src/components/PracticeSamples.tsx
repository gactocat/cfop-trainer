'use client';

import { useContext, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useAutoNext } from '@/hooks/useAutoNext';
import { useT } from '@/hooks/useT';
import { useTimerSample } from '@/hooks/useTimerSample';
import { HOLD_MS, toneOf, type HoldPhase } from '@/lib/hold-timer';
import type { PracticeResult } from '@/lib/practice-log';
import { practiceReplay, type PracticeReplay } from '@/lib/practice-replay';
import { formatTps } from '@/lib/shown-time';
import type { CubeHolding } from '@/lib/smart-cube/holding';
import type { TrainerPractice } from '@/lib/smart-cube/trainer-session';
import { formatSolveTime, formatTimerTime } from '@/lib/solve/solve-stats';
import type { TimerWay } from '@/lib/timer-sample';
import { useSlotGuide, useSlotStep, type CaseCube } from './CubeSlot';
import { Figure, Figures } from './Figure';
import { PracticeRuns } from './PracticeRuns';
import { ALGORITHM_ICON, AlgorithmMoves, CaseFigure, CaseName, Controls, PERSONAL_BEST, PracticeResultView, Timeline, usePlayer, type PracticeResultViewProps } from './PracticeResult';
import { ReplayClock, ReplayClockContext } from './ReplayClock';
import { JudgedTime } from './SolveEvaluation';
import { SolveScale } from './SolveScale';
import { SolveFrame, useNow } from './SolveScreens';
import { TimerDigits } from './TimerDigits';
import { OutlineFill, OutlineWhole, TimerRing } from './TimerOutline';
import { SampleFrame, WORDS } from './TimerSamples';
import { buttonClass, GUIDE, KeyHint, Panel } from './ui';
import type { CubeGuide } from './VirtualCube';

// SAMPLE, this branch only: a practice in the solve's new places
// (TimerSamples.tsx): the panel, the case's 3D cube, whose player stays from
// the case to its result, the ring and the rows under it. The panel has the
// setup, or without one says what comes there, and after the attempt the case
// with its algorithm. One lap of the ring is the practice's own average. The
// replay every attempt has follows under what a solve's result has.

/** What a practice has to compare with: a case's own times (`ao5`), or the session's (`mean`); in seconds. */
export interface PracticeStats { kind: 'ao5' | 'mean'; average: number | null; best: number | null; count: number }

/** One lap without an average yet: a case takes seconds, not a solve's minute. */
const FIRST_LAP_MS = 10_000;
export const lapOf = ({ average }: PracticeStats) => (average !== null && average > 0 ? average * 1000 : FIRST_LAP_MS);

// In English and Japanese until a way is chosen, as the solve's (WORDS).
const LATER = {
  en: 'The algorithm comes here after the solve',
  ja: '解いたあとに手順がここに出ます',
};

/** The panel of a practice without a setup, before its result: its controls, and what will be in it. */
export function LaterPanel({ action }: { action?: ReactNode }) {
  const { t, locale } = useT();
  return (
    <Panel title={t('practice.result.algorithm')} icon={ALGORITHM_ICON} action={<div className="flex min-h-8 items-center">{action}</div>} className="@container w-full">
      <p data-ui="PracticeSample.later" className={`flex min-h-18 items-center justify-center text-center ${GUIDE}`}>{LATER[locale === 'ja' ? 'ja' : 'en']}</p>
    </Panel>
  );
}

const replayOf = (result: PracticeResult, holding: CubeHolding) => practiceReplay({
  holding: result.cube?.holding ?? holding, solution: result.solution, seconds: result.seconds, recognitionMs: result.recognitionMs, cube: result.cube,
});

/** The algorithm as practised, the move the cube is at lit where no line under it has the moves. */
function FollowedMoves({ replay }: { replay: PracticeReplay }) {
  return <AlgorithmMoves replay={replay} at={useSlotStep()} follow={!replay.timed} className="mt-pair" />;
}

/** The case solved and its algorithm, in the panel's place. */
function AlgorithmPanel({ practice, holding, result, replay, action }: { practice: TrainerPractice; holding: CubeHolding; result: PracticeResult; replay: PracticeReplay | null; action?: ReactNode }) {
  const { t } = useT();
  return (
    <Panel title={t('practice.result.algorithm')} icon={ALGORITHM_ICON} action={<div className="flex min-h-8 items-center">{action}</div>} className="@container w-full">
      <div className="tc-come flex min-h-18 items-center gap-part">
        <CaseFigure practice={practice} holding={result.cube?.holding ?? holding} solution={result.solution} className="size-14" />
        <div className="min-w-0 flex-1">
          <CaseName name={result.name} />
          {replay ? <FollowedMoves replay={replay} /> : <p translate="no" className="mt-pair font-mono text-note leading-5 break-words text-faint">{result.solution}</p>}
        </div>
      </div>
    </Panel>
  );
}

const noPlace = () => null;
const noChange = () => () => {};

/** The attempt on the ring: where it stood as the time stopped, filling again with its replay. */
function AttemptMeter({ ms, lapMs }: { ms: number; lapMs: number }) {
  const mode = useContext(ReplayClockContext) ?? { kind: 'final' as const };
  const place = mode.kind === 'final' ? null : mode.held;
  const held = useSyncExternalStore(place?.subscribe ?? noChange, place?.get ?? noPlace, noPlace);
  return mode.kind === 'run' ? <OutlineFill ms={lapMs / mode.speed} since={mode.origin} steps={60} className="to-solved" />
    : <OutlineFill ms={lapMs} at={mode.kind === 'at' ? held ?? mode.ms : ms} className="to-solved" />;
}

/** The ring filling while the attempt runs, from when the trainer began to count. */
function RunningMeter({ elapsed, lapMs }: { elapsed: number; lapMs: number }) {
  const [since] = useState(() => performance.now() - elapsed * 1000);
  return <OutlineFill ms={lapMs} since={since} steps={60} className="to-running" />;
}

/** The recognition over the digits: counting from `since` until the first turn, then as it was. */
function Recognition({ since, ms }: { since: number | null; ms: number | null }) {
  const { t } = useT();
  const now = useNow(since !== null && ms === null);
  if (since === null && ms === null) return null;
  return <span className="text-note text-faint">{t('trainer.cube.recognition')} <span className="font-mono tabular-nums">{formatSolveTime(ms ?? Math.max(0, now - since!), { recog: true })}</span></span>;
}

const seconds = (value: number | null, average = false) => formatSolveTime(value === null ? null : value * 1000, { average });

/** The rows under the ring (TimerSamples' Foot, with a practice's figures). */
function Foot({ way, stats, result, actions, row, away = false }: { way: TimerWay; stats: PracticeStats | null; result?: PracticeResult; actions?: ReactNode; row?: ReactNode; away?: boolean }) {
  const { t } = useT();
  const fade = `tc-fade ${away ? 'tc-gone' : ''}`;
  const come = result ? 'tc-come' : '';
  const name = stats && (stats.kind === 'ao5' ? 'ao5' : t('trainer.session.meanTime'));
  const average = stats && seconds(stats.average, true);
  const own = result && [
    <Figure key="moves" label={t('solve.moves')} value={result.moveCount ?? '-'} />,
    <Figure key="tps" label="TPS" value={formatTps(result.tps)} />,
    ...(result.recognitionMs != null ? [<Figure key="recog" label={t('trainer.cube.recognition')} value={formatTimerTime(result.recognitionMs, { recog: true })} />] : []),
  ];
  const pair = (label: ReactNode, value: ReactNode) => (
    <><span className="font-medium text-faint">{label}</span><span className="font-mono tabular-nums text-body">{value}</span></>
  );
  if (way === '2' && stats) {
    return (
      <div data-ui="TimerSample.foot" className="tc-foot">
        <div className="tc-lines">
          <div className={`tc-spread ${fade}`} aria-hidden={away || undefined}>
            <span translate="no" className="grid grid-cols-[auto_auto] items-baseline gap-x-item text-note">
              {pair(name, average)}
              {pair(t('solve.records.best'), seconds(stats.best))}
            </span>
            {result && <span className={`tc-ends ${come}`}>{actions}</span>}
          </div>
          {own ? <div className={come}><Figures fill>{own}</Figures></div> : <div className="tc-row">{row}</div>}
        </div>
      </div>
    );
  }
  return (
    <div data-ui="TimerSample.foot" className="tc-foot">
      <div className="tc-lines">
        <div className={`tc-table ${fade}`} aria-hidden={away || undefined}>
          <Figures fill>
            {stats && <Figure label={name} value={average} />}
            {own ?? (stats && [
              <Figure key="best" label={t('solve.records.best')} value={seconds(stats.best)} />,
              <Figure key="count" label="Solves" value={stats.count} />,
            ])}
          </Figures>
        </div>
        {result ? actions && <div className={`tc-row tc-buttons ${come}`}>{actions}</div> : <div className="tc-row">{row}</div>}
      </div>
    </div>
  );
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
  way: TimerWay;
  label: string;
  practice: TrainerPractice;
  result: PracticeResult;
  stats: PracticeStats | null;
  lapMs: number;
  pb: boolean;
  corner?: ReactNode;
  actions?: ReactNode;
}

/** The time in its ring, the rows, Share: an attempt in the timer's places. */
function AttemptTime({ way, label, result, stats, lapMs, pb, corner, actions }: AttemptProps) {
  return (
    <div data-ui="PracticeResult.time" className="tc-timer">
      <TimerRing label={label} track meter={<AttemptMeter ms={result.seconds * 1000} lapMs={lapMs} />}>
        <div className="tc-over" />
        <div className="tc-digits" data-ui="ResultTime">
          <JudgedTime judgement={pb ? PERSONAL_BEST : null} fresh><ReplayClock ms={result.seconds * 1000} size="inherit" /></JudgedTime>
        </div>
      </TimerRing>
      <Foot way={way} stats={stats} result={result} actions={actions} />
      {corner && <div data-ui="PracticeResult.head" className="tc-date tc-come"><span />{corner}</div>}
    </div>
  );
}

function PlayedAttempt({ replay, ...props }: AttemptProps & { replay: PracticeReplay }) {
  const player = usePlayer(replay);
  useSlotGuide(player.guide, player.toggle, player.current < 0 ? -1 : player.step);
  return (
    <ReplayClockContext.Provider value={player.clock}>
      <AttemptTime {...props} />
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
export function PracticeSample({ way, practice, holding, by, label, of, guide = null, head, ready, running, elapsed, hold, onPress, onStop, recognition = null, row, stats, result }: {
  way: TimerWay;
  practice: TrainerPractice;
  holding: CubeHolding;
  by: 'hand' | 'cube';
  label: string;
  /** The case's cube, one player until the practice changes. */
  of: CaseCube | null;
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
  /** In the buttons' place before the result. */
  row?: ReactNode;
  stats: PracticeStats;
  result: { result: PracticeResult; pb: boolean; again?: ReactNode; corner: ReactNode; actions?: ReactNode } | null;
}) {
  const { locale } = useT();
  const words = WORDS[locale === 'ja' ? 'ja' : 'en'];
  const replay = useReplayOf(result?.result ?? null, holding);
  // The lap stays the attempt's own while its result is on: the average before it.
  const [lapMs, setLapMs] = useState(() => lapOf(stats));
  if (!result && lapMs !== lapOf(stats)) setLapMs(lapOf(stats));
  const tone = toneOf(hold);
  const stage = result ? 'result' : running ? 'timing' : tone !== 'plain' ? tone : by === 'cube' && ready ? 'armed' : 'rest';
  const away = stage === 'timing' || stage === 'held' || stage === 'ready';
  const next = by === 'cube' ? (stage === 'timing' ? null : ready ? [words.turn, words.turn] : [words.scramble, words.scramble])
    : !ready ? null : stage === 'rest' ? [words.hold, words.holdKey] : stage === 'ready' ? [words.release, words.release] : null;
  return (
    <SampleFrame way={way} by={by} stage={stage} label={label} replay={!!replay} away={away} guide={guide} of={of} onStop={onStop}
      head={result ? <AlgorithmPanel practice={practice} holding={holding} result={result.result} replay={replay} action={result.again} /> : head}>
      {result ? (() => {
        const props = { way, label, practice, stats, lapMs, ...result };
        return replay ? <PlayedAttempt key={result.result.key} {...props} replay={replay} /> : <AttemptTime key={result.result.key} {...props} />;
      })() : (
        <div className="tc-timer">
          <TimerRing label={next ? next[1] : label} track down={stage === 'held' || stage === 'ready'}
            onPress={onPress && ((event) => { if (!document.querySelector('[data-app-overlay]')) onPress(event); })}
            meter={(
              <>
                {stage === 'held' && <OutlineFill ms={HOLD_MS} className="to-held" />}
                {stage === 'ready' && <OutlineWhole className="to-ready" />}
                {stage === 'timing' && <RunningMeter elapsed={elapsed} lapMs={lapMs} />}
              </>
            )}>
            <div className="tc-over">{recognition && <Recognition key={recognition.since} {...recognition} />}</div>
            <div className="tc-digits"><TimerDigits size="inherit" tone={tone} ms={running ? elapsed * 1000 : 0} /></div>
            <div className="tc-line">
              {next && (
                <p key={next[0]} data-ui="TimerSample.next" className={`tc-next ${GUIDE}`}>
                  <span className="keyboard:hidden">{next[0]}</span><span className="hidden keyboard:inline">{next[1]}</span>
                </p>
              )}
            </div>
          </TimerRing>
          <Foot way={way} stats={stats} away={away} row={row} />
        </div>
      )}
    </SampleFrame>
  );
}

/** An attempt's page (a case's time, the session's, one shared): the same places, what goes with the page over them. */
function PracticeSamplePage({ way, label, practice, holding, result, actions, lead, corner, nav }: PracticeResultViewProps & { way: TimerWay; label: string }) {
  const replay = useReplayOf(result, holding);
  const held = result.cube?.holding ?? holding;
  const over = (nav || lead || corner) && (
    <div className="flex flex-col gap-part">
      {nav}
      {(lead || corner) && <div data-ui="PracticeResult.head" className="flex min-h-control items-center justify-between gap-item">{lead ?? <span />}{corner}</div>}
    </div>
  );
  const props = { way, label, practice, result, stats: null, lapMs: result.seconds * 1000, pb: false, actions };
  return (
    <SampleFrame way={way} by={result.cube ? 'cube' : 'hand'} stage="result" className={actions ? '' : 'tc-page'} label={label} replay={!!replay} over={over} guide={null}
      of={{ id: `${practice}:${held}`, practice, holding: held }}
      head={<AlgorithmPanel practice={practice} holding={holding} result={result} replay={replay} />}>
      {replay ? <PlayedAttempt key={result.key} {...props} replay={replay} /> : <AttemptTime {...props} />}
    </SampleFrame>
  );
}

/** An attempt on a page of its own, as the switch has it. */
export function PracticeResultPage({ label, ...props }: PracticeResultViewProps & { label: string }) {
  const sample = useTimerSample();
  return (
    <SolveScale value>
      {sample !== 'today' ? <PracticeSamplePage way={sample} label={label} {...props} />
        : <SolveFrame label={label} className="wide:max-w-6xl" cube={null} cubeSize="hidden" head={<PracticeResultView {...props} />} />}
    </SolveScale>
  );
}
