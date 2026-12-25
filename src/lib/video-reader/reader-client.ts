// The page's side of the reader's worker: passes a video's frames on as fast
// as they are read, and gives the solve or why there is none.

import { FRAMES_PER_SECOND, MANY_A_SECOND, type FrameSource } from '@/lib/video-frames/frame-source';
import { DOUBTFUL_FIT } from '@/lib/video-reader/colour-fit';
import { ReadError, SHORTEST_VIDEO } from '@/lib/video-reader/read-error';
import type { ReadSolve } from '@/lib/video-reader/reader';
import { readerFiles } from '@/lib/video-reader/reader-files';
import type { ReaderRequest, ReaderResponse } from '@/lib/video-reader/reader-worker';

/** Frames on their way at once: one being read and one waiting, so neither side waits for the other. */
const FRAMES_AHEAD = 2;
/** The part of the work that is reading the frames; the search is the rest. */
const FRAMES_PART = 0.9;

/** `again`: read once more, with twice the frames. */
export type ReadStage = 'frames' | 'search' | 'again';

export interface ReadVideo {
  solve: ReadSolve;
  /** ms: loading the networks, waiting for frames with nothing to read, and all of it. */
  ms: { open: number; frames: number; total: number };
}

/**
 * Reads a video, and one whose solve fits badly once more at 30 frames a
 * second: turns made too fast for 15 are told apart by these. The better fit
 * is the solve. The time is that of both.
 */
export async function readVideo(open: (perSecond: number) => Promise<FrameSource>, options: ReadOptions): Promise<ReadVideo & Pick<FrameSource, 'info'>> {
  const read = async (perSecond: number, { signal, onProgress }: ReadOptions) => {
    const source = await open(perSecond);
    try {
      return { ...await readFrames(source, { signal, onProgress }), info: source.info };
    } finally {
      await source.close();
    }
  };
  const first = await read(FRAMES_PER_SECOND, options);
  if (first.solve.fit >= DOUBTFUL_FIT) return first;
  const again = await read(MANY_A_SECOND, { ...options, onProgress: (part) => options.onProgress(part, 'again') }).catch((error) => {
    if (error instanceof ReadError) return null;
    throw error;
  });
  const best = again && again.solve.fit > first.solve.fit ? again : first, total = first.ms.total + (again?.ms.total ?? 0);
  return { ...best, ms: { ...best.ms, total } };
}

interface ReadOptions { signal: AbortSignal; onProgress: (part: number, stage: ReadStage) => void }

/** Reads its frames through. Aborting stops the worker at once and rejects with the signal's reason. The source is the caller's to close. */
function readFrames(source: FrameSource, { signal, onProgress }: ReadOptions): Promise<ReadVideo> {
  if (source.info.duration < SHORTEST_VIDEO) return Promise.reject(new ReadError('too-short'));
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const ms = { open: 0, frames: 0, total: 0 };
    const worker = new Worker(new URL('./reader-worker.ts', import.meta.url), { type: 'module' });
    const send = (request: ReaderRequest, transfer: Transferable[] = []) => worker.postMessage(request, transfer);
    let ended = false, asking = false, unread = 0, read = 0;
    /** Since when the worker has had nothing to do. */
    let idle: number | null = null;

    const settle = (then: () => void) => {
      worker.terminate();
      signal.removeEventListener('abort', abort);
      then();
    };
    const fail = (error: unknown) => settle(() => reject(error));
    const abort = () => fail(signal.reason);

    const feed = async () => {
      if (asking || ended) return;
      asking = true;
      try {
        while (!ended && unread < FRAMES_AHEAD) {
          const frame = await source.next();
          if (signal.aborted) return;
          if (idle !== null) {
            ms.frames += performance.now() - idle;
            idle = null;
          }
          if (frame) {
            unread++;
            const data = frame.data.buffer as ArrayBuffer;
            send({ type: 'frame', time: frame.time, width: frame.width, height: frame.height, data }, [data]);
          } else {
            ended = true;
            send({ type: 'finish' });
          }
        }
      } catch (error) {
        fail(error);
      } finally {
        asking = false;
      }
    };

    worker.addEventListener('message', ({ data }: MessageEvent<ReaderResponse>) => {
      if (data.type === 'open') {
        ms.open = data.ms;
      } else if (data.type === 'frame') {
        unread--;
        read++;
        onProgress(Math.min(1, read / source.info.expected) * FRAMES_PART, 'frames');
        if (!unread && !ended) idle = performance.now();
        void feed();
      } else if (data.type === 'search') {
        onProgress(FRAMES_PART + data.part * (1 - FRAMES_PART), 'search');
      } else if (data.type === 'solve') {
        ms.total = performance.now() - started;
        settle(() => resolve({ solve: data.solve, ms }));
      } else {
        fail(data.problem ? new ReadError(data.problem) : new Error(data.message));
      }
    });
    worker.addEventListener('error', (event) => fail(new Error(event.message || 'The reader could not start')));
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener('abort', abort);
    send({ type: 'open', files: readerFiles() });
    void feed();
  });
}
