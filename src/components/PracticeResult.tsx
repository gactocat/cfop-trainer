'use client';

// One practice attempt's result, laid out as a solve's (SolveResult): the
// algorithm in a panel where a solve has its scramble (the case as its list
// draws it, its name, the algorithm as practised), the 3D cube with the
// solve's controls and the move timeline under it, the big clock, then
// Moves, TPS and Recog as a solve's figures, and what can be done with it
// (Next on the practice's result, the way to practise the case on a shared
// one). Share and Delete act on the attempt, not on its algorithm, so they
// sit above the panel as a solve's page has them above its scramble
// (ResultHead): `lead` at the left (when it was recorded), `corner` at the
// right. On a wide window, in two columns as a solve's result: the
// algorithm and the cube on the left, the time, its figures and the
// actions on the right, under the head across both.
//
// The timeline runs from the first move to the last (Exec only; Recog is a
// figure, not on it). With a smart cube it is in proportion to time
// (PracticeRuns): the moves in runs between their pauses, the pace as a
// faint area, each pause's time in its gap, the move the cube is at lit, a
// press on a move goes there, and a move not in the algorithm is amber.
// Without one the moves take even stretches over the time, so the timeline
// is one line with no moves on it. Either is pressed and dragged as a
// solve's line (useReplaySeek): to the time under the pointer. Without one,
// the algorithm in the panel lights the move the cube is at. The
// replay starts at the first move after the solve's short lead, and its
// clock runs over Exec, the time a cube-timed practice records (first turn
// to last), so it ends on the time recorded.
//
// The cube shows the case without the faces a practice floats beside it
// (the hidden top rows): the result has the case's figure in the panel.

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useReplaySeek, useSeekGesture, type ReplaySeek } from '@/hooks/useReplaySeek';
import { useT } from '@/hooks/useT';
import { invertAlg } from '@/lib/invert-alg';
import { rotationNeutral } from '@/lib/cube-rotation';
import type { PracticeResult } from '@/lib/practice-log';
import { practiceReplay, type PracticeReplay } from '@/lib/practice-replay';
import { runScale } from '@/lib/practice-runs';
import { getServerSnapshot as getServerSpeed, getSnapshot as getSpeed, setReplaySpeed, subscribe as subscribeSpeed, type ReplaySpeed } from '@/lib/replay-speed-store';
import { displayRotation, type CubeHolding } from '@/lib/smart-cube/holding';
import type { TrainerPractice } from '@/lib/smart-cube/trainer-session';
import { formatTimerTime } from '@/lib/solve/solve-stats';
import { REPLAY_STEP_GAP, StepButtons, timelineSlider, useCubeSteps } from './CubeSteps';
import { Figure, Figures } from './Figure';
import { LastLayerPlayer } from './LastLayerPlayer';
import { ReplaySpeedControl } from './ReplaySpeed';
import { ReplayClock, ReplayClockContext, type ReplayClockMode } from './ReplayClock';
import { PracticeRuns } from './PracticeRuns';
import { JudgedTime } from './SolveEvaluation';
import { DigitsArea } from './SolveScreens';
import { TimerDigits } from './TimerDigits';
import type { TimeJudgement } from '@/lib/solve/solve-evaluation';
import { STAGE_COLOUR } from './SolveStages';
import { Icon, iconButtonClass, NOTICE_TEXT, Panel, PauseIcon, PLAY_BUTTON, PlayIcon, ReplayIcon, SkipIcon } from './ui';
import { VirtualCube, type CubeGuide } from './VirtualCube';
import { formatTps, shownPace } from '@/lib/shown-time';

/** Each practice's colour, as its stage on a solve's line. */
export const PRACTICE_COLOUR: Record<TrainerPractice, string> = { pll: STAGE_COLOUR.pll, oll: STAGE_COLOUR.oll, f2l: STAGE_COLOUR.f2l1 };
/** The solve's lead: a moment on the case before the first move. */
export const PLAY_LEAD_MS = 500;

// --- The player: the cube stepped through the attempt, played at its pace.

export interface Player {
  replay: PracticeReplay;
  step: number;
  last: number;
  go: (to: number) => void;
  /** Presses and drags on the timeline, and the time it stands at between two moves. */
  seek: ReplaySeek;
  /** The timeline's start: 0, or with a smart cube the first move's own length before it. */
  start: number;
  guide: CubeGuide;
  live: boolean;
  /** When (performance.now) the attempt's clock read 0, while it plays. */
  origin: number | null;
  toggle: () => void;
  invite: boolean;
  touched: boolean;
  speed: ReplaySpeed;
  setSpeed: (speed: ReplaySpeed) => void;
  /** How fast its time passes, for timing: the speed, over the scale times are shown at (shown-time.ts). */
  pace: number;
  clock: ReplayClockMode;
  /** The clock at a step: 0 before the first move. */
  at: (step: number) => number;
  /** The move the cube is at (-1 before the first), lit on the timeline once the replay is used. */
  current: number;
}

export function usePlayer(replay: PracticeReplay): Player {
  const moves = useMemo(() => replay.moves.map((m) => m.play ?? m.move), [replay]);
  const { step, last, go: turnTo, guide } = useCubeSteps(replay.points, moves, false);
  const [live, setLive] = useState<number | null>(null);
  const [touched, setTouched] = useState(false);
  const speed = useSyncExternalStore(subscribeSpeed, getSpeed, getServerSpeed);
  // Its time plays as shown, so the clock and the cube keep together with a time scaled in developer mode.
  const pace = shownPace(speed);
  const at = (i: number) => (i === 0 ? 0 : replay.moves[i - 1].t);
  // From the start, the solve's lead on the case, then the first move at its own time (0: Exec starts with it).
  const originFor = (from: number, pace: number) => performance.now() + (from === 0 ? PLAY_LEAD_MS - replay.moves[0].t / pace : -at(from) / pace);
  const start = useMemo(() => (replay.timed ? runScale(replay.moves).start : 0), [replay]);
  const times = useMemo(() => [start, ...replay.moves.map((m) => m.t)], [replay, start]);
  const seek = useReplaySeek({
    times, step, live, pace, setLive, lead: () => originFor(0, pace),
    place: (to) => {
      setTouched(true);
      turnTo(to);
    },
  });
  const { held: heldPlace } = seek;
  // Any other step is at a move's own time.
  const go = (to: number, ms?: number) => {
    heldPlace.set(null);
    turnTo(to, ms);
  };
  const stepTo = (to: number) => {
    if (to < 0 || to > last) return;
    setTouched(true);
    setLive(null);
    go(to);
  };
  const toggle = () => {
    setTouched(true);
    if (live !== null || last === 0) return setLive(null);
    const from = step >= last ? 0 : step;
    // Sought between two moves, from that time.
    const sought = seek.sought();
    if (sought === null) go(from);
    setLive(sought === null ? originFor(from, pace) : performance.now() - sought / pace);
  };
  const setSpeed = (next: ReplaySpeed) => {
    if (live !== null) {
      const now = performance.now();
      setLive(now - ((now - live) * pace) / shownPace(next));
    }
    setReplaySpeed(next);
  };
  useEffect(() => {
    if (live === null) return;
    const timer = window.setTimeout(() => {
      if (step >= last) return setLive(null);
      const next = replay.moves[step + 1];
      heldPlace.set(null);
      turnTo(step + 1, next ? (next.t - replay.moves[step].t) / pace : undefined);
      if (step + 1 >= last) setLive(null);
    }, step >= last ? 0 : Math.max(0, live + replay.moves[step].t / pace - performance.now()));
    return () => window.clearTimeout(timer);
  }, [live, pace, step, last, replay, turnTo, heldPlace]);
  // As a solve's: the time recorded until the replay is used and at its end, else its clock.
  const clock: ReplayClockMode = !touched || (live === null && step >= last) ? { kind: 'final' }
    : live !== null ? { kind: 'run', origin: live, speed: pace, ms: at(step), held: heldPlace } : { kind: 'at', ms: at(step), held: heldPlace };
  const invite = !touched && step === 0;
  // Not a whole-cube rotation: the hint is a face's turn.
  const head = replay.moves[0];
  const first = head && !head.play && !/^[xyz]/.test(head.move) ? head.move : '';
  const shown = invite && first ? { ...guide, move: { ...guide.move, alg: first }, calm: true } : guide;
  return {
    replay, step, last, go: stepTo, seek, start, guide: shown, live: live !== null, origin: live, toggle, invite, touched, speed, setSpeed, pace, clock, at,
    current: touched || live !== null ? step - 1 : -1,
  };
}

/** A move's notation on a timeline: lit while the cube is at it, amber when not in the algorithm. */
export function moveTone(player: Player, i: number): string {
  const m = player.replay.moves[i];
  if (i === player.current) return m.extra ? `font-semibold ${NOTICE_TEXT}` : 'font-semibold text-body';
  if (m.extra) return 'text-amber-700/80 dark:text-amber-300/80';
  return 'text-faint';
}

// --- Shared parts

/** The case as its list draws it: the last layer from above, an F2L case as a still cube. */
export function CaseFigure({ practice, holding, solution, className = 'size-16' }: { practice: TrainerPractice; holding: CubeHolding; solution: string; className?: string }) {
  const setup = invertAlg(rotationNeutral(solution));
  if (practice === 'f2l') {
    return (
      <div className={`${className} shrink-0`}>
        <VirtualCube practice="f2l" holding={holding} setupAlg={`${displayRotation(holding)} ${setup}`.trim()} still hiddenRows={false} className="h-full w-full" />
      </div>
    );
  }
  return <LastLayerPlayer practice={practice} setupAlg={setup} holding={holding} className={`${className} shrink-0`} />;
}

/**
 * The algorithm as written, quiet, its moves a little closer (a PLL's fourteen in a line on a phone) and none left alone on a second line. Without a smart cube's moves on the timeline, the one the cube is at is lit when `follow`.
 */
export function AlgorithmMoves({ replay, at, follow = false, className = '' }: { replay: PracticeReplay; /** The moves made, -1 before the replay is used. */ at: number; follow?: boolean; className?: string }) {
  // Which of the algorithm's moves the cube has passed (extra moves do not count).
  let made = 0;
  for (let i = 0; i < at; i++) if (!replay.moves[i].extra) made++;
  return (
    <p translate="no" className={`font-mono text-note leading-5 text-pretty break-words [word-spacing:-0.1em] text-faint ${className}`}>
      {replay.expected.map((move, i) => (
        <span key={i}>
          {i > 0 && ' '}
          <span className={follow && at > 0 && i === made - 1 ? 'text-body transition-colors' : 'transition-colors'}>{move}</span>
        </span>
      ))}
    </p>
  );
}

/** The result's 3D cube, the case first, held as practised. */
function PlayerCube({ player, practice, holding, className, onTap }: { player: Player; practice: TrainerPractice; holding: CubeHolding; className: string; onTap?: () => void }) {
  const down = useRef<{ x: number; y: number } | null>(null);
  return (
    <div data-result-cube className={`relative shrink-0 ${onTap ? 'cursor-pointer' : ''} ${className}`}
      onPointerDown={(event) => { down.current = { x: event.clientX, y: event.clientY }; }}
      onClick={(event) => {
        const from = down.current;
        if (onTap && from && Math.hypot(event.clientX - from.x, event.clientY - from.y) < 8) onTap();
      }}>
      <VirtualCube practice={practice} holding={holding} guide={player.guide} hiddenRows={false} className="h-full w-full" />
    </div>
  );
}

/** The solve's play button: round and green, breathing a ring until it is first played. */
function PlayButton({ player }: { player: Player }) {
  const { t } = useT();
  const phase = player.live ? 'playing' : player.step >= player.last ? 'ended' : 'paused';
  const label = t(phase === 'playing' ? 'solve.steps.pause' : 'solve.steps.play');
  return (
    <button type="button" data-ui="PracticeResult.play" onClick={player.toggle} aria-label={label} title={label}
      className={`${PLAY_BUTTON} ${player.invite ? 'replay-invite' : ''}`}>
      {phase === 'playing' ? <PauseIcon className="size-5" /> : phase === 'ended' ? <ReplayIcon className="size-5" /> : <PlayIcon className="translate-x-px size-5" />}
    </button>
  );
}

/** The solve's row of controls: the pace, to the start, a move back, play, a move on, to the end, where it is. */
export function Controls({ player }: { player: Player }) {
  const { t } = useT();
  const { step, last } = player;
  const end = (to: number, disabled: boolean, name: string, icon: ReactNode) => (
    <button type="button" onClick={() => player.go(to)} disabled={disabled} aria-label={name} title={name} className={iconButtonClass()}>{icon}</button>
  );
  return (
    <div data-ui="PracticeResult.controls" className="grid w-full wide:max-w-md grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-part">
      <ReplaySpeedControl speed={player.speed} setSpeed={player.setSpeed} className="justify-self-start" />
      <StepButtons step={step} last={last} go={player.go} quiet gap={REPLAY_STEP_GAP}
        before={end(0, step === 0, t('solve.steps.first'), <SkipIcon className="size-4 rotate-180" />)}
        after={end(last, step >= last, t('solve.steps.last'), <SkipIcon />)}>
        <PlayButton player={player} />
      </StepButtons>
      <p aria-live="polite" className="w-14 justify-self-end text-right font-mono text-note tabular-nums text-faint">
        <span className="text-read font-medium text-body">{step}</span>/<span className="text-note">{last}</span>
      </p>
    </div>
  );
}

/** The time, in the big clock, running with the replay. */
function BigTime({ player, ms, pb }: { player: Player; ms: number; pb: boolean }) {
  return (
    <ReplayClockContext.Provider value={player.clock}>
      <DigitsArea room={false} under={null}><PbTime pb={pb}><ReplayClock ms={ms} size="inherit" /></PbTime></DigitsArea>
    </ReplayClockContext.Provider>
  );
}

/** A personal best judged as a solve's is: its time the best of all. */
export const PERSONAL_BEST: TimeJudgement = { look: 'best', rank: 1, of: 1 };

/**
 * The time at the big timer's size; a personal best as a solve's result
 * shows one (JudgedTime): its glow and confetti as it first shows, then the Best tag.
 */
function PbTime({ pb, children }: { pb: boolean; children: ReactNode }) {
  return (
    <div className="flex text-[4rem] sm:text-[6rem]">
      <JudgedTime judgement={pb ? PERSONAL_BEST : null} fresh>
        {children}
      </JudgedTime>
    </div>
  );
}

const tpsOf = (result: PracticeResult) => formatTps(result.tps);

/** The figures under the time, as a solve's (SolveFigures): Moves, TPS, and Recog with a cube. */
function ResultFigures({ result }: { result: PracticeResult }) {
  const { t } = useT();
  return (
    <Figures fill>
      <Figure label={t('solve.moves')} value={result.moveCount ?? '-'} />
      <Figure label="TPS" value={tpsOf(result)} />
      {result.recognitionMs != null && <Figure label={t('trainer.cube.recognition')} value={formatTimerTime(result.recognitionMs, { recog: true })} />}
    </Figures>
  );
}

export const ALGORITHM_ICON = <Icon><path d="M4 7h16M4 12h16M4 17h10" /></Icon>;


export interface PracticeResultViewProps {
  practice: TrainerPractice;
  holding: CubeHolding;
  result: PracticeResult;
  /** Under the figures: Next on the practice's result, the way to practise the case on a shared attempt. */
  actions?: ReactNode;
  /** At the top left, over the panel (when the time was recorded). */
  lead?: ReactNode;
  /** At the top right, over the panel (Share and Delete on a recorded attempt). */
  corner?: ReactNode;
  /** A personal best (the practice's result, not a recorded or shared attempt): the time's Best tag and its moment. */
  pb?: boolean;
  /** The times beside this one (RecordNeighbours), in a row over the lead and the corner. */
  nav?: ReactNode;
}

/** The lead and the corner in a row of their own over the panel, as a solve's (ResultHead); none when there is neither. */
function ResultHead({ lead, corner, nav, className = '' }: { lead?: ReactNode; corner?: ReactNode; nav?: ReactNode; className?: string }) {
  if (!lead && !corner) return null;
  const row = (
    <div data-ui="PracticeResult.head" className={`flex min-h-control items-center justify-between gap-item ${nav ? '' : `-mx-pair -mt-pair -mb-pair self-stretch ${className}`}`}>
      {lead ?? <span />}
      {corner}
    </div>
  );
  if (!nav) return row;
  return (
    <div className={`-mx-pair -mt-pair -mb-pair flex flex-col gap-part self-stretch ${className}`}>
      <div className="-mx-pair -mt-pair">{nav}</div>
      {row}
    </div>
  );
}

export function PracticeResultView(props: PracticeResultViewProps) {
  const { result, holding } = props;
  const replay = useMemo(() => practiceReplay({
    holding: result.cube?.holding ?? holding, solution: result.solution, seconds: result.seconds, recognitionMs: result.recognitionMs, cube: result.cube,
  }), [result, holding]);
  // An algorithm the cube cannot follow (a repeat written as (r' D r U2)5): the result without its replay.
  if (!replay) return <PlainResult {...props} />;
  // A new attempt, a new player.
  return <ResultBody key={result.key} {...props} replay={replay} />;
}

type Props = PracticeResultViewProps & { replay: PracticeReplay };

// --- Without a smart cube: one line

/**
 * How far a timeline is lit, from the player's `start` to the last move, and
 * how long to take getting there (on to the next move while it plays; at
 * once to a time sought, under the pointer); its knob once it is past the start.
 */
export function useLineProgress(player: Player) {
  const { replay, step, last, live, pace, start, seek } = player;
  const held = useSyncExternalStore(seek.held.subscribe, seek.held.get, () => null);
  const end = replay.moves[last - 1]?.t ?? start;
  const share = (ms: number) => (end > start ? (ms - start) / (end - start) : ms > start ? 1 : 0);
  const at = held ?? (step === 0 ? start : replay.moves[step - 1].t);
  const knob = (player.touched || live) && (step > 0 || held !== null);
  if (!live || step >= last) return { at, end, knob, share: step >= last ? 1 : share(at), ms: held === null ? 150 : 0, ease: 'ease-out' };
  const next = replay.moves[step].t;
  return { at, end, knob, share: share(next), ms: step === 0 && held === null ? PLAY_LEAD_MS : Math.max(0, next - at) / pace, ease: 'linear' };
}

/** The line from the first move to the last (no smart cube timed them, so no move is drawn on it): lit in the case's colour up to where the replay is, the solve's knob there; pressed and dragged as a solve's, over a finger's 44 px of height. */
export function Timeline({ player, practice }: { player: Player; practice: TrainerPractice }) {
  const { t } = useT();
  const { step, last } = player;
  const colour = PRACTICE_COLOUR[practice];
  const { share, ms, ease, at, end, knob } = useLineProgress(player);
  const track = useRef<HTMLDivElement | null>(null);
  useSeekGesture(track, player.seek);
  const line = (lit: boolean) => (
    <span aria-hidden className={`absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full ${lit ? '' : 'opacity-25 dark:opacity-40'}`}
      style={{ backgroundColor: colour, ...(lit ? { clipPath: `inset(0 ${(1 - share) * 100}% 0 0 round 9999px)`, transition: `clip-path ${ms}ms ${ease}` } : {}) }} />
  );
  return (
    <div data-ui="PracticeResult.timeline" ref={track}
      {...timelineSlider({ label: t('solve.steps.timeline'), at, from: player.start, to: end, step, last, go: player.go })}
      className="relative h-6 w-full wide:max-w-md cursor-pointer touch-pan-y rounded-control select-none *:pointer-events-none before:absolute before:inset-x-0 before:-inset-y-2.5 focus-visible:outline-2 focus-visible:outline-emerald-600">
      {line(false)}
      {line(true)}
      <span aria-hidden data-ui="PracticeResult.knob" className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-emerald-600 bg-white shadow-sm dark:bg-zinc-900"
        style={{ left: `${share * 100}%`, opacity: knob ? 1 : 0, transition: `left ${ms}ms ${ease}, opacity 200ms` }} />
    </div>
  );
}

// --- The result


/** The case's name over its moves: words alone, no fill, as nothing happens on a press (the result screens show what can be pressed by its shape). */
export const CaseName = ({ name }: { name: string }) => <p data-ui="PracticeResult.case" className="text-read leading-5 font-semibold text-body">{name}</p>;

/**
 * The result's cube as a solve's result's (RESULT_CUBE in SolveScreens.tsx):
 * its player (1.21 times the box) from a phone's 10rem to 18rem, less where the
 * window is low; on a wide window as large as its column lets it.
 */
const CUBE = '[--cube-fill:1] wide:[--cube-fill:0] [--result-most:calc(clamp(10rem,min(40vw,30dvh),18rem)/1.21)] size-(--result-cube) wide:size-[clamp(10rem,min(28vw,42dvh),20rem)]';

/** All but the cube, with an algorithm of two lines: a smart cube's moves on their line, or the line alone. */
const CUBE_REST = { timed: '[--result-rest:36.6875rem]', line: '[--result-rest:33.5625rem]' } as const;

function ResultBody({ practice, holding, result, replay, actions, lead, corner, pb, nav }: Props) {
  const { t } = useT();
  const player = usePlayer(replay);
  const h = result.cube?.holding ?? holding;
  return (
    <div data-ui="PracticeResult" className="mx-auto flex w-full flex-col items-center gap-area self-center wide:grid wide:max-w-4xl wide:grid-cols-2 wide:items-center wide:gap-x-group">
      <ResultHead lead={lead} corner={corner} nav={nav} className="wide:col-span-2" />
      <div className="flex w-full flex-col items-center gap-area">
        <Panel title={t('practice.result.algorithm')} icon={ALGORITHM_ICON} className="w-full">
          <div className="flex items-start gap-part">
            <CaseFigure practice={practice} holding={h} solution={result.solution} className="size-14" />
            <div className="min-w-0 flex-1">
              <CaseName name={result.name} />
              {/* A smart cube's timeline has the moves made in order, the one the cube is at lit; without one, it is lit here. */}
              <AlgorithmMoves replay={replay} at={player.current < 0 ? -1 : player.step} follow={!replay.timed} className="mt-pair" />
            </div>
          </div>
        </Panel>
        <div className="flex w-full flex-col items-center gap-item wide:gap-part">
          <PlayerCube player={player} practice={practice} holding={h} onTap={player.toggle} className={`${CUBE} ${CUBE_REST[replay.timed ? 'timed' : 'line']}`} />
          {replay.timed ? <PracticeRuns player={player} practice={practice} /> : <Timeline player={player} practice={practice} />}
          <Controls player={player} />
        </div>
      </div>
      <div data-ui="PracticeResult.time" className="flex w-full flex-col items-center gap-area">
        <div className="flex w-full flex-col items-center gap-item wide:gap-area">
          <BigTime player={player} ms={result.seconds * 1000} pb={pb ?? false} />
          <ResultFigures result={result} />
        </div>
        {actions}
      </div>
    </div>
  );
}

/** A result with no replay: the algorithm's panel, the time, its figures and the actions. */
function PlainResult({ practice, holding, result, actions, lead, corner, pb, nav }: PracticeResultViewProps) {
  const { t } = useT();
  const h = result.cube?.holding ?? holding;
  return (
    <div data-ui="PracticeResult" className="mx-auto flex w-full max-w-md flex-col items-center gap-area self-center">
      <ResultHead lead={lead} corner={corner} nav={nav} />
      <Panel title={t('practice.result.algorithm')} icon={ALGORITHM_ICON} className="w-full">
        <div className="flex items-start gap-part">
          <CaseFigure practice={practice} holding={h} solution={result.solution} className="size-14" />
          <div className="min-w-0 flex-1">
            <CaseName name={result.name} />
            <p translate="no" className="mt-pair font-mono text-note leading-5 break-words text-faint">{result.solution}</p>
          </div>
        </div>
      </Panel>
      <DigitsArea room={false} under={null}>
        <PbTime key={result.key} pb={pb ?? false}><TimerDigits ms={result.seconds * 1000} size="inherit" /></PbTime>
      </DigitsArea>
      <ResultFigures result={result} />
      {actions}
    </div>
  );
}
