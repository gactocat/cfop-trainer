'use client';

import { useEffect } from 'react';

/** The case's figure on its page, at rest or played: as large as fits a phone with Practice in view. */
export const CASE_CUBE = 'size-64 sm:size-72';

/** What of cubing.js's player a playback uses (its model's own listeners). */
interface TwistyProp<T> {
  addFreshListener(listener: (value: T) => void): void;
  removeFreshListener(listener: (value: T) => void): void;
}
export type PlayedPlayer = HTMLElement & {
  play(): void;
  experimentalModel: {
    indexer: TwistyProp<{ numAnimatedLeaves(): number }>;
    playingInfo: TwistyProp<{ playing: boolean }>;
  };
};

/** How long the cube rests on the end of an algorithm before the figure comes back. */
const END_HOLD_MS = 1200;

/**
 * Plays a player's algorithm through once it has read it, and calls
 * `onEnd` a moment after it has stopped (or at once when it has no moves).
 * Nothing of the playback is React state: the end is only told.
 */
export function usePlayThrough(player: PlayedPlayer | null, onEnd: () => void) {
  useEffect(() => {
    if (!player) return;
    const model = player.experimentalModel;
    let started = false;
    let moving = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = (delay: number) => { timer ??= setTimeout(onEnd, delay); };
    const onIndexer = (indexer: { numAnimatedLeaves(): number }) => {
      if (started) return;
      if (indexer.numAnimatedLeaves() === 0) return end(0);
      started = true;
      player.play();
    };
    const onPlaying = ({ playing }: { playing: boolean }) => {
      // Only a stop after the start counts (the first value told may be from before it).
      if (playing) moving = true;
      else if (moving) end(END_HOLD_MS);
    };
    model.indexer.addFreshListener(onIndexer);
    model.playingInfo.addFreshListener(onPlaying);
    return () => {
      clearTimeout(timer);
      model.indexer.removeFreshListener(onIndexer);
      model.playingInfo.removeFreshListener(onPlaying);
    };
  }, [player, onEnd]);
}
