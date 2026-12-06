'use client';

import { useEffect, useMemo, useState } from 'react';
import { usePersistence } from '@/hooks/usePersistence';
import { useSmartSolves } from '@/hooks/useSmartSolves';
import { usePracticeSolves } from '@/hooks/useSolves';
import type { CaseAlgorithm } from '@/lib/algorithm-presets';
import { legacyMatch, type PracticeSolveRecord } from '@/lib/practice-solve';
import { smartSolvesAvailable } from '@/lib/smart-solve-store';
import type { TrainerPractice } from '@/lib/smart-cube/trainer-session';
import type { TimeRecord } from '@/types/pll';

/** The cube's part of an attempt: what its page replays. */
export type AttemptCube = Pick<PracticeSolveRecord, 'holding' | 'scramble' | 'turns' | 'recognitionMs' | 'executionMs'> & { solution?: string };

/** One of a case's times, with its algorithm and, when a smart cube timed it, the cube's record of it. */
export interface CaseAttempt<R extends CaseAlgorithm = CaseAlgorithm> {
  time: TimeRecord;
  record: R;
  cube: AttemptCube | null;
}

/** How long the times wait for the cube's records before they are shown without them. */
export const CUBE_RECORDS_WAIT_MS = 1000;

/**
 * A case's times, every algorithm's together, newest first, each with the
 * cube's record of the attempt when one is kept: beside the time (by its id,
 * on the device or in the account), or, for a time from before those were
 * kept, the device's smart cube solve recorded with it.
 *
 * Null until the times themselves are read (the saved data: the iOS app's,
 * or an account's, comes a moment later). The cube's records are waited for
 * a moment too, so a row does not usually gain its moves after it is drawn,
 * but never longer than CUBE_RECORDS_WAIT_MS: a slow or stuck read (the
 * account, or IndexedDB in WebKit) must not keep the times from showing.
 * What comes later is added to the rows then, without a word.
 */
export function useCaseAttempts<R extends CaseAlgorithm>(practice: TrainerPractice, caseId: string, ready: boolean, records: readonly R[]): CaseAttempt<R>[] | null {
  const { mode } = usePersistence();
  const stored = ready && mode !== 'boot' && mode !== 'loading';
  const kept = usePracticeSolves(practice);
  const device = useSmartSolves(practice, caseId);
  const deviceRead = device !== null || !smartSolvesAvailable();
  const cubeRead = kept.status !== 'loading' && deviceRead;
  const key = `${practice}:${caseId}`;
  // The case whose cube records were waited for long enough.
  const [waited, setWaited] = useState<string | null>(null);
  useEffect(() => {
    if (!stored || cubeRead) return;
    const timer = setTimeout(() => setWaited(key), CUBE_RECORDS_WAIT_MS);
    return () => clearTimeout(timer);
  }, [stored, cubeRead, key]);
  const loaded = stored && (cubeRead || waited === key);
  return useMemo(() => {
    if (!loaded) return null;
    const byId = new Map(kept.solves.filter((s) => s.caseId === caseId).map((s) => [s.id, s]));
    return records
      .flatMap((record) => record.times.map((time) => {
        const cube: AttemptCube | null = byId.get(time.id) ?? legacyMatch(time, device ?? []);
        return { time, record, cube };
      }))
      .sort((a, b) => b.time.recordedAt.localeCompare(a.time.recordedAt));
  }, [loaded, kept.solves, device, records, caseId]);
}
