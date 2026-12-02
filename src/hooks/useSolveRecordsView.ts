'use client';

import { useSyncExternalStore } from 'react';
import { getServerSnapshot, getSnapshot, setSolveRecordsView, subscribe } from '@/lib/solve-records-view-store';

/** The records list's order and favourites filter, kept on this device (solve-records-view-store.ts). */
export function useSolveRecordsView() {
  const view = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return { ...view, setView: setSolveRecordsView };
}
