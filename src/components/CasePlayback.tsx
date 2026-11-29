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

/** How long the cube rests on the end of an algorithm before the figure comes back. */
const END_HOLD_MS = 1200;

interface Live {
  indexer: Indexer | null;
  timestamp: number;
  /** The step shown, or being stepped to. */
  step: number;
  /** Stepped by hand: the step is where it was taken, not read from the timeline. */
  manual: boolean;
  /** A control was used: the cube stays when it ends. */
  touched: boolean;
  /** Playing through (not one move). */
  whole: boolean;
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
  if (!indexer) return;
  const count = indexer.numAnimatedLeaves();
  const to = Math.max(0, Math.min(count, wanted));
  const from = live.step;
  live.touched = true;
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

/** Pauses a play through, or plays on from where the cube stands (from the start again at the end). */
function playOrPause(player: PlayedPlayer, live: Live) {
  if (!live.indexer) return;
  live.touched = true;
  if (live.whole) {
    player.pause();
  } else {
    live.manual = false;
    player.tempoScale = 1;
    player.controller.animationController.play();
  }
}

/**
 * A case's 3D cube played and stepped: once `player` has read its
 * algorithm it begins as `begin` says, then its controls (StepButtons)
 * step it a move at a time, go to either end, or play and pause it; the
 * step shown and the number of moves are read from cubing.js's timeline.
 * A play through that no control touched calls `onEnd` a moment after it
 * ends (at once when there are no moves), for the figure to come back;
 * once a control is used, the cube stays until it is stopped.
 */
export function useCasePlayback(player: PlayedPlayer | null, begin: PlaybackStart, onEnd: () => void) {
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
    const state: Live = { indexer: null, timestamp: 0, step: 0, manual: false, touched: false, whole: false };
    live.current = state;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = (delay: number) => { timer ??= setTimeout(onEnd, delay); };
    const onIndexer = (indexer: Indexer) => {
      const fresh = !state.indexer;
      state.indexer = indexer;
      show({ last: indexer.numAnimatedLeaves() });
      if (!fresh) return;
      const start = first.current;
      if (start === 'play') {
        if (indexer.numAnimatedLeaves() === 0) end(0);
        else player.play();
      } else {
        stepTo(player, state, start, show);
      }
    };
    const onTimeline = ({ timestamp }: { timestamp: number }) => {
      state.timestamp = timestamp;
      if (state.manual || !state.indexer) return;
      state.step = madeAt(state.indexer, timestamp);
      show({ step: state.step });
    };
    const onPlaying = ({ playing, untilBoundary }: { playing: boolean; untilBoundary?: Boundary }) => {
      const whole = playing && untilBoundary !== 'move';
      // Only a stop after a play through counts (the first value told may be from before it).
      if (state.whole && !playing && !state.touched) {
        void model.detailedTimelineInfo.get().then((info) => { if (info.atEnd && !state.touched) end(END_HOLD_MS); });
      }
      state.whole = whole;
      show({ playing: whole });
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
  }, [player, onEnd, show]);

  const current = shown.player === player && player ? shown : REST;
  const go = (to: number) => {
    if (player && live.current) stepTo(player, live.current, to, show);
  };
  const toggle = () => {
    if (player && live.current) playOrPause(player, live.current);
  };
  return { ready: current !== REST, step: current.step, last: current.last, playing: current.playing, go, toggle };
}
