'use client';

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { mockFacts } from '@/components/StageTrendMock';
import { usePastSolves } from '@/hooks/usePastSolves';
import { measuredRecord } from '@/lib/solve/measured-record';
import { shownFacts } from '@/lib/solve/shown-solve';
import type { Solve } from '@/lib/solve/solve-analysis';
import { factsOf, getFactsServerVersion, getFactsVersion, levelRead, requestFacts, subscribeFacts } from '@/lib/solve/stats-client';

/**
 * Full Solve's solves with what is read of each (record-facts.ts), for the
 * Stats page and the pages under it: read once, in a worker, and kept while
 * the app is open. `level` is how much is in of every solve (levelRead);
 * `loading` until the figures are.
 */
export function useStatsSolves() {
  const { solves: records, status, offer } = usePastSolves('cfop');
  const version = useSyncExternalStore(subscribeFacts, getFactsVersion, getFactsServerVersion);
  // Read from the records measured; shown as developer mode scales them (shown-solve.ts).
  useEffect(() => { requestFacts(records.map(measuredRecord)); }, [records]);
  const level = useMemo(() => (version >= 0 ? levelRead(records) : -1), [records, version]);
  const solves = useMemo<Solve[]>(() => (version >= 0 ? records.map((record) => ({ record, facts: shownFacts(mockFacts(record.id) ?? factsOf(record.id)) })) : []), [records, version]);
  return { records, solves, level, status, offer, loading: status === 'loading' || level < 0 };
}
