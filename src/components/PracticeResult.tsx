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
// figure, not on it): a stretch a move, of one width, in order, the
// notation over each; a pause shows as a gap before the move, how long each
// took as the shade of a thin line under it. The move the cube is at is
// lit, a press on a move goes there; a move not in the algorithm is amber.
// Too many to fit the width in one row, they wrap into rows as even as they
// can be. The replay starts at the first move after the solve's short
// lead, and its clock runs over Exec, the time a cube-timed practice
// records (first turn to last), so it ends on the time recorded. Without a
// smart cube the moves take even stretches over the time, which a note says.
//
// The cube shows the case without the faces a practice floats beside it
// (the hidden top rows): the result has the case's figure in the panel.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import { invertAlg } from '@/lib/invert-alg';
import { rotationNeutral } from '@/lib/cube-rotation';
import type { PracticeResult } from '@/lib/practice-log';
import { movePauses, pauseLevel, practiceReplay, type PracticeReplay } from '@/lib/practice-replay';
import { getServerSnapshot as getServerSpeed, getSnapshot as getSpeed, REPLAY_SPEEDS, setReplaySpeed, subscribe as subscribeSpeed, type ReplaySpeed } from '@/lib/replay-speed-store';
import { displayRotation, type CubeHolding } from '@/lib/smart-cube/holding';
import type { TrainerPractice } from '@/lib/smart-cube/trainer-session';
import { formatStageTime, formatTimerTime } from '@/lib/solve/solve-stats';
import { StepButtons, useCubeSteps } from './CubeSteps';
import { Figure, Figures } from './Figure';
import { LastLayerPlayer } from './LastLayerPlayer';
import { ReplayClock, ReplayClockContext, type ReplayClockMode } from './ReplayClock';
import { DigitsArea } from './SolveScreens';
import { PaceArea, TimeView, useTimeLabels, useTimeView } from './PracticeTimeViews';
import { TimerDigits } from './TimerDigits';
import { STAGE_COLOUR } from './SolveStages';
import { Badge, Icon, RECOGNITION_TEXT, iconButtonClass, PauseIcon, Panel, PlayIcon, ReplayIcon, Select, SkipIcon } from './ui';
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

/** The algorithm's moves: the one the cube is at underlined, those made dimmed; a move not made struck through. */
function AlgorithmMoves({ player, quiet = false, className = '' }: { player: Player; quiet?: boolean; className?: string }) {
  const { replay, step, touched } = player;
  // Which of the algorithm's moves the cube has passed (extra moves do not count).
  let made = 0;
  for (let i = 0; i < step; i++) if (!replay.moves[i].extra) made++;
  let k = 0;
  return (
    <p className={`font-mono break-words ${quiet ? 'text-xs leading-5 text-zinc-500 dark:text-zinc-400' : 'text-sm leading-6 text-zinc-800 sm:text-base sm:leading-7 dark:text-zinc-100'} ${className}`}>
      {replay.expected.map((m, i) => {
        const index = m.missed ? -1 : k++;
        // Quiet, it is the algorithm as written only: the timeline shows where the cube is.
        const done = !quiet && touched && index >= 0 && index < made;
        const current = !quiet && touched && index >= 0 && index === made - 1;
        return (
          <span key={i}>
            {i > 0 && ' '}
            <span className={m.missed ? 'text-zinc-400 line-through dark:text-zinc-500'
              : current ? 'underline decoration-2 underline-offset-[6px]' : done || quiet ? '' : touched ? 'opacity-35' : ''}>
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
      <Select label={t('solve.steps.speed')} value={String(player.speed)} quiet className="justify-self-start"
        options={REPLAY_SPEEDS.map((v) => ({ value: String(v), label: `${v}×` }))} onChange={(v) => player.setSpeed(Number(v) as ReplaySpeed)} />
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
/** Why the replay's pace is not the attempt's: no smart cube timed each move. */
function PaceNote({ replay }: { replay: PracticeReplay }) {
  const { t } = useT();
  if (replay.timed) return null;
  return <p className="text-center text-xs text-zinc-500 dark:text-zinc-400">{t('practice.result.evenPace')}</p>;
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

// --- The timeline: a stretch a move, in order

/** Room kept beside the widest notation in a stretch, px: with less, the moves wrap. */
export const NOTATION_ROOM = 2;
/** The least gap between two moves, px. */
export const MIN_GAP = 2;
/** The gap before a move: wider after a pause (6 px from 0.15 s over the usual, 10 from 0.3 s). */
const GAPS = [MIN_GAP, 6, 10] as const;
const gapOf = (pause: number, first: boolean) => (first ? 0 : GAPS[pauseLevel(pause)]);

/**
 * How the moves sit in rows: all in one while they fit the width (each
 * stretch as wide as the widest notation and its room, the least gap
 * between them), else in as few rows as fit, split as evenly as they can
 * be (25 in rows of 13 and 12). A pause's gap is narrowed in a row too full
 * for all of it (`squeeze`, each row's share of it kept), so a pause never
 * makes the moves wrap.
 */
export function rowsOf(count: number, width: number, need: number, gaps: readonly number[]): { per: number; squeeze: number[] } {
  let per = 1;
  for (let rows = 1; rows <= count; rows++) {
    per = Math.ceil(count / rows);
    if (per * need + (per - 1) * MIN_GAP <= width) break;
  }
  const squeeze: number[] = [];
  for (let from = 0; from < count; from += per) {
    const to = Math.min(count, from + per);
    let extra = 0;
    for (let i = from + 1; i < to; i++) extra += gaps[i] - MIN_GAP;
    const left = width - ((to - from) * need + (to - from - 1) * MIN_GAP);
    squeeze.push(extra <= 0 ? 1 : Math.max(0, Math.min(1, left / extra)));
  }
  return { per, squeeze };
}

function Timeline({ player, practice, bars = false, graph = false }: { player: Player; practice: TrainerPractice; bars?: boolean; graph?: boolean }) {
  const { replay } = player;
  const pauses = useMemo(() => movePauses(replay), [replay]);
  const colour = PRACTICE_COLOUR[practice];
  const n = replay.moves.length;
  // How long each move took, as the shade of the line under it (the slowest the darkest).
  const longest = Math.max(1, ...replay.moves.map((m) => m.dt));
  const gaps = useMemo(() => pauses.map((pause, i) => gapOf(pause, i === 0)), [pauses]);
  const box = useRef<HTMLDivElement | null>(null);
  const probe = useRef<HTMLSpanElement | null>(null);
  const [layout, setLayout] = useState<{ per: number; squeeze: number[]; width: number }>({ per: n, squeeze: [1], width: 0 });
  const perRow = layout.per;
  // Measured in the notation's own font, again when the width changes; the
  // observer reports before the first paint, so the rows never jump.
  useLayoutEffect(() => {
    const element = box.current;
    const sample = probe.current;
    const context = document.createElement('canvas').getContext('2d');
    if (!element || !sample || !context) return;
    const place = () => {
      context.font = getComputedStyle(sample).font;
      const need = Math.max(...replay.moves.map((m) => Math.ceil(context.measureText(m.move).width))) + NOTATION_ROOM;
      setLayout({ ...rowsOf(n, element.clientWidth, need, gaps), width: element.clientWidth });
    };
    const observer = new ResizeObserver(place);
    observer.observe(element);
    void document.fonts.ready.then(place);
    return () => observer.disconnect();
  }, [replay, n, gaps]);
  const rows: number[][] = [];
  for (let from = 0; from < n; from += perRow) rows.push(Array.from({ length: Math.min(perRow, n - from) }, (_, k) => from + k));
  // Prototype b1: each move's time as a bar over it, the longest few with their time.
  const showBars = bars && replay.timed;
  // Prototype b4: the pace (TPS) as a faint area behind the notation.
  const showGraph = graph && replay.timed;
  const labels = useTimeLabels();
  const marked = useMemo(() => ((showBars || (showGraph && labels)) ? notableMoves(replay.moves.map((m) => m.dt)) : new Set<number>()), [showBars, showGraph, labels, replay]);
  const marginOf = (i: number, first: boolean, squeeze: number) => (first ? 0 : MIN_GAP + (gaps[i] - MIN_GAP) * squeeze);
  const stretch = (i: number, first: boolean, squeeze: number) => {
    const m = replay.moves[i];
    const lit = i <= player.current;
    return (
      <button key={i} type="button" onClick={() => player.go(i + 1)} title={replay.timed ? `${m.move} · ${formatTimerTime(m.dt)}` : m.move}
        className={`group relative flex min-w-0 flex-1 flex-col items-center pb-2 ${showGraph ? 'pt-9' : 'pt-1'}`} style={{ marginLeft: marginOf(i, first, squeeze) }}>
        {showBars && <TimeBar ms={m.dt} longest={longest} lit={lit} current={i === player.current} label={marked.has(i)} />}
        <span className={`font-mono text-xs leading-4 whitespace-nowrap transition-colors sm:text-[13px] ${moveTone(player, i)}`}>{m.move}</span>
        <span aria-hidden className="mt-1.5 h-1.5 w-full rounded-full transition-opacity"
          style={{ backgroundColor: m.extra ? '#f59e0b' : colour, opacity: lit ? 1 : replay.timed ? 0.15 + 0.35 * (m.dt / longest) : 0.25 }} />
        {/* Its time, as a thin line under it as dark as the move was long. */}
        {replay.timed && !showBars && !showGraph && <span aria-hidden className="mt-1 h-0.5 w-full rounded-full bg-zinc-500 dark:bg-zinc-400" style={{ opacity: 0.1 + 0.8 * (m.dt / longest) }} />}
      </button>
    );
  };
  return (
    <div data-ui="PracticeResult.timeline" ref={box} className="relative flex w-full max-w-md select-none flex-col gap-1">
      <span ref={probe} aria-hidden className="invisible absolute font-mono text-xs sm:text-[13px]" />
      {rows.map((row, r) => (
        <div key={r} className="relative flex items-end">
          {showGraph && layout.width > 0 && (
            <PaceArea player={player} row={row} per={perRow} width={layout.width} marked={marked}
              margins={row.map((i, k) => marginOf(i, k === 0, layout.squeeze[r] ?? 1))} />
          )}
          {row.map((i, k) => stretch(i, k === 0, layout.squeeze[r] ?? 1))}
          {/* A shorter last row keeps the stretches as wide as those above. */}
          {Array.from({ length: perRow - row.length }, (_, k) => <span key={`rest-${k}`} aria-hidden className="ml-0.5 flex-1" />)}
        </div>
      ))}
    </div>
  );
}

/** b1's bars: the room over the notation, px (the time's line over the tallest bar). */
const BAR_HEIGHT = 28;
const BAR_LABEL = 14;

/** The moves whose time is written by their bar: the longest, then up to two more that stand out (no two side by side). */
export function notableMoves(dts: readonly number[]): Set<number> {
  const sorted = dts.slice(1).sort((a, b) => a - b);
  const usual = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  const order = dts.map((dt, i) => ({ dt, i })).filter(({ i }) => i > 0).sort((a, b) => b.dt - a.dt);
  const kept = new Set<number>();
  for (const { dt, i } of order) {
    if (kept.size >= 3) break;
    if (kept.size > 0 && dt < Math.max(200, usual * 2)) break;
    if (kept.has(i - 1) || kept.has(i + 1)) continue;
    kept.add(i);
  }
  return kept;
}

/** One move's time as a bar as tall as it was long (gray; ink once played), its time over it when `label`. */
function TimeBar({ ms, longest, lit, current, label }: { ms: number; longest: number; lit: boolean; current: boolean; label: boolean }) {
  const height = Math.max(2, Math.round((ms / longest) * BAR_HEIGHT));
  return (
    <span aria-hidden className="relative mb-1 flex w-full items-end justify-center" style={{ height: BAR_HEIGHT + BAR_LABEL }}>
      {label && (
        <span className={`absolute left-1/2 -translate-x-1/2 font-mono text-[10px] leading-3 whitespace-nowrap tabular-nums transition-colors ${lit ? 'text-zinc-900 dark:text-zinc-50' : 'text-zinc-500 dark:text-zinc-400'} ${current ? 'font-semibold' : ''}`}
          style={{ bottom: height + 2 }}>
          {formatStageTime(ms)}
        </span>
      )}
      <span className={`w-[min(10px,60%)] rounded-t-[2px] transition-colors ${lit ? 'bg-zinc-900 dark:bg-zinc-50' : 'bg-zinc-300 dark:bg-zinc-600'}`} style={{ height }} />
    </span>
  );
}

// --- The result


/** The result's cube: as a solve's result's, from a phone's 10rem to 18rem; on a wide window as large as its column lets it. */
const CUBE = 'size-[clamp(10rem,min(40vw,30dvh),18rem)] wide:size-[clamp(10rem,min(28vw,42dvh),20rem)]';

function ResultBody({ practice, holding, result, replay, actions, corner }: Props) {
  const { t } = useT();
  const player = usePlayer(replay);
  const view = useTimeView();
  const h = result.cube?.holding ?? holding;
  return (
    <div data-ui="PracticeResult" className="mx-auto flex w-full max-w-md flex-col items-center gap-5 self-center wide:grid wide:max-w-4xl wide:grid-cols-2 wide:items-center wide:gap-x-12">
      <div className="flex w-full flex-col items-center gap-5">
        <Panel title={t('practice.result.algorithm')} icon={ALGORITHM_ICON} action={corner} className="w-full">
          <div className="flex items-start gap-3">
            <CaseFigure practice={practice} holding={h} solution={result.solution} className="size-14" />
            <div className="min-w-0 flex-1">
              <Badge>{result.name}</Badge>
              {/* The algorithm as written, quiet: the timeline has the moves made in order, the one the cube is at lit. */}
              <AlgorithmMoves player={player} quiet className="mt-1" />
              <ExtraMoves replay={replay} />
            </div>
          </div>
        </Panel>
        <div className="flex w-full flex-col items-center gap-3">
          <PlayerCube player={player} practice={practice} holding={h} onTap={player.toggle} className={CUBE} />
          <TimeView player={player} practice={practice} fallback={<Timeline player={player} practice={practice} bars={view === 'b1'} graph={view === 'b4'} />} />
          <Controls player={player} />
          <PaceNote replay={replay} />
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
