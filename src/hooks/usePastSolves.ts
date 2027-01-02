'use client';

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useDevMode } from '@/hooks/useDevMode';
import { useShownSolves, useSolves } from '@/hooks/useSolves';
import { getSampleDataServerSnapshot, getSampleDataSnapshot, isSampleId, subscribeSampleData } from '@/lib/dev-mode/dev-mode-settings';
import { getSampleSet, loadSampleSet, subscribeSampleSet, type SampleSet } from '@/lib/dev-mode/sample-data';
import { isAuthConfigured } from '@/lib/supabase';
import { getTrialRecords, loadTrialRecords, subscribeTrialRecords } from '@/lib/trial/records';
import type { SolvesSnapshot } from '@/lib/solve-store';
import type { SolveEvent } from '@/lib/solve/solve-record';

const noSet = () => null;

/** The trial's made-up records (lib/trial/records.ts), in place of the viewer's own where there are no accounts: its preview. */
function useTrialRecords() {
  const set = useSyncExternalStore(subscribeTrialRecords, getTrialRecords, noSet);
  useEffect(() => { if (!isAuthConfigured) void loadTrialRecords(); }, []);
  return useMemo(() => (isAuthConfigured ? null : { set }), [set]);
}

/**
 * Developer mode's sample data: null when none is shown (the real records
 * are), else its records, `set` null until they are made. Until the
 * database has answered whether the account is a developer's, a sample
 * chosen here counts as on its way, so neither set flashes in place of the
 * other.
 */
export function useSampleData(): { set: SampleSet | null } | null {
  const { active, enabled, known } = useDevMode();
  const chosen = useSyncExternalStore(subscribeSampleData, getSampleDataSnapshot, getSampleDataServerSnapshot);
  const kind = active ? chosen : 'none';
  useEffect(() => { if (kind !== 'none') void loadSampleSet(kind); }, [kind]);
  const made = useSyncExternalStore(subscribeSampleSet, () => getSampleSet(kind), noSet);
  const waiting = !known && enabled && chosen !== 'none';
  const trial = useTrialRecords();
  return useMemo(() => (kind !== 'none' || waiting ? { set: made } : trial), [kind, waiting, made, trial]);
}

/**
 * The past solves a screen looks back on: `useSolves`, or developer mode's
 * sample in their place while one is chosen (Full Solve only). `id` names
 * the solve a page is about: a real solve's page keeps the real records.
 * For looking only; solving and its results use `useSolves`.
 */
export function usePastSolves(event: SolveEvent, id?: string): SolvesSnapshot {
  const own = useSolves(event);
  const data = useSampleData();
  const sample = data !== null && event === 'cfop' && (id === undefined || isSampleId(id));
  const set = data?.set ?? null;
  const snapshot = useMemo<SolvesSnapshot>(() => ({
    status: set ? 'ready' : 'loading', solves: [...set?.solves ?? []], where: 'device', unsaved: 0, failed: false, offer: 0, had: set ? true : null,
  }), [set]);
  const shown = useShownSolves(snapshot);
  return sample ? shown : own;
}
