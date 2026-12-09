'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useMounted } from '@/hooks/useMounted';
import { usePlayerWatch } from '@/hooks/usePlayerWatch';
import { useT } from '@/hooks/useT';
import type { LastLayerPractice } from '@/types/practice';
import { showHiddenTopRows } from '@/lib/hidden-top-rows';
import { drawOnPage, loadRecolouredTwisty, recolour3DPlayer } from '@/lib/cube-colors';
import { OLL_STICKERING_MASK } from '@/lib/oll-stickering-mask';
import type { PlayedPlayer } from './CasePlayback';
import { FlatLLCase } from './FlatCase';

interface LastLayerPlayerProps {
  practice: LastLayerPractice;
  setupAlg: string;
  algorithm?: string;
  size?: number;
  className?: string;
  view?: '2d' | '3d';
  /** Told the player once it is on the page (and null when it is gone), to be played (CasePlayback). */
  onPlayer?: (player: PlayedPlayer | null) => void;
}

// Lists draw the last layer flat (FlatCase), no WebGL; cubing.js is loaded
// for a 3D cube, or a 2D case the flat drawing cannot read (a player's own
// notation). cubing.js's own controls are never shown.
export function LastLayerPlayer({
  practice, setupAlg, algorithm = '', size, className, view = '2d', onPlayer,
}: LastLayerPlayerProps) {
  const { t } = useT();
  const hostRef = useRef<HTMLDivElement>(null);
  // Read through a ref, so a new callback does not make a new player.
  const tell = useRef(onPlayer);
  useEffect(() => { tell.current = onPlayer; });
  // A player that stays empty on screen is made again (usePlayerWatch).
  const { generation, watch } = usePlayerWatch('LastLayerPlayer', () => ({ practice, setupAlg, algorithm, view }));
  const [unread, setUnread] = useState<string | null>(null);
  const onFail = useCallback(() => setUnread(setupAlg), [setupAlg]);
  const flat = view === '2d' && unread !== setupAlg;
  // Drawn after hydration, from this device's settings and stars, so the
  // prerendered case (from the defaults) is never shown turned another way.
  const hydrated = useMounted();
  useEffect(() => {
    const host = hostRef.current;
    if (!host || flat) return;
    let cancelled = false;
    let player: import('cubing/twisty').TwistyPlayer | undefined;
    let unwatch = () => {};
    let unfollow = () => {};
    let unguard = () => {};
    void loadRecolouredTwisty().then(({ TwistyPlayer }) => {
      if (cancelled) return;
      player = new TwistyPlayer({
        puzzle: '3x3x3',
        visualization: view === '2d' ? 'experimental-2D-LL' : '3D',
        alg: algorithm,
        experimentalSetupAlg: `x2 ${setupAlg}`,
        experimentalSetupAnchor: 'start',
        experimentalStickeringMaskOrbits: practice === 'oll' ? OLL_STICKERING_MASK : undefined,
        controlPanel: 'none',
        backView: 'none',
      });
      player.style.width = '100%';
      player.style.height = '100%';
      const shown = player;
      unwatch = drawOnPage(shown, { view });
      // The 3D case shows the hidden top rows (back and left) beside it.
      if (view === '3d') unfollow = showHiddenTopRows(shown, practice === 'oll' ? OLL_STICKERING_MASK : null);
      host.appendChild(player);
      if (view === '3d') void recolour3DPlayer(player);
      unguard = watch(player);
      tell.current?.(player as unknown as PlayedPlayer);
    });
    return () => {
      cancelled = true;
      unwatch();
      unfollow();
      unguard();
      player?.remove();
      if (player) tell.current?.(null);
    };
  }, [practice, setupAlg, algorithm, view, generation, watch, flat]);
  return (
    <div
      ref={hostRef}
      style={size === undefined ? undefined : { width: size, height: size }}
      className={className}
      role="img"
      aria-label={t(view === '2d' ? 'view.lastLayer2d' : 'view.lastLayer3d', { kind: practice.toUpperCase() })}
    >
      {flat && hydrated && <FlatLLCase practice={practice} setup={setupAlg} className="size-full" label="" onFail={onFail} />}
    </div>
  );
}
