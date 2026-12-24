'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from '@/hooks/useAppNavigation';
import { useDevMode } from '@/hooks/useDevMode';
import { isNativeApp, NativeBridge } from '@/lib/native';
import type { FrameSource, VideoFrameData, VideoFrameInfo } from '@/lib/video-frames/frame-source';
import { openNative, VideoFrames } from '@/lib/video-frames/native-frames';
import { openPlaying, openSeeking, openWebCodecs } from '@/lib/video-frames/web-frames';
import { buttonClass } from './ui';

// A spike (docs/video-frames.md): gets a video's frames in each way there is
// and shows what each costs, on one screenful. In Japanese only, for its one
// user. Nothing is saved or sent: the picked video's copy goes with the screen.

type WayId = 'native' | 'native1080' | 'bridge' | 'webcodecs' | 'seek' | 'play';
type Picked = { path?: string; blob?: Blob; name: string };

const WAYS: Record<WayId, { label: string; open: (video: Picked) => Promise<FrameSource> }> = {
  native: { label: 'アプリ', open: (video) => openNative(video.path!) },
  native1080: { label: 'アプリ 原寸', open: (video) => openNative(video.path!, { shortSide: 0 }) },
  bridge: { label: 'アプリ base64', open: (video) => openNative(video.path!, { bridge: true }) },
  webcodecs: { label: 'Web 復号', open: (video) => openWebCodecs(video.blob!) },
  seek: { label: 'Web 頭出し', open: (video) => openSeeking(video.blob!) },
  play: { label: 'Web 再生', open: (video) => openPlaying(video.blob!) },
};
const NATIVE_WAYS: WayId[] = ['native', 'native1080'];
// Not `play`: a video plays in real time, 67 ms a frame at the least.
const WEB_WAYS: WayId[] = ['webcodecs', 'seek'];
/** The slow web ways are stopped here; their rows say so. */
const LONGEST_MS: Partial<Record<WayId, number>> = { seek: 20_000, play: 20_000 };
const SAMPLES_AT = [0.1, 0.35, 0.6, 0.85];

interface Row {
  way: WayId;
  error?: string;
  info?: VideoFrameInfo;
  frames: number;
  ms: number;
  gapMs: number;
  stopped: boolean;
  appMb: number;
  deviceMb: number;
  samples: VideoFrameData[];
}

interface Options { dump: boolean; live: () => boolean }

async function run(way: WayId, video: Picked, { dump, live }: Options): Promise<Row> {
  const row: Row = { way, frames: 0, ms: 0, gapMs: 0, stopped: false, appMb: 0, deviceMb: 0, samples: [] };
  await VideoFrames.startMemory();
  const started = performance.now();
  let dumping = 0;
  const times: number[] = [];
  let source: FrameSource | null = null;
  try {
    source = await WAYS[way].open(video);
    row.info = source.info;
    for (;;) {
      const frame = await source.next();
      if (!frame) break;
      times.push(frame.time);
      if (row.samples.length < SAMPLES_AT.length && frame.time >= SAMPLES_AT[row.samples.length] * source.info.duration) row.samples.push(frame);
      if (dump) {
        const since = performance.now();
        await VideoFrames.dump({ name: `${way}.rgba`, data: await base64(frame.data), first: times.length === 1 });
        dumping += performance.now() - since;
      }
      if (!live()) break;
      if (!dump && performance.now() - started > (LONGEST_MS[way] ?? Infinity)) { row.stopped = true; break; }
    }
  } catch (error) {
    row.error = error instanceof Error ? error.message : String(error);
  }
  row.ms = performance.now() - started - dumping;
  await source?.close();
  const memory = await VideoFrames.peakMemory();
  row.appMb = memory.appBytes / 2 ** 20;
  row.deviceMb = memory.deviceDropBytes / 2 ** 20;
  row.frames = times.length;
  row.gapMs = Math.max(0, ...times.slice(1).map((time, i) => (time - times[i]) * 1000));
  if (dump) await VideoFrames.dump({ name: `${way}.json`, data: btoa(JSON.stringify(times)), first: true });
  return row;
}

const base64 = (data: Uint8ClampedArray) => new Promise<string>((resolve) => {
  const reader = new FileReader();
  reader.onload = () => resolve((reader.result as string).split(',')[1]);
  reader.readAsDataURL(new Blob([data as Uint8ClampedArray<ArrayBuffer>]));
});

/** The mean difference of two frames of one moment, in levels of 255; null if they are not comparable. */
function colourDifference(a: VideoFrameData | undefined, b: VideoFrameData | undefined): number | null {
  if (!a || !b || a.width !== b.width || a.height !== b.height || Math.abs(a.time - b.time) > 0.002) return null;
  let sum = 0;
  for (let i = 0; i < a.data.length; i += 4) sum += Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
  return sum / (a.data.length / 4) / 3;
}

const mean = (values: (number | null)[]) => {
  const known = values.filter((value) => value !== null);
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
};

/** The mean R, G and B of a whole frame, to compare with frames of the same moment made elsewhere. */
function meanColour({ data }: VideoFrameData): number[] {
  const sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) { sum[0] += data[i]; sum[1] += data[i + 1]; sum[2] += data[i + 2]; }
  return sum.map((value) => Math.round(value / (data.length / 4)));
}

/** The part of a frame where the cube mostly is, with its time and the whole frame's mean colour. */
function Sample({ frame }: { frame: VideoFrameData }) {
  const draw = useCallback((canvas: HTMLCanvasElement | null) => {
    canvas?.getContext('2d')?.putImageData(new ImageData(frame.data as Uint8ClampedArray<ArrayBuffer>, frame.width, frame.height), 0, 0);
  }, [frame]);
  const colour = useMemo(() => meanColour(frame).join(' '), [frame]);
  return (
    <figure className="min-w-0">
      <canvas ref={draw} width={frame.width} height={frame.height} className="aspect-4/3 w-full rounded object-cover object-[50%_35%]" />
      <figcaption className="text-center text-[10px] leading-tight tabular-nums">{frame.time.toFixed(3)} 秒<br />{colour}</figcaption>
    </figure>
  );
}

export function VideoFramesTest() {
  const router = useRouter();
  const { known, active } = useDevMode();
  // On the simulator the checks open this screen without an account.
  const [test, setTest] = useState<Awaited<ReturnType<typeof VideoFrames.test>> | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [facts, setFacts] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  const input = useRef<HTMLInputElement>(null);
  const webPressed = useRef(0);
  const allowed = isNativeApp() && (active || !!test?.simulator);

  const measure = useCallback(async (ways: WayId[], video: Picked, dump = false) => {
    setBusy(true);
    await NativeBridge.keepAwake({ enabled: true });
    for (const way of ways) {
      if (!live.current) break;
      setStatus(`${WAYS[way].label} を測っています`);
      const row = await run(way, video, { dump, live: () => live.current });
      if (!live.current) break;
      setRows((was) => [...was.filter((old) => old.way !== way), row]);
      void NativeBridge.debugLog({ message: `video-frames ${JSON.stringify({ ...row, samples: undefined })}` });
    }
    await NativeBridge.keepAwake({ enabled: false });
    setStatus('');
    setBusy(false);
  }, []);

  useEffect(() => {
    if (!isNativeApp()) return;
    live.current = true;
    void VideoFrames.test().then(async (args) => {
      setTest(args);
      if (!args.file) return;
      const blob = new Blob([await (await fetch(`/_capacitor_file_${args.file}`)).blob()], { type: 'video/quicktime' });
      await measure((args.ways?.split(',') ?? [...NATIVE_WAYS, ...WEB_WAYS]) as WayId[], { path: args.file, blob, name: args.file }, args.dump);
    });
    return () => {
      live.current = false;
      void VideoFrames.discard();
    };
  }, [measure]);

  useEffect(() => {
    if (!isNativeApp() || (known && !active && test && !test.simulator)) router.replace('/');
  }, [known, active, test, router]);

  // From the press to having the file, the choosing included: iOS converts
  // the web's copy inside its picker, where the page cannot time it alone.
  const handedOver = (way: string, since: number, bytes: number) => {
    const line = `${way}: 押してから受け取りまで ${((performance.now() - since) / 1000).toFixed(1)} 秒、${(bytes / 1e6).toFixed(1)} MB`;
    setFacts((was) => [...was.filter((old) => !old.startsWith(way)), line]);
  };

  const pickNative = async () => {
    const pressed = performance.now();
    setBusy(true);
    setStatus('動画を選んでください');
    const progress = await VideoFrames.addListener('progress', ({ fraction }) => setStatus(`動画を受け取っています ${Math.round(fraction * 100)}%`));
    try {
      const picked = await VideoFrames.pick({});
      if (picked.canceled) { setStatus('選ぶのをやめました'); return; }
      handedOver('アプリ', pressed, picked.bytes);
      await measure(NATIVE_WAYS, { path: picked.path, name: 'native' });
    } catch (error) {
      setStatus(`読めませんでした: ${error instanceof Error ? error.message : error}`);
    } finally {
      setBusy(false);
      void progress.remove();
    }
  };

  const pickWeb = () => {
    webPressed.current = performance.now();
    input.current?.addEventListener('cancel', () => setStatus('選ぶのをやめました'), { once: true });
    input.current?.click();
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    handedOver('Web', webPressed.current, file.size);
    await measure((test?.ways?.split(',') ?? WEB_WAYS) as WayId[], { blob: file, name: file.name }, test?.dump);
  };

  if (!allowed) return null;
  const native = rows.find((row) => row.way === 'native');
  const info = rows.find((row) => row.info)?.info;
  const shown = (['native', 'webcodecs', 'seek'] as const).map((way) => rows.find((row) => row.way === way)).filter((row) => row?.samples.length);
  return (
    <div data-ui="VideoFramesTest" translate="no" className="mx-auto w-full max-w-lg space-y-2 text-xs">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={busy} onClick={() => void pickNative()} className={buttonClass('primary')}>1. 動画を選ぶ</button>
        <button type="button" disabled={busy} onClick={pickWeb} className={buttonClass('secondary')}>2. Web で同じ動画</button>
      </div>
      {/* The menu's words in iOS 27's Japanese. The camera needs a usage string the app does not have. */}
      <p className="font-medium text-orange-700 dark:text-orange-300">2 のメニューでは「写真ライブラリ」を選んでください。「ビデオを撮る」を選ぶとアプリが閉じます。</p>
      <input ref={input} type="file" accept="video/*" hidden
        onChange={(event) => { void onFile(event.target.files?.[0]); event.target.value = ''; }} />
      <p role="status" className="min-h-4 text-zinc-600 dark:text-zinc-300">
        {status || (info ? `${info.sourceWidth} x ${info.sourceHeight}、${info.duration.toFixed(1)} 秒` : '1 のあとに 2 を押し、終わったら画面を撮ってください')}
      </p>
      {facts.map((line) => <p key={line} className="text-zinc-600 dark:text-zinc-300">{line}</p>)}
      {rows.length > 0 && (
        <table className="w-full whitespace-nowrap text-right text-[10px] tabular-nums [&_td]:py-1 [&_td]:pl-1 [&_td:first-child]:pl-0 [&_th]:pl-1 [&_th]:font-medium [&_th]:text-zinc-500">
          <thead><tr><th className="text-left">方法</th><th>ms/枚</th><th>秒</th><th>枚数</th><th>間隔</th><th>メモリMB</th><th>元の動画</th><th>色差</th></tr></thead>
          <tbody>
            {rows.map((row) => {
              const difference = row === native ? null : mean(row.samples.map((sample, i) => colourDifference(sample, native?.samples[i])));
              return (
                <tr key={row.way} className="border-t border-zinc-200 dark:border-zinc-800">
                  <td className="text-left">{WAYS[row.way].label}</td>
                  {row.error && !row.frames ? <td colSpan={7} className="text-left text-red-600 dark:text-red-400">{row.error}</td> : (
                    <>
                      <td>{(row.ms / Math.max(1, row.frames)).toFixed(1)}</td>
                      <td>{(row.ms / 1000).toFixed(1)}{row.stopped && '止'}</td>
                      <td>{row.frames}/{row.info?.expected}</td>
                      <td>{row.gapMs.toFixed(0)}</td>
                      <td>{row.appMb.toFixed(0)}+{row.deviceMb.toFixed(0)}</td>
                      <td>{row.info?.hdr === null ? '-' : `${row.info?.hdr ? 'HDR' : 'SDR'} ${row.info?.codec}`}</td>
                      <td>{difference === null ? '-' : difference.toFixed(1)}</td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {shown.map((row) => row && (
        <div key={row.way}>
          <p className="text-[10px]">{WAYS[row.way].label}</p>
          <div className="grid grid-cols-4 gap-1">{row.samples.map((frame) => <Sample key={frame.time} frame={frame} />)}</div>
        </div>
      ))}
    </div>
  );
}
