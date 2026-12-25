'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from '@/hooks/useAppNavigation';
import { useDevMode } from '@/hooks/useDevMode';
import { useLocale } from '@/hooks/useLocale';
import { isNativeApp, NativeBridge } from '@/lib/native';
import { MANY_A_SECOND, type VideoFrameInfo } from '@/lib/video-frames/frame-source';
import { openNative, VideoFrames } from '@/lib/video-frames/native-frames';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import { ReadError } from '@/lib/video-reader/read-error';
import { readVideo, type ReadStage, type VideoRead } from '@/lib/video-reader/reader-client';
import { guessedDirection } from '@/lib/video-reader/several';
import { buttonClass, CARD, ChevronIcon, Loader, MarkChip } from './ui';
import { videoSolveWords, type VideoSolveWords } from './video-solve-words';
import { isConfirmed, secondsText, VideoSolveOne, type VideoItem } from './VideoSolveOne';

// The solves of a video, on the phone (docs/video-solve.md): pick one, wait,
// and see the solves found in it; each opens with its replay, held as in the
// video, and a link (VideoSolveOne). In developer mode only and in the iOS
// app only. Nothing here is sent anywhere or added to the records: a solve
// read without its scramble cannot be told to be right.

interface Session {
  read: VideoRead;
  info: VideoFrameInfo;
  path: string;
  /** MB: the app's own at most, and how far the device's free memory fell. */
  memory: { app: number; device: number };
}

type Screen =
  | { on: 'start'; message?: { title: string; body: string } }
  | { on: 'receiving'; part: number | null }
  | { on: 'reading'; part: number; stage: ReadStage }
  | { on: 'solves'; session: Session };

export function VideoSolve() {
  const router = useRouter();
  const { locale } = useLocale();
  const words = videoSolveWords(locale), said = useRef(words);
  useEffect(() => { said.current = words; });
  const { known, active } = useDevMode();
  const [screen, setScreen] = useState<Screen>({ on: 'start' });
  // On the simulator the checks open this screen without an account, with a video to read.
  const [test, setTest] = useState<Awaited<ReturnType<typeof VideoFrames.test>> | null>(null);
  const running = useRef<AbortController | null>(null), open = useRef<VideoRead | null>(null);
  const allowed = isNativeApp() && (active || !!test?.simulator);

  /** The video's copy and what was read of it are let go of together. */
  const letGo = useCallback(async () => {
    open.current?.close();
    open.current = null;
    await VideoFrames.discard();
  }, []);

  const read = useCallback(async (path: string) => {
    const controller = new AbortController(), { signal } = controller;
    running.current = controller;
    setScreen({ on: 'reading', part: 0, stage: 'frames' });
    await NativeBridge.keepAwake({ enabled: true });
    await VideoFrames.startMemory();
    try {
      const source = await openNative(path, { perSecond: MANY_A_SECOND });
      const done = await readVideo(source, { signal, onProgress: (part, stage) => setScreen({ on: 'reading', part, stage }) }).finally(() => source.close());
      const memory = await VideoFrames.peakMemory();
      if (signal.aborted) {
        done.close();
        throw signal.reason;
      }
      open.current = done;
      const session = { read: done, info: { ...source.info, duration: Math.min(source.info.duration, done.length) }, path, memory: { app: memory.appBytes / 2 ** 20, device: memory.deviceDropBytes / 2 ** 20 } };
      void NativeBridge.debugLog({ message: `video-solve ${JSON.stringify({ ms: done.ms, memory: session.memory, solves: done.solves.map(({ range, notation, fit, score }) => ({ range, notation, fit, score })) })}` });
      setScreen({ on: 'solves', session });
    } catch (error) {
      await letGo();
      if (signal.reason === LEFT) return;
      if (!signal.aborted && !(error instanceof ReadError)) console.warn('The video could not be read', error);
      const { cancelled, problems, unreadable } = said.current;
      setScreen({ on: 'start', message: signal.aborted ? cancelled : error instanceof ReadError ? problems[error.problem] : unreadable });
    } finally {
      running.current = null;
      await NativeBridge.keepAwake({ enabled: false });
    }
  }, [letGo]);

  const pick = async () => {
    const progress = await VideoFrames.addListener('progress', ({ fraction }) => setScreen((was) => (was.on === 'receiving' ? { on: 'receiving', part: fraction } : was)));
    setScreen({ on: 'receiving', part: null });
    try {
      await letGo();
      const picked = await VideoFrames.pick({});
      if (picked.canceled) setScreen({ on: 'start' });
      else await read(picked.path);
    } catch {
      setScreen({ on: 'start', message: words.unreadable });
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
      if (running.current) running.current.abort(LEFT);
      else void letGo();
    };
  }, [read, letGo]);

  useEffect(() => {
    if (!isNativeApp() || (known && !active && test && !test.simulator)) router.replace('/');
  }, [known, active, test, router]);

  if (!allowed) return null;
  if (screen.on === 'solves') return <Solves key={screen.session.path} session={screen.session} words={words} onOther={() => void pick()} />;
  return (
    <section data-ui="VideoSolve" aria-label={words.title}
      className={`${CARD} mx-auto flex min-h-[min(calc(100dvh-9rem),30rem)] w-full max-w-lg flex-col items-center justify-center gap-6 p-6 text-center`}>
      {screen.on === 'start' ? (
        <>
          <Said title={screen.message?.title ?? words.title} live={!!screen.message}>{screen.message?.body ?? words.body}</Said>
          <button type="button" onClick={() => void pick()} className={buttonClass('primary', 'lg')}>{words.pick}</button>
          <ul className="list-disc space-y-1 pl-4 text-left text-xs leading-5 text-zinc-500 dark:text-zinc-400">
            {words.tips.map((tip) => <li key={tip}>{tip}</li>)}
          </ul>
        </>
      ) : <Waiting screen={screen} words={words} onCancel={() => running.current?.abort(new Error('cancelled'))} />}
    </section>
  );
}

/** The reason of an abort because the screen was left: nothing is said. */
const LEFT = 'left';

function Said({ title, live = false, children }: { title: string; live?: boolean; children: ReactNode }) {
  return (
    <div role={live ? 'status' : undefined} className="space-y-2">
      <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">{title}</h2>
      <p className="mx-auto max-w-xs whitespace-pre-line text-sm leading-6 text-zinc-600 dark:text-zinc-300">{children}</p>
    </div>
  );
}

/** Waiting for the video from Photos (it may have to come from iCloud), then for it to be read. */
function Waiting({ screen, words, onCancel }: { screen: Extract<Screen, { on: 'receiving' | 'reading' }>; words: VideoSolveWords; onCancel: () => void }) {
  const reading = screen.on === 'reading';
  const title = reading ? words.reading[screen.stage] : words.receiving.title;
  const percent = Math.round((screen.part ?? 0) * 100);
  return (
    <>
      <Said title={title}>{reading ? words.stay : words.receiving.body}</Said>
      <div className="w-full max-w-xs">
        <div role="progressbar" aria-label={title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={screen.part === null ? undefined : percent}
          className="h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700">
          <div style={{ width: `${percent}%` }} className="h-full rounded-full bg-emerald-600 transition-[width] duration-200 ease-linear motion-reduce:transition-none dark:bg-emerald-500" />
        </div>
        <p className="mt-2 flex h-5 items-center justify-center font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
          {screen.part === null ? <Loader className="size-4 text-[#43bd89]" /> : `${percent}%`}
        </p>
      </div>
      <button type="button" onClick={onCancel} disabled={!reading} className={`${buttonClass('secondary', 'lg')} ${reading ? '' : 'invisible'}`}>{words.cancel}</button>
    </>
  );
}

/** The list, or the one opened from it. */
function Solves({ session, words, onOther }: { session: Session; words: VideoSolveWords; onOther: () => void }) {
  const { read, info } = session;
  const [items, setItems] = useState<VideoItem[]>(() => read.solves.map((solve, key) => ({ key, range: solve.range, solve, byHand: false })));
  const [opened, setOpened] = useState<number | null>(null);
  // Which side the camera sees: one answer for the video, guessed until it is given.
  const [chosen, setChosen] = useState<number | null>(null);
  const guessed = useMemo(() => guessedDirection(read.solves), [read]);
  useEffect(() => { window.scrollTo(0, 0); }, [opened]);

  const at = items.findIndex(({ key }) => key === opened);
  if (at >= 0) {
    return (
      <VideoSolveOne key={opened} item={items[at]} number={at + 1} words={words} session={session} direction={chosen ?? guessed} onDirection={setChosen}
        onChange={(item) => setItems((was) => was.map((each) => (each.key === item.key ? item : each)).sort((a, b) => a.range.from - b.range.from))}
        onBack={() => {
          // One added and never read is not kept.
          setItems((was) => was.filter(({ solve }) => solve));
          setOpened(null);
        }} />
    );
  }
  const add = () => {
    const from = Math.min(items.at(-1)?.range.to ?? 0, Math.max(0, info.duration - 1)), key = Math.max(-1, ...items.map(({ key }) => key)) + 1;
    setItems([...items, { key, range: { from, to: info.duration }, solve: null, byHand: true }]);
    setOpened(key);
  };
  return (
    <div data-ui="VideoSolve.list" className="mx-auto w-full max-w-lg space-y-3">
      <section className={`${CARD} p-4`}>
        {items.length ? (
          <>
            <h2 className="px-1 text-sm font-semibold">{words.found(items.length)}</h2>
            <ul className="mt-2 divide-y divide-zinc-100 dark:divide-zinc-800">
              {items.map((item, i) => (
                <li key={item.key}>
                  <button type="button" data-ui="VideoSolve.solve" onClick={() => setOpened(item.key)}
                    className="press-shrink -mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-3 py-3 text-left transition-colors hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:hover:bg-zinc-800/60">
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-sm font-medium">{words.nth(i + 1)}{!isConfirmed(item) && <MarkChip>{words.unconfirmed}</MarkChip>}</span>
                      <span className="mt-0.5 block text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{words.range(secondsText(item.range.from), secondsText(item.range.to))}</span>
                    </span>
                    <span translate="no" className="font-mono text-base font-semibold tabular-nums">{formatSolveTime((item.range.to - item.range.from) * 1000)}</span>
                    <ChevronIcon className="size-4 shrink-0 text-zinc-400 dark:text-zinc-500" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : <div className="py-6 text-center"><Said title={words.none.title}>{words.none.body}</Said></div>}
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={add} className={`${buttonClass('secondary', 'lg')} min-w-36 grow`}>{words.add}</button>
          <button type="button" onClick={onOther} className={`${buttonClass('secondary', 'lg')} min-w-36 grow`}>{words.other}</button>
        </div>
      </section>
      <StepTimes session={session} words={words} />
    </div>
  );
}

/** What each step took, for the developers: the numbers a phone gives cannot be had elsewhere. */
function StepTimes({ session: { read: { ms }, info, memory }, words }: { session: Session; words: VideoSolveWords }) {
  const seconds = (value: number) => words.seconds((value / 1000).toFixed(1));
  const rows: [keyof VideoSolveWords['steps'], string][] = [
    ['total', seconds(ms.total)], ['open', seconds(ms.open)], ['waited', seconds(ms.waited)], ['faces', seconds(ms.faces)], ['poses', seconds(ms.poses)],
    ['colours', seconds(ms.colours)], ['search', seconds(ms.search)], ['frame', `${((ms.faces + ms.poses + ms.colours) / ms.frames).toFixed(1)} ms`],
    ['frames', `${ms.seen}/${ms.frames}`], ['memory', `${memory.app.toFixed(0)}+${memory.device.toFixed(0)} MB`],
  ];
  return (
    <section data-ui="VideoSolve.times" className={`${CARD} p-4`}>
      <h2 className="px-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300">{words.times(info.duration.toFixed(1))}</h2>
      <dl translate="no" className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 px-1 text-[11px] tabular-nums">
        {rows.map(([name, value]) => (
          <div key={name} className="flex justify-between gap-2">
            <dt className="text-zinc-500 dark:text-zinc-400">{words.steps[name]}</dt>
            <dd className="font-mono text-zinc-700 dark:text-zinc-200">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
