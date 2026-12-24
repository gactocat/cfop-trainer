'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from '@/hooks/useAppNavigation';
import { useDevMode } from '@/hooks/useDevMode';
import { isNativeApp, NativeBridge } from '@/lib/native';
import { SITE } from '@/lib/share-image/payload';
import { solveLink } from '@/lib/solve/solve-link';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { saveSolve } from '@/lib/solve-store';
import { filmedRecord } from '@/lib/solve/video-solve';
import type { VideoFrameInfo } from '@/lib/video-frames/frame-source';
import { openNative, VideoFrames } from '@/lib/video-frames/native-frames';
import { DOUBTFUL_FIT } from '@/lib/video-reader/colour-fit';
import { ReadError, type ReadProblem } from '@/lib/video-reader/read-error';
import { readVideo, type ReadStage, type ReadVideo } from '@/lib/video-reader/reader-client';
import { RecordLead } from './SolveRecords';
import { SolveResult } from './SolveScreens';
import { buttonClass, CARD, Loader } from './ui';

// A solve read from a video, on the phone (docs/video-solve.md): pick one,
// wait, and see the solve as any solve's result is shown, with its replay
// held as in the video. Then say whether it was read right: only then is it
// kept. In developer mode only, in the iOS app only and in Japanese only.
// Nothing here is sent anywhere, so the result has no Share (its image is
// drawn by the server): its link is made here and only copied.

// A line break in a body is where it reads best on a phone.
const PROBLEMS: Record<ReadProblem, { title: string; body: string }> = {
  'no-cube': { title: 'キューブが見つかりませんでした', body: 'キューブが大きくはっきり映っている\n動画を選んでください。' },
  'not-solved': { title: '終わりでキューブがそろっていません', body: 'そろったところまで映っている\n動画を選んでください。' },
  'too-short': { title: '動画が短すぎます', body: '3 秒以上の動画を選んでください。' },
  'no-turns': { title: '回した手が見つかりませんでした', body: 'スクランブルした状態から始まる\n動画を選んでください。' },
};
const CANCELLED = { title: '読み取りをやめました', body: 'もう一度、動画を選べます。' };
const UNREADABLE = { title: '動画を読めませんでした', body: 'もう一度試すか、\n別の動画を選んでください。' };

interface Done {
  record: SolveRecord;
  link: string | null;
  read: ReadVideo;
  info: VideoFrameInfo;
  /** MB: the app's own at most, and how far the device's free memory fell. */
  memory: { app: number; device: number };
}

type Screen =
  | { on: 'start'; message?: { title: string; body: string } }
  | { on: 'receiving'; part: number | null }
  | { on: 'reading'; part: number; stage: ReadStage }
  | { on: 'done'; done: Done };

export function VideoSolve() {
  const router = useRouter();
  const { known, active } = useDevMode();
  const [screen, setScreen] = useState<Screen>({ on: 'start' });
  // On the simulator the checks open this screen without an account, with a video to read.
  const [test, setTest] = useState<Awaited<ReturnType<typeof VideoFrames.test>> | null>(null);
  const running = useRef<AbortController | null>(null);
  const allowed = isNativeApp() && (active || !!test?.simulator);

  const read = useCallback(async (path: string) => {
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    setScreen({ on: 'reading', part: 0, stage: 'frames' });
    await NativeBridge.keepAwake({ enabled: true });
    await VideoFrames.startMemory();
    try {
      const source = await openNative(path);
      try {
        const result = await readVideo(source, { signal, onProgress: (part, stage) => setScreen({ on: 'reading', part, stage }) });
        const memory = await VideoFrames.peakMemory();
        const { info } = source;
        const made = filmedRecord({ ...result.solve, scrambleHolding: { top: 'white', front: 'green' } }, filmedAt(info));
        if (!made) throw new Error('The solve read is none');
        const record = { ...made.record, videoFit: result.solve.fit };
        const done = { record, link: solveLink(record, SITE), read: result, info, memory: { app: memory.appBytes / 2 ** 20, device: memory.deviceDropBytes / 2 ** 20 } };
        void NativeBridge.debugLog({ message: `video-solve ${JSON.stringify({ ms: result.ms, steps: result.solve.ms, frames: result.solve.frames, memory: done.memory, notation: result.solve.notation, fit: result.solve.fit, link: done.link })}` });
        setScreen({ on: 'done', done });
      } finally {
        await source.close();
      }
    } catch (error) {
      if (signal.reason === LEFT) return;
      if (!signal.aborted && !(error instanceof ReadError)) console.warn('The video could not be read', error);
      setScreen({ on: 'start', message: signal.aborted ? CANCELLED : error instanceof ReadError ? PROBLEMS[error.problem] : UNREADABLE });
    } finally {
      running.current = null;
      await VideoFrames.discard();
      await NativeBridge.keepAwake({ enabled: false });
    }
  }, []);

  const pick = async () => {
    const progress = await VideoFrames.addListener('progress', ({ fraction }) => setScreen((was) => (was.on === 'receiving' ? { on: 'receiving', part: fraction } : was)));
    setScreen({ on: 'receiving', part: null });
    try {
      const picked = await VideoFrames.pick({});
      if (picked.canceled) setScreen({ on: 'start' });
      else await read(picked.path);
    } catch {
      setScreen({ on: 'start', message: UNREADABLE });
    } finally {
      void progress.remove();
    }
  };

  useEffect(() => {
    if (!isNativeApp()) return;
    let here = true;
    void VideoFrames.test().then((args) => {
      if (!here) return;
      setTest(args);
      if (args.file) void read(args.file);
    });
    return () => {
      here = false;
      running.current?.abort(LEFT);
    };
  }, [read]);

  useEffect(() => {
    if (!isNativeApp() || (known && !active && test && !test.simulator)) router.replace('/');
  }, [known, active, test, router]);

  if (!allowed) return null;
  if (screen.on === 'done') return <ReadResult key={screen.done.record.id} done={screen.done} onAgain={() => setScreen({ on: 'start' })} />;
  return (
    <section data-ui="VideoSolve" aria-label="動画から読む"
      className={`${CARD} mx-auto flex min-h-[min(calc(100dvh-9rem),30rem)] w-full max-w-lg flex-col items-center justify-center gap-6 p-6 text-center`}>
      {screen.on === 'start' ? (
        <>
          <Words title={screen.message?.title ?? '動画からソルブを読む'} live={!!screen.message}>
            {screen.message?.body ?? '手順と持ち方を読み取ります。\n動画はこの端末の外に送りません。'}
          </Words>
          <button type="button" onClick={() => void pick()} className={buttonClass('primary', 'lg')}>動画を選ぶ</button>
          <ul className="list-disc space-y-1 pl-4 text-left text-xs leading-5 text-zinc-500 dark:text-zinc-400">
            <li>スクランブルした状態から、そろうまで映っている</li>
            <li>キューブが大きく、手のかげになっていない</li>
          </ul>
        </>
      ) : <Waiting screen={screen} onCancel={() => running.current?.abort(new Error('cancelled'))} />}
    </section>
  );
}

/** The reason of an abort because the screen was left: nothing is said. */
const LEFT = 'left';

/** When it was filmed, as the file says; now when it does not, or says a time to come. */
function filmedAt({ filmed }: VideoFrameInfo): Date | undefined {
  return filmed && filmed > 0 && filmed <= Date.now() ? new Date(filmed) : undefined;
}

function Words({ title, live = false, children }: { title: string; live?: boolean; children: ReactNode }) {
  return (
    <div role={live ? 'status' : undefined} className="space-y-2">
      <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">{title}</h2>
      <p className="mx-auto max-w-xs whitespace-pre-line text-sm leading-6 text-zinc-600 dark:text-zinc-300">{children}</p>
    </div>
  );
}

/** Waiting for the video from Photos (it may have to come from iCloud), then for it to be read. */
function Waiting({ screen, onCancel }: { screen: Extract<Screen, { on: 'receiving' | 'reading' }>; onCancel: () => void }) {
  const reading = screen.on === 'reading';
  const title = !reading ? '動画を受け取っています' : screen.stage === 'frames' ? 'キューブを読んでいます' : '手順を探しています';
  const percent = Math.round((screen.part ?? 0) * 100);
  return (
    <>
      <Words title={title}>{reading ? 'この画面を開いたままお待ちください。' : 'iCloud にある動画は、少し時間がかかります。'}</Words>
      <div className="w-full max-w-xs">
        <div role="progressbar" aria-label={title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={screen.part === null ? undefined : percent}
          className="h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700">
          <div style={{ width: `${percent}%` }} className="h-full rounded-full bg-emerald-600 transition-[width] duration-200 ease-linear motion-reduce:transition-none dark:bg-emerald-500" />
        </div>
        <p className="mt-2 flex h-5 items-center justify-center font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
          {screen.part === null ? <Loader className="size-4 text-[#43bd89]" /> : `${percent}%`}
        </p>
      </div>
      <button type="button" onClick={onCancel} disabled={!reading} className={`${buttonClass('secondary', 'lg')} ${reading ? '' : 'invisible'}`}>キャンセル</button>
    </>
  );
}

function ReadResult({ done, onAgain }: { done: Done; onAgain: () => void }) {
  const { record, link, read, info, memory } = done;
  return (
    <div data-ui="VideoSolve.result" className="space-y-3">
      <SolveResult record={record} label="動画から読んだソルブ" lead={<RecordLead record={record} star={false} />}
        actions={<Verdict record={record} link={link} onAgain={onAgain} />} />
      <StepTimes read={read} info={info} memory={memory} />
    </div>
  );
}

/**
 * How well the colours fit, and the question. Answered, the words and the
 * buttons change in place, so nothing around them moves.
 */
function Verdict({ record, link, onAgain }: { record: SolveRecord; link: string | null; onAgain: () => void }) {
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
    saveSolve(record).then(() => setVerdict('right'), (error) => { console.warn('The solve could not be kept', error); setVerdict('failed'); });
  };
  const words = { right: '記録に追加しました', wrong: '記録には追加していません', failed: '記録に追加できませんでした' };
  const fit = record.videoFit!;
  return (
    <div data-ui="VideoSolve.verdict" className="flex flex-col items-center gap-3 text-center">
      <p role="status" className="text-sm font-medium text-zinc-800 dark:text-zinc-100">{verdict ? words[verdict] : 'この読み取りは合っていますか'}</p>
      <div className="flex justify-center gap-2">
        {verdict === null ? (
          <>
            <button type="button" onClick={right} className={`${buttonClass('primary', 'lg')} min-w-32`}>合っている</button>
            <button type="button" onClick={() => { if (!saving.current) setVerdict('wrong'); }} className={`${buttonClass('secondary', 'lg')} min-w-32`}>違う</button>
          </>
        ) : (
          <>
            <button type="button" disabled={!link} className={`${buttonClass('secondary', 'lg')} min-w-32`}
              onClick={() => void navigator.clipboard.writeText(link!).then(() => setCopied(true), (error) => console.warn('Could not copy', error))}>
              {copied ? 'コピーしました' : 'リンクをコピー'}
            </button>
            <button type="button" onClick={onAgain} className={`${buttonClass('secondary', 'lg')} min-w-32`}>別の動画を読む</button>
          </>
        )}
      </div>
      <p className="text-xs leading-5 text-zinc-500 dark:text-zinc-400">
        色の当てはまり <span translate="no" className="font-mono tabular-nums">{fit.toFixed(2)}</span>
        {fit < DOUBTFUL_FIT && <span className="font-medium text-amber-700 dark:text-amber-300"> 読めていないかもしれません</span>}
      </p>
    </div>
  );
}

/** What each step took, for the developers: the numbers a phone gives cannot be had elsewhere. */
function StepTimes({ read: { solve, ms }, info, memory }: Pick<Done, 'read' | 'info' | 'memory'>) {
  const seconds = (value: number) => `${(value / 1000).toFixed(1)} 秒`;
  const rows = [
    ['合計', seconds(ms.total)],
    ['準備', seconds(ms.open)],
    ['コマ待ち', seconds(ms.frames)],
    ['面を探す', seconds(solve.ms.faces)],
    ['向き', seconds(solve.ms.poses)],
    ['色', seconds(solve.ms.colours)],
    ['手順の探索', seconds(solve.ms.search)],
    ['持ち方', seconds(solve.ms.moves)],
    ['スクランブル', seconds(solve.ms.scramble)],
    ['1 コマ', `${((solve.ms.faces + solve.ms.poses + solve.ms.colours) / solve.frames).toFixed(1)} ms`],
    ['コマ数', `${solve.seen}/${solve.frames}`],
    ['メモリ', `${memory.app.toFixed(0)}+${memory.device.toFixed(0)} MB`],
  ];
  return (
    <section data-ui="VideoSolve.times" aria-label="かかった時間" className={`${CARD} mx-auto w-full max-w-3xl p-4 wide:max-w-6xl`}>
      <h2 className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">{info.duration.toFixed(1)} 秒の動画にかかった時間</h2>
      <dl translate="no" className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-[11px] tabular-nums sm:grid-cols-4">
        {rows.map(([name, value]) => (
          <div key={name} className="flex justify-between gap-2">
            <dt className="text-zinc-500 dark:text-zinc-400">{name}</dt>
            <dd className="font-mono text-zinc-700 dark:text-zinc-200">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
