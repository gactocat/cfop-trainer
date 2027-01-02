'use client';

// MOCK-UP ONLY: the switch between the looks of the replay's line, over a solve's result.
import { useSyncExternalStore } from 'react';
import { getLook, getServerLook, LOOK_CHOICES, setLook, subscribeLook } from '@/lib/replay-bar-sample';
import { Segmented } from './ui';

export const useReplayBarLook = () => useSyncExternalStore(subscribeLook, getLook, getServerLook);

export function ReplayBarSample() {
  const look = useReplayBarLook();
  return (
    <div data-ui="ReplayBarSample" className="mb-item flex justify-center">
      <Segmented label="再生バーの見本" value={look} onChange={setLook}
        options={LOOK_CHOICES.map((value) => ({ value, label: value === 'now' ? '今の形' : value.toUpperCase() }))} />
    </div>
  );
}
