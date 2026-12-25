'use client';

import { useEffect, useRef, useState } from 'react';
import { useSolves } from '@/hooks/useSolves';
import { useVideoSolves } from '@/hooks/useVideoSolves';
import { keptAt, readKept, type ReadAgain } from '@/lib/camera/kept-solves';
import { deleteSolve, saveSolve } from '@/lib/solve-store';
import { measuredRecord } from '@/lib/solve/measured-record';
import { withReadTurns } from '@/lib/solve/video-solve';
import type { LiveStage, LiveThread } from '@/lib/video-reader/live-client';
import { RecordLead } from './SolveRecords';
import { SolveResult } from './SolveScreens';
import { buttonClass, CARD, Loader, SettingRow } from './ui';

// The solves whose frames were kept on the phone (lib/camera/kept-solves.ts),
// each to be read again from its scramble to the solved cube, looked at and
// kept: as a Full Solve that counts, where nothing else could have been
// turned, or as a solve from the camera, which does not. As the camera's
// screen: in developer mode, in the iOS app and in Japanese only.

/** A row for each, by when it was kept. */
export function KeptSolveRows({ names, onRead }: { names: readonly string[]; onRead: (name: string) => void }) {
  // The screen is in Japanese whatever the app's language is.
  const when = new Intl.DateTimeFormat('ja-JP', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return names.map((name) => {
    const at = keptAt(name);
    return (
      <SettingRow key={name} label={`${at ? when.format(at) : name} のソルブ`}>
        <button type="button" data-ui="KeptSolves.read" onClick={() => onRead(name)} className={`${buttonClass('secondary', 'sm')} min-w-36`}>読み直す</button>
      </SettingRow>
    );
  });
}

const STAGE: Record<LiveStage, string> = { frames: 'コマを読んでいます', search: '手順を確かめています' };

/** One of them read again, and what to do with it. */
export function KeptSolveRead({ name, thread, onBack }: { name: string; thread: LiveThread | null; onBack: () => void }) {
  const [going, setGoing] = useState<{ stage: LiveStage; part: number }>({ stage: 'frames', part: 0 });
  const [found, setFound] = useState<ReadAgain | 'failed' | null>(null);
  useEffect(() => {
    if (!thread) return;
    let here = true;
    const reading = readKept(name, thread, (stage, part) => { if (here) setGoing({ stage, part }); });
    reading.done.then((read) => { if (here && read) setFound(read); }, (error) => {
      console.warn('The kept solve could not be read again', error);
      if (here) setFound('failed');
    });
    return () => {
      here = false;
      reading.leave();
    };
  }, [name, thread]);

  if (found && found !== 'failed') return <Found found={found} onBack={onBack} />;
  return (
    <section data-ui="KeptSolves.reading" aria-label="残した映像を読み直す"
      className={`${CARD} mx-auto flex min-h-[min(calc(100dvh-9rem),26rem)] w-full max-w-lg flex-col items-center justify-center gap-6 p-6 text-center`}>
      <div role="status" className="flex min-h-14 flex-col items-center justify-center gap-3 text-sm text-zinc-600 dark:text-zinc-300">
        {found ? 'この映像は読めませんでした。' : (
          <>
            <Loader className="size-6 text-[#43bd89]" />
            <span>{STAGE[going.stage]} <span className="inline-block w-10 text-right font-mono tabular-nums">{Math.round(going.part * 100)}%</span></span>
          </>
        )}
      </div>
      <button type="button" onClick={onBack} className={`${buttonClass('secondary', 'lg')} min-w-32`}>{found ? '戻る' : 'やめる'}</button>
    </section>
  );
}

type Kept = 'counted' | 'camera';
const SAVED: Record<Kept, string> = { counted: '記録に追加しました', camera: 'カメラのソルブとして残しました' };

function Found({ found: { read, camera, counted, sure, recordIds }, onBack }: { found: ReadAgain; onBack: () => void }) {
  const { solves } = useSolves('cfop');
  const filmed = useVideoSolves('cfop');
  const [saved, setSaved] = useState<Kept | 'failed' | null>(null);
  const done = saved && saved !== 'failed' ? saved : null;
  // Kept at its stop, it is in the records already: the turns are added to that one.
  const there = solves.find(({ id }) => recordIds.includes(id)), asCamera = filmed.some(({ id }) => id === camera.id);
  const inRecords = !!there?.turns && !there.turnsUnsure;
  /** Its time is in the records, by hand: any turns can go there, marked where nobody is sure of them. One that is not there counts only when it was read for sure. */
  const canCount = !!there || !!counted;
  const saving = useRef(false);
  const keep = async (kind: Kept) => {
    if (saving.current) return;
    saving.current = true;
    try {
      await saveSolve(kind === 'camera' ? camera : there ? withReadTurns(measuredRecord(there), camera, sure) : counted!);
      // Kept one way or the other, never both.
      if (kind === 'counted' && asCamera) await deleteSolve('cfop', camera);
      setSaved(kind);
    } catch (error) {
      console.warn('The solve could not be kept', error);
      saving.current = false;
      setSaved('failed');
    }
  };
  const said = done ? SAVED[done] : saved === 'failed' ? '記録に追加できませんでした。もう一度押してください。'
    : inRecords ? 'このソルブは記録に追加してあります。'
      : there ? `${there.turns ? '記録の手順は未確認です。追加すると、この手順に替わります。' : 'タイムは記録にあります。追加すると、手順も加わります。'}${sure ? '' : '\nはっきりとは読めなかったので、未確認の印が付きます。'}`
        : counted ? '追加すると、Full Solve の記録と平均に数えます。'
          : 'スクランブルからそろうまで、はっきりとは読めませんでした。\n数えないソルブとしてだけ残せます。';
  return (
    <div data-ui="KeptSolves.found">
      <SolveResult record={counted ?? camera} label="読み直したソルブ" lead={<RecordLead record={counted ?? camera} star={false} />} actions={(
        <div className="flex flex-col items-center gap-3 text-center">
          <p role="status" className="min-h-6 whitespace-pre-line text-sm font-medium leading-6 text-zinc-800 dark:text-zinc-100">{said}</p>
          {/* Pressed, they stay where they are: a second press must find nothing else there. */}
          {canCount && <button type="button" disabled={!!done || inRecords} onClick={() => void keep('counted')} className={`${buttonClass('primary', 'lg')} w-full max-w-72`}>記録に追加する</button>}
          <div className="flex w-full max-w-72 flex-wrap justify-center gap-2">
            <button type="button" disabled={!!done || !!there || asCamera} onClick={() => void keep('camera')} className={`${buttonClass('secondary', 'lg')} grow`}>数えずに残す</button>
            <button type="button" onClick={onBack} className={`${buttonClass('secondary', 'lg')} grow`}>戻る</button>
          </div>
          <p className="text-xs leading-5 text-zinc-500 dark:text-zinc-400">
            {read.lead !== undefined && <>次の候補との差 <span translate="no" className="font-mono tabular-nums">{read.lead.toFixed(1)}</span> ・ </>}
            色の当てはまり <span translate="no" className="font-mono tabular-nums">{read.fit.toFixed(2)}</span>
          </p>
        </div>
      )} />
    </div>
  );
}
