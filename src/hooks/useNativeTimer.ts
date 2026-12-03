'use client';

import { useEffect, useRef } from 'react';
import { useScreenHidden } from '@/components/KeptScreen';
import { isNativeApp, NativeBridge } from '@/lib/native';

let activeTimers = 0;

// Keep the screen on while anything needs it; one counter for every caller.
function holdAwake(): () => void {
  activeTimers += 1;
  void NativeBridge.keepAwake({ enabled: true }).catch(() => {});
  return () => {
    activeTimers -= 1;
    void NativeBridge.keepAwake({ enabled: activeTimers > 0 }).catch(() => {});
  };
}

/**
 * An attempt under way (`running`) is dropped, not recorded, by `abandon`
 * when it is left: the iOS app interrupted, or a page under the screen
 * opened (KeptScreen), as a swipe forward from the screen's edge can. The
 * edge swipes stay on while timing, as everywhere: going back unmounts the
 * screen, which drops the attempt with it.
 */
export function useNativeTimer(running: boolean, abandon: () => void) {
  useEffect(() => {
    if (!running || !isNativeApp()) return;
    const release = holdAwake();
    window.addEventListener('cfop:pause', abandon);
    return () => {
      window.removeEventListener('cfop:pause', abandon);
      release();
    };
  }, [running, abandon]);

  const hidden = useScreenHidden();
  const latest = useRef(abandon);
  useEffect(() => { latest.current = abandon; });
  useEffect(() => {
    if (running && hidden) latest.current();
  }, [running, hidden]);
}

/** Keep the app's screen on while `enabled`, e.g. while practising without touching it. */
export function useKeepAwake(enabled: boolean) {
  useEffect(() => {
    if (!enabled || !isNativeApp()) return;
    return holdAwake();
  }, [enabled]);
}
