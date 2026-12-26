'use client';

import { useEffect } from 'react';
import { eventTime } from '@/lib/hold-timer';
import { canWriteData } from '@/lib/persistence';

// Fire `handler` when the user presses Space anywhere on the page, EXCEPT
// while focus is in a text-entry control (input/textarea/select/content-
// editable) so typing an algorithm or a seconds value still works normally.
// Auto-repeat presses are ignored to avoid double-fires when the user holds
// the key down. The handler is given when the key went down (performance.now()
// time, the event's own), which a busy page does not make later.
export function useSpacebar(handler: (pressedAt: number) => void, active = true): void {
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== ' ') return;
      if (e.repeat || !canWriteData() || document.querySelector('[data-app-overlay]')) return;
      const target = e.target as (HTMLElement & { isContentEditable?: boolean }) | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable ||
        // A control that takes Space itself (a drill's guide band, DrillGuide).
        target?.closest?.('[data-own-space]')
      ) {
        return;
      }
      e.preventDefault();
      const now = performance.now();
      handler(eventTime(e.timeStamp, now) ?? now);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handler, active]);
}
