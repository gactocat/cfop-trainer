'use client';

import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  getServerSnapshot,
  getSnapshot,
  mutate,
  listPresetAlgorithms,
  subscribe,
} from '@/lib/f2l-storage';
import { useMounted } from '@/hooks/useMounted';
import { usePersistence } from '@/hooks/usePersistence';
import { addedTo } from '@/lib/algorithm-presets';
import { canWriteData } from '@/lib/persistence';
import type { TimeScope } from '@/lib/practice-log';
import type {
  F2LAlgorithmRecord,
  F2LId,
} from '@/types/f2l';
import type { Auf, TimeRecord } from '@/types/pll';

function nowIso(): string {
  return new Date().toISOString();
}

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export interface UseF2LAlgorithmsResult {
  ready: boolean;
  all: F2LAlgorithmRecord[];
  forF2L: (f2lId: F2LId) => F2LAlgorithmRecord[];
  starredFor: (f2lId: F2LId) => F2LAlgorithmRecord | null;
  add: (input: { f2lId: F2LId; algorithm: string; auf?: Auf }) => F2LAlgorithmRecord;
  update: (
    id: string,
    patch: Partial<Pick<F2LAlgorithmRecord, 'algorithm' | 'auf'>>,
  ) => void;
  setStar: (id: string) => void;
  remove: (id: string) => void;
  /** Records a time; returns its id, or null when the time is invalid. */
  addTime: (algorithmId: string, seconds: number, scope?: TimeScope) => string | null;
  removeTime: (algorithmId: string, timeId: string) => void;
}

export function useF2LAlgorithms(): UseF2LAlgorithmsResult {
  const records = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  // Store snapshots differ between server and client, so `ready` must flip
  // only after hydration (a `typeof window` check would mismatch the SSR markup).
  const ready = useMounted();

  const persistence = usePersistence();
  const writable = persistence.mode === 'guest' || (persistence.mode === 'account' && persistence.online && !persistence.error);
  useEffect(() => {
    if (canWriteData()) listPresetAlgorithms();
  }, [writable]);

  const forF2L = useCallback(
    (f2lId: F2LId) => records.filter((r) => r.f2lId === f2lId),
    [records],
  );

  const starredFor = useCallback(
    (f2lId: F2LId): F2LAlgorithmRecord | null =>
      records.find((r) => r.f2lId === f2lId && r.isStarred) ?? null,
    [records],
  );

  const add = useCallback<UseF2LAlgorithmsResult['add']>((input) => {
    const created: F2LAlgorithmRecord = {
      id: newId(),
      f2lId: input.f2lId,
      auf: input.auf ?? 'U0',
      algorithm: input.algorithm.trim(),
      times: [],
      isStarred: false,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    mutate((prev) => [...prev, addedTo(prev, created)]);
    return created;
  }, []);

  const update = useCallback<UseF2LAlgorithmsResult['update']>((id, patch) => {
    mutate((prev) =>
      prev.map((r) =>
        r.id === id
          ? {
              ...r,
              ...patch,
              algorithm:
                patch.algorithm !== undefined
                  ? patch.algorithm.trim()
                  : r.algorithm,
              updatedAt: nowIso(),
            }
          : r,
      ),
    );
  }, []);

  const setStar = useCallback((id: string) => {
    mutate((prev) => {
      const target = prev.find((r) => r.id === id);
      if (!target) return prev;
      const now = nowIso();
      return prev.map((r) => {
        if (r.f2lId !== target.f2lId) return r;
        const want = r.id === id;
        if (r.isStarred === want) return r;
        return { ...r, isStarred: want, updatedAt: now };
      });
    });
  }, []);

  const remove = useCallback((id: string) => {
    mutate((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const addTime = useCallback((algorithmId: string, seconds: number, scope?: TimeScope): string | null => {
    if (!Number.isFinite(seconds) || seconds <= 0) return null;
    const t: TimeRecord = {
      id: newId(),
      seconds,
      recordedAt: nowIso(),
      ...(scope ? { scope } : {}),
    };
    mutate((prev) =>
      prev.map((r) =>
        r.id === algorithmId
          ? { ...r, times: [t, ...r.times], updatedAt: nowIso() }
          : r,
      ),
    );
    return t.id;
  }, []);

  const removeTime = useCallback((algorithmId: string, timeId: string) => {
    mutate((prev) =>
      prev.map((r) =>
        r.id === algorithmId
          ? {
              ...r,
              times: r.times.filter((t) => t.id !== timeId),
              updatedAt: nowIso(),
            }
          : r,
      ),
    );
  }, []);

  return useMemo(
    () => ({
      ready,
      all: records,
      forF2L,
      starredFor,
      add,
      update,
      setStar,
      remove,
      addTime,
      removeTime,
    }),
    [
      ready,
      records,
      forF2L,
      starredFor,
      add,
      update,
      setStar,
      remove,
      addTime,
      removeTime,
    ],
  );
}
