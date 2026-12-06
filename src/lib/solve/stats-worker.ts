// Reads solves for the Stats page off the main thread (record-facts.ts):
// a level at a time, so the page can show the figures before the cases and
// the fewest moves are in. Solves are kept by id, so each is read once
// (their readings are cached on the record objects). See stats-client.ts.

import { recordFacts, type FactsLevel, type RecordFacts } from '@/lib/solve/record-facts';
import type { SolveRecord } from '@/lib/solve/solve-record';

export interface StatsRequest {
  id: number;
  level: FactsLevel;
  /** New solves, or the ids of solves sent before. */
  records: (SolveRecord | string)[];
}

export interface StatsResponse {
  id: number;
  facts?: RecordFacts[];
  error?: string;
}

const kept = new Map<string, SolveRecord>();

addEventListener('message', (event: MessageEvent<StatsRequest>) => {
  const { id, level, records } = event.data;
  try {
    const facts = records.flatMap((entry) => {
      const record = typeof entry === 'string' ? kept.get(entry) : entry;
      if (!record) return [];
      kept.set(record.id, record);
      return [recordFacts(record, level)];
    });
    postMessage({ id, facts } satisfies StatsResponse);
  } catch (error) {
    postMessage({ id, error: error instanceof Error ? error.message : String(error) } satisfies StatsResponse);
  }
});
