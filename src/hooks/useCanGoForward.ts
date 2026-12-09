'use client';

import { useSyncExternalStore } from 'react';

// Whether the web view's history has a page ahead of this one (the side
// strip's forward), through the Navigation API; false where it is missing.
type Navigation = EventTarget & { canGoForward: boolean };
const navigation = () => (typeof window === 'undefined' ? undefined : (window as unknown as { navigation?: Navigation }).navigation);

function subscribe(listener: () => void) {
  const nav = navigation();
  nav?.addEventListener('currententrychange', listener);
  return () => nav?.removeEventListener('currententrychange', listener);
}

export function useCanGoForward(): boolean {
  return useSyncExternalStore(subscribe, () => navigation()?.canGoForward ?? false, () => false);
}
