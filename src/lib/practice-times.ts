// Where a practice's solves are saved: the times of the algorithm each was
// solved with, as the case's times list them. Case practice saves to the
// algorithm it practises; random practice to the one the case was drawn
// with (its starred algorithm), registering the preset it fell back to
// when the case had no algorithm (so the case's times can list it).

import { algorithmKey, type CaseAlgorithm } from '@/lib/algorithm-presets';
import type { PracticeTimes, TimeScope, UsedAlgorithm } from '@/lib/practice-log';

export function practiceTimes<R extends CaseAlgorithm>({ scope, records, caseOf, register, addTime, removeTime }: {
  scope: TimeScope;
  records: readonly R[];
  caseOf: (record: R) => string;
  /** Adds the algorithm to the case's list; returns its record. */
  register: (caseId: string, used: UsedAlgorithm) => R;
  addTime: (algorithmId: string, seconds: number, scope: TimeScope) => string | null;
  removeTime: (algorithmId: string, timeId: string) => void;
}): PracticeTimes {
  const recordOf = (caseId: string, used: UsedAlgorithm): R => {
    const byId = used.id ? records.find((r) => r.id === used.id) : undefined;
    if (byId) return byId;
    const key = algorithmKey(used.auf, used.algorithm);
    return records.find((r) => caseOf(r) === caseId && algorithmKey(r.auf, r.algorithm) === key)
      ?? register(caseId, used);
  };
  return {
    scope,
    add: (caseId, used, seconds) => {
      if (!Number.isFinite(seconds) || seconds <= 0) return null;
      const algorithmId = recordOf(caseId, used).id;
      const timeId = addTime(algorithmId, seconds, scope);
      return timeId ? { algorithmId, timeId } : null;
    },
    remove: ({ algorithmId, timeId }) => removeTime(algorithmId, timeId),
  };
}
