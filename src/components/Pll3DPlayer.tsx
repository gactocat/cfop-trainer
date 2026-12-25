'use client';

import { useAufDisplay } from '@/hooks/usePracticeSettings';
import { buildLastLayerSetup } from '@/lib/last-layer-setup';
import type { Auf } from '@/types/pll';
import type { PlayedPlayer } from './CasePlayback';
import { LastLayerPlayer } from './LastLayerPlayer';

export function Pll3DPlayer({ algorithm, auf = 'U0', className, onPlayer, onDrawn }: {
  algorithm: string;
  auf?: Auf;
  className?: string;
  onPlayer?: (player: PlayedPlayer | null) => void;
  onDrawn?: () => void;
}) {
  const { aufDisplay } = useAufDisplay('pll');
  const setup = buildLastLayerSetup({ algorithm, auf }, aufDisplay);
  return <LastLayerPlayer practice="pll" setupAlg={setup.scramble}
    algorithm={setup.solution} view="3d" className={className} onPlayer={onPlayer} onDrawn={onDrawn} />;
}
