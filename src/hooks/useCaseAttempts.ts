'use client';

import { useMemo } from 'react';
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

/**
 * A case's times, every algorithm's together, newest first, each with the
 * cube's record of the attempt when one is kept: beside the time (by its id,
 * on the device or in the account), or, for a time from before those were
 * kept, the device's smart cube solve recorded with it. Null until both are
 * read, so a row never gains its moves after it is drawn.
 */
export function useCaseAttempts<R extends CaseAlgorithm>(practice: TrainerPractice, caseId: string, ready: boolean, records: readonly R[]): CaseAttempt<R>[] | null {
  const kept = usePracticeSolves(practice);
  const device = useSmartSolves(practice, caseId);
  const deviceRead = device !== null || !smartSolvesAvailable();
  const loaded = ready && kept.status !== 'loading' && deviceRead;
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
