'use client';

import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type RefObject } from 'react';
import type { CubeSolveScreen } from '@/hooks/useCubeSolve';
import { useMounted } from '@/hooks/useMounted';
import { useReplaySeek } from '@/hooks/useReplaySeek';
import { useSmartCube } from '@/hooks/useSmartCube';
import { useT } from '@/hooks/useT';
import type { MessageKey } from '@/i18n/messages';
import { pressMoment } from '@/lib/hold-timer';
import { FACE_COLOUR, type Frame } from '@/lib/smart-cube/holding';
import { solveTps, type SolveStage } from '@/lib/solve/cfop-split';
import { modeMoveCount, modeRecordStages, recordReplay, recordScrambled, type SolveReplay } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { OPTIMAL_STAGES, stageOptimalRequest } from '@/lib/solve/stage-optimal-request';
import { recordLastLayer } from '@/lib/solve/stage-algorithm';
import { findStageOptimal, peekStageOptimal } from '@/lib/solve/scramble-client';
import { recordStageColours, shownCross } from '@/lib/solve/stage-colours';
import { formatInspection } from '@/lib/solve/solve-stats';
import { getServerSnapshot as getServerSpeed, getSnapshot as getSpeed, setReplaySpeed, subscribe as subscribeSpeed, type ReplaySpeed } from '@/lib/replay-speed-store';
import { CrossColourMark } from './CubeColourMark';
import { Tokens, useCubeSteps } from './CubeSteps';
import { ReplayClockContext, type ReplayClockMode } from './ReplayClock';
import { ReplayControls, type ReplayState } from './ReplayControls';
import { Figure, Figures } from './Figure';
import { InfoTip } from './InfoTip';
import { PROBLEM } from './SmartCubePanel';
import { OptimalCrossPanel, useCrossPlay, useOptimalCrosses, type CrossPlay } from './OptimalCross';
import { SolveStages, STAGE_LABEL } from './SolveStages';
import { StageOptimalDialog } from './StageOptimal';
import { CubeBoxContext, CubeSlotContext, useSlotGuide } from './CubeSlot';
import { buttonClass, CARD, GUIDE, Icon, LoaderArea, Panel, NOTICE_TEXT } from './ui';
import { useSolveScale } from './SolveScale';
import type { CubeGuide } from './VirtualCube';
import { BestValue, StageEvaluationContext } from './SolveEvaluation';
import { formatTps, shownPace } from '@/lib/shown-time';

// The parts of a solve from a scramble, the same for every kind of solve, the
// practices and the drills: the scramble's panel, the figures, a result's
// replay and stages. The frame they go in is SolveTimer.tsx's; the drills on a
// smart cube alone, a round's end and a practice with no case keep SolveFrame.


/**
 * The room at the top of a SolveFrame: the setup or the scramble with its
 * controls, so the cube below stays where it is whatever is on it.
 */
const HEAD_ROOM = 'min-h-48';

// The cube's place and size. Large: the room left between the top room and
// the line kept at the foot, the cube as tall as that room on a phone (held
// upright or on its side), no wider than the frame with the room the player
// takes round it, 9rem at least (--solve-cube-phone, globals.css). The place
// reaches half a gap into the gaps round it, which the player's own margin
// keeps clear (VirtualCube's FILL); where the cube is as wide as it may be,
// the place centres it in what is left. On a large window in one column
// (`stack`) the place and the cube take STACKED's sizes, and on a landscape
// window too low for a large cube in one column (`side`) BESIDE's.
const CUBE_PLACE = {
  large: 'flex w-full flex-1 items-center justify-center portrait:-my-item stack:my-0',
  hidden: 'hidden',
} as const;
const CUBE_SIZE = {
  large: 'size-[var(--solve-cube-phone)]',
  hidden: '',
} as const;

/**
 * A SolveFrame on a large window (SolveScale, the `large` variant: a tall wide
 * window or a tablet held upright; the sizes are globals.css's --solve-*): no
 * card, the frame as wide as the window and grown as a whole by --solve-zoom,
 * so everything in it keeps the phone's proportions; the window's sizes are
 * divided by the zoom in it (the --solve-*-in forms). One with no cube has its
 * set centred in the window (`frameResult`), its room at the top a fixed height
 * (`head`). One with a cube stacks the scramble over it (`STACKED`), unless
 * the window is too low for that (`BESIDE`).
 */
const SCALED = {
  frameResult: 'large:[zoom:var(--solve-zoom)] large:max-w-none large:px-0 large:min-h-[var(--solve-frame-in)] large:border-transparent large:bg-transparent large:justify-center large:py-area',
  head: 'large:min-h-[var(--solve-room)]',
};

/**
 * A drill's screen on a large window in one column (the `stack` variant: a
 * tablet or an iPhone Duo's inner screen held upright, a window on its side
 * tall enough for a large cube under the scramble), as on a phone, in the large
 * window's sizes: the set of the room at the top, the cube and the line at its
 * foot centred in the window's height (`frame`); the room a fixed height
 * (`head`); the cube as large as the window lets it be (`cube`). They take a
 * zoom of their own (`fit` "set", no padding at the foot: the page's is under
 * it), as large as their parts fit in what the cube leaves of the window; the
 * room at the top (--solve-room) is what their head needs and the line at the
 * foot (--solve-tail) what goes in it.
 */
const STACKED = {
  frame: 'stack:[zoom:var(--solve-zoom)] stack:max-w-none stack:px-0 stack:min-h-[var(--solve-frame-in)] stack:border-transparent stack:bg-transparent stack:pt-[var(--solve-top-in)] stack:pb-0',
  head: 'stack:min-h-[var(--solve-room)]',
  place: 'stack:flex-none',
  cube: 'stack:size-[var(--solve-cube-in)]',
  tail: 'stack:h-[var(--solve-tail)]',
};

/** On a large window, a drill's controls (ScrambleHead's `toolbar`) are as wide as the panel under them. */
const TOOLBAR_WIDTH = 'large:max-w-[var(--solve-column-in,none)]';

/**
 * A drill's screen on a landscape window too low for a large cube in one
 * column (the `side` variant, globals.css: a phone on its side, an iPhone Duo's
 * inner screen on its side, a low desktop window): in two columns, the cube on
 * the left and the head and the line at its foot on the right, so the cube
 * takes the frame's whole height rather than what the scramble leaves under it.
 * The frame is as tall as the room under the header; the cube as tall as the
 * frame inside its padding and border, no more than half its width less the
 * gap (--beside-cube, globals.css). On a tall wide window the frame has no card
 * and grows by its zoom (`frameLarge`), the right column with it, and the
 * sizes, worked out in screen pixels, are divided by it.
 */
const BESIDE = {
  frame: 'side:max-w-6xl side:grid side:grid-cols-[auto_minmax(0,1fr)] side:grid-rows-[minmax(0,1fr)_auto] side:gap-x-area side:gap-y-0 side:items-stretch side:min-h-[calc(var(--beside-under)/var(--solve-zoom))]',
  frameLarge: 'side:tall-wide:[zoom:var(--solve-zoom)] side:tall-wide:border-transparent side:tall-wide:bg-transparent',
  head: 'side:relative side:col-start-2 side:row-start-1 side:min-h-0',
  place: 'side:col-start-1 side:row-start-1 side:row-span-2 side:items-center',
  cube: 'side:size-[calc(var(--beside-cube)/var(--solve-zoom))]',
  tail: 'side:col-start-2 side:row-start-2',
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
 * A screen with nothing to press for a timer: what is on it (`head`, in the
 * room kept at the top), the 3D cube, one player (one WebGL context) for as
 * long as the screen is there (`cubeSize` hidden where it has none), and what
 * goes below it (with a cube, in a line kept for it). The drills on a smart
 * cube alone, a round's end and a practice with no case; a timer's frame is
 * TimerFrame (SolveTimer.tsx). On a large window, one with a cube takes a zoom
 * of its own, else a result's (globals.css).
 */
export function SolveFrame({ label, guide, head, cube, cubeSize, tail, className = '' }: {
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
}) {
  const scaled = useSolveScale();
  const aroundCube = cubeSize === 'large';
  const frame = aroundCube ? `${scaled ? STACKED.frame : ''} ${BESIDE.frame} ${scaled ? BESIDE.frameLarge : ''}` : scaled ? SCALED.frameResult : '';
  return (
    <section data-ui="SolveFrame" data-solve-guided={guide ? '' : undefined} data-solve-scaled={scaled || undefined} data-solve-columns={aroundCube || undefined} data-solve-fit={scaled ? (aroundCube ? 'set' : 'result') : undefined}
      aria-label={label}
      className={`${CARD} relative mx-auto flex w-full max-w-3xl flex-col items-center gap-area p-surface max-[375px]:p-part max-[360px]:p-item ${frame} ${className} ${aroundCube ? 'min-h-[var(--solve-page-room)]' : 'min-h-[calc(100svh-9rem)]'}`}
    >
      <div className={`flex w-full shrink-0 flex-col ${HEAD_ROOM} ${scaled ? (aroundCube ? STACKED.head : SCALED.head) : ''} ${aroundCube ? `${FILLED.over} ${BESIDE.head}` : ''}`}>
        {guide && <div data-ui="SolveFrame.guide" className={`mx-auto mb-part w-full ${scaled ? 'tall-wide:max-w-[var(--solve-column-in)]' : ''}`}>{guide}</div>}
        {head}
      </div>
      <div className={`${CUBE_PLACE[cubeSize]} ${aroundCube ? `${scaled ? STACKED.place : ''} ${BESIDE.place}` : ''}`}>
        <div className={`shrink-0 ${CUBE_SIZE[cubeSize]} ${aroundCube ? `${FILLED.cube} ${scaled ? STACKED.cube : ''} ${BESIDE.cube}` : 'overflow-hidden rounded-surface'}`}>{cube}</div>
      </div>
      {aroundCube ? <div className={`flex h-12 w-full shrink-0 items-center justify-center ${FILLED.over} ${scaled ? STACKED.tail : ''} ${BESIDE.tail}`}>{tail}</div> : tail}
    </section>
  );
}

/** Why the smart cube is not connected, when something went wrong; null otherwise. */
export function useCubeProblem(): string | null {
  const { t } = useT();
  const mounted = useMounted();
  const { problem, status } = useSmartCube();
  return mounted && problem && status !== 'connected' ? t(PROBLEM[problem]) : null;
}

/**
 * The line under a drill's scramble, its height kept whether or not there is
 * something to say, so nothing moves when there is: why the smart cube is not
 * connected (when something went wrong), else `children` (what the cube
 * needs before the scramble can be followed). Two lines at most; the whole
 * of a longer one is in its tooltip and in the smart cube dialog.
 */
export function StatusLine({ children }: { children?: ReactNode }) {
  const problem = useCubeProblem();
  const text = problem ?? children;
  return (
    <div data-ui="StatusLine" aria-live="polite" className="flex h-10 w-full items-center justify-center text-center text-read leading-5">
      {text && (
        <p role={problem ? 'alert' : undefined} title={typeof text === 'string' ? text : undefined}
          className={`line-clamp-2 ${problem ? NOTICE_TEXT : GUIDE}`}>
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
 * they are: before a solve, in a practice's setup and in a result's Scramble. With a cube (`done` not null) the moves turned are
 * dimmed and the next underlined (Tokens), drawn over the moves as written
 * so the lines break where they would without it. On a phone the moves stand
 * a little closer: a scramble as a rule in two lines from 360 px. In a timer's
 * frame `--moves`, their length, decides between one line and two (solve-timer.css).
 */
export function ScrambleMoves({ tokens, done = null, undo }: { tokens: readonly string[]; done?: number | null; undo?: string }) {
  return (
    <p data-ui="ScrambleMoves" data-moves={tokens.join(' ')} translate="no" style={{ '--moves': tokens.join(' ').length } as CSSProperties} className={`w-full text-center font-mono text-lead font-semibold leading-6 [word-spacing:-0.1em] text-balance sm:tracking-wide sm:[word-spacing:normal] break-words text-body ${MOVES_FLOOR}`}>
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

/**
 * The scramble in its panel (MovesPanel, named Scramble; with a cube
 * elsewhere, the turns to it, an (i) after the name saying so), its controls
 * beside the name (`action`); a practice's setup in one named Setup. In a
 * timer's frame (TimerFrame) the panel alone. In a drill's SolveFrame its
 * controls in a row of their own above it (`toolbar`, `lead` at the left) and
 * the status line under it, and no panel without a scramble to make
 * (`scramble` undefined). Every part keeps its place before the page knows what
 * goes in it (the controls come in the browser, the scramble from its worker).
 */
export function ScrambleHead({ toolbar, action, lead, scramble, failed = false, tokens, done, undo, rerouted = false, status, lines = 2, title, foot }: {
  /** Controls in a row above the panel. */
  toolbar?: ReactNode;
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
  title?: ReactNode;
  /** A line in the panel under the moves (a drill's colour or slot). */
  foot?: ReactNode;
}) {
  const { t } = useT();
  const framed = useContext(CubeSlotContext) !== null;
  // On a tall wide window, a drill's panel as wide as the column the cube is in (SolveScale), and the controls over it (TOOLBAR_WIDTH).
  const scaled = useSolveScale();
  // A route from where the cube is keeps the panel's name, its (i) saying what the turns are.
  const name = rerouted && scramble ? (
    <>
      {title}
      <InfoTip help="solve.reroute" params={{ scramble }} />
    </>
  ) : title;
  const panel = scramble !== undefined && (
    <MovesPanel title={name} action={action !== undefined && <div className="flex min-h-8 shrink-0 items-center">{action}</div>}
      className={`mx-auto ${scaled && !framed ? 'tall-wide:max-w-[var(--solve-column-in)]' : ''}`}>
      <div data-ui="ScrambleHead.moves" aria-live="polite" className={`flex w-full flex-col justify-center ${MOVES_ROOM[lines]}`}>
        {scramble ? <ScrambleMoves tokens={tokens} done={done} undo={undo} /> : (
          failed ? <p className="text-center text-read text-secondary">{t('solve.scramble.failed')}</p>
            : <LoaderArea loader="size-6 text-[#43bd89]" label={t('solve.scramble.making')} />
        )}
      </div>
      {foot}
    </MovesPanel>
  );
  if (framed) return <div data-ui="ScrambleHead" className="w-full">{panel}</div>;
  return (
    <div data-ui="ScrambleHead" className="flex w-full flex-1 flex-col">
      {toolbar !== undefined && (
        <div className={`flex min-h-8 items-start justify-between gap-part ${scaled ? `mx-auto w-full ${TOOLBAR_WIDTH}` : ''}`}>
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
      {panel}
      <StatusLine>{status}</StatusLine>
      <div className="-mt-14 min-h-14 flex-1" />
    </div>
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

/**
 * Whether `box`, kept in view under the header, is held there:
 * the page is scrolled past where it would be, so what scrolls on passes
 * under it.
 */
function useHeld(box: RefObject<HTMLElement | null>): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const read = () => {
      const element = box.current;
      // Not while its screen is kept out of sight behind a page of its own.
      setHeld(!!element && element.getClientRects().length > 0 && window.scrollY > 0
        && getComputedStyle(element).position === 'sticky' && element.getBoundingClientRect().top <= parseFloat(getComputedStyle(element).top) + 0.5);
    };
    const frame = requestAnimationFrame(read);
    window.addEventListener('scroll', read, { passive: true });
    window.addEventListener('resize', read);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', read);
      window.removeEventListener('resize', read);
    };
  }, [box]);
  return held;
}

/**
 * Scrolls the page so the whole of `element` is in view, below the app
 * header (it stays at the top) and a little in from the edges: smoothly,
 * unless motion is reduced, and only as far as it takes. One kept in view
 * under the header is in view already.
 */
function bringIntoView(element: HTMLElement) {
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

/** A line along its foot, drawn over it so nothing moves when it comes, in the colour of the rules under the header. */
const HAIRLINE = "after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-zinc-200 after:content-[''] dark:after:bg-zinc-800";

/**
 * A cube solve from its scramble to its end, a move at a time, on the
 * frame's cube (CubeSlot): the scrambled cube first, held from the start as it was
 * solved (recordReplay), then each move played. The
 * buttons (and the arrow keys) step it, the cube resting between steps;
 * Play (ReplayControls, or a tap on the cube) plays the solve from where
 * it is (from the start at its end) at the pace it was made, each move
 * when it was made on the solve's clock (its turn cut to the time before
 * the next), so it ends as long after the first move as the solve took;
 * again, it pauses. Until it is first played, the cube hints at its first
 * turn. `children` (the time and the figures) come next, then
 * the stages (SolveStages), and the cube with its buttons stays in view
 * above them as the page scrolls (solve-timer.css). A stage pressed takes the
 * cube to where it began (the scrambled cube for the first, where the one
 * before ended for the others, a skipped one too), bringing the cube into
 * view where it is not kept there; that stage is then the one the cube is
 * in until it is stepped, and the stage of the last move made after.
 */
function ReplaySteps({ record, replay, crossPlay, after, children }: {
  record: SolveRecord;
  replay: SolveReplay;
  /** One of the shortest crosses on the cube in place of the solve, while it is on. */
  crossPlay?: CrossPlay;
  /** Under the stages (the shortest crosses). */
  after?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useT();
  const moves = useMemo(() => replay.moves.map((m) => m.move), [replay]);
  const stages = useMemo(() => modeRecordStages(record) ?? [], [record]);
  const { step, last, go: turnTo, guide } = useCubeSteps(replay.points, moves, true);
  const firstTurn = replay.moves[0]?.move ?? '';
  // The stage pressed, while the cube stays where it took it.
  const [picked, setPicked] = useState<SolveStage | null>(null);
  const stage = picked ?? (step > 0 ? replay.moves[step - 1].stage : null);
  // The cube's place, and its buttons in a box of their own under it (solve-timer.css).
  const box = useContext(CubeBoxContext);
  const buttons = useRef<HTMLDivElement | null>(null);
  const buttonsHeld = useHeld(buttons);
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
    if (box?.current) bringIntoView(box.current);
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
  // The big clock: the time recorded until the replay is first used, at rest at its
  // start and at its end, the solve's clock where the cube stands or running while it plays;
  // not for a time with a penalty, or a shortest cross on the cube (no times).
  const clockAt = times[step];
  const clock = useMemo<ReplayClockMode>(() => record.penalty || crossOn || !touched || (!liveOn && step >= last) ? { kind: 'final' }
    : liveOn ? { kind: 'run', origin: live!, speed: pace, ms: clockAt, held: heldPlace } : { kind: 'at', ms: clockAt, start: step === 0 ? 0 : null, held: heldPlace },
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
  const controls = <ReplayControls state={state} replay={replay} leadMs={PLAY_LEAD_MS} stages={stages} />;
  useSlotGuide(cubeGuide, playLive);
  return (
    <>
      <ReplayClockContext.Provider value={clock}>{children}</ReplayClockContext.Provider>
      <div data-ui="ReplayButtons" ref={buttons} className={`tc-replay ${buttonsHeld ? HAIRLINE : ''}`}>{controls}</div>
      <StagesArea after={after}>
        <SolveStages record={record} current={crossOn ? null : stage} onPick={pick} playing={crossOn ? null : playing} onPlay={play} made={made}
          optimal={optimalStages} onOptimal={openOptimal} optimalWaiting={optimalWaiting} optimalFewest={optimalFewest} />
      </StagesArea>
      {optimalOpen && optimalShown && optimalAnswer && (
        <StageOptimalDialog stage={optimalOpen} request={optimalShown} optimal={optimalAnswer} replay={replay}
          colours={stageColours[optimalOpen]} reading={optimalOpen === 'oll' || optimalOpen === 'pll' ? lastLayer[optimalOpen] : undefined}
          onClose={() => setOptimalOpen(null)} />
      )}
    </>
  );
}

/** A result with no replay, on the frame's cube. */
function SlotGuide({ guide }: { guide: CubeGuide | null }) {
  useSlotGuide(guide);
  return null;
}

/** The stages' place in the result, with what goes under them (`after`) when there is anything. */
function StagesArea({ after, children }: { after?: ReactNode; children: ReactNode }) {
  if (!after) return children;
  return (
    <div className="flex w-full flex-col items-center gap-area">
      {children}
      {after}
    </div>
  );
}

/**
 * What a solve's result has in the frame besides its scramble: the cube,
 * `children` (the time and the figures) and with a cube its stages
 * (SolveStages). A cube solve's cube steps through its moves to the end and
 * stays in view above its stages, which take it to where each began
 * (ReplaySteps). One with no moves to step through (timed by hand, or whose
 * turns do not replay to its stages) shows the cube as it was scrambled, with
 * no buttons, held as for the scramble; a solve timed by hand does not keep its
 * own, so it is held in `fallback` (the scramble orientation set).
 */
export function ResultBody({ record, fallback, children }: { record: SolveRecord; fallback: Frame; children: ReactNode }) {
  const replay = useMemo(() => recordReplay(record), [record]);
  const scrambled = useMemo(() => (replay ? null : recordScrambled(record, fallback)), [replay, record, fallback]);
  // A cross solve's shortest crosses, under its stages, played on its cube.
  const start = record.event === 'cross' ? (replay?.points[0] ?? scrambled) : null;
  // Grouped by the colour the solve made (as the scramble is held for one timed by hand: the bottom).
  const crosses = useOptimalCrosses(start, record.crossColour ?? (start ? FACE_COLOUR[start.frame.D] : 'white'));
  const crossPlay = useCrossPlay(start, crosses);
  // Played, the cube is brought into view where it is not kept there (a solve timed by hand).
  const cube = useContext(CubeBoxContext);
  const playCross = (index: number) => {
    crossPlay.toggle(index);
    if (cube?.current) bringIntoView(cube.current);
  };
  const optimal = start && <OptimalCrossPanel key={record.id} crosses={crosses} play={crossPlay} onPlay={playCross} />;
  const still: CubeGuide | null = crossPlay.guide ?? (scrambled && { state: scrambled.state, move: { frame: scrambled.frame, alg: '' } });
  return replay ? <ReplaySteps key={record.id} record={record} replay={replay} crossPlay={crossPlay} after={optimal}>{children}</ReplaySteps> : (
    <>
      <SlotGuide guide={still} />
      {children}
      <StagesArea after={optimal}>
        <SolveStages record={record} />
      </StagesArea>
    </>
  );
}
