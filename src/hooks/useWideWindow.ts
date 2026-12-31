'use client';

import { useSyncExternalStore } from 'react';

/** As Tailwind's `lg`: from here a page has two columns. */
const WIDE = '(min-width: 64rem)';

const subscribe = (listener: () => void) => {
  const media = window.matchMedia(WIDE);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
};

/**
 * Whether the window is wide enough for two columns, for what CSS alone
 * cannot do: put a page's parts in another order for screen readers and Tab
 * too. False on the server, so only for what is drawn in the browser.
 */
export const useWideWindow = () => useSyncExternalStore(subscribe, () => window.matchMedia(WIDE).matches, () => false);
