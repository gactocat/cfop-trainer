'use client';

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useCubeLook } from '@/hooks/useCubeLook';
import { usePlayerWatch } from '@/hooks/usePlayerWatch';
import { useAufDisplay, useF2LSlot } from '@/hooks/usePracticeSettings';
import { useT } from '@/hooks/useT';
import { aufToMove, combineAuf, invertAuf, prefixAuf } from '@/lib/f2l-auf';
import { showHiddenTopRows } from '@/lib/hidden-top-rows';
import { drawOnPage, loadRecolouredTwisty, recolour3DPlayer } from '@/lib/cube-colors';
import { F2L_STICKERING_MASK } from '@/lib/f2l-stickering-mask';
import { colourRotation } from '@/lib/f2l-slot';
import type { Auf } from '@/types/pll';
import type { PlayedPlayer } from './CasePlayback';

// The flat drawing of another look (cube-look.ts), loaded only once one is chosen.
const FlatF2LCase = lazy(() => import('./FlatCase').then((module) => ({ default: module.FlatF2LCase })));

interface F2L3DPlayerProps {
  algorithm: string;
  setupAlg: string;
  // U-face adjustment applied to the displayed case so the (AUF-stripped)
  // algorithm body solves it directly. Defaults to no adjustment.
  auf?: Auf;
  // Extra U turn applied to the raw case (random-orientation training). When
  // set, the case is shown turned by this amount whatever the AUF display
  // mode, and the played algorithm starts with the combined U turn that
  // brings it back. Defaults to none.
  uOffset?: Auf;
  className?: string;
  // Told the player once it is on the page (and null when it is gone), for
  // the case page to play it (CasePlayback). Without it the case reads as a
  // static image, as on the grid cards and in practice.
  onPlayer?: (player: PlayedPlayer | null) => void;
  // Float the hidden top rows (back and left) beside the cube, as a case
  // page and a practice do (showHiddenTopRows). The grid's cards leave them
  // out. Defaults to shown.
  hiddenTopRows?: boolean;
}


export function F2L3DPlayer({
  algorithm,
  setupAlg,
  auf = 'U0',
  uOffset = 'U0',
  className,
  onPlayer,
  hiddenTopRows: hiddenTopRowsAsked = true,
}: F2L3DPlayerProps) {
  const { t } = useT();
  // In another look (cube-look.ts) a list's case is drawn flat, without
  // cubing.js, and the 3D cube floats no hidden stickers (an F2L case needs none).
  const look = useCubeLook();
  // One the flat drawing cannot read (a player's own notation) stays cubing.js's.
  const [unread, setUnread] = useState<string | null>(null);
  const onFail = useCallback(() => setUnread(algorithm + setupAlg), [algorithm, setupAlg]);
  const flat = look !== 'now' && !hiddenTopRowsAsked && !onPlayer && unread !== algorithm + setupAlg ? look : null;
  const hiddenTopRows = hiddenTopRowsAsked && look === 'now';
  const [ready, setReady] = useState(false);
  const [inView, setInView] = useState(false);
  const [mounted, setMounted] = useState(false);
  // Read through a ref, so a new callback does not make a new player.
  const tell = useRef(onPlayer);
  useEffect(() => { tell.current = onPlayer; });
  const { aufDisplay: aufMode } = useAufDisplay('f2l');
  // The slot's colours chosen for the list (f2l-slot.ts); its place is practice's alone.
  const slotColours = useF2LSlot().slot.colours;
  const hostRef = useRef<HTMLDivElement | null>(null);
  // A player that stays empty on screen is made again (usePlayerWatch); the
  // grid's many cards (no hidden top rows) are not watched.
  const { generation, watch } = usePlayerWatch('F2L3DPlayer', () => ({ algorithm, setupAlg, auf, uOffset }));

  // Each twisty-player holds a WebGL context, and browsers keep only ~16 alive
  // at once. The 41-case grid would blow past that limit and the overflow
  // cards render blank. So only mount a player while its card is on (or near)
  // screen, and unmount when it scrolls away to free the context back up.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) setInView(entry.isIntersecting);
      },
      { rootMargin: '200px' },
    );
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  // Load the cubing.js chunk lazily, only once a player is first needed.
  useEffect(() => {
    if (flat || !inView || ready) return;
    let cancelled = false;
    // The load is shared, so 41+ grid instances share one chunk load.
    loadRecolouredTwisty().then(() => {
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [inView, ready, flat]);

  // The case as shown (its setup from `front`) and the algorithm played from it.
  const shownCase = (front: string) => {
    const aufMove = aufToMove(auf);
    const offsetMove = aufToMove(uOffset);
    let setupWithAuf: string;
    let playAlg: string;
    if (offsetMove) {
      setupWithAuf = `${front} ${offsetMove}`;
      playAlg = prefixAuf(combineAuf(invertAuf(uOffset), auf), algorithm);
    } else {
      setupWithAuf = aufMode === 'cube' && aufMove ? `${front} ${aufMove}` : front;
      playAlg = aufMode === 'prefix' ? prefixAuf(auf, algorithm) : algorithm;
    }
    return { setupWithAuf: setupWithAuf.replace(/\s+/g, ' ').trim(), playAlg };
  };

  useEffect(() => {
    if (flat || !ready || !inView || !hostRef.current) return;
    const host = hostRef.current;
    const player = document.createElement('twisty-player');
    player.setAttribute('puzzle', '3x3x3');
    // Prefix `x2` so the cube is displayed with yellow on U / white on D and
    // blue on F / red on R — the CFOP orientation we want. (`x2` only recolours
    // the solved cube before `setupAlg` builds the case, so the case geometry
    // is unchanged; it just swaps the front/right faces from green/orange to
    // blue/red versus the previous `z2`.)
    // Two ways to present the AUF, picked by the global setting:
    //   'cube'   — bake the AUF into the displayed case (trailing U turn on
    //              the setup) and play just the algorithm body.
    //   'prefix' — leave the case raw and play `AUF + body`, so the AUF reads
    //              as the leading turn of the algorithm instead.
    // With a random orientation offset the raw case is shown turned by the
    // offset regardless of the display mode (baking the AUF in would undo the
    // point of the exercise), and the algorithm plays with the combined U turn
    // that gets from the shown orientation back to the algorithm's AUF.
    // The slot's colours turn the cube (by y) before the case is set up.
    const { setupWithAuf, playAlg } = shownCase(`x2 ${colourRotation(slotColours)} ${setupAlg}`);
    player.setAttribute('experimental-setup-alg', setupWithAuf);
    // `'start'` anchors the setup-alg to the START of the timeline, so the
    // resting (initial) position is the case (adjusted by the AUF in 'cube'
    // mode). Pressing play runs the algorithm forward to solve it.
    player.setAttribute('experimental-setup-anchor', 'start');
    player.setAttribute('alg', playAlg);
    // cubing.js's built-in "F2L" stickering greys the puzzle's U-layer (white
    // side), but we apply `x2` in setup-alg so the puzzle's D-layer (yellow)
    // ends up on top visually. Pass a custom mask that greys the D-layer
    // instead so the CFOP-style "yellow LL = grey" view comes out correct
    // (set below, with the hidden top rows as the cube turns where shown).
    player.setAttribute('control-panel', 'none');
    player.setAttribute('back-view', 'none');
    player.style.width = '100%';
    player.style.height = '100%';
    const unwatch = drawOnPage(player);
    let unfollow = () => {};
    if (hiddenTopRows) unfollow = showHiddenTopRows(player, F2L_STICKERING_MASK);
    else (player as unknown as { experimentalStickeringMaskOrbits: unknown }).experimentalStickeringMaskOrbits = F2L_STICKERING_MASK;
    host.appendChild(player);
    void recolour3DPlayer(player as unknown as import('cubing/twisty').TwistyPlayer);
    setMounted(true);
    const unguard = hiddenTopRowsAsked ? watch(player) : () => {};
    tell.current?.(player as unknown as PlayedPlayer);

    return () => {
      unwatch();
      unfollow();
      unguard();
      player.remove();
      setMounted(false);
      tell.current?.(null);
    };
    // shownCase reads the props listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, inView, algorithm, setupAlg, auf, uOffset, aufMode, slotColours, hiddenTopRows, hiddenTopRowsAsked, generation, watch, flat]);

  return (
    <div
      ref={hostRef}
      className={`${className ?? ''} ${mounted || flat ? '' : 'rounded-md bg-zinc-100 dark:bg-zinc-900 animate-pulse'}`.trim()}
      aria-label={mounted || flat ? t('view.f2l3d') : t('view.f2l3dLoading')}
    >
      {flat && (
        <Suspense fallback={null}>
          <FlatF2LCase look={flat} setup={shownCase(`${colourRotation(slotColours)} ${setupAlg}`).setupWithAuf} className="size-full" label="" onFail={onFail} />
        </Suspense>
      )}
    </div>
  );
}
