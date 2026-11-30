'use client';

import { useEffect, useState } from 'react';
import { findPracticeSetup, warmScrambleWorker } from '@/lib/solve/scramble-client';
import type { PracticeSetupKind } from '@/lib/solve/practice-setup';

/**
 * The setup a practice shows and guides: the plain setup (`plain`, the
 * algorithm's inverse) recomputed as face turns in the scramble worker
 * (lib/solve/practice-setup.ts), with noise in random practice. Null while
 * it is being made. `draw` names the case drawn: a new draw of the same case
 * gets a new noisy setup, a re-render of the same draw keeps it. When the
 * worker cannot make one, the plain setup is used.
 */
export function usePracticeSetup(
  request: { kind: PracticeSetupKind; plain: string; noise: boolean; draw: string | number } | null,
): string | null {
  const key = request && `${request.draw}|${request.kind}|${request.noise}|${request.plain}`;
  const [made, setMade] = useState<{ key: string; setup: string } | null>(null);
  // The solver's tables take a moment to build: start them with the page.
  useEffect(() => { warmScrambleWorker(); }, []);
  const kind = request?.kind;
  const plain = request?.plain;
  const noise = request?.noise;
  useEffect(() => {
    // Nothing to set up (an F2L case without an algorithm) needs no search.
    if (key === null || kind === undefined || noise === undefined || !plain?.trim()) return;
    let live = true;
    const keep = (setup: string | null) => { if (live) setMade({ key, setup: setup ?? plain }); };
    findPracticeSetup({ kind, setup: plain, noise }).then(keep, () => keep(null));
    return () => { live = false; };
  }, [key, kind, plain, noise]);
  if (!request) return null;
  if (!request.plain.trim()) return '';
  return made?.key === key ? made.setup : null;
}
