'use client';

import { useRef, useState } from 'react';
import { deleteSolve, saveSolve } from '@/lib/solve-store';
import { measuredRecord } from '@/lib/solve/measured-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { countedId, countedSolve } from '@/lib/solve/video-solve';
import { buttonClass } from './ui';

/**
 * On the page of a solve kept uncounted from the camera and timed by hand
 * (canBeCounted): makes it a Full Solve that counts, in place of the one
 * that does not. Its id is worked out from the other's, so pressed twice, or
 * on two devices, it is there once, and the page finds it by the old one. Developer mode, in Japanese only.
 */
export function CountCameraSolve({ record }: { record: SolveRecord }) {
  const [failed, setFailed] = useState(false);
  const pressed = useRef(false);
  const count = async () => {
    if (pressed.current) return;
    pressed.current = true;
    const counted = { ...countedSolve(measuredRecord(record)), id: countedId(record.id) };
    try {
      await saveSolve(counted);
    } catch (error) {
      console.warn('The solve could not be counted', error);
      pressed.current = false;
      setFailed(true);
      return;
    }
    // Only once the other is there.
    await deleteSolve('cfop', record).catch((error) => console.warn('The uncounted solve could not be deleted', error));
  };
  return (
    <div data-ui="CountCameraSolve" className="flex flex-col items-center gap-2 text-center">
      <button type="button" onClick={() => void count()} className={buttonClass('primary')}>記録に数える</button>
      <p role="status" className="text-xs leading-5 text-zinc-500 dark:text-zinc-400">{failed ? '記録に追加できませんでした。もう一度押してください。' : '手で計ったタイムを、Full Solve の記録と平均に数えます。'}</p>
    </div>
  );
}
