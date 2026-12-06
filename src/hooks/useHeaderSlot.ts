'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { getHeaderSlot, subscribeHeaderSlots, type HeaderSlotId } from '@/lib/header-slots';

/**
 * The app header's slot to portal into, null until the header has mounted
 * it (on the server, while hydrating, and for the first render of a page
 * reached from the top page); the page draws again once it is there.
 */
export function useHeaderSlot(id: HeaderSlotId): HTMLElement | null {
  const getSnapshot = useCallback(() => getHeaderSlot(id), [id]);
  return useSyncExternalStore(subscribeHeaderSlots, getSnapshot, () => null);
}
