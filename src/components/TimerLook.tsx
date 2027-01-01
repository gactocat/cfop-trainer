'use client';

import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useLocale } from '@/hooks/useLocale';
import { useMounted } from '@/hooks/useMounted';
import { getServerSnapshot, getSnapshot, setTimerLook, subscribe, type TimerLook } from '@/lib/timer-look';
import { useScreenHidden } from './KeptScreen';
import { Segmented } from './ui';

// A trial on this branch only, not for main: the timer's looks and the switch between them.

export const useTimerLook = (): TimerLook => useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

/** In the header's middle, over the logo, so neither look has less room for it; away while the time is held for and runs. */
export function TimerLookSwitch() {
  const look = useTimerLook();
  const ja = useLocale().locale === 'ja';
  const hidden = useScreenHidden();
  const mounted = useMounted();
  if (!mounted || hidden) return null;
  return createPortal(
    <div data-ui="TimerLookSwitch" data-timer-hide className="timer-look">
      <Segmented<TimerLook> label={ja ? '画面' : 'Look'} value={look} onChange={setTimerLook}
        options={[{ value: 'ring', label: ja ? '今の画面' : 'Now' }, { value: 'digits', label: ja ? '数字だけ' : 'Digits' }, { value: 'edges', label: ja ? '両端' : 'Edges' }]} />
    </div>, document.body);
}
