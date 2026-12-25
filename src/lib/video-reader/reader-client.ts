// The page's side of the reader's worker: passes a video's frames on as fast
// as they are read, gives the solves found in it, and reads one of them again
// when its start, its end or its scramble is put right.

import { MANY_A_SECOND, type FrameSource } from '@/lib/video-frames/frame-source';
import { ReadError, SHORTEST_VIDEO } from '@/lib/video-reader/read-error';
import { readerFiles } from '@/lib/video-reader/reader-files';
import type { ReaderRequest, ReaderResponse, StepTimes } from '@/lib/video-reader/reader-worker';
import type { OneSolve, VideoSolveFound } from '@/lib/video-reader/several';

/** Frames on their way at once: one being read and one waiting, so neither side waits for the other. */
const FRAMES_AHEAD = 2;

export type ReadStage = 'frames' | 'search';

export interface VideoRead {
  solves: VideoSolveFound[];
  /** Until its last frame (s): some files say that they are twice as long. */
  length: number;
  /** ms: loading the networks, waiting for frames with nothing to read, all of it, and each step's. */
  ms: { open: number; waited: number; total: number } & StepTimes;
  /** One of them again. Rejects as a ReadError where there is none in that range; one at a time. */
  one(one: Omit<OneSolve, 'onProgress'>, onProgress: (part: number) => void): Promise<VideoSolveFound>;
  close(): void;
}

/**
 * Reads the source's frames through. Aborting stops the worker at once and
 * rejects with the signal's reason. The source is the caller's to close, and
 * so is what comes of it.
 */
export function readVideo(source: FrameSource, { signal, onProgress }: { signal: AbortSignal; onProgress: (part: number, stage: ReadStage) => void }): Promise<VideoRead> {
  if (source.info.duration < SHORTEST_VIDEO) return Promise.reject(new ReadError('too-short'));
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const ms = { open: 0, waited: 0, total: 0 };
    const worker = new Worker(new URL('./reader-worker.ts', import.meta.url), { type: 'module' });
    const send = (request: ReaderRequest, transfer: Transferable[] = []) => worker.postMessage(request, transfer);
    let ended = false, asking = false, unread = 0, read = 0, length = 0;
    /** Since when the worker has had nothing to do. */
    let idle: number | null = null;
    /** Once the solves are found: who waits for one read again. */
    let asked: { resolve(solve: VideoSolveFound): void; reject(error: unknown): void; onProgress(part: number): void } | null = null;
    let found = false;

    const fail = (error: unknown) => {
      if (found) {
        asked?.reject(error);
        asked = null;
        return;
      }
      worker.terminate();
      signal.removeEventListener('abort', abort);
      reject(error);
    };
    const abort = () => fail(signal.reason);

    const feed = async () => {
      if (asking || ended) return;
      asking = true;
      try {
        while (!ended && unread < FRAMES_AHEAD) {
          const frame = await source.next();
          if (signal.aborted) return;
          if (idle !== null) {
            ms.waited += performance.now() - idle;
            idle = null;
          }
          if (frame) {
            length = frame.time + 1 / MANY_A_SECOND;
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
        onProgress(Math.min(1, read / source.info.expected), 'frames');
        if (!unread && !ended) idle = performance.now();
        void feed();
      } else if (data.type === 'search') {
        if (found) asked?.onProgress(data.part);
        else onProgress(data.part, 'search');
      } else if (data.type === 'solves') {
        ms.total = performance.now() - started;
        found = true;
        signal.removeEventListener('abort', abort);
        resolve({
          solves: data.solves, length, ms: { ...ms, ...data.ms },
          one: (one, onProgress) => new Promise((resolve, reject) => {
            asked = { resolve, reject, onProgress };
            send({ type: 'one', one });
          }),
          close: () => worker.terminate(),
        });
      } else if (data.type === 'one') {
        asked?.resolve(data.solve);
        asked = null;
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
