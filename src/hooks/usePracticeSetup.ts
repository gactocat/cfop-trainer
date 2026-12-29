'use client';

import { useEffect, useState } from 'react';
import { findPracticeSetup, warmScrambleWorker } from '@/lib/solve/scramble-client';
import type { PracticeSetupKind } from '@/lib/solve/practice-setup';

/**
 * The setup a practice shows and guides: the plain setup (`plain`, the
 * algorithm's inverse) recomputed as face turns in the scramble worker
 * (lib/solve/practice-setup.ts), with noise in random practice. Null while
 * it is being made. `draw` is the case drawn, compared by identity: a new draw
 * of the same case gets a new noisy setup, a re-render of the same draw keeps
 * its own, also after a while without a setup. When the worker cannot make
 * one, the plain setup is used.
 */
export function usePracticeSetup(
  request: { kind: PracticeSetupKind; caseId: string; plain: string; noise: boolean; draw: unknown } | null,
): string | null {
  const [made, setMade] = useState<{ draw: unknown; kind: PracticeSetupKind; plain: string; noise: boolean; setup: string } | null>(null);
  // The solver's tables take a moment to build: start them with the page.
  useEffect(() => { warmScrambleWorker(); }, []);
  const { kind, caseId, plain, noise, draw } = request ?? {};
  const setup = request && made && made.draw === draw && made.kind === kind && made.plain === plain && made.noise === noise ? made.setup : null;
  const ready = setup !== null;
  useEffect(() => {
    // Nothing to set up (an F2L case without an algorithm) needs no search.
    if (ready || kind === undefined || caseId === undefined || noise === undefined || !plain?.trim()) return;
    let live = true;
    const keep = (setup: string | null) => { if (live) setMade({ draw, kind, plain, noise, setup: setup ?? plain }); };
    findPracticeSetup({ kind, caseId, setup: plain, noise }).then(keep, () => keep(null));
    return () => { live = false; };
  }, [ready, draw, kind, caseId, plain, noise]);
  if (!request) return null;
  return request.plain.trim() ? setup : '';
}
