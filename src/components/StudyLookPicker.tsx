'use client';

// Study only (branch study/cube-texture, never for main): the cube looks
// side by side on a real device. While a 3D cube is on the page, a slim
// column at the window's right edge (left with a side strip on the right)
// switches every cube's look in place (cube-look.ts) and keeps it for the
// next pages and loads; under it, the last cube animation's frames over
// 25 ms and its longest frame (cube-frame-meter.ts). It sits in the page's
// side margin, just under the header: lower, a case's links to its
// neighbours and the scramble screen's cube reach into that margin at 375.
// It steps aside while timing.

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { getCubeCount, getCubeLook, setCubeLook, subscribeCubes } from '@/lib/cube-look';
import { watchFrameReading } from '@/lib/cube-frame-meter';
import { STUDY_LOOK_IDS, type StudyLookId } from '@/lib/cube-look-study';
import { selectionHaptic } from '@/lib/haptics';

const NAMES: Record<StudyLookId, string> = { today: '今', a: 'a', b: 'b', c: 'c', d: 'd', e: 'e', f: 'f' };

const noCubes = () => 0;
const todayLook = (): StudyLookId => 'today';

export function StudyLookPicker() {
  const cubes = useSyncExternalStore(subscribeCubes, getCubeCount, noCubes);
  const look = useSyncExternalStore(subscribeCubes, getCubeLook, todayLook);
  // The readout is written in place, not rendered: it changes while the cube moves.
  const dropped = useRef<HTMLSpanElement>(null);
  const worst = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!cubes) return;
    return watchFrameReading((reading) => {
      if (!dropped.current || !worst.current) return;
      dropped.current.textContent = String(reading.dropped);
      dropped.current.dataset.state = reading.dropped > 0 ? 'bad' : 'good';
      worst.current.textContent = String(reading.worst);
    });
  }, [cubes]);
  if (!cubes) return null;
  return (
    <div data-ui="StudyLookPicker" data-timer-hide translate="no"
      className="fixed top-[calc(env(safe-area-inset-top)+var(--app-header)+2.25rem)] right-[max(2px,env(safe-area-inset-right))] z-30 flex w-6 flex-col items-stretch gap-px rounded-md bg-zinc-200/80 p-0.5 text-zinc-500 select-none [:root[data-side-strip=right]_&]:right-auto [:root[data-side-strip=right]_&]:left-[max(2px,env(safe-area-inset-left))] dark:bg-zinc-800/80 dark:text-zinc-400">
      <div role="radiogroup" aria-label="Cube look" className="flex flex-col gap-px">
        {STUDY_LOOK_IDS.map((id) => (
          <button key={id} type="button" role="radio" aria-checked={id === look} lang={id === 'today' ? 'ja' : undefined}
            title={id === 'today' ? 'Today (A2)' : `Look ${id}`}
            onClick={() => {
              if (id === look) return;
              selectionHaptic();
              setCubeLook(id);
            }}
            className={`press-none h-[22px] rounded text-[12px] leading-none font-medium ${id === look
              ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-600 dark:text-zinc-50'
              : ''}`}>
            {NAMES[id]}
          </button>
        ))}
      </div>
      <div title="Last cube animation: frames over 25 ms, and the longest frame in ms"
        className="mt-0.5 flex flex-col items-center pb-0.5 text-center text-[9px] leading-[11px] tabular-nums">
        <span className="text-[7px] leading-[9px] uppercase">drop</span>
        <span ref={dropped} className="text-[11px] font-semibold data-[state=bad]:text-orange-600 data-[state=good]:text-emerald-700 dark:data-[state=bad]:text-orange-400 dark:data-[state=good]:text-emerald-400">–</span>
        <span className="text-[7px] leading-[9px] uppercase">max</span>
        <span ref={worst} className="text-[11px] font-semibold">–</span>
      </div>
    </div>
  );
}
