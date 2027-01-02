'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { useSeekGesture, type ReplaySeek } from '@/hooks/useReplaySeek';
import { useT } from '@/hooks/useT';
import { isLayerStage, isTwoLayerStage, layerMethod, type SolveStage, type StageResult } from '@/lib/solve/cfop-split';
import type { SolveReplay } from '@/lib/solve/mode-record';
import type { ReplaySpeed } from '@/lib/replay-speed-store';
import { REPLAY_STEP_GAP, StepButtons, timelineSlider } from './CubeSteps';
import { ReplaySpeedControl } from './ReplaySpeed';
import { STAGE_COLOUR, STAGE_LABEL } from './SolveStages';
import { iconButtonClass, PauseIcon, PLAY_BUTTON, PlayIcon, ReplayIcon, SkipIcon } from './ui';

/** Where the replay is, and what its play button does. */
export interface ReplayState {
  step: number;
  last: number;
  go: (to: number) => void;
  /** The whole solve playing at its own pace. */
  live: boolean;
  toggle: () => void;
  /** Not yet played on this solve: the button asks (replay-invite). */
  invite: boolean;
  /** The stage the cube is in: its name stronger over the timeline, as its row in the stages. */
  stage: SolveStage | null;
  /** The steps are the solve's (not a shortest cross's), so the timeline shows where they are. */
  timed: boolean;
  /** Presses and drags on the timeline, and the time it stands at between two moves. */
  seek: ReplaySeek;
  /** In the names' place (the shortest cross on the cube). */
  over?: ReactNode;
  /**
   * As a video's chapters: to the head of the stage it is in, or of the one
   * before at a head; to the next stage's head (the end after the last).
   * Playing, it plays on from there. None while a shortest cross is on.
   */
  prevStage?: () => void;
  nextStage?: () => void;
  /** The pace it plays at (replay-speed-store), the cube's and the clock's. */
  speed: ReplaySpeed;
  setSpeed: (speed: ReplaySpeed) => void;
  /** How fast its time passes, for timing: the speed, over the scale times are shown at (shown-time.ts). */
  pace: number;
}

/** The moves made by a step: whole-cube rotations (a solve with holds) are steps but no moves. */
const counted = (replay: SolveReplay, step: number) => (replay.moves.some((m) => m.rotation) ? replay.moves.slice(0, step).filter((m) => !m.rotation).length : step);

/** The solve's clock at a step: 0 before the first move, then when each move was made. */
const clockAt = (replay: SolveReplay, step: number) => step === 0 ? 0 : replay.moves[step - 1].t;

/**
 * How far through the solve's time the replay is, and how long to take
 * getting there: while it plays, on to the next move's time in the time
 * until it is made (`leadMs` before the first), so it runs evenly. Sought
 * (`held`), it is at that time at once, under the pointer, and plays on
 * from there.
 */
function progress(replay: SolveReplay, step: number, live: boolean, leadMs: number, speed: number, held: number | null) {
  const last = replay.moves.length;
  const total = Math.max(1, clockAt(replay, last));
  if (!live || step >= last) return { share: (held ?? clockAt(replay, step)) / total, ms: held === null ? 150 : 0, ease: 'ease-out' };
  const from = held ?? clockAt(replay, step);
  return { share: clockAt(replay, step + 1) / total, ms: step === 0 && held === null ? leadMs : Math.max(0, replay.moves[step].t - from) / speed, ease: 'linear' };
}

/**
 * How the line tells a stage's recognition from its execution, and what has
 * played from what has not (mock-ups to choose from; `now` is the line
 * without recognition):
 *
 *   a  recognition fainter, all of it dimmed until played
 *   b  recognition a thin line, all of it dimmed until played
 *   c  recognition fainter, the knob alone tells where it is
 *   d  recognition fainter, the line thinner until played
 */
export type ReplayBarLook = 'now' | 'a' | 'b' | 'c' | 'd';

/** A line's height and place (its middle is the knob's), and how dim it is. */
const BAR = { usual: 'top-[26px] h-1.5', thick: 'top-[25px] h-2', thin: 'top-[27px] h-1' };
const LOOKS: Record<ReplayBarLook, { recog?: 'faint' | 'line'; played: string; unplayed: string | null }> = {
  now: { played: BAR.usual, unplayed: `${BAR.usual} opacity-25 dark:opacity-40` },
  a: { recog: 'faint', played: `${BAR.usual} [--bar-recog:65%]`, unplayed: `${BAR.usual} [--bar-recog:45%] opacity-40 dark:opacity-45` },
  b: { recog: 'line', played: BAR.usual, unplayed: `${BAR.usual} opacity-40 dark:opacity-45` },
  c: { recog: 'faint', played: `${BAR.usual} [--bar-recog:40%]`, unplayed: null },
  d: { recog: 'faint', played: `${BAR.thick} [--bar-recog:40%]`, unplayed: `${BAR.thin} [--bar-recog:40%]` },
};

/**
 * A stage's stretch as one background, so recognition adds no element: up to
 * `cut` (a CSS length from its left) recognition, from there execution.
 */
function stretch(colour: string, cut: string | null, recog: 'faint' | 'line' | undefined): CSSProperties {
  if (!cut || !recog) return { backgroundColor: colour };
  if (recog === 'faint') return { backgroundImage: `linear-gradient(90deg, color-mix(in srgb, ${colour} var(--bar-recog), var(--surface)) ${cut}, ${colour} ${cut})` };
  return { background: `linear-gradient(90deg, transparent ${cut}, ${colour} ${cut}), linear-gradient(${colour}, ${colour}) center / 100% 2px no-repeat` };
}

/** Room kept between two names. */
const NAME_GAP = 4;

interface Name { text: string; stages: readonly SolveStage[]; from: number; to: number }

interface PlacedName extends Name { left: number; width: number }

/**
 * The stages' names over a `track` px timeline, each centred over its
 * stretch (`from` to `to`, shares of the solve's time) but kept inside the
 * line, as many as fit without touching: each stage its own; failing that,
 * the four pairs as one F2L, or the two layers as one LBL or M2L
 * (`grouped`); failing that, the longest
 * stretches first and the rest left out.
 */
function placeNames(names: readonly Name[], grouped: readonly Name[], track: number, measure: (text: string) => number): PlacedName[] {
  const place = (name: Name): PlacedName => {
    const width = measure(name.text);
    const centre = ((name.from + name.to) / 2) * track;
    return { ...name, width, left: Math.max(0, Math.min(track - width, centre - width / 2)) };
  };
  const fits = (list: readonly PlacedName[]) => list.every((n, i) => i === 0 || n.left >= list[i - 1].left + list[i - 1].width + NAME_GAP);
  const each = names.map(place);
  if (fits(each)) return each;
  const joined = grouped.map(place);
  if (fits(joined)) return joined;
  let kept: PlacedName[] = [];
  for (const name of [...joined].sort((a, b) => (b.to - b.from) - (a.to - a.from))) {
    const next = [...kept, name].sort((a, b) => a.left - b.left);
    if (fits(next)) kept = next;
  }
  return kept;
}

interface LineProps {
  state: ReplayState;
  replay: SolveReplay;
  leadMs: number;
  /** The solve's stages as the stage table reads them: recognition is as long on the line as its Recog there. */
  stages: readonly StageResult[];
  look?: ReplayBarLook;
}

/**
 * The solve's time as a line in its stages' colours, each stage's
 * recognition told from its execution (ReplayBarLook), lit up to where it has
 * played, the stages' names over it (placeNames; the one the cube is in
 * stronger). All of it, the names' row too, is a slider: a press or a drag
 * goes to the time under the pointer, the knob with it (useReplaySeek,
 * useSeekGesture), and its keys step the cube (the arrows are the step
 * buttons' own, anywhere on the screen). Drawn apart from the buttons, as a
 * drag draws it again each frame.
 */
function ReplayLine({ state, replay, leadMs, stages, look }: LineProps) {
  const { t } = useT();
  const { step, last, live, seek } = state;
  const held = useSyncExternalStore(seek.held.subscribe, seek.held.get, () => null);
  const { share, ms, ease } = state.timed ? progress(replay, step, live, leadMs, state.pace, held) : { share: 0, ms: 150, ease: 'ease-out' };
  const total = Math.max(1, clockAt(replay, last));
  const spans = useMemo(() => replay.stages.filter((s) => s.to > s.from).map((s) => ({
    stage: s.stage, from: clockAt(replay, s.from) / total, to: clockAt(replay, s.to) / total,
    recog: (stages.find((r) => r.stage === s.stage)?.recognitionMs ?? 0) / total,
  })), [replay, stages, total]);
  const track = useRef<HTMLDivElement | null>(null);
  const labels = useRef<HTMLDivElement | null>(null);
  const [names, setNames] = useState<PlacedName[]>([]);
  // Placed again when the line changes width (the window, the language).
  useEffect(() => {
    const line = track.current;
    const row = labels.current;
    const context = document.createElement('canvas').getContext('2d');
    if (!line || !row || !context) return;
    const own = spans.map((s) => ({ text: t(STAGE_LABEL[s.stage]), stages: [s.stage], from: s.from, to: s.to }));
    const pairs = spans.filter((s) => isTwoLayerStage(s.stage));
    const joined = pairs[0] && isLayerStage(pairs[0].stage) ? `solve.stage.${layerMethod(pairs[0].stage)}` as const : 'solve.stage.f2l';
    const grouped = pairs.length < 2 ? own : [
      ...own.filter((n) => !isTwoLayerStage(n.stages[0])),
      { text: t(joined), stages: pairs.map((s) => s.stage), from: pairs[0].from, to: pairs[pairs.length - 1].to },
    ].sort((a, b) => a.from - b.from);
    let gone = false;
    const place = () => {
      if (gone) return;
      context.font = getComputedStyle(row).font;
      setNames(placeNames(own, grouped, line.clientWidth, (text) => Math.ceil(context.measureText(text).width)));
    };
    const observer = new ResizeObserver(place);
    observer.observe(line);
    // Measured again in the page's own font once it has loaded.
    void document.fonts.ready.then(place);
    return () => {
      gone = true;
      observer.disconnect();
    };
  }, [spans, t]);
  useSeekGesture(track, seek);
  const { recog, played, unplayed } = LOOKS[look ?? 'a'];
  // Each stage's stretch at its own time on the line, so what is pressed is the time there; the gap between two is taken from both.
  const bar = (className: string, lit: boolean) => (
    <span aria-hidden className={`absolute inset-x-0 overflow-hidden rounded-full ${className}`}
      style={lit ? { clipPath: `inset(0 ${(1 - share) * 100}% 0 0)`, transition: `clip-path ${ms}ms ${ease}` } : undefined}>
      {spans.map((s, i) => {
        const before = i > 0 ? 1 : 0;
        const after = i < spans.length - 1 ? 1 : 0;
        // Where execution begins, in the stretch's own width: its share of the stage, the gaps given back.
        const part = s.recog / (s.to - s.from);
        const cut = part > 0 ? `calc(${part * 100}% + ${part * (before + after) - before}px)` : null;
        return (
          <span key={s.stage} className="absolute inset-y-0 min-w-0.5"
            style={{ left: `calc(${s.from * 100}% + ${before}px)`, right: `calc(${(1 - s.to) * 100}% + ${after}px)`, ...stretch(STAGE_COLOUR[s.stage], cut, recog) }} />
        );
      })}
    </span>
  );
  return (
    <div data-ui="ReplayControls.timeline" ref={track}
      {...timelineSlider({ label: t('solve.steps.timeline'), at: state.timed ? held ?? clockAt(replay, step) : 0, from: 0, to: total, step, last, go: state.go, stage: state.stage ? t(STAGE_LABEL[state.stage]) : '' })}
      className="relative col-span-full h-row min-w-0 cursor-pointer touch-pan-y rounded-control select-none *:pointer-events-none focus-visible:outline-2 focus-visible:outline-emerald-600">
      <div ref={labels} aria-hidden data-ui="ReplayControls.names" className="absolute inset-x-0 top-[7px] h-3.5 text-note font-medium leading-3.5">
        {state.over ?? names.map((name) => (
          <span key={name.text} style={{ left: name.left }}
            className={`absolute top-0 whitespace-nowrap transition-colors ${state.stage && name.stages.includes(state.stage) ? 'text-body' : 'text-zinc-400 dark:text-zinc-500'}`}>
            {name.text}
          </span>
        ))}
      </div>
      {unplayed && bar(unplayed, false)}
      {bar(played, unplayed !== null)}
      <span aria-hidden data-ui="ReplayControls.knob" className="absolute top-[29px] size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-emerald-600 bg-white shadow-sm dark:bg-zinc-900"
        style={{ left: `${share * 100}%`, opacity: state.timed && (step > 0 || live || held !== null) ? 1 : 0, transition: `left ${ms}ms ${ease}, opacity 200ms` }} />
    </div>
  );
}

/**
 * A solve's replay controls under its cube, in two rows so the line has the
 * column's whole width in one column (28rem at most beside the stages).
 * First the solve's time as a line to press or drag (ReplayLine). Under it,
 * in the middle, a round green play button (pause while it plays, play again
 * at the end) between quiet buttons a move back and on, and outside those, a
 * stage back and on (as a video's chapters); the pace it plays at on the
 * left, where the steps stand on the right, the two as wide so the play stays
 * in the middle. Until the solve is first played, the play button breathes
 * out a ring a few times (replay-invite).
 */
export function ReplayControls({ state, replay, leadMs, stages, look }: LineProps) {
  const { t } = useT();
  const { step, last, live } = state;
  const phase = live ? 'playing' : step >= last ? 'ended' : 'paused';
  const label = t(phase === 'playing' ? 'solve.steps.pause' : 'solve.steps.play');
  const stageButton = (to: (() => void) | undefined, disabled: boolean, name: string, icon: ReactNode) => (
    <button type="button" data-ui="ReplayControls.stage" onClick={to} disabled={!to || disabled} aria-label={name} title={name} className={iconButtonClass()}>
      {icon}
    </button>
  );
  return (
    <div data-ui="ReplayControls" className="grid w-full wide:max-w-md grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-part wide:@max-[46.125rem]/result:gap-x-item">
      <ReplayLine state={state} replay={replay} leadMs={leadMs} stages={stages} look={look} />
      <ReplaySpeedControl speed={state.speed} setSpeed={state.setSpeed} className="justify-self-start" />
      <StepButtons step={step} last={last} go={state.go} quiet gap={REPLAY_STEP_GAP}
        before={stageButton(state.prevStage, step === 0, t('solve.steps.prevStage'), <SkipIcon className="size-4 rotate-180" />)}
        after={stageButton(state.nextStage, step >= last, t('solve.steps.nextStage'), <SkipIcon />)}>
        <button type="button" data-ui="ReplayControls.play" onClick={state.toggle} aria-label={label} title={label}
          className={`${PLAY_BUTTON} ${state.invite ? 'replay-invite' : ''}`}>
          {phase === 'playing' ? <PauseIcon className="size-5" /> : phase === 'ended' ? <ReplayIcon className="size-5" /> : <PlayIcon className="translate-x-px size-5" />}
        </button>
      </StepButtons>
      {/* The move it is at leads; the count of moves follows it, smaller, on one baseline. */}
      <p data-ui="ReplayControls.position" aria-live="polite" className="w-14 justify-self-end text-right font-mono text-note tabular-nums text-faint">
        <span className="text-read font-medium text-body">{state.timed ? counted(replay, step) : step}</span>/<span className="text-note">{state.timed ? counted(replay, last) : last}</span>
        {state.stage && <span className="sr-only"> {t(STAGE_LABEL[state.stage])}</span>}
      </p>
    </div>
  );
}
