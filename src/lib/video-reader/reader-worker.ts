// The reader on a thread of its own, so the page stays smooth. The page
// sends it the frames one at a time (reader-client.ts); each is let go of as
// soon as it is read.

import { openNetworks } from '@/lib/video-reader/networks';
import { ReadError, type ReadProblem } from '@/lib/video-reader/read-error';
import { createReader, type ReadSolve } from '@/lib/video-reader/reader';

export type ReaderRequest =
  /** Where the networks and the runtime are (scripts/build-ios-web.mjs puts them there). */
  | { type: 'open'; files: { find: string; colours: string; wasm: string } }
  | { type: 'frame'; time: number; width: number; height: number; data: ArrayBuffer }
  /** No more frames: find the solve. */
  | { type: 'finish' };

export type ReaderResponse =
  | { type: 'open'; ms: number }
  /** A frame has been read. */
  | { type: 'frame' }
  /** How far the search is, 0 to 1. */
  | { type: 'search'; part: number }
  | { type: 'solve'; solve: ReadSolve }
  | { type: 'failed'; problem: ReadProblem | null; message: string };

const reply = (response: ReaderResponse) => postMessage(response);

async function load(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

let networks: ReturnType<typeof openNetworks> | undefined;
let reader: ReturnType<typeof createReader> | undefined;

async function answer(request: ReaderRequest): Promise<void> {
  if (request.type === 'open') {
    const since = performance.now();
    const [find, colours, wasm] = await Promise.all([request.files.find, request.files.colours, request.files.wasm].map(load));
    networks = openNetworks({ find, colours, wasm });
    await networks;
    reply({ type: 'open', ms: performance.now() - since });
  } else if (request.type === 'frame') {
    const { time, width, height } = request;
    reader ??= createReader(await networks!, { width, height });
    await reader.add({ width, height, data: new Uint8Array(request.data) }, time);
    reply({ type: 'frame' });
  } else {
    if (!reader) throw new ReadError('too-short');
    reply({ type: 'solve', solve: reader.finish((part) => reply({ type: 'search', part })) });
  }
}

// One at a time, in order; after a failure nothing more is read.
let turn = Promise.resolve();
let failed = false;
addEventListener('message', (event: MessageEvent<ReaderRequest>) => {
  turn = turn.then(async () => {
    if (failed) return;
    try {
      await answer(event.data);
    } catch (error) {
      failed = true;
      reply({ type: 'failed', problem: error instanceof ReadError ? error.problem : null, message: error instanceof Error ? error.message : String(error) });
    }
  });
});
