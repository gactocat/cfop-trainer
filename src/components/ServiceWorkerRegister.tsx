'use client';

import { useEffect } from 'react';
import { isNativeApp } from '@/lib/native';
import { getTimerFocus } from '@/lib/timer-focus';

/** From the load of a page to the first look whether it is quiet enough to keep others (lib/offline-pages.ts). */
const OFFLINE_PAGES_MS = 3000;

// Registers /sw.js after the page becomes interactive, in production builds
// only. The dev server keeps its chunk names across edits, so a cached copy
// would mix old and new code (new screens showing old, missing messages);
// there any earlier registration is removed instead.
export function ServiceWorkerRegister(): null {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isNativeApp() || process.env.NEXT_PUBLIC_NATIVE_APP === '1') return;
    if (!('serviceWorker' in navigator)) return;
    if (process.env.NODE_ENV !== 'production') {
      void navigator.serviceWorker.getRegistrations().then((registrations) => {
        for (const registration of registrations) void registration.unregister();
      });
      return;
    }

    const register = () => {
      navigator.serviceWorker.register('/sw.js').then(() => {
        // The pages people start from, kept for offline use: once this one has long been shown.
        const start = () => {
          // Until it has been tried on Vercel's build: only where this is set by hand.
          if (localStorage.getItem('cfop:offline-pages-try') === null) return;
          if (getTimerFocus()) { setTimeout(start, OFFLINE_PAGES_MS); return; }
          void navigator.serviceWorker.ready
            .then((registration) => import('@/lib/offline-pages').then(({ keepOfflinePages }) => keepOfflinePages(registration)))
            .catch(() => { /* Its code did not load: next time. */ });
        };
        setTimeout(start, OFFLINE_PAGES_MS);
      }, (err) => {
        // Registration failures shouldn't crash the app; surface in devtools.
        console.warn('Service worker registration failed:', err);
      });
    };

    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register, { once: true });
    }
  }, []);

  return null;
}
