// The cube's records of an algorithm's times, deleted with the algorithm so
// none is left without its time.

import type { CaseAlgorithm } from '@/lib/algorithm-presets';
import { legacyMatch, practiceEvent } from '@/lib/practice-solve';
import { deleteSmartSolve, smartSolvesAvailable, smartSolvesFor } from '@/lib/smart-solve-store';
import { deletePracticeSolve, getPracticeSolvesSnapshot } from '@/lib/solve-store';
import type { Practice } from '@/types/practice';

/**
 * Delete the cube's records of a removed algorithm's times: those kept
 * beside the times (on the device or in the account) and the device's smart
 * cube solves, also those matched to a time from before they were kept by
 * its id. Failures are left alone: the time is gone either way.
 */
export async function forgetCubeRecords(practice: Practice, caseId: string, record: Pick<CaseAlgorithm, 'id' | 'times'>): Promise<void> {
  const ids = new Set(record.times.map((t) => t.id));
  const event = practiceEvent(practice);
  const kept = getPracticeSolvesSnapshot(event);
  // Once the attempts are read only those kept; before (or when the read failed) every time's id.
  const keptIds = kept.status === 'unavailable' ? new Set<string>() : kept.status !== 'ready'
    ? ids
    : new Set(kept.solves.filter((s) => ids.has(s.id) || s.algorithmId === record.id).map((s) => s.id));
  for (const id of keptIds) void deletePracticeSolve(event, id).catch(() => {});

  if (!smartSolvesAvailable() || record.times.length === 0) return;
  try {
    const device = await smartSolvesFor(practice, caseId);
    const matched = new Set(record.times.map((t) => legacyMatch(t, device)?.id).filter((id): id is string => !!id));
    await Promise.all([...matched].map((id) => deleteSmartSolve(id)));
  } catch {
    // Storage unavailable: nothing to delete.
  }
}
