'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** The case's figure on its page, at rest or played: as large as fits a phone with Practice in view. */
export const CASE_CUBE = 'size-64 sm:size-72';

/** What of cubing.js's player a playback uses (its model's own props and its animation controller). */
interface TwistyProp<T> {
  get(): Promise<T>;
  addFreshListener(listener: (value: T) => void): void;
  removeFreshListener(listener: (value: T) => void): void;
}
interface Indexer {
  numAnimatedLeaves(): number;
  indexToMoveStartTimestamp(index: number): number;
  moveDuration(index: number): number;
}
type Boundary = 'move' | 'entire-timeline';
export type PlayedPlayer = HTMLElement & {
  play(): void;
  pause(): void;
  tempoScale: number;
  controller: {
    animationController: {
      play(options?: { direction?: 1 | -1; untilBoundary?: Boundary; autoSkipToOtherEndIfStartingAtBoundary?: boolean }): void;
    };
  };
  experimentalModel: {
    indexer: TwistyProp<Indexer>;
    playingInfo: TwistyProp<{ playing: boolean; untilBoundary?: Boundary }>;
    detailedTimelineInfo: TwistyProp<{ timestamp: number; atEnd: boolean }>;
    timestampRequest: { set(timestamp: number | 'start' | 'end'): void };
  };
};

/** How a playback begins once its player has read the algorithm: played through, or gone to a step (moves made). */
export type PlaybackStart = 'play' | number;

/** A move stepped by hand turns this much faster than one played through (cubing.js's tempo, 1), as a step should. */
const STEP_TEMPO = 2.5;

interface Live {
  player: PlayedPlayer;
  indexer: Indexer | null;
  timestamp: number;
  /** The step shown, or being stepped to. */
  step: number;
  /** Stepped by hand: the step is where it was taken, not read from the timeline. */
  manual: boolean;
  /** Playing through (not one move). */
  whole: boolean;
  /** Asked to play through, until it does: what is told meanwhile is from before it. */
  starting: boolean;
  /** A step asked for while `starting`: taken once it plays. */
  asked: number | null;
}

interface Shown { player: PlayedPlayer | null; step: number; last: number; playing: boolean }
const REST: Shown = { player: null, step: 0, last: 0, playing: false };

/** The moves fully made at `timestamp`. */
function madeAt(indexer: Indexer, timestamp: number): number {
  const count = indexer.numAnimatedLeaves();
  let made = 0;
  while (made < count && indexer.indexToMoveStartTimestamp(made) + indexer.moveDuration(made) <= timestamp + 1e-6) made++;
  return made;
}

/**
 * A step to the next move or the one before is played to its end (from
 * where the cube stands when it is in that move already, so a press while
 * playing finishes the move turning), any other is gone to at once; either
 * pauses a play through.
 */
function stepTo(player: PlayedPlayer, live: Live, wanted: number, show: (patch: Partial<Shown>) => void) {
  const indexer = live.indexer;
  // cubing.js begins a play a moment after it is asked to, whatever was paused meanwhile.
  if (!indexer) return;
  if (live.starting) { live.asked = wanted; return; }
  const count = indexer.numAnimatedLeaves();
  const to = Math.max(0, Math.min(count, wanted));
  const from = live.step;
  if (to === from && !live.whole) return;
  player.pause();
  player.tempoScale = STEP_TEMPO;
  live.manual = true;
  live.step = to;
  show({ step: to });
  const at = live.timestamp;
  const start = (i: number) => indexer.indexToMoveStartTimestamp(i);
  const end = (i: number) => start(i) + indexer.moveDuration(i);
  const request = player.experimentalModel.timestampRequest;
  const animation = player.controller.animationController;
  if (to === from + 1) {
    if (!(at >= start(from) && at < end(from))) request.set(start(from));
    animation.play({ direction: 1, untilBoundary: 'move', autoSkipToOtherEndIfStartingAtBoundary: false });
  } else if (to === from - 1) {
    if (!(at > start(to) && at <= end(to))) request.set(end(to));
    animation.play({ direction: -1, untilBoundary: 'move', autoSkipToOtherEndIfStartingAtBoundary: false });
  } else {
    request.set(to === 0 ? 'start' : to === count ? 'end' : start(to));
  }
}

/**
 * Pauses a play through, or plays on from where the cube stands (from the
 * start again at the end). A play about to begin is stopped only by a press
 * on the pause (`offered`): the button offers a play until it is drawn so.
 */
function playOrPause(player: PlayedPlayer, live: Live, offered: 'play' | 'pause') {
  if (!live.indexer) return;
  if (live.starting) {
    live.asked = offered === 'pause' ? live.step : null;
  } else if (live.whole) {
    player.pause();
  } else {
    live.manual = false;
    player.tempoScale = 1;
    player.controller.animationController.play();
  }
}

/** Plays the algorithm through from its first move, wherever the cube stands. */
function playFromStart(player: PlayedPlayer, live: Live) {
  if (!live.indexer) return;
  player.pause();
  live.manual = false;
  live.starting = true;
  live.asked = null;
  live.step = 0;
  player.tempoScale = 1;
  player.experimentalModel.timestampRequest.set('start');
  player.controller.animationController.play({ direction: 1, autoSkipToOtherEndIfStartingAtBoundary: false });
}

/**
 * A case's 3D cube played and stepped: once `player` has read its
 * algorithm it begins as `begin` says, then its controls (StepButtons)
 * step it a move at a time, go to either end, or play and pause it; the
 * step shown and the number of moves are read from cubing.js's timeline.
 * The cube stays where it ends or is stopped. `onStand` is told how it
 * stands as it changes (playing through, or at rest on a step), as the
 * `begin` a player made again for it (scrolled away and back) is to start
 * from. An algorithm with no moves calls `onEmpty`.
 *
 * `go` and `toggle` go by how the cube is now (`live`), not by what was last
 * drawn: between its algorithm being read and the page showing it, a busy
 * device takes long enough for a press.
 */
export function useCasePlayback(player: PlayedPlayer | null, begin: PlaybackStart, onStand: (begin: PlaybackStart) => void, onEmpty: () => void) {
  const [shown, setShown] = useState<Shown>(REST);
  const live = useRef<Live | null>(null);
  // Read when the player is ready, so a new value does not make a new playback.
  const first = useRef(begin);
  useEffect(() => { first.current = begin; });
  const show = useCallback((patch: Partial<Shown>) => {
    setShown((value) => {
      const base = value.player === player ? value : { ...REST, player };
      return (Object.keys(patch) as (keyof Shown)[]).every((key) => base[key] === patch[key]) ? value : { ...base, ...patch };
    });
  }, [player]);

  useEffect(() => {
    if (!player) return;
    const model = player.experimentalModel;
    const state: Live = { player, indexer: null, timestamp: 0, step: 0, manual: false, whole: false, starting: false, asked: null };
    live.current = state;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onIndexer = (indexer: Indexer) => {
      const fresh = !state.indexer;
      state.indexer = indexer;
      const last = indexer.numAnimatedLeaves();
      // Told again (its puzzle read later), it is only counted again: a play about to begin still is.
      if (!fresh) { show({ last }); return; }
      const start = first.current;
      state.starting = start === 'play' && last > 0;
      show(state.starting ? { last, playing: true } : { last });
      if (start !== 'play') stepTo(player, state, start, show);
      else if (last > 0) player.play();
      else timer = setTimeout(onEmpty, 0);
    };
    const onTimeline = ({ timestamp }: { timestamp: number }) => {
      state.timestamp = timestamp;
      if (state.manual || !state.indexer) return;
      state.step = madeAt(state.indexer, timestamp);
      show({ step: state.step });
      // The last of the timeline may be told after the stop.
      if (!state.whole && !state.starting) onStand(state.step);
    };
    const onPlaying = ({ playing, untilBoundary }: { playing: boolean; untilBoundary?: Boundary }) => {
      const whole = playing && untilBoundary !== 'move';
      if (state.starting && !playing) return;
      state.starting = false;
      state.whole = whole;
      show({ playing: whole });
      if (whole && state.asked !== null) {
        const to = state.asked;
        state.asked = null;
        stepTo(player, state, to, show);
        onStand(state.step);
        return;
      }
      if (state.indexer) onStand(whole ? 'play' : state.step);
    };
    model.indexer.addFreshListener(onIndexer);
    model.detailedTimelineInfo.addFreshListener(onTimeline);
    model.playingInfo.addFreshListener(onPlaying);
    return () => {
      clearTimeout(timer);
      model.indexer.removeFreshListener(onIndexer);
      model.detailedTimelineInfo.removeFreshListener(onTimeline);
      model.playingInfo.removeFreshListener(onPlaying);
      if (live.current === state) live.current = null;
    };
  }, [player, onStand, onEmpty, show]);

  const current = shown.player === player && player ? shown : REST;
  // No cube yet, or its algorithm not read yet: it begins so once it is.
  const beginAs = (to: PlaybackStart) => {
    first.current = to;
    onStand(to);
  };
  const go = (to: number) => {
    const now = live.current;
    if (!now?.indexer) return beginAs(to);
    stepTo(now.player, now, to, show);
    onStand(now.step);
  };
  const toggle = () => {
    const now = live.current;
    if (!now?.indexer) return beginAs('play');
    playOrPause(now.player, now, current.playing ? 'pause' : 'play');
  };
  const replay = () => {
    const now = live.current;
    if (now) playFromStart(now.player, now);
  };
  return { ready: current !== REST, step: current.step, last: current.last, playing: current.playing, go, toggle, replay };
}
