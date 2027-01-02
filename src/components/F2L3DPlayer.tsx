'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { usePlayerWatch } from '@/hooks/usePlayerWatch';
import { useAufDisplay, useCaseHolding } from '@/hooks/usePracticeSettings';
import { useT } from '@/hooks/useT';
import { aufToMove, combineAuf, invertAuf, prefixAuf } from '@/lib/f2l-auf';
import { drawOnPage, loadRecolouredTwisty, recolour3DPlayer, warmCube3D } from '@/lib/cube-colors';
import { cubesLit } from '@/lib/cube-look';
import { f2lStickeringMask } from '@/lib/f2l-stickering-mask';
import { displayRotation, lastLayerFace } from '@/lib/smart-cube/holding';
import { afterTransition } from '@/lib/page-motion';
import type { Auf } from '@/types/pll';
import type { PlayedPlayer } from './CasePlayback';
import { FlatF2LCase } from './FlatCase';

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
  // Told once its 3D cube has been drawn (without WebGL, drawn flat), so it
  // can take the place of what stood for it. Not with flatUntilDrawn.
  onDrawn?: () => void;
  // Drawn flat, as the grid's cards are (FlatCase): no WebGL, so the list
  // draws every case at once. A case the flat drawing cannot read (a
  // player's own notation) is still drawn by cubing.js.
  flat?: boolean;
  // Drawn as SVG in the 3D cube's light (lib/lit-cube.ts) until the 3D cube
  // has drawn its first frame, which then comes in over the same picture:
  // the case's page, whose cube grows from its flat card in the list
  // (CaseMorph), taking the light on the way, and is never empty while
  // cubing.js loads. Flat where 3D cubes are (cubesLit).
  flatUntilDrawn?: boolean;
}

/** The 3D cube fades in over its picture, which then goes from under it (ms). */
const FADE_MS = 200;
const UNDER_MS = 100;

export function F2L3DPlayer({
  algorithm,
  setupAlg,
  auf = 'U0',
  uOffset = 'U0',
  className,
  onPlayer,
  onDrawn,
  flat: flatAsked = false,
  flatUntilDrawn = false,
}: F2L3DPlayerProps) {
  const { t } = useT();
  const [unread, setUnread] = useState<string | null>(null);
  const onFail = useCallback(() => setUnread(algorithm + setupAlg), [algorithm, setupAlg]);
  const flat = flatAsked && unread !== algorithm + setupAlg;
  // Drawn after hydration, from this device's settings and stars, so the
  // prerendered case (from the defaults) is never shown turned another way.
  const hydrated = useMounted();
  const [ready, setReady] = useState(false);
  const [inView, setInView] = useState(false);
  const [mounted, setMounted] = useState(false);
  // The 3D cube has drawn a frame in the look and covered its picture (flatUntilDrawn).
  const [drawn3D, setDrawn3D] = useState(false);
  // The move to this page has been drawn: the 3D cube is made after it, so its first drawing does not hold up the move's frames (flatUntilDrawn).
  const [moved, setMoved] = useState(!flatUntilDrawn);
  useEffect(() => (flatUntilDrawn ? afterTransition(() => setMoved(true)) : undefined), [flatUntilDrawn]);
  // Read through a ref, so a new callback does not make a new player.
  const tell = useRef(onPlayer);
  const tellDrawn = useRef(onDrawn);
  useEffect(() => { tell.current = onPlayer; tellDrawn.current = onDrawn; });
  const { aufDisplay: aufMode } = useAufDisplay('f2l');
  // The list's top and the slot's colours in front-right (f2l-slot.ts); the slot's place is practice's alone.
  const holding = useCaseHolding('f2l');
  const hostRef = useRef<HTMLDivElement | null>(null);
  // A player that stays empty on screen is made again (usePlayerWatch).
  const { generation, watch } = usePlayerWatch('F2L3DPlayer', () => ({ algorithm, setupAlg, auf, uOffset }));

  // A twisty-player is mounted only while it is on (or near) screen, and
  // unmounted when it scrolls away.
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
    if (flat || !inView || !moved || ready) return;
    let cancelled = false;
    warmCube3D();
    loadRecolouredTwisty().then(() => {
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [inView, ready, flat, moved]);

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
    if (flat || !ready || !inView || !moved || !hostRef.current) return;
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
    // The list's top and the slot's colours turn the cube before the case is set up (x2 for yellow-blue).
    const { setupWithAuf, playAlg } = shownCase(`${displayRotation(holding)} ${setupAlg}`);
    player.setAttribute('experimental-setup-alg', setupWithAuf);
    // `'start'` anchors the setup-alg to the START of the timeline, so the
    // resting (initial) position is the case (adjusted by the AUF in 'cube'
    // mode). Pressing play runs the algorithm forward to solve it.
    player.setAttribute('experimental-setup-anchor', 'start');
    player.setAttribute('alg', playAlg);
    // cubing.js's built-in "F2L" stickering greys the puzzle's U-layer (white
    // side), but we apply `x2` in setup-alg so the puzzle's D-layer (yellow)
    // ends up on top visually. Pass a custom mask that greys the D-layer
    // instead so the CFOP-style "yellow LL = grey" view comes out correct.
    // An F2L case floats no hidden stickers (the last layer's are grey).
    player.setAttribute('control-panel', 'none');
    player.setAttribute('back-view', 'none');
    player.style.width = '100%';
    player.style.height = '100%';
    // Once: a cube that later turns flat (webgl-fallback.ts) is told again.
    let settle: (() => void) | null = null;
    // A player told to its caller is played at once (CasePlayback): its first frame is never held.
    const unwatch = drawOnPage(player, { atOnce: !!tell.current, standIn: !flatUntilDrawn, ...((flatUntilDrawn || tellDrawn.current) && { onDrawn: () => {
      if (flatUntilDrawn) settle ??= fadeIn(host, player, () => setDrawn3D(true));
      else tellDrawn.current?.();
    } }) });
    (player as unknown as { experimentalStickeringMaskOrbits: unknown }).experimentalStickeringMaskOrbits = f2lStickeringMask(lastLayerFace(holding));
    host.appendChild(player);
    void recolour3DPlayer(player as unknown as import('cubing/twisty').TwistyPlayer);
    setMounted(true);
    const unguard = watch(player);
    tell.current?.(player as unknown as PlayedPlayer);

    return () => {
      unwatch();
      settle?.();
      unguard();
      player.remove();
      setMounted(false);
      setDrawn3D(false);
      tell.current?.(null);
    };
    // shownCase reads the props listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, inView, algorithm, setupAlg, auf, uOffset, aufMode, holding, generation, watch, flat, flatUntilDrawn, moved]);

  // The picture under the 3D cube, until that is drawn (flatUntilDrawn) and has come in over it; the 3D is kept unseen till then.
  const still = flatUntilDrawn && !flat && hydrated && unread !== algorithm + setupAlg;
  const covered = still && !drawn3D;
  const shown = mounted || flat || still;
  return (
    <div
      ref={hostRef}
      className={`${className ?? ''} ${shown ? '' : 'rounded-surface bg-zinc-100 dark:bg-zinc-900 animate-pulse'} ${still ? 'relative' : ''} ${covered ? '[&>twisty-player]:opacity-0' : ''}`.trim()}
      aria-label={shown ? t('view.f2l3d') : t('view.f2l3dLoading')}
    >
      {(flat || covered) && hydrated && (
        <FlatF2LCase setup={shownCase(setupAlg).setupWithAuf} holding={holding} className={`size-full ${covered ? 'absolute inset-0' : ''}`} label="" onFail={onFail} lit={covered && cubesLit()} />
      )}
    </div>
  );
}

/**
 * The 3D cube, drawn, comes in over its picture, which `done` then takes
 * away; at once with Reduce Motion. The picture stays whole until the cube
 * covers it, so nothing shows through on the way. Returns the way to call it
 * off (its player gone first).
 */
function fadeIn(host: HTMLElement, player: HTMLElement, done: () => void): () => void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    done();
    return () => {};
  }
  let off = false;
  const cube = player.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: 'ease-out', fill: 'forwards' });
  const picture = host.querySelector(':scope > svg')?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: UNDER_MS, delay: FADE_MS, fill: 'forwards' });
  (picture ?? cube).finished.then(() => {
    if (off) return;
    done();
    // Its own opacity is back once the page is drawn without the picture.
    requestAnimationFrame(() => requestAnimationFrame(() => cube.cancel()));
  }, () => {});
  return () => {
    off = true;
    cube.cancel();
    picture?.cancel();
  };
}
