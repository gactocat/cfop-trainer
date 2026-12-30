'use client';

import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import type { CubeSolveScreen } from '@/hooks/useCubeSolve';
import { useMounted } from '@/hooks/useMounted';
import { useReplaySeek } from '@/hooks/useReplaySeek';
import { useSmartCube } from '@/hooks/useSmartCube';
import { useSolveSettings } from '@/hooks/useSolveSettings';
import { useShownSolve } from '@/hooks/useSolves';
import { useT } from '@/hooks/useT';
import { useTimerSample } from '@/hooks/useTimerSample';
import { OUTLINES } from '@/lib/timer-sample';
import type { MessageKey } from '@/i18n/messages';
import { pressMoment } from '@/lib/hold-timer';
import { FACE_COLOUR, type Frame } from '@/lib/smart-cube/holding';
import { solveTps, type SolveStage } from '@/lib/solve/cfop-split';
import { inspectionCall, inspectionShown, type InspectionSeconds } from '@/lib/solve/inspection';
import { modeMoveCount, modeRecordStages, recordReplay, recordScrambled, type SolveReplay } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { OPTIMAL_STAGES, stageOptimalRequest } from '@/lib/solve/stage-optimal-request';
import { recordLastLayer } from '@/lib/solve/stage-algorithm';
import { findStageOptimal, peekStageOptimal } from '@/lib/solve/scramble-client';
import { recordStageColours, shownCross } from '@/lib/solve/stage-colours';
import type { TimerFace } from '@/lib/solve/solve-screen';
import { formatInspection, formatTimerTime } from '@/lib/solve/solve-stats';
import { getServerSnapshot as getServerSpeed, getSnapshot as getSpeed, setReplaySpeed, subscribe as subscribeSpeed, type ReplaySpeed } from '@/lib/replay-speed-store';
import { CrossColourMark } from './CubeColourMark';
import { Tokens, useCubeSteps } from './CubeSteps';
import { ReplayClock, ReplayClockContext, type ReplayClockMode } from './ReplayClock';
import { ReplayControls, type ReplayState } from './ReplayControls';
import { Figure, FIGURE_LABEL, Figures } from './Figure';
import { InfoTip } from './InfoTip';
import { PROBLEM } from './SmartCubePanel';
import { OptimalCrossPanel, useCrossPlay, useOptimalCrosses, type CrossPlay } from './OptimalCross';
import { SolveStages, STAGE_LABEL } from './SolveStages';
import { StageOptimalDialog } from './StageOptimal';
import { SolveInside, SolveMeter } from './SolveMark';
import { TimerOutline } from './TimerOutline';
import './timer-samples.css';
import { TimerDigits, timerDigitsEm } from './TimerDigits';
import { buttonClass, CARD, GUIDE, Icon, LoaderArea, Panel, NOTICE_TEXT } from './ui';
import { SolveScale, useSolveScale } from './SolveScale';
import { VirtualCube, type CubeGuide } from './VirtualCube';
import { AverageLine, BestValue, EvaluationFreshContext, JudgedTime, StageEvaluationContext, useEvalPreview, useSolveEvaluation } from './SolveEvaluation';
import { NO_EVALUATION } from '@/lib/solve/solve-evaluation';
import { formatTps, shownPace } from '@/lib/shown-time';
import { arriveResult, noteTimerLeft } from '@/lib/result-arrival';
import { onDrawnCube, START_REACH } from '@/lib/start-area';

// The three screens of a solve from a scramble (scramble, timer, result),
// built from the app's parts so every kind of solve looks and works the
// same; the page wires them to its solve (ModeSolve). Practice is built
// from the same parts (PracticeScreens).


/**
 * The room at the top of every screen, the same on each: the scramble (or a
 * case's setup) and its controls, or the timer's digits at its foot, so the
 * cube below starts at the same height on every screen and a practice's
 * result's time takes the timer's place. It is what the tallest of them
 * needs (a solve's scramble and the status line under it, 12rem), so the
 * cube under it takes the rest of the window.
 */
const HEAD_ROOM = 'min-h-48';

// The cube's place and size. Large: the room left between the top room and
// the line kept at the foot (the DNF button, a practice's recognition), the
// cube as tall as that room on a phone (held upright or on its side), no wider
// than the frame with the room the player takes round it, 9rem at least
// (--solve-cube-phone, globals.css). The frame is as tall as the room under
// the header, so the size comes from the window alone, and the scramble and
// the timer screens, which keep the same top and foot, show the cube the
// same size in the same place, with the timer and DNF in the window. The
// place reaches half a gap into the gaps round it, which the player's own
// margin keeps clear (VirtualCube's FILL); where the cube is as wide as it
// may be, the place centres it in what is left. On a large window in one
// column (`stack`) the place and the cube take STACKED's sizes, and on a
// landscape window too low for a large cube in one column (`side`)
// BESIDE's. Medium: where the case appears as a practice's timer starts,
// without a cube.
const CUBE_PLACE = {
  large: 'flex w-full flex-1 items-center justify-center portrait:-my-item stack:my-0',
  medium: 'flex justify-center',
  hidden: 'hidden',
} as const;
const CUBE_SIZE = {
  large: 'size-[var(--solve-cube-phone)]',
  medium: 'size-56 sm:size-64',
  hidden: '',
} as const;

/**
 * A solve's and a practice's screens on a large window (SolveScale, the
 * `large` variant: a tall wide window or a tablet held upright; the sizes
 * are globals.css's --solve-*): no card, the frame as wide as the window and
 * grown as a whole by --solve-zoom, so everything in it keeps the phone's
 * proportions; the window's sizes are divided by the zoom in it (the
 * --solve-*-in forms). A result, with no cube of its own in the frame, has
 * its set centred in the window (`frameResult`); the room at the top a
 * fixed height (`head`), which the timer's digits fill. The screens around
 * the cube (a large cube) stack the scramble over it (`STACKED`), unless
 * the window is too low for that (`BESIDE`).
 */
const SCALED = {
  frameResult: 'large:[zoom:var(--solve-zoom)] large:max-w-none large:px-0 large:min-h-[var(--solve-frame-in)] large:border-transparent large:bg-transparent large:justify-center large:py-area',
  head: 'large:min-h-[var(--solve-room)]',
};

/**
 * The screens around the cube on a large window in one column (the `stack`
 * variant: a tablet or an iPhone Duo's inner screen held upright, a window
 * on its side tall enough for a large cube under the scramble), as on a
 * phone, in the large window's sizes: the set of the room at the top, the cube and the line at its foot
 * centred in the window's height (`frame`); the room a fixed height
 * (`head`), so the timer's digits take the scramble's place and the cube
 * stays where it was; the cube as large as the window lets it be (`cube`).
 * They take a zoom of their own (`fit` "set", no padding at the foot: the
 * page's is under it), larger than a result's, as large as their parts fit
 * in what the cube leaves of the window; the room at the top
 * (--solve-room) is what their head needs and the line at the foot
 * (--solve-tail) what goes in it.
 */
const STACKED = {
  frame: 'stack:[zoom:var(--solve-zoom)] stack:max-w-none stack:px-0 stack:min-h-[var(--solve-frame-in)] stack:border-transparent stack:bg-transparent stack:pt-[var(--solve-top-in)] stack:pb-0',
  head: 'stack:min-h-[var(--solve-room)]',
  place: 'stack:flex-none',
  cube: 'stack:size-[var(--solve-cube-in)]',
  tail: 'stack:h-[var(--solve-tail)]',
};

/**
 * On a large window, how wide a practice's controls (ScrambleHead's
 * `toolbar`) are: as wide as what is under them, so the set, the row
 * included, sits in the middle of the window as a solve's scramble panel
 * with its controls does. Over the setup's panel, its width (the column's
 * on a tablet held upright); without one, the
 * cube's box (`cube`), the case under the timer's 0.000 (`caseLook`, as
 * wide as the wider of the two), or the 0.000 alone before the case comes
 * (`digits`: 2.6em of the timer's 6rem); with the cube beside them
 * (`side`), their column's width.
 */
const TOOLBAR_WIDTH = {
  panel: 'large:max-w-[var(--solve-column-in,none)]',
  cube: 'stack:max-w-[var(--solve-cube-in)]',
  caseLook: 'stack:max-w-[max(var(--solve-cube-in),15.6rem)]',
  digits: 'stack:max-w-[15.6rem]',
} as const;

/**
 * The screens around the cube (a large cube) on a landscape window too low
 * for a large cube in one column (the `side` variant, globals.css: a phone
 * on its side, an iPhone Duo's inner screen on its side, a low desktop
 * window): in two columns, the cube on the left (where a result's and a
 * solve's page have theirs) and the head and the line at its foot on the
 * right, so the cube takes the frame's whole height rather than what the
 * scramble leaves under it. The frame is as wide as a result's (72rem), so
 * the cube starts where the result's does, and as tall as the room under
 * the header (the page's padding left under it, as on a large window),
 * with less padding at its foot (under the line there, which has room
 * round what it says) so a practice's controls and setup fit over that
 * line; the cube as tall as the frame inside its padding and border, no
 * more than half its width less the gap, the same on the scramble,
 * inspection and timer screens (--beside-cube, globals.css). On a tall
 * wide window the frame has no card and grows by its zoom (`frameLarge`),
 * the right column with it, and the sizes, worked out in screen pixels,
 * are divided by it.
 */
const BESIDE = {
  frame: 'side:max-w-6xl side:grid side:grid-cols-[auto_minmax(0,1fr)] side:grid-rows-[minmax(0,1fr)_auto] side:gap-x-area side:gap-y-0 side:items-stretch side:min-h-[calc(var(--beside-under)/var(--solve-zoom))]',
  frameLarge: 'side:tall-wide:[zoom:var(--solve-zoom)] side:tall-wide:border-transparent side:tall-wide:bg-transparent',
  head: 'side:relative side:col-start-2 side:row-start-1 side:min-h-0',
  place: 'side:col-start-1 side:row-start-1 side:row-span-2 side:items-center',
  cube: 'side:size-[calc(var(--beside-cube)/var(--solve-zoom))]',
  tail: 'side:col-start-2 side:row-start-2',
  // The timer's digits in the middle of the right column, the scramble's place.
  digits: 'side:in-data-solve-columns:min-h-0 side:in-data-solve-columns:flex-1 side:in-data-solve-columns:justify-center',
};

/**
 * The cube filling its box (VirtualCube's FILL): the player is drawn larger
 * than the box, its margin over the gaps and the parts round it, so the box
 * shows no clip (`cube`), and those parts are over the player (`over`), so
 * a press on them is theirs, not a drag of the cube.
 */
const FILLED = {
  cube: '[--cube-fill:1]',
  over: 'relative z-[1]',
};

/** Buttons and links keep their own presses; the rest of the screen is what is pressed. */
const ownPress = (target: EventTarget | null) => !!(target as Element | null)?.closest?.('button, a, input, select, textarea, label, [data-own-press]');

/**
 * A press on the screen itself, not one that only passes through it: React
 * hands the screen the presses inside a dialog opened from it (the settings,
 * the smart cube), drawn elsewhere in the page (a portal), and none counts
 * while a dialog is open, the press on its backdrop that closes it included.
 */
const screenPress = (event: ReactPointerEvent<HTMLElement>) =>
  event.currentTarget.contains(event.target as Node) && !ownPress(event.target) && !document.querySelector('[data-app-overlay]');

/** How far round the scramble and the cube a press still counts (CSS px). */
const NEAR = 24;

/**
 * A press near what the solver looks at before starting: within the box
 * that holds the parts marked `data-press-near` (the scramble or setup, the
 * timer's digits, the cube), widened by NEAR all round. Starting is never in
 * a hurry, so a press on the frame's margins, its header or beside its
 * controls does nothing; a running timer still stops anywhere (useHoldTimer).
 */
const nearPress = (event: ReactPointerEvent<HTMLElement>) => {
  const boxes = [...event.currentTarget.querySelectorAll('[data-press-near]')]
    .map((part) => part.getBoundingClientRect())
    .filter((box) => box.width > 0 && box.height > 0);
  if (boxes.length === 0) return false;
  const { clientX: x, clientY: y } = event;
  return x >= Math.min(...boxes.map((box) => box.left)) - NEAR && x <= Math.max(...boxes.map((box) => box.right)) + NEAR
    && y >= Math.min(...boxes.map((box) => box.top)) - NEAR && y <= Math.max(...boxes.map((box) => box.bottom)) + NEAR;
};

/**
 * A press on one of those parts itself, for a solve: the cube as drawn
 * (onDrawnCube: not its canvas's empty corners), or the scramble's block,
 * from under its panel's name to the panel's edges, the gaps between its
 * moves and lines included (the digits, which take its place in the
 * inspection, have no panel: START_REACH round them). Between and beside the
 * parts is background, where a hand resting on the screen starts nothing.
 */
const partPress = (event: ReactPointerEvent<HTMLElement>) => {
  const { clientX: x, clientY: y } = event;
  return [...event.currentTarget.querySelectorAll<HTMLElement>('[data-press-near]')].some((part) => {
    if (part.dataset.pressNear === 'cube') {
      const player = part.querySelector('twisty-player');
      return player !== null && onDrawnCube(x, y, player.getBoundingClientRect());
    }
    const box = part.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return false;
    const panel = part.closest('[data-ui="Panel"]')?.getBoundingClientRect();
    return y >= box.top - START_REACH && y <= (panel?.bottom ?? box.bottom + START_REACH)
      && x >= (panel?.left ?? box.left - START_REACH) && x <= (panel?.right ?? box.right + START_REACH);
  });
};

/** Redraws every frame while `on`; returns performance.now(). */
export function useNow(on: boolean): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!on) return;
    let frame = 0;
    const tick = () => {
      setNow(performance.now());
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [on]);
  return now;
}

/**
 * One screen of a solve: what is on it (`head`, in the room kept at the top),
 * the 3D cube in the same place on every screen so one player (one WebGL
 * context) stays mounted (large while scrambling and timing, hidden on the
 * result), and what goes below it (with a large cube, in a line kept for it).
 * Pressing the screen outside its buttons calls `onPress`; with `pressNear`,
 * only near the scramble (or digits) and the cube (nearPress), or on one of
 * them (`"parts"`, partPress). On a large
 * window, a screen around the cube (`fit` "set", any with a cube in its
 * frame) takes its own zoom, and a result the result's (globals.css).
 */
export function SolveFrame({ label, guide, head, cube, cubeSize, tail, onPress, pressNear = false, fit = cubeSize === 'hidden' ? 'result' : 'set', className = '' }: {
  label: string;
  className?: string;
  /**
   * A drill's guide band (DrillGuide) over the head, as wide as the
   * scramble's panel; the cube gives up its room (globals.css,
   * data-solve-guided), so the frame stays as tall.
   */
  guide?: ReactNode;
  head: ReactNode;
  cube: ReactNode;
  cubeSize: keyof typeof CUBE_SIZE;
  tail?: ReactNode;
  onPress?: (event: ReactPointerEvent) => void;
  /** `onPress` starts the timer (or the inspection): only a press near the scramble and the cube counts, or (`"parts"`, a solve) on one of the two. */
  pressNear?: boolean | 'parts';
  /** Which zoom the frame takes on a large window: a screen around the cube's or a result's. */
  fit?: 'set' | 'result';
}) {
  const scaled = useSolveScale();
  const aroundCube = cubeSize === 'large';
  const frame = aroundCube ? `${scaled ? STACKED.frame : ''} ${BESIDE.frame} ${scaled ? BESIDE.frameLarge : ''}` : scaled ? SCALED.frameResult : '';
  return (
    <section data-ui="SolveFrame" data-solve-guided={guide ? '' : undefined} data-solve-scaled={scaled || undefined} data-solve-columns={aroundCube || undefined} data-solve-fit={scaled ? fit : undefined}
      aria-label={label}
      onPointerDown={onPress ? (event) => { if (screenPress(event) && (!pressNear || (pressNear === 'parts' ? partPress : nearPress)(event))) onPress(event); } : undefined}
      onContextMenu={onPress ? (event) => event.preventDefault() : undefined}
      className={`${CARD} relative mx-auto flex w-full max-w-3xl flex-col items-center gap-area p-surface max-[375px]:p-part max-[360px]:p-item ${frame} ${className} ${aroundCube ? 'min-h-[var(--solve-page-room)]' : 'min-h-[calc(100dvh-9rem)]'} ${onPress
        ? `${pressNear ? '' : 'cursor-pointer'} select-none touch-none [-webkit-touch-callout:none] [-webkit-user-select:none]`
        : ''}`}
    >
      <div className={`flex w-full shrink-0 flex-col ${HEAD_ROOM} ${scaled ? (aroundCube ? STACKED.head : SCALED.head) : ''} ${aroundCube ? `${FILLED.over} ${BESIDE.head}` : ''}`}>
        {guide && <div data-ui="SolveFrame.guide" className={`mx-auto mb-part w-full ${scaled ? 'tall-wide:max-w-[var(--solve-column-in)]' : ''}`}>{guide}</div>}
        {head}
      </div>
      <div className={`${CUBE_PLACE[cubeSize]} ${aroundCube ? `${scaled ? STACKED.place : ''} ${BESIDE.place}` : ''}`}>
        <div data-press-near="cube" className={`shrink-0 ${CUBE_SIZE[cubeSize]} ${aroundCube ? `${FILLED.cube} ${scaled ? STACKED.cube : ''} ${BESIDE.cube}` : 'overflow-hidden rounded-surface'}`}>{cube}</div>
      </div>
      {aroundCube ? <div className={`flex h-12 w-full shrink-0 items-center justify-center ${FILLED.over} ${scaled ? STACKED.tail : ''} ${BESIDE.tail}`}>{tail}</div> : tail}
    </section>
  );
}

/**
 * The line under the scramble, its height kept whether or not there is
 * something to say, so nothing moves when there is: why the smart cube is not
 * connected (when something went wrong), else `children` (what the cube
 * needs before the scramble can be followed). Two lines at most; the whole
 * of a longer one is in its tooltip and in the smart cube dialog.
 */
export function StatusLine({ children }: { children?: ReactNode }) {
  const { t } = useT();
  const mounted = useMounted();
  const { problem, status } = useSmartCube();
  const problemKey = mounted && problem && status !== 'connected' ? PROBLEM[problem] : null;
  const text = problemKey ? t(problemKey) : children;
  return (
    <div data-ui="StatusLine" aria-live="polite" className="flex h-10 w-full items-center justify-center text-center text-read leading-5">
      {text && (
        <p role={problemKey ? 'alert' : undefined} title={typeof text === 'string' ? text : undefined}
          className={`line-clamp-2 ${problemKey ? NOTICE_TEXT : GUIDE}`}>
          {text}
        </p>
      )}
    </div>
  );
}

/** What the smart cube needs before its scramble can be followed: nothing while the turns go as shown. */
export function cubeSolveStatus(screen: CubeSolveScreen | null, synced: boolean): MessageKey | null {
  if (!synced || !screen) return 'solve.cube.syncing';
  if (screen.routeFailed) return 'solve.cube.routeFailed';
  if (screen.routeKind === null) return 'solve.cube.routing';
  return null;
}

/** The room kept for the moves before they come (`lines` on a phone, two from sm), so nothing moves when they do. */
const MOVES_ROOM: Record<2 | 3, string> = { 2: 'min-h-12', 3: 'min-h-18 sm:min-h-12' };

/**
 * On a large touch screen (a tablet, an iPhone Duo's inner screen), held
 * further from the eyes than a phone, the moves are 17 pt at least (Apple's
 * body text) where the zoom leaves them smaller: a result at a zoom of 1
 * (an iPad mini on its side). 17 px over the zoom the frame is drawn at,
 * the line as tall with it. A phone and a mouse keep 16 px.
 */
const MOVES_FLOOR = 'pointer-coarse:large:text-[max(1rem,calc(17px/var(--solve-zoom,1)))] pointer-coarse:large:leading-[max(1.5rem,calc(25.5px/var(--solve-zoom,1)))]';

/**
 * A scramble's moves (or a practice's setup), written the same wherever
 * they are: on the scramble screen, a practice's case screen and in a
 * result's Scramble. With a cube (`done` not null) the moves turned are
 * dimmed and the next underlined (Tokens), drawn over the moves as written
 * so the lines break where they would without it. On a phone the moves stand
 * a little closer: as a rule in two lines from 360 px, so what is under them
 * stays in its place from one scramble to the next.
 */
export function ScrambleMoves({ tokens, done = null, undo }: { tokens: readonly string[]; done?: number | null; undo?: string }) {
  return (
    <p data-ui="ScrambleMoves" translate="no" className={`w-full text-center font-mono text-lead font-semibold leading-6 [word-spacing:-0.1em] text-balance sm:tracking-wide sm:[word-spacing:normal] break-words text-body ${MOVES_FLOOR}`}>
      {done === null ? <Tokens tokens={tokens} done={null} /> : (
        <span className="relative block">
          <span aria-hidden className="invisible"><Tokens tokens={tokens} done={null} /></span>
          <span className="absolute inset-0"><Tokens tokens={tokens} done={done} undo={undo} /></span>
        </span>
      )}
    </p>
  );
}

/**
 * Moves in a panel named for them (a solve's Scramble, a practice's Setup),
 * `action` beside the name. The panel is a container its action can fit
 * itself to (CubeConnection); under 16rem its icon goes, to leave the room.
 */
function MovesPanel({ title, action, className = '', children }: { title: ReactNode; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <Panel title={title} icon={<span className="flex @max-3xs:hidden">{SCRAMBLE_ICON}</span>} action={action}
      className={`@container w-full ${className}`}>
      {children}
    </Panel>
  );
}

/** The scramble in its panel, its controls beside the name: a Loader while it is made, or that it could not be. */
export function ScrambleSection({ title, action, scramble, failed, tokens, done, undo, lines, className = '' }: {
  title: ReactNode;
  action?: ReactNode;
  scramble: string | null;
  failed: boolean;
  tokens: readonly string[];
  done: number | null;
  undo?: string;
  lines: 2 | 3;
  className?: string;
}) {
  const { t } = useT();
  return (
    <MovesPanel title={title} action={action !== undefined && <div className="flex min-h-8 items-center">{action}</div>} className={className}>
      <div data-press-near aria-live="polite" className={`flex w-full flex-col justify-center ${MOVES_ROOM[lines]}`}>
        {scramble ? <ScrambleMoves tokens={tokens} done={done} undo={undo} /> : (
          failed ? <p className="text-center text-read text-secondary">{t('solve.scramble.failed')}</p>
            : <LoaderArea loader="size-6 text-[#43bd89]" label={t('solve.scramble.making')} />
        )}
      </div>
    </MovesPanel>
  );
}

/**
 * The scramble screen's top: the scramble in its panel (MovesPanel, named
 * Scramble as on the result; with a cube elsewhere, the turns to it, an (i)
 * after the name saying so), its controls beside the name, and the status line. A
 * practice's case screen has the same top, with its setup for the scramble
 * (a panel named Setup; none without a setup: `scramble` undefined) and its
 * controls in a row of their own above it (`toolbar`, `lead` at the left),
 * where they stay with or without a setup. Every part keeps its place
 * before the page knows what goes in it (the controls come in the browser,
 * the scramble from its worker).
 */
export function ScrambleHead({ toolbar, toolbarWidth = 'panel', action, lead, scramble, failed = false, tokens, done, undo, rerouted = false, status, lines = 2, title }: {
  /** Controls in a row above the panel. */
  toolbar?: ReactNode;
  /** On a large window, what the controls' row is as wide as (TOOLBAR_WIDTH). */
  toolbarWidth?: keyof typeof TOOLBAR_WIDTH;
  /** Controls beside the panel's name, held in a row as tall as they are before they come. */
  action?: ReactNode;
  lead?: ReactNode;
  scramble: string | null | undefined;
  failed?: boolean;
  tokens: readonly string[];
  /** Turns done (with a cube); null without one. */
  done: number | null;
  /** Turns to take back, shown in the next token's place. */
  undo?: string;
  /** The tokens are a route worked out from where the cube is. */
  rerouted?: boolean;
  status?: ReactNode;
  /** Lines kept for the scramble on a phone before it comes (a solve's is longer than a case's setup). */
  lines?: 2 | 3;
  /** The name of the panel the moves go in: a solve's Scramble, a practice's Setup. */
  title?: string;
}) {
  // On a tall wide window, the panel as wide as the column the cube is in (SolveScale); the controls over it as wide as it or what is under them (TOOLBAR_WIDTH).
  const scaled = useSolveScale();
  // A route from where the cube is keeps the panel's name, its (i) saying what the turns are.
  const name = rerouted && scramble ? (
    <>
      {title}
      <InfoTip help="solve.reroute" params={{ scramble }} />
    </>
  ) : title;
  return (
    <div data-ui="ScrambleHead" className="flex w-full flex-1 flex-col">
      {toolbar !== undefined && (
        <div className={`flex min-h-8 items-start justify-between gap-part ${scaled ? `mx-auto w-full ${TOOLBAR_WIDTH[toolbarWidth]}` : ''}`}>
          {lead ?? <span />}
          {toolbar}
        </div>
      )}
      {/*
        The scramble midway between the controls and the cube: the room above
        it and the room below it share what is left, and the one below counts
        from the status line's top (the line keeps its place without taking
        part in the centring) and includes the gap down to the cube (1rem):
        hence its -3.5rem, and its 3.5rem at least so the line stays inside.
      */}
      <div className="min-h-2 flex-1 side:min-h-0" />
      {scramble !== undefined && (
        // As wide as a result's Scramble, so the lines break where they do there.
        <ScrambleSection title={name} action={action} scramble={scramble} failed={failed} tokens={tokens} done={done} undo={undo} lines={lines}
          className={`mx-auto ${scaled ? 'tall-wide:max-w-[var(--solve-column-in)]' : ''}`} />
      )}
      <StatusLine>{status}</StatusLine>
      <div className="-mt-14 min-h-14 flex-1" />
    </div>
  );
}

/**
 * Where the timer's digits sit: at the foot of the room kept at the top
 * (`room`) on the timer screen and a practice's result, so the result's
 * time takes the timer's place; a solve's result has its scramble above,
 * so its time takes no more room than it needs.
 */
export function DigitsArea({ children, over, under, room = true }: { children: ReactNode; over?: ReactNode; under: ReactNode; room?: boolean }) {
  // On a large window the frame's room is fixed (SCALED.head): the digits fill it.
  const scaled = useSolveScale();
  return (
    <div data-ui="DigitsArea" className={`flex w-full flex-col items-center justify-end gap-item ${room ? `${HEAD_ROOM} ${BESIDE.digits}` : ''} ${room && scaled ? 'large:min-h-0 large:flex-1' : ''}`}>
      {over}
      {children}
      <div className="flex h-5 items-center text-read font-medium" aria-live="polite">{under}</div>
    </div>
  );
}

/**
 * The timer screen's digits: the solve running, the inspection counting up
 * (of 15 s: +2 after 15 s, DNF after 17 s, with the 8 and 12 s calls under
 * it; of 45 s the same from its limit), or
 * 0.00 in the colour of a press held. A press held during the inspection
 * keeps its count under the digits.
 */
export function TimerHead({ face, inspectionSince, inspectionSeconds, shown = (elapsed) => elapsed }: {
  face: TimerFace;
  inspectionSince: number | null;
  inspectionSeconds: InspectionSeconds;
  /** The running time as shown, before the formatters' scale: a cube's solve stretches its recognition so far (shown-solve.ts); otherwise all execution. */
  shown?: (elapsed: number) => number;
}) {
  const { t } = useT();
  const now = useNow(face.kind !== 'zero' || inspectionSince !== null);
  const inspection = inspectionSince === null ? null : inspectionShown(Math.max(0, now - inspectionSince), inspectionSeconds);
  const inspectionText = inspection === null ? '' : 'seconds' in inspection ? String(inspection.seconds) : inspection.penalty === 'plus2' ? '+2' : 'DNF';
  const call = face.kind === 'inspection' ? inspectionCall(Math.max(0, now - face.since), inspectionSeconds) : null;
  const under = face.kind === 'inspection'
    ? call !== null && <span className={NOTICE_TEXT}>{t('solve.inspection.call', { seconds: call })}</span>
    : face.kind === 'zero' && inspection !== null && <span className="text-faint">{t('solve.timer.inspection', { seconds: inspectionText })}</span>;
  // The count is named over it (the label of a figure), in a line kept
  // while the timer runs, so the digits stay where they are. The name grows
  // with the digits (larger from sm), as large beside them as on a phone.
  // As the screen goes with the solve stopped, where its digits (right after the label) were: the result's time comes from there.
  const keepPlace = useCallback((label: HTMLDivElement | null) => {
    if (!label) return;
    return () => {
      const digits = label.nextElementSibling;
      if (label.hasAttribute('data-running') && digits) noteTimerLeft(digits);
    };
  }, []);
  const over = (
    <div ref={keepPlace} data-ui="TimerHead.label" data-running={face.kind === 'running' || undefined} className="flex h-5 w-[5.5rem] items-end sm:h-8 sm:w-[8.8rem]">
      {face.kind === 'inspection' && <span className={`w-full ${FIGURE_LABEL} sm:pb-pair`}>{t('solve.inspection')}</span>}
    </div>
  );
  return (
    <DigitsArea over={over} under={under}>
      {face.kind === 'inspection'
        ? <TimerDigits text={inspectionText} />
        : <TimerDigits ms={face.kind === 'running' ? shown(Math.max(0, now - face.since)) : 0} tone={face.kind === 'zero' ? face.tone : 'plain'} />}
    </DigitsArea>
  );
}

/** Ends the solve as a DNF; quiet, so it is there without drawing the eye. */
export function DnfButton({ onDnf }: { onDnf: (at: number) => void }) {
  const { t } = useT();
  return (
    <button data-ui="DnfButton" type="button" onClick={(event) => onDnf(pressMoment(event.nativeEvent))} aria-label={t('solve.penalty.dnfAria')} title={t('solve.penalty.dnfAria')}
      className={`${buttonClass('secondary')} font-mono`}>
      DNF
    </button>
  );
}

/**
 * A solve's figures in a row: its moves, TPS, inspection (in whole seconds, "7s")
 * and the colour of its cross (not for the last layer, whose cross was
 * there before, nor for Roux, which has none), the same on the result and on the solve's page in the
 * records. Only what is known is shown: a solve timed by hand has no moves,
 * TPS or cross, one without inspection no inspection; with none, no row.
 * A lone figure keeps its own width rather than drawing a rule across.
 * Judged, a best Moves or TPS has its Best tag.
 */
export function SolveFigures({ record }: { record: SolveRecord }) {
  const { t } = useT();
  const evaluation = useContext(StageEvaluationContext);
  const moves = modeMoveCount(record);
  const tps = moves === undefined ? null : solveTps(moves, record.ms);
  const crossColour = shownCross(record);
  const figures = [
    moves !== undefined && <Figure key="moves" label={t('solve.moves')} value={evaluation.moves ? (
      <BestValue ui="SolveFigures.movesBest">{moves}</BestValue>
    ) : String(moves)} />,
    tps !== null && <Figure key="tps" label="TPS" value={evaluation.tps ? (
      <BestValue ui="SolveFigures.tpsBest">{formatTps(tps)}</BestValue>
    ) : formatTps(tps)} />,
    record.inspectionMs !== undefined && <Figure key="inspection" label={t('solve.inspection')} value={formatInspection(record.inspectionMs)} />,
    crossColour && <Figure key="cross" label={t('solve.stage.cross')} value={<CrossColourMark colour={crossColour} className="my-pair size-4" />} />,
  ].filter(Boolean);
  if (figures.length === 0) return null;
  return <Figures fill={figures.length > 1}>{figures}</Figures>;
}

const SCRAMBLE_ICON = (
  <Icon>
    <path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22" /><path d="m18 2 4 4-4 4" />
    <path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2" /><path d="M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8" /><path d="m18 14 4 4-4 4" />
  </Icon>
);

/** The result's 3D cube: smaller than the scramble screen's, so it and the stages under it fit in a phone's window together. */
/**
 * A result's cube in one column: as the panels around it span the column,
 * it grows with the window's width (40%, from a phone's 10rem to 22rem),
 * kept within a third of its height as it stays in view over the stages;
 * the window's sizes divided by the zoom the frame takes on a large window.
 */
const RESULT_CUBE = 'size-[calc(clamp(10rem,min(40vw,32dvh),22rem)/var(--solve-zoom,1))]';

function ResultCube({ guide, className = '', ref, onTap }: {
  guide: CubeGuide;
  className?: string;
  ref?: RefObject<HTMLDivElement | null>;
  /** A tap on the cube (not a drag turning it). */
  onTap?: () => void;
}) {
  const down = useRef<{ x: number; y: number } | null>(null);
  return (
    <div data-ui="ResultCube" ref={ref} className={`${RESULT_CUBE} relative shrink-0 overflow-hidden rounded-surface ${WIDE.cubeSize} ${onTap ? 'cursor-pointer' : ''} ${className}`}
      onPointerDown={onTap && ((event) => { down.current = { x: event.clientX, y: event.clientY }; })}
      onClick={onTap && ((event) => {
        const from = down.current;
        if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) < 8) onTap();
      })}>
      <VirtualCube practice={null} holding={null} guide={guide} className="h-full w-full" />
    </div>
  );
}

/** A solve's scramble, in a panel of its own as its stages are (MovesPanel, its name Scramble), `action` beside its name. */
export function ScramblePanel({ scramble, action }: { scramble: string; action?: ReactNode }) {
  const { t } = useT();
  return (
    <MovesPanel title={t('solve.scramble.section')} className={WIDE.scramble}
      action={action && <div className="flex items-center tall-wide:min-h-8">{action}</div>}>
      <div data-ui="ScramblePanel" className="w-full"><ScrambleMoves tokens={scramble.split(' ')} /></div>
    </MovesPanel>
  );
}

/**
 * A result's cube stepped through its solve stays in view as the page
 * scrolls, under the app header, so it is seen with the stages below it:
 * in a window taller than wide (a phone) and in a wide one tall enough
 * (40rem and more). A short wide one (a phone on its side) has the result
 * in columns (WIDE), where it stays beside the stages; a tall wide one keeps
 * the whole left column, the scramble over the cube, in view (ScrambleCube).
 * Behind it, as wide as the column under it, only the frame's own colour,
 * so it reads as the frame and nothing passing under it shows through; over
 * the stages' own buttons, which sit over their rows' press (z-[1]). On a
 * tall wide window, where the frame draws no card, nothing behind it.
 */
const KEPT_IN_VIEW = '[@media(orientation:portrait),(min-height:40rem)]:sticky z-[2] bg-surface large:bg-background wide:sticky wide:after:hidden tall-wide:static';

/**
 * A solve's result in columns on a wide window (the `wide` variant,
 * globals.css: a landscape one wide enough for both columns' contents): a larger cube on the left, kept in view as the page
 * scrolls, and the time and the stages on the right, so the cube is seen
 * beside the stage pressed. The scramble goes with the cube it turns: over
 * it in the left column, kept in view with it (ScrambleCube), where the
 * window is tall enough (`tall-wide`); on a phone on its side, at the top of
 * the right column, so the cube keeps its size. Tall windows keep one column.
 *
 * On a tall wide window the set is in the window's middle, both ways. With
 * stages, two columns as wide (--solve-column, zoomed with the frame): the
 * scramble over the cube on the left, kept in view (ScrambleCube), and the
 * time, its figures, Next and the stages on the right. Without them (a
 * solve timed by hand) the cube and the time side by side, centred on each
 * other, with the scramble over both (`flat`), as on a shared image.
 */
const WIDE = {
  frame: 'wide:max-w-6xl',
  // Where the columns' contents need more than there is (a phone on its side, its safe area off both sides), the gap a step narrower, as the replay controls' and the stages table's (`result` container, under 738px: the controls' 360px, the gap and the table's 338px).
  container: '@container/result w-full',
  grid: 'wide:grid wide:items-start wide:gap-x-group wide:@max-[46.125rem]/result:gap-x-area wide:gap-y-area wide:grid-cols-[auto_minmax(0,1fr)] tall-wide:justify-center',
  // With no head row (the lead and the corner), no empty track and the gap after it above the scramble.
  areas: {
    wide: "wide:[grid-template-areas:'cube_scramble'_'cube_time'_'cube_stages']",
    wideHead: "wide:[grid-template-areas:'head_head'_'cube_scramble'_'cube_time'_'cube_stages']",
    // The left column spans a last row that takes what it has over, so the time's row keeps its own height.
    tall: "tall-wide:grid-cols-[var(--solve-column-in)_var(--solve-column-in)] tall-wide:[grid-template-areas:'cube_time'_'cube_stages'_'cube_.'] tall-wide:grid-rows-[auto_auto_1fr]",
    tallHead: "tall-wide:grid-cols-[var(--solve-column-in)_var(--solve-column-in)] tall-wide:[grid-template-areas:'head_head'_'cube_time'_'cube_stages'_'cube_.'] tall-wide:grid-rows-[auto_auto_auto_1fr]",
    // The cube and the time each as wide as they are, so nothing opens up between them.
    flat: "tall-wide:grid-cols-[var(--solve-result-cube-in)_auto] tall-wide:[grid-template-areas:'scramble_scramble'_'cube_time'] tall-wide:gap-y-group",
    flatHead: "tall-wide:grid-cols-[var(--solve-result-cube-in)_auto] tall-wide:[grid-template-areas:'head_head'_'scramble_scramble'_'cube_time'] tall-wide:gap-y-group",
  },
  head: 'wide:[grid-area:head]',
  scramble: 'wide:[grid-area:scramble] wide:max-w-none',
  cube: 'wide:[grid-area:cube] wide:self-start wide:max-w-none tall-wide:self-center',
  // Leaving the right column 20rem (28rem with the margins, padding and gap) on a narrow landscape window; stacked under the scramble, in step with the right column (--solve-result-cube).
  cubeSize: 'wide:size-[min(22rem,calc(100dvh-11rem),calc(100vw-28rem))] tall-wide:size-[var(--solve-result-cube-in)]',
  // Centred on the cube beside it when flat.
  time: 'wide:[grid-area:time]',
  timeFlat: 'tall-wide:self-center',
  stages: 'wide:[grid-area:stages] wide:max-w-none',
  // The time no wider than its column: the big timer's size, less where the column is narrower (a minute's figures, a phone's safe area); a tall wide window's column always holds it, and its flat time is as wide as it is.
  digits: 'wide:@container tall-wide:[container-type:normal]',
  digitsSize: 'text-[4rem] sm:text-[6rem] wide:text-[min(6rem,calc(100cqi/var(--digits-em)))] tall-wide:text-[6rem]',
};

/**
 * The scramble and the cube it turns, together: in one column on a tall
 * wide window, the left one, kept in view a little under the app header
 * as the page scrolls (`column`, a result with stages). Elsewhere it is no
 * box of its own (`contents`): the scramble and the cube take their own
 * places, one column or the grid's.
 */
function ScrambleCube({ scramble, column = true, children }: { scramble: ReactNode; column?: boolean; children: ReactNode }) {
  const top = useHeaderHeight();
  return (
    <div data-ui="ScrambleCube" style={column ? { top: `calc((${top}px + 1rem) / var(--solve-zoom, 1))` } : undefined}
      className={`contents ${column ? 'tall-wide:sticky tall-wide:z-[2] tall-wide:flex tall-wide:flex-col tall-wide:items-center tall-wide:gap-area tall-wide:self-start tall-wide:[grid-area:cube]' : ''}`}>
      {scramble}
      {children}
    </div>
  );
}
/** A line along its foot, drawn over it so nothing moves when it comes, in the colour of the rules under the header. */
const HAIRLINE = "after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-zinc-200 after:content-[''] dark:after:bg-zinc-800";

/** How tall the app header is (it stays at the top as the page scrolls), as it changes; 0 until known. */
function useHeaderHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const header = document.querySelector<HTMLElement>('[data-ui="AppHeader"]');
    if (!header) return;
    const observer = new ResizeObserver(() => setHeight(header.offsetHeight));
    observer.observe(header);
    return () => observer.disconnect();
  }, []);
  return height;
}

/**
 * Whether `box`, kept in view `top` from the window's top, is held there:
 * the page is scrolled past where it would be, so what scrolls on passes
 * under it.
 */
function useHeld(box: RefObject<HTMLElement | null>, top: number): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const read = () => {
      const element = box.current;
      // Not while its screen is kept out of sight behind a page of its own.
      setHeld(!!element && element.getClientRects().length > 0 && window.scrollY > 0
        && getComputedStyle(element).position === 'sticky' && element.getBoundingClientRect().top <= top + 0.5);
    };
    const frame = requestAnimationFrame(read);
    window.addEventListener('scroll', read, { passive: true });
    window.addEventListener('resize', read);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', read);
      window.removeEventListener('resize', read);
    };
  }, [box, top]);
  return held;
}

/**
 * Scrolls the page so the whole of `element` is in view, below the app
 * header (it stays at the top) and a little in from the edges: smoothly,
 * unless motion is reduced, and only as far as it takes. One kept in view
 * under the header (KEPT_IN_VIEW) is in view already.
 */
function bringIntoView(element: HTMLElement) {
  // Kept in view itself, or in the column kept there (ScrambleCube).
  for (let e: HTMLElement | null = element; e; e = e.parentElement) if (getComputedStyle(e).position === 'sticky') return;
  const { top, bottom } = element.getBoundingClientRect();
  const from = Math.max(0, document.querySelector('[data-ui="AppHeader"]')?.getBoundingClientRect().bottom ?? 0) + 16;
  const to = window.innerHeight - 16;
  const by = top < from ? top - from : bottom > to ? Math.min(bottom - to, top - from) : 0;
  if (by) window.scrollBy({ top: by, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

/** A stage played on the cube: a pause on where it began, then a move each this long (a turn takes 240 ms, then rests). The whole solve played at its own pace pauses as long first. */
const PLAY_LEAD_MS = 500;
const PLAY_MOVE_MS = 400;
/**
 * A whole-cube rotation played at the solve's pace (a solve with holds)
 * takes as long as a turn would (VirtualCube's 240 ms, a half one half as
 * long again, never under 50 ms), cut to the time before the next move,
 * rather than all of that time.
 */
const rotationMs = (move: string, gap: number) => Math.min(/2'?$/.test(move) ? 360 : 240, Math.max(50, gap));

/**
 * A cube solve from its scramble to its end, a move at a time, under the
 * scramble: the scrambled cube first, held from the start as it was
 * solved (recordReplay), then each move played. The
 * buttons (and the arrow keys) step it, the cube resting between steps;
 * Play (ReplayControls, or a tap on the cube) plays the solve from where
 * it is (from the start at its end) at the pace it was made, each move
 * when it was made on the solve's clock (its turn cut to the time before
 * the next), so it ends as long after the first move as the solve took;
 * again, it pauses. Until it is first played, the cube hints at its first
 * turn. `children` (the time and the figures) come next, then
 * the stages (SolveStages), and the cube with its buttons stays in view
 * above them as the page scrolls (KEPT_IN_VIEW). A stage pressed takes the
 * cube to where it began (the scrambled cube for the first, where the one
 * before ended for the others, a skipped one too), bringing the cube into
 * view where it is not kept there; that stage is then the one the cube is
 * in until it is stepped, and the stage of the last move made after.
 */
function ReplaySteps({ record, replay, scramble, crossPlay, after, children }: {
  record: SolveRecord;
  replay: SolveReplay;
  scramble: ReactNode;
  /** One of the shortest crosses on the cube in place of the solve, while it is on. */
  crossPlay?: CrossPlay;
  /** Under the stages (the shortest crosses). */
  after?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useT();
  const moves = useMemo(() => replay.moves.map((m) => m.move), [replay]);
  const { step, last, go: turnTo, guide } = useCubeSteps(replay.points, moves, true);
  const firstTurn = replay.moves[0]?.move ?? '';
  const top = useHeaderHeight();
  // The stage pressed, while the cube stays where it took it.
  const [picked, setPicked] = useState<SolveStage | null>(null);
  const stage = picked ?? (step > 0 ? replay.moves[step - 1].stage : null);
  const box = useRef<HTMLDivElement | null>(null);
  const held = useHeld(box, top);
  // The stage being played on the cube, a move at a time, to where it ended.
  const [playing, setPlaying] = useState<SolveStage | null>(null);
  // A shortest cross on the cube: the buttons step it, and the solve's stage plays no further.
  const crossOn = !!crossPlay?.guide;
  // The stage whose shortest moves are shown in a dialog, and the stages that have them.
  const [optimalOpen, setOptimalOpen] = useState<SolveStage | null>(null);
  const optimalRequests = useMemo(() => new Map(OPTIMAL_STAGES.flatMap((name) => {
    const request = stageOptimalRequest(record, replay, name);
    return request ? [[name, request] as const] : [];
  })), [record, replay]);
  const optimalStages = useMemo(() => new Set(optimalRequests.keys()), [optimalRequests]);
  // Each stage's fewest moves, for its bulb, as its answer comes in.
  const [optimalFewest, setOptimalFewest] = useState<Partial<Record<SolveStage, number>>>({});
  // Every stage's answer worked out in the background as the solve is shown, so a dialog opens at its full size.
  useEffect(() => {
    for (const [name, request] of optimalRequests) {
      findStageOptimal(request).then((answer) => setOptimalFewest((was) => (was[name] === answer.fewest ? was : { ...was, [name]: answer.fewest })), () => {});
    }
  }, [optimalRequests]);
  // A bulb pressed before its answer is in: it shows the loader, and the dialog opens when the answer comes.
  const [optimalWaiting, setOptimalWaiting] = useState<SolveStage | null>(null);
  const waitingFor = useRef<SolveStage | null>(null);
  const optimalShown = optimalOpen ? optimalRequests.get(optimalOpen) : undefined;
  const optimalAnswer = optimalShown && peekStageOptimal(optimalShown);
  const stageColours = useMemo(() => recordStageColours(record), [record]);
  const lastLayer = useMemo(() => recordLastLayer(record), [record]);
  // The whole solve playing at its own pace: when (performance.now) its clock read 0.
  const [live, setLive] = useState<number | null>(null);
  // Play pressed on this solve (the invitation stops).
  const [touched, setTouched] = useState(false);
  // The pace it plays at, this device's choice.
  const speed = useSyncExternalStore(subscribeSpeed, getSpeed, getServerSpeed);
  // Its time plays as shown, so the clock and the cube keep together with a time scaled in developer mode.
  const pace = shownPace(speed);
  // When (performance.now) the solve's clock reads 0 for a play from `from` at `pace`: from the start, a moment on the scrambled cube first.
  const originFor = (from: number, pace: number) => performance.now() + (from === 0 ? PLAY_LEAD_MS - replay.moves[0].t / pace : -replay.moves[from - 1].t / pace);
  // When each step was reached, the start's first.
  const times = useMemo(() => [0, ...replay.moves.map((m) => m.t)], [replay]);
  // The line pressed or dragged: the cube as it was at that time, in the stage of the move then under way.
  const seek = useReplaySeek({
    times, step, live: crossOn ? null : live, pace, setLive, lead: () => originFor(0, pace),
    place: (to) => {
      setTouched(true);
      crossPlay?.clear();
      setPicked(to > 0 && to < last ? replay.moves[to].stage : null);
      setPlaying(null);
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
    crossPlay?.clear();
    setPicked(null);
    setPlaying(null);
    setLive(null);
    go(to);
  };
  const pick = (name: SolveStage) => {
    const span = replay.stages.find((s) => s.stage === name);
    if (!span) return;
    setTouched(true);
    crossPlay?.clear();
    setPicked(name);
    setPlaying(null);
    setLive(null);
    go(span.from);
    if (box.current) bringIntoView(box.current);
  };
  // A stage's play: from where it began, as its row takes it; again while it plays, stop.
  const play = (name: SolveStage) => {
    if (playing === name) {
      setPlaying(null);
      return;
    }
    pick(name);
    setPlaying(name);
  };
  // The whole solve at its own pace, from where the cube is (from the start at the end); again, pause.
  const playLive = () => {
    setTouched(true);
    if (live !== null || last === 0) {
      setLive(null);
      return;
    }
    const from = step >= last ? 0 : step;
    // Sought between two moves, from that time.
    const sought = seek.sought();
    crossPlay?.clear();
    setPicked(null);
    setPlaying(null);
    if (sought === null) go(from);
    setLive(sought === null ? originFor(from, pace) : performance.now() - sought / pace);
  };
  // A stage's head as a video's chapter, playing on from there while it plays.
  const heads = replay.stages.filter((s) => s.to > s.from);
  const jump = (head: (typeof heads)[number] | undefined) => {
    if (!head) return stepTo(last);
    setTouched(true);
    crossPlay?.clear();
    setPicked(head.stage);
    setPlaying(null);
    go(head.from);
    if (live !== null) setLive(originFor(head.from, pace));
  };
  // A new pace takes over where the clock is, at once.
  const setSpeed = (next: ReplaySpeed) => {
    if (live !== null) {
      const now = performance.now();
      setLive(now - ((now - live) * pace) / shownPace(next));
    }
    setReplaySpeed(next);
  };
  // A stage's dialog opened: what plays on the result's cube stops under it.
  const openOptimal = (name: SolveStage) => {
    const request = optimalRequests.get(name);
    if (!request) return;
    setPlaying(null);
    setLive(null);
    const settle = (open: boolean) => {
      if (waitingFor.current !== name) return;
      waitingFor.current = null;
      setOptimalWaiting(null);
      if (open) setOptimalOpen(name);
    };
    waitingFor.current = name;
    if (peekStageOptimal(request)) return settle(true);
    setOptimalWaiting(name);
    findStageOptimal(request).then(() => settle(true), () => settle(false));
  };
  const prevStage = () => jump(heads.findLast((s) => s.from < step || (s.from === step && (seek.sought() ?? 0) > times[step])) ?? heads[0]);
  const nextStage = () => jump(heads.find((s) => s.from > step));
  const span = playing && !crossOn ? replay.stages.find((s) => s.stage === playing) : undefined;
  useEffect(() => {
    if (!span) return;
    const timer = window.setTimeout(() => {
      if (step >= span.to) return setPlaying(null);
      heldPlace.set(null);
      turnTo(step + 1);
    }, step === span.from ? PLAY_LEAD_MS : PLAY_MOVE_MS);
    return () => window.clearTimeout(timer);
  }, [span, step, turnTo, heldPlace]);
  useEffect(() => {
    if (live === null || crossOn) return;
    const timer = window.setTimeout(() => {
      if (step >= last) return setLive(null);
      // Each turn as long as it has before the next, as the solve was made (at its pace).
      const next = replay.moves[step + 1];
      const gap = next ? (next.t - replay.moves[step].t) / pace : undefined;
      setPicked(null);
      heldPlace.set(null);
      turnTo(step + 1, replay.moves[step].rotation ? rotationMs(replay.moves[step].move, gap ?? Infinity) : gap);
      if (step + 1 >= last) setLive(null);
    }, step >= last ? 0 : Math.max(0, live + replay.moves[step].t / pace - performance.now()));
    return () => window.clearTimeout(timer);
  }, [live, pace, crossOn, step, last, replay, turnTo, heldPlace]);
  const liveOn = live !== null && !crossOn;
  const shownStep = crossOn ? crossPlay!.step : step;
  const shownLast = crossOn ? crossPlay!.last : last;
  // Nothing else on the cube: not stepped to a stage, a stage or a shortest cross not playing.
  const resting = !liveOn && !crossOn && picked === null && playing === null;
  const state: ReplayState = {
    step: shownStep, last: shownLast, go: crossOn ? crossPlay!.go : stepTo, live: liveOn, toggle: playLive,
    invite: !touched && resting && step === 0, stage: crossOn ? null : stage, timed: !crossOn, seek,
    prevStage: crossOn ? undefined : prevStage, nextStage: crossOn ? undefined : nextStage, speed, setSpeed, pace,
    over: crossOn ? (
      <span className="flex items-center gap-pair text-faint">
        {t(STAGE_LABEL.cross)}
        {crossPlay!.colour && <CrossColourMark colour={crossPlay!.colour} className="size-3.5" />}
      </span>
    ) : undefined,
  };
  // The big clock: the time recorded until the replay is first used and at its
  // end, the solve's clock where the cube stands or running while it plays;
  // not for a time with a penalty, or a shortest cross on the cube (no times).
  const clockAt = times[step];
  const clock = useMemo<ReplayClockMode>(() => record.penalty || crossOn || !touched || (!liveOn && step >= last) ? { kind: 'final' }
    : liveOn ? { kind: 'run', origin: live!, speed: pace, ms: clockAt, held: heldPlace } : { kind: 'at', ms: clockAt, held: heldPlace },
  [record.penalty, crossOn, touched, liveOn, step, last, live, pace, clockAt, heldPlace]);
  // Where the cube is in each stage's moves: the next move to make underlined, from the
  // first stage's first before the solve is played; at a stage's end, the next stage's first.
  const made = useMemo(() => {
    if (crossOn) return undefined;
    return Object.fromEntries(replay.stages.filter((s) => s.to > s.from && step >= s.from)
      .map((s) => [s.stage, Math.min(step - s.from, s.to - s.from)])) as Partial<Record<SolveStage, number>>;
  }, [crossOn, step, replay]);
  // Until the solve is first played, the scrambled cube hints at its first turn, calmly.
  const cubeGuide = crossOn ? crossPlay!.guide!
    : state.invite && firstTurn ? { ...guide, move: { ...guide.move, alg: firstTurn }, calm: true } : guide;
  return (
    <>
      {/*
        Its padding is room kept clear around the cube where it stays in
        view, not space between it and the rest; held there, a hairline
        under it marks where the page passes under.
      */}
      <ScrambleCube scramble={scramble}>
        {/* Its top in the window's pixels, inside a frame zoomed on a large window. */}
        <div data-ui="ReplayCube" ref={box} style={{ top: `calc(${top}px / var(--solve-zoom, 1))` }}
          className={`${KEPT_IN_VIEW} -my-item flex w-full flex-col items-center gap-part py-item ${WIDE.cube} ${held ? HAIRLINE : ''}`}>
          <ResultCube guide={cubeGuide} onTap={playLive} />
          <ReplayControls state={state} replay={replay} leadMs={PLAY_LEAD_MS} />
        </div>
      </ScrambleCube>
      <ReplayClockContext.Provider value={clock}>{children}</ReplayClockContext.Provider>
      <StagesArea after={after}>
        <SolveStages record={record} current={crossOn ? null : stage} onPick={pick} playing={crossOn ? null : playing} onPlay={play} made={made}
          optimal={optimalStages} onOptimal={openOptimal} optimalWaiting={optimalWaiting} optimalFewest={optimalFewest} className={after ? '' : WIDE.stages} />
      </StagesArea>
      {optimalOpen && optimalShown && optimalAnswer && (
        <StageOptimalDialog stage={optimalOpen} request={optimalShown} optimal={optimalAnswer} replay={replay}
          colours={stageColours[optimalOpen]} reading={optimalOpen === 'oll' || optimalOpen === 'pll' ? lastLayer[optimalOpen] : undefined}
          onClose={() => setOptimalOpen(null)} />
      )}
    </>
  );
}

/** The stages' place in the result, with what goes under them (`after`) when there is anything. */
function StagesArea({ after, children }: { after?: ReactNode; children: ReactNode }) {
  if (!after) return children;
  return (
    <div className={`flex w-full flex-col items-center gap-area ${WIDE.stages}`}>
      {children}
      {after}
    </div>
  );
}

/**
 * A solve's scramble (ScramblePanel), the 3D cube under it, `children`
 * (the time and the figures) and with a cube its stages (SolveStages). A
 * cube solve's cube steps through its moves to the end and stays in view
 * above its stages, which take it to where each began (ReplaySteps). One
 * with no moves to step through (timed by hand, or whose turns do not
 * replay to its stages) shows the cube as it was scrambled, with no
 * buttons, held as for the scramble, and scrolls with the rest (with the
 * scramble in the left column of a tall wide window, ScrambleCube); a solve
 * timed by hand does not keep its own, so it is held in `fallback` (the
 * scramble orientation set).
 */
function ResultBody({ record, fallback, scrambleAction, flat, children }: { record: SolveRecord; fallback: Frame; scrambleAction?: ReactNode; flat: boolean; children: ReactNode }) {
  const replay = useMemo(() => recordReplay(record), [record]);
  const scrambled = useMemo(() => (replay ? null : recordScrambled(record, fallback)), [replay, record, fallback]);
  // A cross solve's shortest crosses, under its stages, played on its cube.
  const start = record.event === 'cross' ? (replay?.points[0] ?? scrambled) : null;
  // Grouped by the colour the solve made (as the scramble is held for one timed by hand: the bottom).
  const crosses = useOptimalCrosses(start, record.crossColour ?? (start ? FACE_COLOUR[start.frame.D] : 'white'));
  const crossPlay = useCrossPlay(start, crosses);
  // Played, the cube is brought into view where it is not kept there (a solve timed by hand).
  const cube = useRef<HTMLDivElement | null>(null);
  const playCross = (index: number) => {
    crossPlay.toggle(index);
    if (cube.current) bringIntoView(cube.current);
  };
  const optimal = start && <OptimalCrossPanel key={record.id} crosses={crosses} play={crossPlay} onPlay={playCross} />;
  const scramble = <ScramblePanel scramble={record.scramble} action={scrambleAction} />;
  return replay ? <ReplaySteps key={record.id} record={record} replay={replay} scramble={scramble} crossPlay={crossPlay} after={optimal}>{children}</ReplaySteps> : (
    <>
      <ScrambleCube scramble={scramble} column={!flat}>
        {scrambled && <ResultCube ref={cube} guide={crossPlay.guide ?? { state: scrambled.state, move: { frame: scrambled.frame, alg: '' } }} className={WIDE.cube} />}
      </ScrambleCube>
      {children}
      <StagesArea after={optimal}>
        <SolveStages record={record} className={optimal ? '' : WIDE.stages} />
      </StagesArea>
    </>
  );
}

/**
 * A solve's result, the same on the result screen and on the solve's page
 * in the records: its scramble and the cube through the solve first, then
 * the time, larger than anything else (with its penalty: 8.90+, or DNF and
 * the time measured), its figures (SolveFigures) and with a cube its
 * stages, the cube kept in view above them (ResultBody). Only what can be
 * done with it differs: `lead` at the top left (when the solve was
 * recorded), `corner` quietly at the top right (the solve's page's Delete), `penalty` under the time (the result's +2 and DNF, for a
 * solve timed by hand), `actions` under the figures (Next), `scrambleAction` beside
 * the scramble's name (Try again: the same scramble once more, on both).
 * `cube` is the player kept mounted behind the result.
 */
export function SolveResult({ record: measured, label, cube = null, lead, corner, penalty, actions, scrambleAction, arrive = false, nav, history, lapMs, share = corner, remove }: {
  record: SolveRecord;
  /** SAMPLE, this branch only: how long the timer's lap was, for its stages to spread from there; Share alone, for the row under the timer; and Delete. */
  lapMs?: number;
  share?: ReactNode;
  remove?: ReactNode;
  /**
   * Its kind's solves as shown, newest first, to judge it against
   * (SolveEvaluation): its time's marks, its stages' and its averages.
   * None on a shared solve's page, which has no history.
   */
  history?: readonly SolveRecord[];
  /** The records beside this one (SolveNeighbours), in a row over the lead and the corner. */
  nav?: ReactNode;
  label: string;
  /** Just stopped: the time comes from the timer's place and the rest fades in (result-arrival.ts). */
  arrive?: boolean;
  cube?: ReactNode;
  lead?: ReactNode;
  /** Quiet at the top right (a solve's page's Delete). */
  corner?: ReactNode;
  penalty?: ReactNode;
  actions?: ReactNode;
  scrambleAction?: ReactNode;
}) {
  // Its times as developer mode shows them (shown-solve.ts).
  const record = useShownSolve(measured);
  // Just recorded, its Best tags as of the solve; a record opened later has them only while still the best.
  const evaluation = useSolveEvaluation(record, history, arrive ? 'then' : 'now');
  // Its marks play their moment as the result first shows, or on a record's page while a preview is chosen.
  const preview = useEvalPreview();
  const fresh = arrive || preview !== 'none';
  // A solve timed by hand is shown held as the scramble orientation set for its kind.
  const { frame } = useSolveSettings(record.event);
  const head = Boolean(lead || corner || nav);
  // With no stages (a solve timed by hand), the cube and the time side by side on a tall wide window (WIDE).
  // A cross solve has its shortest crosses where the stages go, so it is never flat.
  const flat = useMemo(() => record.event !== 'cross' && (modeRecordStages(record) ?? []).length === 0, [record]);
  // How wide the time is at 1em, so it can be fitted to its column (WIDE.digitsSize).
  const digitsEm = record.penalty === 'dnf' ? timerDigitsEm({ text: 'DNF' })
    : timerDigitsEm({ ms: record.penalty === 'plus2' ? record.ms + 2000 : record.ms, suffix: record.penalty === 'plus2' ? '+' : undefined });
  const { areas: A } = WIDE;
  const areas = `${head ? A.wideHead : A.wide} ${flat ? (head ? A.flatHead : A.flat) : head ? A.tallHead : A.tall}`;
  const time = useRef<HTMLDivElement>(null);
  // Once, as the result first shows (its first paint).
  const arriving = useRef(arrive);
  useLayoutEffect(() => {
    const digits = time.current;
    const frame = digits?.closest<HTMLElement>('[data-ui="SolveFrame"]');
    if (arriving.current && digits && frame) arriveResult(frame, digits);
    arriving.current = false;
  }, []);
  const sample = useTimerSample();
  if (sample !== 'today') {
    // The samples of this branch: the skeleton a solve is timed in (TimerSamples), the solve's figures and stages under it.
    const shape = OUTLINES[sample];
    const byCube = record.timer === 'cube';
    // The records beside it, its star, date and Delete: over a page of the records; under the figures of a solve just stopped, so nothing takes the timer's place.
    const about = head && (
      <div className="tr-head">
        {nav}
        <div data-ui="ResultHead" className="flex min-h-control items-center justify-between gap-item">
          {lead ?? <span />}
          {remove}
        </div>
      </div>
    );
    return (
      <section data-ui="SolveResult" style={{ '--to-ratio': shape.height / shape.width } as CSSProperties} data-by={byCube ? 'cube' : 'hand'} data-outline={sample} data-headed={(!arrive && head) || undefined} data-solve-scaled aria-label={label} className="ts-result">
        {cube && <div className="hidden">{cube}</div>}
        <StageEvaluationContext.Provider value={evaluation ?? NO_EVALUATION}>
          <EvaluationFreshContext.Provider value={fresh}>
            <div className="tr-set">
              {!arrive && about}
              <ResultBody record={record} fallback={frame} flat={false}>
                <div data-ui="ResultTime" className="contents">
                  <div className="ts-timer">
                    <TimerOutline shape={shape} meter={<SolveMeter record={record} shape={shape} lapMs={arrive ? lapMs : undefined} />}>
                      <SolveInside record={record} evaluation={evaluation} fresh={fresh} />
                    </TimerOutline>
                    <div data-ui="TimerSample.row" className="ts-row">{penalty}{scrambleAction}{share}{actions}</div>
                  </div>
                  <div className="tr-figures"><SolveFigures record={record} /></div>
                  {arrive && about}
                </div>
              </ResultBody>
            </div>
          </EvaluationFreshContext.Provider>
        </StageEvaluationContext.Provider>
      </section>
    );
  }
  return (
    <SolveScale value>
    <SolveFrame
      label={label}
      className={WIDE.frame}
      cube={cube}
      cubeSize="hidden"
      head={(
        <div className={WIDE.container}>
        <div className={`flex w-full flex-col items-center gap-area ${WIDE.grid} ${areas}`}>
          {/* The lead and the corner at the top, in a row of their own over the scramble; none when there is neither. */}
          {head && (
            <div className={`-mx-pair -mt-pair -mb-pair flex flex-col gap-part self-stretch ${WIDE.head}`}>
              {nav && <div className="-mx-pair -mt-pair">{nav}</div>}
              <div data-ui="ResultHead" className="flex min-h-control items-start justify-between gap-item">
                {lead ?? <span />}
                {corner}
              </div>
            </div>
          )}
          <StageEvaluationContext.Provider value={evaluation ?? NO_EVALUATION}>
          <EvaluationFreshContext.Provider value={fresh}>
          <ResultBody record={record} fallback={frame} scrambleAction={scrambleAction} flat={flat}>
            <div data-ui="ResultTime" className={`flex w-full flex-col items-center gap-area ${WIDE.time} ${flat ? WIDE.timeFlat : ''}`}>
              <DigitsArea room={false} under={(
                <>
                  {record.penalty === 'dnf' && <span className="font-mono tabular-nums text-faint">({formatTimerTime(record.ms)})</span>}
                  {/* Judged, the averages as of the solve (beside a DNF's time measured). */}
                  {evaluation && (
                    <span className={record.penalty === 'dnf' ? 'ml-part' : ''}><AverageLine ao5={evaluation.ao5} ao12={evaluation.ao12} /></span>
                  )}
                </>
              )}>
                <div ref={time} className={`flex w-full justify-center ${WIDE.digits}`}>
                  <div style={{ '--digits-em': digitsEm } as CSSProperties} className={WIDE.digitsSize}>
                    <JudgedTime judgement={evaluation?.time ?? null} fresh={fresh}>
                      {record.penalty === 'dnf' ? <TimerDigits text="DNF" size="inherit" />
                        : record.penalty === 'plus2' ? <TimerDigits ms={record.ms + 2000} suffix="+" size="inherit" />
                        : <ReplayClock ms={record.ms} size="inherit" />}
                    </JudgedTime>
                  </div>
                </div>
              </DigitsArea>
              {penalty && <div className="-mt-item flex items-center gap-item">{penalty}</div>}
              <SolveFigures record={record} />
              {actions && <div className="flex items-center gap-item">{actions}</div>}
            </div>
          </ResultBody>
          </EvaluationFreshContext.Provider>
          </StageEvaluationContext.Provider>
        </div>
        </div>
      )}
    />
    </SolveScale>
  );
}
