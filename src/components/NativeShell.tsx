'use client';

import { usePathname } from '@/hooks/useAppNavigation';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { usePersistence } from '@/hooks/usePersistence';
import { LAST_SCREEN_KEY, restorablePath } from '@/lib/last-screen';
import { isNativeApp, NativeBridge } from '@/lib/native';
import { isSideStripKnown, startSideStrip, subscribeSideStrip } from '@/lib/side-strip';

// The iOS app's side of its launch: the launch cover stays until the first
// screen is drawn as it will stay (data loaded, language and theme set, the
// header's icons down iPhone Duo's side strip if it has one), and
// each page is remembered for the next launch (lib/last-screen.ts).
export function NativeShell(): null {
  const pathname = usePathname();
  const { mode, error } = usePersistence();
  useEffect(startSideStrip, []);
  const stripKnown = useSyncExternalStore(subscribeSideStrip, isSideStripKnown, () => false);
  const settled = stripKnown && (!!error || (mode !== 'boot' && mode !== 'loading'));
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
