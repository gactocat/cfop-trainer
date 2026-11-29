'use client';

import { useEffect, useRef, useState } from 'react';
import { useT } from '@/hooks/useT';
import type { LastLayerPractice } from '@/types/practice';
import { drawOnPage, loadRecolouredTwisty, recolour3DPlayer } from '@/lib/cube-colors';
import { OLL_STICKERING_MASK } from '@/lib/oll-stickering-mask';
import { PlayerSteps, type SteppedPlayer } from './CubeSteps';

interface LastLayerPlayerProps {
  practice: LastLayerPractice;
  setupAlg: string;
  algorithm?: string;
  size?: number;
  className?: string;
  view?: '2d' | '3d';
  /** The moves and the buttons that step through them under the cube (PlayerSteps), in the app's controls. */
  steps?: boolean;
}

// Lists use SVG-only LL views. WebGL is mounted only for an explicit 3D preview.
// cubing.js's own controls are never shown; `steps` puts the app's under the cube.
export function LastLayerPlayer({
  practice, setupAlg, algorithm = '', size, className, view = '2d', steps = false,
}: LastLayerPlayerProps) {
  const { t } = useT();
  const hostRef = useRef<HTMLDivElement>(null);
  const [stepped, setStepped] = useState<SteppedPlayer | null>(null);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let player: import('cubing/twisty').TwistyPlayer | undefined;
    let unwatch = () => {};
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
      unwatch = drawOnPage(shown);
      host.appendChild(player);
      if (view === '3d') void recolour3DPlayer(player);
      if (steps) setStepped(player as unknown as SteppedPlayer);
    });
    return () => {
      cancelled = true;
      unwatch();
      player?.remove();
      if (steps) setStepped(null);
    };
  }, [practice, setupAlg, algorithm, view, steps]);
  const cube = (
    <div
      ref={hostRef}
      style={size === undefined ? undefined : { width: size, height: size }}
      className={className}
      role="img"
      aria-label={t(view === '2d' ? 'view.lastLayer2d' : 'view.lastLayer3d', { kind: practice.toUpperCase() })}
    />
  );
  if (!steps) return cube;
  return (
    <>
      {cube}
      <PlayerSteps player={stepped} />
    </>
  );
}
