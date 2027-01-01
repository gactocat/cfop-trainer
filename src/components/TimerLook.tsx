'use client';

import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useLocale } from '@/hooks/useLocale';
import { useMounted } from '@/hooks/useMounted';
import { getServerSnapshot, getSnapshot, setTimerLook, subscribe, type TimerLook } from '@/lib/timer-look';
import { useScreenHidden } from './KeptScreen';
import { Segmented } from './ui';

// A trial on this branch only, not for main: the two ways to set a penalty and the switch between them.

export const useTimerLook = (): TimerLook => useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

/** In the header's middle, over the logo, so neither way has less room for it; away while the time is held for and runs. */
export function TimerLookSwitch() {
  const look = useTimerLook();
  const ja = useLocale().locale === 'ja';
  const hidden = useScreenHidden();
  const mounted = useMounted();
  if (!mounted || hidden) return null;
  return createPortal(
    <div data-ui="TimerLookSwitch" data-timer-hide className="timer-look">
      <Segmented<TimerLook> label={ja ? 'ペナルティの出し方' : 'Penalty'} value={look} onChange={setTimerLook}
        options={[{ value: '1', label: '1' }, { value: '2', label: '2' }]} />
    </div>, document.body);
}
