'use client';

import { useCallback, useEffect, useReducer, useRef } from 'react';
import { noteDiagnostic } from '@/lib/dev-mode/diagnostics';
import { drawsNothing, watchPlayer } from '@/lib/player-watch';
import { giveUpWebGL, showFlat } from '@/lib/webgl-fallback';

/** A component makes its player again at most this many times; after that a lost 3D drawing is made flat, and a record kept. */
const MAX_RENEWALS = 3;

/**
 * Making a cubing.js player again when it stays empty on screen (see
 * player-watch.ts). `generation` goes in the dependencies of the effect that
 * makes the player, and `watch(player)` (in that effect, its result returned
 * with the cleanup) starts the watch; a player found empty bumps the
 * generation, so the effect makes a new one. Developer mode keeps a record of
 * each, with `describe()` (what the player was showing).
 */
export function usePlayerWatch(name: string, describe: () => Record<string, unknown> = () => ({})) {
  const [generation, renew] = useReducer((n: number) => n + 1, 0);
  const renewals = useRef(0);
  // The players found empty since one was last seen drawn.
  const unseen = useRef(0);
  const describeRef = useRef(describe);
  useEffect(() => { describeRef.current = describe; });
  const watch = useCallback((player: HTMLElement) => watchPlayer(player, (reason) => {
    renewals.current += 1;
    unseen.current += 1;
    const renewing = renewals.current <= MAX_RENEWALS;
    noteDiagnostic(renewing ? 'cube-redrawn' : 'cube-still-blank', { component: name, reason, renewal: renewals.current, ...describeRef.current() });
    if (renewing) renew();
    // WebGL that keeps losing this cube's drawing (its context gone, or the one later cubes share).
    else if (reason === 'context-lost' || reason === 'canvas-empty') {
      const neverSeen = unseen.current > MAX_RENEWALS;
      // Once flat: where that cannot be loaded, the next cube tries WebGL again.
      showFlat(player, () => {
        if (neverSeen) void drawsNothing(player).then((nothing) => { if (nothing) giveUpWebGL(); }, () => {});
      });
    }
  }, () => { unseen.current = 0; }), [name]);
  return { generation, watch };
}
