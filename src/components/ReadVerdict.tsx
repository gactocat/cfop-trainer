'use client';

import { useEffect, useRef, useState } from 'react';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { saveSolve } from '@/lib/solve-store';
import { DOUBTFUL_FIT } from '@/lib/video-reader/colour-fit';
import { buttonClass } from './ui';

/**
 * How well the colours fit, and the question. Answered, the words and the
 * buttons change in place, so nothing around them moves.
 */
export function ReadVerdict({ record, link, read = true, again, onAgain, onKept, onVerdict }: {
  record: SolveRecord;
  link: string | null;
  /** False for a time whose turns were not read: there is nothing to judge, only to keep. */
  read?: boolean;
  /** The button on to the next one. */
  again: string;
  onAgain: () => void;
  onKept?: () => void;
  /** Told what was said, once. */
  onVerdict?: (right: boolean) => void;
}) {
  const [verdict, setVerdict] = useState<'right' | 'wrong' | 'failed' | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  // Said to be kept only once it is; that takes a moment, so nothing shows meanwhile.
  const saving = useRef(false);
  const right = () => {
    if (saving.current) return;
    saving.current = true;
    onVerdict?.(true);
    saveSolve(record).then(() => { onKept?.(); setVerdict('right'); }, (error) => { console.warn('The solve could not be kept', error); setVerdict('failed'); });
  };
  const wrong = () => {
    if (saving.current) return;
    setVerdict('wrong');
    onVerdict?.(false);
  };
  const words = { right: '記録に追加しました', wrong: '記録には追加していません', failed: '記録に追加できませんでした' };
  const fit = record.videoFit!;
  return (
    <div data-ui="ReadVerdict" className="flex flex-col items-center gap-3 text-center">
      <p role="status" className="text-sm font-medium text-zinc-800 dark:text-zinc-100">{verdict ? words[verdict] : read ? 'この読み取りは合っていますか' : ''}</p>
      <div className="flex justify-center gap-2">
        {verdict === null && read ? (
          <>
            <button type="button" onClick={right} className={`${buttonClass('primary', 'lg')} min-w-32`}>合っている</button>
            <button type="button" onClick={wrong} className={`${buttonClass('secondary', 'lg')} min-w-32`}>違う</button>
          </>
        ) : (
          <>
            {read ? (
              <button type="button" disabled={!link} className={`${buttonClass('secondary', 'lg')} min-w-32`}
                onClick={() => void navigator.clipboard.writeText(link!).then(() => setCopied(true), (error) => console.warn('Could not copy', error))}>
                {copied ? 'コピーしました' : 'リンクをコピー'}
              </button>
            ) : (
              <button type="button" disabled={verdict !== null} onClick={right} className={`${buttonClass('primary', 'lg')} min-w-32`}>時間だけ残す</button>
            )}
            <button type="button" onClick={onAgain} className={`${buttonClass('secondary', 'lg')} min-w-32`}>{again}</button>
          </>
        )}
      </div>
      {read && <p className="text-xs leading-5 text-zinc-500 dark:text-zinc-400">
        色の当てはまり <span translate="no" className="font-mono tabular-nums">{fit.toFixed(2)}</span>
        {fit < DOUBTFUL_FIT && <span className="font-medium text-amber-700 dark:text-amber-300"> 読めていないかもしれません</span>}
      </p>}
    </div>
  );
}
