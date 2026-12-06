'use client';

// One practice attempt's result, laid out as a solve's (SolveResult): the
// algorithm in a panel where a solve has its scramble (the case as its list
// draws it, its name, the algorithm as practised), the 3D cube with the
// solve's controls and the move timeline under it, the big clock, then
// Moves, TPS and Recog as a solve's figures, and what can be done with it
// (Next on the practice's result, Share on a session's attempt, the way to
// practise the case on a shared one). On a wide window, in two columns as
// a solve's result: the algorithm and the cube on the left, the time, its
// figures and the actions on the right.
//
// The timeline runs from the first move to the last (Exec only; Recog is a
// figure, not on it). With a smart cube it is in proportion to time
// (PracticeRuns): the moves in runs between their pauses, the pace as a
// faint area, each pause's time in its gap, the move the cube is at lit, a
// press on a move goes there, and a move not in the algorithm is amber.
// Without one the moves take even stretches over the time, so the timeline
// is one line with no moves on it (a press or a drag goes to the nearest),
// and the algorithm in the panel lights the move the cube is at. The
// replay starts at the first move after the solve's short lead, and its
// clock runs over Exec, the time a cube-timed practice records (first turn
// to last), so it ends on the time recorded.
//
// The cube shows the case without the faces a practice floats beside it
// (the hidden top rows): the result has the case's figure in the panel.

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import { invertAlg } from '@/lib/invert-alg';
import { rotationNeutral } from '@/lib/cube-rotation';
import type { PracticeResult } from '@/lib/practice-log';
import { practiceReplay, type PracticeReplay } from '@/lib/practice-replay';
import { getServerSnapshot as getServerSpeed, getSnapshot as getSpeed, setReplaySpeed, subscribe as subscribeSpeed, type ReplaySpeed } from '@/lib/replay-speed-store';
import { displayRotation, type CubeHolding } from '@/lib/smart-cube/holding';
import type { TrainerPractice } from '@/lib/smart-cube/trainer-session';
import { formatTimerTime } from '@/lib/solve/solve-stats';
import { StepButtons, useCubeSteps } from './CubeSteps';
import { Figure, Figures } from './Figure';
import { LastLayerPlayer } from './LastLayerPlayer';
import { ReplaySpeedControl } from './ReplaySpeed';
import { ReplayClock, ReplayClockContext, type ReplayClockMode } from './ReplayClock';
import { PracticeRuns } from './PracticeRuns';
import { DigitsArea } from './SolveScreens';
import { TimerDigits } from './TimerDigits';
import { STAGE_COLOUR } from './SolveStages';
import { Badge, Icon, RECOGNITION_TEXT, iconButtonClass, PauseIcon, Panel, PlayIcon, ReplayIcon, SkipIcon } from './ui';
import { VirtualCube, type CubeGuide } from './VirtualCube';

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
  guide: CubeGuide;
  live: boolean;
  /** When (performance.now) the attempt's clock read 0, while it plays. */
  origin: number | null;
  toggle: () => void;
  invite: boolean;
  touched: boolean;
  speed: ReplaySpeed;
  setSpeed: (speed: ReplaySpeed) => void;
  clock: ReplayClockMode;
  /** The clock at a step: 0 before the first move. */
  at: (step: number) => number;
  /** The move the cube is at (-1 before the first), lit on the timeline once the replay is used. */
  current: number;
}

function usePlayer(replay: PracticeReplay): Player {
  const moves = useMemo(() => replay.moves.map((m) => m.play ?? m.move), [replay]);
  const { step, last, go, guide } = useCubeSteps(replay.points, moves, false);
  const [live, setLive] = useState<number | null>(null);
  const [touched, setTouched] = useState(false);
  const speed = useSyncExternalStore(subscribeSpeed, getSpeed, getServerSpeed);
  const at = (i: number) => (i === 0 ? 0 : replay.moves[i - 1].t);
  // From the start, the solve's lead on the case, then the first move at its own time (0: Exec starts with it).
  const originFor = (from: number, pace: number) => performance.now() + (from === 0 ? PLAY_LEAD_MS - replay.moves[0].t / pace : -at(from) / pace);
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
    go(from);
    setLive(originFor(from, speed));
  };
  const setSpeed = (next: ReplaySpeed) => {
    if (live !== null) {
      const now = performance.now();
      setLive(now - ((now - live) * speed) / next);
    }
    setReplaySpeed(next);
  };
  useEffect(() => {
    if (live === null) return;
    const timer = window.setTimeout(() => {
      if (step >= last) return setLive(null);
      const next = replay.moves[step + 1];
      go(step + 1, next ? (next.t - replay.moves[step].t) / speed : undefined);
      if (step + 1 >= last) setLive(null);
    }, step >= last ? 0 : Math.max(0, live + replay.moves[step].t / speed - performance.now()));
    return () => window.clearTimeout(timer);
  }, [live, speed, step, last, replay, go]);
  // As a solve's: the time recorded until the replay is used and at its end, else its clock.
  const clock: ReplayClockMode = !touched || (live === null && step >= last) ? { kind: 'final' }
    : live !== null ? { kind: 'run', origin: live, speed } : { kind: 'at', ms: at(step) };
  const invite = !touched && step === 0;
  // Not a whole-cube rotation: the hint is a face's turn.
  const head = replay.moves[0];
  const first = head && !head.play && !/^[xyz]/.test(head.move) ? head.move : '';
  const shown = invite && first ? { ...guide, move: { ...guide.move, alg: first }, calm: true } : guide;
  return {
    replay, step, last, go: stepTo, guide: shown, live: live !== null, origin: live, toggle, invite, touched, speed, setSpeed, clock, at,
    current: touched || live !== null ? step - 1 : -1,
  };
}

/** A move's notation on a timeline: lit while the cube is at it, amber when not in the algorithm. */
export function moveTone(player: Player, i: number): string {
  const m = player.replay.moves[i];
  if (i === player.current) return m.extra ? 'font-semibold text-amber-700 dark:text-amber-300' : 'font-semibold text-zinc-900 dark:text-zinc-50';
  if (m.extra) return 'text-amber-700/80 dark:text-amber-300/80';
  return 'text-zinc-500 dark:text-zinc-400';
}

// --- Shared parts

/** The case as its list draws it: the last layer from above, an F2L case as a still cube. */
function CaseFigure({ practice, holding, solution, className = 'size-16' }: { practice: TrainerPractice; holding: CubeHolding; solution: string; className?: string }) {
  const setup = invertAlg(rotationNeutral(solution));
  if (practice === 'f2l') {
    return (
      <div className={`${className} shrink-0`}>
        <VirtualCube practice="f2l" holding={holding} setupAlg={`${displayRotation(holding)} ${setup}`.trim()} still hiddenRows={false} className="h-full w-full" />
      </div>
    );
  }
  return <LastLayerPlayer practice={practice} setupAlg={setup} className={`${className} shrink-0`} />;
}

/**
 * The algorithm's moves: the one the cube is at underlined, those made dimmed; a move not made struck through.
 * Quiet, the algorithm as written, the one the cube is at lit only when `follow` (no moves on the timeline to show it).
 */
function AlgorithmMoves({ player, quiet = false, follow = false, className = '' }: { player: Player; quiet?: boolean; follow?: boolean; className?: string }) {
  const { replay, step, touched } = player;
  // Which of the algorithm's moves the cube has passed (extra moves do not count).
  let made = 0;
  for (let i = 0; i < step; i++) if (!replay.moves[i].extra) made++;
  let k = 0;
  return (
    <p className={`font-mono break-words ${quiet ? 'text-xs leading-5 text-zinc-500 dark:text-zinc-400' : 'text-sm leading-6 text-zinc-800 sm:text-base sm:leading-7 dark:text-zinc-100'} ${className}`}>
      {replay.expected.map((m, i) => {
        const index = m.missed ? -1 : k++;
        const done = !quiet && touched && index >= 0 && index < made;
        const current = !quiet && touched && index >= 0 && index === made - 1;
        const lit = quiet && follow && player.current >= 0 && index >= 0 && index === made - 1;
        return (
          <span key={i}>
            {i > 0 && ' '}
            <span className={m.missed ? 'text-zinc-400 line-through dark:text-zinc-500'
              : current ? 'underline decoration-2 underline-offset-[6px]' : lit ? 'text-zinc-900 transition-colors dark:text-zinc-50' : done || quiet ? 'transition-colors' : touched ? 'opacity-35' : ''}>
              {m.move}
            </span>
          </span>
        );
      })}
    </p>
  );
}

/** The extra moves made, as a quiet line (none when the algorithm was turned as written). */
function ExtraMoves({ replay }: { replay: PracticeReplay }) {
  const { t } = useT();
  const extra = replay.moves.filter((m) => m.extra).map((m) => m.move);
  const missed = replay.expected.filter((m) => m.missed).map((m) => m.move);
  if (extra.length === 0 && missed.length === 0) return null;
  return (
    <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-zinc-500 dark:text-zinc-400">
      {extra.length > 0 && <span>{t('practice.result.extra')}: <span className="font-mono text-amber-700 dark:text-amber-300">{extra.join(' ')}</span></span>}
      {missed.length > 0 && <span>{t('practice.result.missed')}: <span className="font-mono line-through">{missed.join(' ')}</span></span>}
    </p>
  );
}

/** The result's 3D cube, the case first, held as practised. */
function PlayerCube({ player, practice, holding, className, onTap }: { player: Player; practice: TrainerPractice; holding: CubeHolding; className: string; onTap?: () => void }) {
  const down = useRef<{ x: number; y: number } | null>(null);
  return (
    <div className={`relative shrink-0 overflow-hidden rounded-xl ${onTap ? 'cursor-pointer' : ''} ${className}`}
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
function PlayButton({ player, small = false }: { player: Player; small?: boolean }) {
  const { t } = useT();
  const phase = player.live ? 'playing' : player.step >= player.last ? 'ended' : 'paused';
  const label = t(phase === 'playing' ? 'solve.steps.pause' : 'solve.steps.play');
  return (
    <button type="button" data-ui="PracticeResult.play" onClick={player.toggle} aria-label={label} title={label}
      className={`relative inline-flex ${small ? 'size-11' : 'size-12'} shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${player.invite ? 'replay-invite' : ''}`}>
      {phase === 'playing' ? <PauseIcon className="size-5" /> : phase === 'ended' ? <ReplayIcon className="size-5" /> : <PlayIcon className="ml-0.5 size-5" />}
    </button>
  );
}

/** The solve's row of controls: the pace, to the start, a move back, play, a move on, to the end, where it is. */
function Controls({ player }: { player: Player }) {
  const { t } = useT();
  const { step, last } = player;
  const end = (to: number, disabled: boolean, name: string, icon: ReactNode) => (
    <button type="button" onClick={() => player.go(to)} disabled={disabled} aria-label={name} title={name} className={iconButtonClass('ghost')}>{icon}</button>
  );
  return (
    <div data-ui="PracticeResult.controls" className="grid w-full max-w-md grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-3">
      <ReplaySpeedControl speed={player.speed} setSpeed={player.setSpeed} className="justify-self-start" />
      <StepButtons step={step} last={last} go={player.go} quiet gap="gap-3"
        before={end(0, step === 0, t('solve.steps.first'), <SkipIcon className="size-4 rotate-180" />)}
        after={end(last, step >= last, t('solve.steps.last'), <SkipIcon />)}>
        <PlayButton player={player} />
      </StepButtons>
      <p aria-live="polite" className="w-14 justify-self-end text-right font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
        <span className="text-sm font-medium text-zinc-800 dark:text-zinc-100">{step}</span>/<span className="text-[10px]">{last}</span>
      </p>
    </div>
  );
}

/** The time, in the big clock, running with the replay. */
function BigTime({ player, ms, under = null }: { player: Player; ms: number; under?: ReactNode }) {
  return (
    <ReplayClockContext.Provider value={player.clock}>
      <DigitsArea room={false} under={under}><ReplayClock ms={ms} /></DigitsArea>
    </ReplayClockContext.Provider>
  );
}

const tpsOf = (result: PracticeResult) => (result.tps == null ? '-' : result.tps.toFixed(2));

/** The figures under the time, as a solve's (SolveFigures): Moves, TPS, and Recog with a cube. */
function ResultFigures({ result }: { result: PracticeResult }) {
  const { t } = useT();
  return (
    <Figures fill>
      <Figure size="sm" label={t('solve.moves')} value={result.moveCount ?? '-'} />
      <Figure size="sm" label="TPS" value={tpsOf(result)} />
      {result.recognitionMs != null && <Figure size="sm" label={t('trainer.cube.recognition')} value={<span className={RECOGNITION_TEXT}>{formatTimerTime(result.recognitionMs)}</span>} />}
    </Figures>
  );
}

const ALGORITHM_ICON = <Icon><path d="M4 7h16M4 12h16M4 17h10" /></Icon>;


export interface PracticeResultViewProps {
  practice: TrainerPractice;
  holding: CubeHolding;
  result: PracticeResult;
  /** Under the figures: Next on the practice's result, the way to practise the case on a shared attempt. */
  actions?: ReactNode;
  /** Quietly at the top right (Share on a session's attempt). */
  corner?: ReactNode;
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

/** How far the line is lit (each move at its even share of the time), and how long to take getting there (on to the next move while it plays). */
function lineProgress(player: Player) {
  const { replay, step, last, live, speed } = player;
  const share = (s: number) => (s === 0 || replay.totalMs <= 0 ? (s === 0 ? 0 : 1) : replay.moves[s - 1].t / replay.totalMs);
  if (!live || step >= last) return { share: share(step), ms: 150, ease: 'ease-out' };
  const ms = step === 0 ? PLAY_LEAD_MS : (replay.moves[step].t - replay.moves[step - 1].t) / speed;
  return { share: share(step + 1), ms, ease: 'linear' };
}

/** The line from the first move to the last (no smart cube timed them, so no move is drawn on it): lit in the case's colour up to where the replay is, the solve's knob there; a press or a drag goes to the move nearest. */
function Timeline({ player, practice }: { player: Player; practice: TrainerPractice }) {
  const { last } = player;
  const colour = PRACTICE_COLOUR[practice];
  const { share, ms, ease } = lineProgress(player);
  const dragging = useRef(false);
  const seek = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left;
    const to = x < 4 ? 0 : 1 + Math.round(Math.min(1, Math.max(0, x / Math.max(1, box.width))) * (last - 1));
    if (to !== player.step || !player.touched) player.go(to);
  };
  const line = (lit: boolean) => (
    <span aria-hidden className={`absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full ${lit ? '' : 'opacity-25 dark:opacity-40'}`}
      style={{ backgroundColor: colour, ...(lit ? { clipPath: `inset(0 ${(1 - share) * 100}% 0 0 round 9999px)`, transition: `clip-path ${ms}ms ${ease}` } : {}) }} />
  );
  return (
    <div data-ui="PracticeResult.timeline" className="relative h-6 w-full max-w-md cursor-pointer touch-none select-none"
      onPointerDown={(event) => { dragging.current = true; event.currentTarget.setPointerCapture(event.pointerId); seek(event); }}
      onPointerMove={(event) => { if (dragging.current) seek(event); }}
      onPointerUp={() => { dragging.current = false; }}
      onPointerCancel={() => { dragging.current = false; }}>
      {line(false)}
      {line(true)}
      <span aria-hidden className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-emerald-600 bg-white shadow-sm dark:bg-zinc-900"
        style={{ left: `${share * 100}%`, opacity: (player.touched || player.live) && player.step > 0 ? 1 : 0, transition: `left ${ms}ms ${ease}, opacity 200ms` }} />
    </div>
  );
}

// --- The result


/** The result's cube: as a solve's result's, from a phone's 10rem to 18rem; on a wide window as large as its column lets it. */
const CUBE = 'size-[clamp(10rem,min(40vw,30dvh),18rem)] wide:size-[clamp(10rem,min(28vw,42dvh),20rem)]';

function ResultBody({ practice, holding, result, replay, actions, corner }: Props) {
  const { t } = useT();
  const player = usePlayer(replay);
  const h = result.cube?.holding ?? holding;
  return (
    <div data-ui="PracticeResult" className="mx-auto flex w-full max-w-md flex-col items-center gap-5 self-center wide:grid wide:max-w-4xl wide:grid-cols-2 wide:items-center wide:gap-x-12">
      <div className="flex w-full flex-col items-center gap-5">
        <Panel title={t('practice.result.algorithm')} icon={ALGORITHM_ICON} action={corner} className="w-full">
          <div className="flex items-start gap-3">
            <CaseFigure practice={practice} holding={h} solution={result.solution} className="size-14" />
            <div className="min-w-0 flex-1">
              <Badge>{result.name}</Badge>
              {/* The algorithm as written, quiet: a smart cube's timeline has the moves made in order, the one the cube is at lit; without one, it is lit here. */}
              <AlgorithmMoves player={player} quiet follow={!replay.timed} className="mt-1" />
              <ExtraMoves replay={replay} />
            </div>
          </div>
        </Panel>
        <div className="flex w-full flex-col items-center gap-3">
          <PlayerCube player={player} practice={practice} holding={h} onTap={player.toggle} className={CUBE} />
          {replay.timed ? <PracticeRuns player={player} practice={practice} /> : <Timeline player={player} practice={practice} />}
          <Controls player={player} />
        </div>
      </div>
      <div data-ui="PracticeResult.time" className="flex w-full flex-col items-center gap-5">
        {result.undone
          ? <DigitsArea room={false} under={null}><TimerDigits ms={result.seconds * 1000} undone /></DigitsArea>
          : <BigTime player={player} ms={result.seconds * 1000} />}
        <ResultFigures result={result} />
        {actions}
      </div>
    </div>
  );
}

/** A result with no replay: the algorithm's panel, the time, its figures and the actions. */
function PlainResult({ practice, holding, result, actions, corner }: PracticeResultViewProps) {
  const { t } = useT();
  const h = result.cube?.holding ?? holding;
  return (
    <div data-ui="PracticeResult" className="mx-auto flex w-full max-w-md flex-col items-center gap-5 self-center">
      <Panel title={t('practice.result.algorithm')} icon={ALGORITHM_ICON} action={corner} className="w-full">
        <div className="flex items-start gap-3">
          <CaseFigure practice={practice} holding={h} solution={result.solution} className="size-14" />
          <div className="min-w-0 flex-1">
            <Badge>{result.name}</Badge>
            <p className="mt-1 font-mono text-xs leading-5 break-words text-zinc-500 dark:text-zinc-400">{result.solution}</p>
          </div>
        </div>
      </Panel>
      <DigitsArea room={false} under={null}><TimerDigits ms={result.seconds * 1000} undone={result.undone} /></DigitsArea>
      <ResultFigures result={result} />
      {actions}
    </div>
  );
}
