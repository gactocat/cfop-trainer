'use client';

import { F2L_DEFINITIONS } from '@/data/f2l-definitions';
import { useShownF2L, useShownOLL, useShownPll } from '@/hooks/useShownAlgorithm';
import type { CaseKind } from '@/lib/solve/solve-analysis';
import type { F2LId } from '@/types/f2l';
import type { OLLId } from '@/types/oll';
import type { PllId } from '@/types/pll';
import { F2L3DPlayer } from './F2L3DPlayer';
import { OLLLLView } from './OLLLLView';
import { PllLLView } from './PllLLView';

function Pll({ id, size }: { id: PllId; size: number }) {
  const shown = useShownPll()(id);
  return <PllLLView pllId={id} auf={shown?.auf ?? 'U0'} algorithm={shown?.algorithm} size={size} />;
}

function OLL({ id, size }: { id: OLLId; size: number }) {
  const shown = useShownOLL()(id);
  return <OLLLLView ollId={id} auf={shown?.auf ?? 'U0'} algorithm={shown?.algorithm} size={size} />;
}

function F2L({ id }: { id: F2LId }) {
  const shown = useShownF2L()(id);
  const { primaryAlg, setupAlg } = F2L_DEFINITIONS[id];
  return <F2L3DPlayer algorithm={shown?.algorithm ?? primaryAlg} setupAlg={setupAlg} auf={shown?.auf ?? 'U0'} flat className="size-full" />;
}

/**
 * A case drawn as its card in the lists draws it (flat, with the starred
 * algorithm, held as the lists are), at another size (px), beside its name:
 * hidden from screen readers, which hear the name.
 */
export function CasePicture({ kind, id, size, className = '' }: { kind: CaseKind; id: string; size: number; className?: string }) {
  return (
    <span data-ui="CasePicture" aria-hidden className={`block shrink-0 ${className}`} style={{ width: size, height: size }}>
      {kind === 'pll' ? <Pll id={id as PllId} size={size} /> : kind === 'oll' ? <OLL id={id as OLLId} size={size} /> : <F2L id={id as F2LId} />}
    </span>
  );
}
