// The reader on a thread of its own, so the page stays smooth. The page
// sends it the frames one at a time (reader-client.ts); each is let go of as
// soon as it is read. What was read of them is kept, so that a solve can be
// read again from another start or with its scramble.

import { openNetworks } from '@/lib/video-reader/networks';
import { ReadError, type ReadProblem } from '@/lib/video-reader/read-error';
import { createReader, type FramesRead, type ReadStep } from '@/lib/video-reader/reader';
import { loadReaderFiles, type ReaderFiles } from '@/lib/video-reader/reader-files';
import { findSolves, readOne, type OneSolve, type VideoSolveFound } from '@/lib/video-reader/several';

export type ReaderRequest =
  | { type: 'open'; files: ReaderFiles }
  | { type: 'frame'; time: number; width: number; height: number; data: ArrayBuffer }
  /** No more frames: find the solves. */
  | { type: 'finish' }
  /** After that, one of them read again. */
  | { type: 'one'; one: Omit<OneSolve, 'onProgress'> };

export type StepTimes = Pick<Record<ReadStep, number>, 'faces' | 'poses' | 'colours' | 'search'> & { frames: number; seen: number };

export type ReaderResponse =
  | { type: 'open'; ms: number }
  /** A frame has been read. */
  | { type: 'frame' }
  /** How far the search is, 0 to 1. */
  | { type: 'search'; part: number }
  | { type: 'solves'; solves: VideoSolveFound[]; ms: StepTimes }
  | { type: 'one'; solve: VideoSolveFound }
  /** That request came to nothing. After a frame did, nothing more is read. */
  | { type: 'failed'; problem: ReadProblem | null; message: string };

const reply = (response: ReaderResponse) => postMessage(response);

let networks: ReturnType<typeof openNetworks> | undefined;
let reader: ReturnType<typeof createReader> | undefined;
let read: FramesRead | undefined;
const onProgress = (part: number) => reply({ type: 'search', part });

async function answer(request: ReaderRequest): Promise<void> {
  if (request.type === 'open') {
    const since = performance.now();
    networks = openNetworks(await loadReaderFiles(request.files));
    await networks;
    reply({ type: 'open', ms: performance.now() - since });
  } else if (request.type === 'frame') {
    const { time, width, height } = request;
    reader ??= createReader(await networks!, { width, height });
    await reader.add({ width, height, data: new Uint8Array(request.data) }, time);
    reply({ type: 'frame' });
  } else if (request.type === 'finish') {
    if (!reader) throw new ReadError('too-short');
    const all = reader.read(), since = performance.now();
    read = all.read;
    const solves = findSolves(read, { onProgress });
    reply({ type: 'solves', solves, ms: { ...all.ms, search: performance.now() - since, frames: read.times.length, seen: read.seen } });
  } else reply({ type: 'one', solve: readOne(read!, { ...request.one, onProgress }) });
}

// One at a time, in order; after a failure before the solves nothing more is read.
let turn = Promise.resolve();
let failed = false;
addEventListener('message', (event: MessageEvent<ReaderRequest>) => {
  turn = turn.then(async () => {
    if (failed) return;
    try {
      await answer(event.data);
    } catch (error) {
      failed = event.data.type !== 'one';
      reply({ type: 'failed', problem: error instanceof ReadError ? error.problem : null, message: error instanceof Error ? error.message : String(error) });
    }
  });
});
