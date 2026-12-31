'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { HIDDEN_SIDE_ROWS, showHiddenTopRows } from '@/lib/hidden-top-rows';
import { usePlayerWatch } from '@/hooks/usePlayerWatch';
import { followView, type OrbitModel } from '@/lib/cube-view';
import { drawOnPage, loadRecolouredTwisty, recolour3DPlayer, warmCube3D } from '@/lib/cube-colors';
import { f2lStickeringMask } from '@/lib/f2l-stickering-mask';
import { ollStickeringMask } from '@/lib/oll-stickering-mask';
import { stageStickeringMask, type StageFocus } from '@/lib/stage-stickering-mask';
import { FACES, stateEquals, type CubeState } from '@/lib/smart-cube/cube-state';
import {
  completionStart,
  cubingTransformationData,
  guideHint,
  moveTimeAt,
  turnBetween,
  type NextMove,
} from '@/lib/smart-cube/guide-cube';
import { frameRotation, lastLayerFace, userNotation, type CubeHolding, type Frame } from '@/lib/smart-cube/holding';
import type { TrainerPractice } from '@/lib/smart-cube/trainer-session';

type PlayerElement = HTMLElement & {
  experimentalAddMove(move: string): void;
  experimentalStickeringMaskOrbits: unknown;
  experimentalModel: {
    setupTransformation: { set(transformation: unknown): void };
    timeRange: { get(): Promise<{ start: number; end: number }> };
    timestampRequest: { set(timestamp: number): void };
    twistySceneModel: OrbitModel;
  };
  jumpToStart(options?: { flash: boolean }): void;
  play(): void;
  pause(): void;
};

/** A guided setup or scramble: the cube as it is now, held as in the guide, and the move to show turning. */
export interface CubeGuide {
  state: CubeState;
  move: NextMove;
  /**
   * The move that led here from `from` (the state shown before), in the
   * notation of how the cube was held then (rotations may lead it): played
   * to its end like a turn made on the cube. Read from the two states when
   * not given, which finds one face turn only (not a slice, which turns two).
   * `ms`: the most a single turn may take (a solve played at its own pace,
   * the next turn soon after); for whole-cube rotations alone, how long
   * they take.
   */
  made?: { from: CubeState; alg: string; ms?: number };
  /** The move shown as an invitation, not an instruction: slower, a little way and back, long rests between. */
  calm?: boolean;
}

// PLL shows every colour. cubing.js only repaints the pieces a mask lists, so
// this lists them all rather than passing no mask.
const allRegular = (pieces: number, facelets: number) => ({
  pieces: Array.from({ length: pieces }, () => ({ facelets: Array<string>(facelets).fill('regular') })),
});
const FULL_COLOUR_MASK = { orbits: { CORNERS: allRegular(8, 3), EDGES: allRegular(12, 2), CENTERS: allRegular(6, 4) } };

/** The guide's move turns at this speed (cubing.js's is 1), then rests before it starts again. */
const GUIDE_TEMPO = 0.8;
const REST_BEFORE_MS = 500;
const REST_AFTER_MS = 900;
/** A calm hint turns a third of the way, this slowly each way, then rests this long. */
const CALM_SHARE = 1 / 3;
const CALM_TURN_MS = 1100;
const CALM_REST_MS = 2400;
/**
 * A turn made on the cube plays to its end in this long (a half turn half
 * as long again), less from where the hint stood but never under half, so
 * it reads as a turn; the next turn cuts it short.
 */
const COMPLETE_MS = 240;

/**
 * How a cube fills its box where the box asks for it (`--cube-fill: 1`:
 * SolveFrame's screens around the cube).
 * cubing.js frames the cube with room to spare for any turn and any drag:
 * drawn in its box, a cube at rest takes about 68% of its width and 76% of
 * its height, and a layer turning at a guide's hint reaches 2.5% from its
 * edge. The camera is kept, since that room is what keeps a turn whole; the
 * player is drawn larger than the box instead (by `grow`), centred on what
 * it shows (`dx`, `dy`, shares of the player's size), so the cube at rest
 * takes about 92% of the box's height and a turn spills past the box into
 * the gaps round it, never past the player's edge. Measured on the player,
 * as shares of it: a solve's cube (margins left 15%, right 17%, top 14%,
 * bottom 10%) sits 1.85% low; a practice's with its floating stickers
 * (left 2.7%, right 11.5%, top 9.5%, bottom 10.3%) 4.4% left. A practice's
 * without them (`hiddenRows` false, its result) is a solve's.
 */
const FILL = {
  solve: { grow: 0.21, dx: 0, dy: -0.0185 },
  practice: { grow: 0.14, dx: 0.044, dy: 0 },
} as const;
/** A turn kept short to keep up with a solve's pace still takes this long, so it reads as a turn. */
const MIN_TURN_MS = 50;

const smoothStep = (u: number) => u * u * (3 - 2 * u);

/** Calls `frame` with 0 to 1 over `ms` (one call a frame); false when cancelled first. */
function animate(ms: number, frame: (u: number) => void, cancelled: () => boolean): Promise<boolean> {
  return new Promise((resolve) => {
    const start = performance.now();
    const tick = () => {
      if (cancelled()) return resolve(false);
      const u = ms <= 0 ? 1 : Math.min(1, (performance.now() - start) / ms);
      frame(u);
      if (u < 1) requestAnimationFrame(tick);
      else resolve(true);
    };
    tick();
  });
}
const sleep = (ms: number, cancelled: () => boolean) => new Promise<boolean>((resolve) => setTimeout(() => resolve(!cancelled()), ms));

type ShowState = (state: CubeState, frame: Frame) => unknown;
let showStateLoad: Promise<ShowState> | null = null;
/** The state as cubing.js shows it, held in `frame`. */
function loadShowState(): Promise<ShowState> {
  showStateLoad ??= Promise.all([import('cubing/kpuzzle'), import('cubing/puzzles')]).then(async ([{ KTransformation }, { cube3x3x3 }]) => {
    const kpuzzle = await cube3x3x3.kpuzzle();
    return (state: CubeState, frame: Frame) => new KTransformation(kpuzzle, cubingTransformationData(state)).applyAlg(frameRotation(frame));
  });
  return showStateLoad;
}

function applyMask(element: PlayerElement, mask: object) {
  element.experimentalStickeringMaskOrbits = mask;
}

// The smart cube's virtual cube: one twisty-player (one WebGL context) that
// stays mounted while a trainer moves between its screens. Like the case
// views, it greys what the practice ignores: the last layer for F2L, all but
// the top colour for OLL, nothing for PLL or a solve. An OLL or PLL
// practice's cube also shows the top rows of the back and left faces beside
// it (showHiddenTopRows).
//
// With a guide (a setup or scramble being turned on the cube, or the cube as
// it is while solving), it shows the cube's own state, held as the guide has
// it, and turns the next move part of the way over and over: a rest, a
// quarter turn to about 45° (a half turn to about 135°), a rest, back to the
// start. A turn made on the cube is played to its end, from where the hint
// stood when it was that move, before the next hint; a turn that comes while
// one plays cuts it short, so nothing falls behind. Otherwise a new case or
// a reset (`resetKey`) jumps to `setupAlg + moves`, and each new move is
// appended so the player animates it.
export function VirtualCube({ practice, holding, setupAlg = '', moves = [], resetKey = 0, guide = null, still = false, view, wholeSides = false, hiddenRows = true, focus = null, className }: {
  /** Null: every colour (a solve from a scramble). */
  practice: TrainerPractice | null;
  holding: CubeHolding | null;
  setupAlg?: string;
  moves?: string[];
  resetKey?: number;
  guide?: CubeGuide | null;
  /** Not turned by dragging: where a press on the screen does something else (the solve's timer). Turned still again, it goes back to its own view. */
  still?: boolean;
  /** A timer's screen (TimerFrame): a view turned by dragging goes back to the standard one, smoothly, as this changes and as the cube is made still. */
  view?: string;
  /** Float the back and left faces whole, not only their top rows: an F2L slot elsewhere than front-right. */
  wholeSides?: boolean;
  /** A practice's hidden top rows floated beside the cube; off where the case is drawn beside it already (a practice's result). */
  hiddenRows?: boolean;
  /** A solve's stage: only its pieces in colour, the rest grey (a stage's fewest moves). */
  focus?: StageFocus | null;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  // Stickering follows pieces: the last layer is cubing.js's D layer with
  // yellow on top and its U layer with white on top.
  const mask = useMemo(() => {
    if (practice === null && focus) return stageStickeringMask(focus);
    if (practice === null || practice === 'pll' || holding === null) return FULL_COLOUR_MASK;
    const ll = lastLayerFace(holding);
    return practice === 'f2l' ? f2lStickeringMask(ll) : ollStickeringMask(ll);
  }, [practice, holding, focus]);
  const [player, setPlayer] = useState<PlayerElement | null>(null);
  const applied = useRef<{ key: number; setup: string; moves: readonly string[] } | null>(null);
  // The guide's state on screen (the end of any turn playing) and how far its hint has turned.
  const shown = useRef<{ state: CubeState; frame: Frame } | null>(null);
  const hint = useRef<{ alg: string; share: number } | null>(null);
  // A player that stays empty on screen is made again (usePlayerWatch).
  const { generation, watch } = usePlayerWatch('VirtualCube', () => ({
    practice, holding, setupAlg, moves: moves.length, resetKey, guide: guide !== null,
  }));

  useEffect(() => {
    let cancelled = false;
    let element: PlayerElement | null = null;
    let unwatch = () => {};
    let unguard = () => {};
    warmCube3D();
    loadRecolouredTwisty().then(() => {
      const host = hostRef.current;
      if (cancelled || !host) return;
      element = document.createElement('twisty-player') as PlayerElement;
      element.setAttribute('puzzle', '3x3x3');
      element.setAttribute('control-panel', 'none');
      element.setAttribute('back-view', 'none');
      if (still) element.setAttribute('experimental-drag-input', 'none');
      // The box's size, or larger by the fill its box asks for (FILL, the host's custom properties).
      element.style.position = 'absolute';
      element.style.width = 'calc(var(--cube-zoom, 1) * 100%)';
      element.style.height = 'calc(var(--cube-zoom, 1) * 100%)';
      element.style.left = 'calc(50% - var(--cube-zoom, 1) * 50% + var(--cube-zoom, 1) * var(--cube-dx, 0) * 100%)';
      element.style.top = 'calc(50% - var(--cube-zoom, 1) * 50% + var(--cube-zoom, 1) * var(--cube-dy, 0) * 100%)';
      const made = element;
      unwatch = drawOnPage(made, { kind: 'virtual' });
      host.appendChild(element);
      void recolour3DPlayer(element as unknown as import('cubing/twisty').TwistyPlayer);
      applied.current = null;
      shown.current = null;
      hint.current = null;
      unguard = watch(element);
      setPlayer(element);
    });
    return () => {
      cancelled = true;
      unwatch();
      unguard();
      element?.remove();
    };
    // Created once (again only when found empty); a change of `still` is followed below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generation]);

  // The solve's player stays for its result, where it is turned by dragging.
  const stillNow = useRef(still);
  const kept = useRef<ReturnType<typeof followView> | null>(null);
  const follows = view !== undefined;
  useEffect(() => {
    if (!player || !follows) return;
    const following = followView(hostRef.current!, player.experimentalModel.twistySceneModel);
    kept.current = following;
    return () => { following.stop(); kept.current = null; };
  }, [player, follows]);
  useEffect(() => { kept.current?.back(); }, [view]);
  useEffect(() => {
    if (!player || stillNow.current === still) return;
    stillNow.current = still;
    player.setAttribute('experimental-drag-input', still ? 'none' : 'auto');
    if (still && kept.current) kept.current.back();
    else if (still) player.experimentalModel.twistySceneModel.orbitCoordinatesRequest.set('auto');
  }, [player, still]);

  // An OLL or PLL practice shows an algorithm's case, and with it the hidden
  // top rows; an F2L practice floats the back and left faces whole for a
  // slot at the back or left, and nothing for one in front (the last layer's
  // stickers are grey). A solve shows no hidden sticker.
  const rows = practice !== null && hiddenRows && (practice !== 'f2l' || wholeSides);
  useEffect(() => {
    if (!player) return;
    if (rows) return showHiddenTopRows(player, mask, wholeSides ? HIDDEN_SIDE_ROWS : []);
    player.setAttribute('hint-facelets', 'none');
    applyMask(player, mask);
  }, [player, mask, rows, wholeSides]);

  // Moves and setups, when there is no guide.
  useEffect(() => {
    if (!player || guide) return;
    shown.current = null;
    hint.current = null;
    const last = applied.current;
    const fresh = !last || last.key !== resetKey || last.setup !== setupAlg;
    let kept = 0;
    while (!fresh && kept < last.moves.length && kept < moves.length && last.moves[kept] === moves[kept]) kept++;
    if (fresh || kept < last.moves.length) {
      // Jump to the moves kept; those after them are played. A move shown can
      // change: a quarter turn becomes the slice it began once the other face
      // turns, and then the slice is played from where the quarter started.
      const shown = fresh || moves.length <= kept ? moves.length : kept;
      player.experimentalModel.setupTransformation.set(null);
      player.setAttribute('tempo-scale', '1');
      player.setAttribute('experimental-setup-alg', [setupAlg, ...moves.slice(0, shown)].join(' ').trim());
      player.setAttribute('alg', '');
      for (const move of moves.slice(shown)) player.experimentalAddMove(move);
    } else {
      for (const move of moves.slice(kept)) player.experimentalAddMove(move);
    }
    applied.current = { key: resetKey, setup: setupAlg, moves };
  }, [player, guide, setupAlg, moves, resetKey]);

  // The guide: the cube's state, turned to how it is held, the turn just
  // made played to its end, and the next move turned part of the way over
  // and over.
  const state = guide?.state ?? null;
  const frame = guide?.move.frame ?? null;
  const next = guide?.move.alg ?? '';
  const made = guide?.made ?? null;
  const calm = !!guide?.calm;
  // Keyed by content: a new object for the same cube (a state report, a
  // view made again) must not start the hint over.
  const stateKey = state && [state.cp, state.co, state.ep, state.eo].join('|');
  const frameKey = frame && FACES.map((face) => frame[face]).join('');
  useEffect(() => {
    if (!player || !state || !frame) return;
    applied.current = null;
    let cancelled = false;
    const stopped = () => cancelled;
    const model = player.experimentalModel;
    const at = (timestamp: number) => model.timestampRequest.set(timestamp);
    const showAt = async (setup: unknown, alg: string) => {
      player.pause();
      model.setupTransformation.set(setup);
      player.setAttribute('tempo-scale', String(GUIDE_TEMPO));
      player.setAttribute('alg', alg);
      const range = await model.timeRange.get();
      at(range.start);
      return range;
    };
    void loadShowState().then(async (showState) => {
      if (cancelled) return;
      const before = shown.current;
      shown.current = { state, frame };
      const turn = before && !stateEquals(before.state, state) ? turnBetween(before.state, state) : null;
      const move = before && made && stateEquals(before.state, made.from) ? made.alg
        : before && turn ? userNotation(before.frame, turn.face, turn.amount) : null;
      if (before && move) {
        // The turn just made, from where its hint stood to the end.
        const from = completionStart(hint.current, move);
        hint.current = null;
        const { start, end } = await showAt(showState(before.state, before.frame), move);
        if (cancelled) return;
        // A rotation before the move (a replay turning the cube over from its
        // scramble's holding) plays in turn, each at a turn's pace.
        const tokens = move.split(/\s+/).filter(Boolean);
        const full = tokens.reduce((sum, token) => sum + COMPLETE_MS * (/2'?$/.test(token) ? 1.5 : 1), 0) * Math.max(0.5, 1 - from);
        // A whole-cube rotation alone (a replay turned back at its end) takes the time it is given.
        const turnOver = tokens.every((token) => /^[xyz]/.test(token));
        const ms = turnOver && made?.ms !== undefined ? made.ms
          : tokens.length === 1 && made?.ms !== undefined ? Math.min(full, Math.max(MIN_TURN_MS, made.ms)) : full;
        const done = await animate(ms, tokens.length > 1
          ? (u) => at(start + u * (end - start))
          : (u) => at(start + moveTimeAt(from + (1 - from) * smoothStep(u)) * (end - start)), stopped);
        if (!done) return;
      }
      const { start, end } = await showAt(showState(state, frame), next);
      hint.current = null;
      const stop = guideHint(next);
      if (cancelled || !stop) return;
      if (calm) {
        // Its last move only, a little way over and back again, slowly.
        const begin = Math.max(start, end - stop.lastDuration);
        const turnTo = (from: number, to: number) => animate(CALM_TURN_MS, (u) => {
          const share = from + (to - from) * smoothStep(u);
          hint.current = { alg: next, share };
          at(begin + moveTimeAt(share) * stop.lastDuration);
        }, stopped);
        at(begin);
        for (;;) {
          if (!await sleep(CALM_REST_MS, stopped) || !await turnTo(0, CALM_SHARE) || !await sleep(300, stopped) || !await turnTo(CALM_SHARE, 0)) return;
        }
      }
      // Rotations before the move in full, then the move part of the way, eased in and out.
      const lastStart = Math.max(start, end - stop.lastDuration);
      for (;;) {
        at(start);
        hint.current = { alg: next, share: 0 };
        if (!await sleep(REST_BEFORE_MS, stopped)) return;
        if (lastStart > start && !await animate((lastStart - start) / GUIDE_TEMPO, (u) => at(start + u * (lastStart - start)), stopped)) return;
        const turning = (stop.lastDuration * stop.share) / GUIDE_TEMPO;
        const turned = await animate(turning, (u) => {
          const share = stop.share * smoothStep(u);
          hint.current = { alg: next, share };
          at(lastStart + moveTimeAt(share) * stop.lastDuration);
        }, stopped);
        if (!turned || !await sleep(REST_AFTER_MS, stopped)) return;
      }
    });
    return () => { cancelled = true; };
    // `made` goes with the state it leads to; state and frame by their keys.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, stateKey, frameKey, next, calm]);

  const fill = FILL[practice === null || !hiddenRows ? 'solve' : 'practice'];
  const fillStyle = {
    '--cube-zoom': `calc(1 + var(--cube-fill, 0) * ${fill.grow})`,
    '--cube-dx': `calc(var(--cube-fill, 0) * ${fill.dx})`,
    '--cube-dy': `calc(var(--cube-fill, 0) * ${fill.dy})`,
  } as CSSProperties;
  return <div data-ui="VirtualCube" ref={hostRef} style={fillStyle} className={`relative ${className ?? ''}`} />;
}
