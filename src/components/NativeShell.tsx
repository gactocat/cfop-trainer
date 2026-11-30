'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { usePersistence } from '@/hooks/usePersistence';
import { LAST_SCREEN_KEY, restorablePath } from '@/lib/last-screen';
import { isNativeApp, NativeBridge } from '@/lib/native';

// The iOS app's side of its launch: the launch cover stays until the first
// screen is drawn as it will stay (data loaded, language and theme set), and
// each page is remembered for the next launch (lib/last-screen.ts).
export function NativeShell(): null {
  const pathname = usePathname();
  const { mode, error } = usePersistence();
  const settled = !!error || (mode !== 'boot' && mode !== 'loading');
  const told = useRef(false);

  useEffect(() => {
    if (!settled || told.current || !isNativeApp()) return;
    told.current = true;
    // Two frames: the screen has been painted, not just rendered.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      void NativeBridge.ready().catch(() => {});
    }));
  }, [settled]);

  useEffect(() => {
    if (!isNativeApp()) return;
    void import('@capacitor/preferences')
      .then(({ Preferences }) => Preferences.set({ key: LAST_SCREEN_KEY, value: restorablePath(pathname) }))
      .catch(() => {});
  }, [pathname]);

  return null;
}
