'use client';

import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent as KeyPress, type ReactNode } from 'react';
import { useT } from '@/hooks/useT';
import { invertAlg } from '@/lib/invert-alg';
import { rotationBetween } from '@/lib/smart-cube/holding';
import type { MarkedMoves } from '@/lib/smart-cube/slice-moves';
import type { StagePoint } from '@/lib/solve/mode-record';
import { formatTimerTime } from '@/lib/solve/solve-stats';
import { ChevronIcon, iconButtonClass, PauseIcon, PlayIcon, SkipIcon } from './ui';
import type { CubeGuide } from './VirtualCube';

const typing = (target: EventTarget | null) => !!(target as Element | null)?.closest?.('input, textarea, select, [contenteditable]');

/**
 * Whether the arrow keys are this stepper's: it is on screen (not a screen
 * kept out of sight behind a page of its own) and no dialog is open over it.
 */
function ownKeys(element: Element | null): boolean {
  if (!element || element.getClientRects().length === 0) return false;
  const overlay = document.querySelector('[data-app-overlay]');
  return !overlay || !!element.closest('[data-app-overlay]');
}

/** A slip's tag, the same word in every language, as a measure's name is. */
export const WASTED = 'Wasted';
const SLIP = 'text-rose-600 dark:text-rose-400';

/** Quarters turned more than needed, in red, with the Wasted tag after them. */
function Slip({ quarters }: { quarters: readonly string[] }) {
  return (
    <span data-ui="Tokens.slip">
      <span className={SLIP}>{quarters.join(' ')}</span>
      {' '}
      <span className="rounded-sm bg-rose-600/10 px-1 py-px align-[1px] font-sans text-[10px] font-semibold not-italic leading-none text-rose-700 dark:bg-rose-400/15 dark:text-rose-300">{WASTED}</span>
    </span>
  );
}

/**
 * The moves of a scramble or an algorithm, those already turned dimmed and
 * the next underlined. Turns to take back (`undo`, with a cube) take the
 * next token's place, in red, until they are made, so no line of their own
 * comes and goes. `offset` is the underline's distance below the letters,
 * less for smaller text so it stays clear of a wrapped line under it.
 * With `slips` (a solve's stage, markSlips), a move turned more than it
 * needed shows its quarters as made in red ("U U U" for U'), and turns
 * that came to nothing ("U U'") show where they were, each tagged Wasted.
 */
export function Tokens({ tokens, done, undo = '', offset = 'underline-offset-[6px]', slips }: {
  tokens: readonly string[];
  done: number | null;
  undo?: string;
  offset?: string;
  slips?: MarkedMoves | null;
}) {
  const shown = undo && done !== null
    ? [...tokens.slice(0, done), undo, ...tokens.slice(done + 1)]
    : tokens;
  // Slips only where they line up with the moves.
  const marks = slips && slips.slips.length === tokens.length && !undo ? slips : null;
  const dropped = (i: number) => {
    const quarters = marks?.dropped[i];
    if (!quarters?.length) return null;
    return <>{i > 0 && ' '}<span className={done !== null && i < done ? 'opacity-35' : ''}><Slip quarters={quarters} /></span></>;
  };
  return (
    <>
      {shown.map((token, i) => {
        const fix = undo && done !== null && i === done;
        const slip = marks?.slips[i];
        return (
          <Fragment key={i}>
            {dropped(i)}
            {(i > 0 || !!marks?.dropped[i]?.length) && ' '}
            <span className={done === null ? '' : i < done ? 'opacity-35'
              : i === done ? `underline decoration-2 ${offset} ${fix ? 'text-rose-600 dark:text-rose-400' : ''}` : ''}>
              {slip ? <Slip quarters={slip} /> : token}
            </span>
          </Fragment>
        );
      })}
      {dropped(shown.length)}
    </>
  );
}

/** The rest after a solve's last move before the cube is turned back to how it was held at the start, and that turn's length. */
const HOME_REST_MS = 450;
const HOME_TURN_MS = 650;

/**
 * A cube stepped through moves, a move at a time: the step shown (0, the
 * cube before the first move, to the number of moves) and the guide for
 * the 3D cube (VirtualCube). A step to the next or the one before is played
 * to its end, forward or back; any other is gone to at once. The cube rests
 * between steps. `points` are the cube before the first move and after
 * each; each move is in the notation of how the cube was held before it.
 * `ms`, for a step played at a solve's own pace, is the most its turn may
 * take (until the next one).
 *
 * With `home`, the last step is shown held as the first (a solve whose
 * slices or rotations turned the cube in the hand ends held as it began):
 * reached by its move, the cube is turned back whole after a rest; gone to
 * at once, it is shown so at once. Steps short of the last are held as
 * they were.
 */
export function useCubeSteps(points: readonly StagePoint[], moves: readonly string[], home = false) {
  const [step, setStep] = useState(0);
  // The move just played, from the state shown before (a slice, a rotation or a step back is not read from the states).
  const [made, setMade] = useState<CubeGuide['made']>(undefined);
  // The last step shown turned back to the first's holding.
  const [homed, setHomed] = useState(false);
  const last = moves.length;
  // The whole-cube rotation from how the solve ended to how it began ('' when it ends held so).
  const back = useMemo(() => (home && last > 0 ? rotationBetween(points[last].frame, points[0].frame) : ''), [home, last, points]);
  const go = (to: number, ms?: number) => {
    if (to < 0 || to > last || to === step) return;
    let alg = to === step + 1 ? moves[step] : to === step - 1 ? invertAlg(moves[to]) : null;
    // From the end turned back, the rotation is undone before the move.
    if (alg && step === last && homed && back) alg = `${invertAlg(back)} ${alg}`;
    setMade(alg ? { from: points[step].state, alg, ...(ms !== undefined ? { ms } : {}) } : undefined);
    setHomed(!!back && to === last && !alg);
    setStep(to);
  };
  // Reached by its move, the end is turned back once the move has played.
  useEffect(() => {
    if (!back || step !== last || homed) return;
    const timer = window.setTimeout(() => {
      setMade({ from: points[last].state, alg: back, ms: HOME_TURN_MS });
      setHomed(true);
    }, HOME_REST_MS);
    return () => window.clearTimeout(timer);
  }, [back, step, last, homed, points]);
  const point = points[step];
  const frame = homed && step === last ? points[0].frame : point.frame;
  const guide: CubeGuide = { state: point.state, move: { frame, alg: '' }, made };
  return { step, last, go, guide };
}

/**
 * The gap between a replay row's step buttons: under 375 px they close up
 * (6 px, then 2 px under 360) so the speed on their left and the move count
 * on their right keep clear of them down to 320 px (ReplayControls, PracticeResult).
 */
export const REPLAY_STEP_GAP = 'gap-3 max-[375px]:gap-1.5 max-[360px]:gap-0.5';

/**
 * What makes a replay's timeline a slider for the keyboard and a screen
 * reader: where it stands (`at`, ms) between its start and its end, read as
 * times and the moves made. Up and down step a move, Home and End go to the
 * ends; left and right are the step buttons' keys (StepButtons).
 */
export function timelineSlider({ label, at, from, to, step, last, go, stage = '' }: {
  label: string;
  at: number;
  from: number;
  to: number;
  step: number;
  last: number;
  go: (to: number) => void;
  stage?: string;
}) {
  const time = (ms: number) => formatTimerTime(Math.max(0, ms));
  return {
    role: 'slider', tabIndex: 0, 'aria-label': label, 'aria-orientation': 'horizontal',
    'aria-valuemin': Math.round(from), 'aria-valuemax': Math.round(to), 'aria-valuenow': Math.round(at),
    'aria-valuetext': `${time(at)} / ${time(to)}, ${step}/${last}${stage && ` ${stage}`}`,
    onKeyDown: (event: KeyPress) => {
      const target = { ArrowUp: step + 1, ArrowDown: step - 1, Home: 0, End: last }[event.key];
      if (target === undefined || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      if (target >= 0 && target <= last) go(target);
    },
  } as const;
}

/**
 * The buttons that step the cube back and forward, and the arrow keys
 * while the buttons are on screen; at the first and the last step the
 * buttons that would go past it are disabled. `children` (where the steps
 * stand) sits between them. With `ends`, buttons to the first and the
 * last step (and Home / End) stand outside them; with `play`, a play /
 * pause button stands before the next. All are the same outline icon
 * buttons, so the solve's and a case's read as one control.
 */
export function StepButtons({ step, last, go, ends = false, play, quiet = false, before, after, gap, children, className = '' }: {
  step: number;
  last: number;
  go: (to: number) => void;
  ends?: boolean;
  play?: { playing: boolean; toggle: () => void; disabled?: boolean };
  /** Ghost step buttons, kept back beside a larger control between them. */
  quiet?: boolean;
  /** Outside the step buttons (the replay's stage buttons). */
  before?: ReactNode;
  after?: ReactNode;
  /** The gap between them, in place of the default. */
  gap?: string;
  children?: ReactNode;
  className?: string;
}) {
  const { t } = useT();
  const box = useRef<HTMLDivElement | null>(null);
  // Read through a ref so the listener is set up once.
  const latest = useRef({ step, last, go, ends });
  useEffect(() => { latest.current = { step, last, go, ends }; });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { step: at, last: end, go: to, ends: both } = latest.current;
      const target = event.key === 'ArrowLeft' ? at - 1 : event.key === 'ArrowRight' ? at + 1
        : both && event.key === 'Home' ? 0 : both && event.key === 'End' ? end : null;
      if (target === null) return;
      if (event.ctrlKey || event.metaKey || event.altKey || typing(event.target) || !ownKeys(box.current)) return;
      event.preventDefault();
      if (target >= 0 && target <= end) to(target);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const button = (to: number, disabled: boolean, label: string, key: string, icon: ReactNode) => (
    <button type="button" onClick={() => go(to)} disabled={disabled}
      aria-label={label} title={`${label} (${key})`} className={iconButtonClass(quiet ? 'ghost' : 'outline')}>
      {icon}
    </button>
  );
  return (
    <div data-ui="StepButtons" ref={box} className={`flex items-center ${gap ?? (quiet ? 'gap-2' : 'gap-3')} ${className}`}>
      {before}
      {ends && button(0, step === 0, t('solve.steps.first'), 'Home', <SkipIcon className="size-4 rotate-180" />)}
      {button(step - 1, step === 0, t('solve.stage.previous'), '←', <ChevronIcon className="size-4 rotate-180" />)}
      {children}
      {play && (
        <button type="button" data-ui="StepButtons.play" onClick={play.toggle} disabled={play.disabled}
          aria-label={t(play.playing ? 'solve.steps.pause' : 'solve.steps.play')} title={t(play.playing ? 'solve.steps.pause' : 'solve.steps.play')}
          className={iconButtonClass('outline')}>
          {play.playing ? <PauseIcon /> : <PlayIcon />}
        </button>
      )}
      {button(step + 1, step >= last, t('solve.stage.next'), '→', <ChevronIcon />)}
      {ends && button(last, step >= last, t('solve.steps.last'), 'End', <SkipIcon />)}
      {after}
    </div>
  );
}
