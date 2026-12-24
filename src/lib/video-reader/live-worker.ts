// The live reader on a thread of its own (live-client.ts is the page's side),
// kept from solve to solve so the networks are loaded once.

import type { CubeState } from '@/lib/smart-cube/cube-state';
import { createLiveReader, type LiveLook, type LiveSolve } from '@/lib/video-reader/live-reader';
import { openNetworks, type Networks } from '@/lib/video-reader/networks';
import { ReadError, type ReadProblem } from '@/lib/video-reader/read-error';
import { faceletsOf } from '@/lib/video-reader/reader';
import { loadReaderFiles, type ReaderFiles } from '@/lib/video-reader/reader-files';

interface SentFrame { index: number; time: number; width: number; height: number; focal?: number; data: ArrayBuffer }

/** Each but the first is for one solve, told apart by its number. */
export type LiveRequest =
  | { type: 'open'; files: ReaderFiles }
  | { type: 'solve'; solve: number; scrambled: CubeState }
  /** The newest frame. */
  | ({ type: 'look'; solve: number } & SentFrame)
  | { type: 'begin'; solve: number; time: number }
  | { type: 'stop'; solve: number; time: number }
  /** After the stop: a frame left out, or the part of it from `corner` on. */
  | ({ type: 'fill'; solve: number; corner: { x: number; y: number } } & SentFrame)
  | { type: 'finish'; solve: number };

export type LiveResponse =
  | { type: 'open' }
  | { type: 'look'; solve: number; look: LiveLook }
  | { type: 'filled'; solve: number }
  /** How far the search is, 0 to 1. */
  | { type: 'search'; solve: number; part: number }
  | { type: 'solved'; solve: number; read: LiveSolve }
  /** `solve` null: the networks could not be opened. */
  | { type: 'failed'; solve: number | null; problem: ReadProblem | null; message: string };

const reply = (response: LiveResponse) => postMessage(response);

let networks: Networks;
let current: { solve: number; scrambled: Uint8Array; width: number; height: number; running: boolean; reader: ReturnType<typeof createLiveReader> | null } | null = null;

async function answer(request: LiveRequest): Promise<void> {
  if (request.type === 'open') {
    networks = await openNetworks(await loadReaderFiles(request.files));
    reply({ type: 'open' });
    return;
  }
  const { solve } = request;
  if (request.type === 'solve') {
    current = { solve, scrambled: faceletsOf(request.scrambled), width: 0, height: 0, running: false, reader: null };
    return;
  }
  if (current?.solve !== solve) return;
  if (request.type === 'look' || request.type === 'fill') {
    const { index, time, width, height, focal } = request;
    // The phone turned round before the start: read afresh.
    if (!current.reader || (request.type === 'look' && !current.running && (width !== current.width || height !== current.height))) {
      Object.assign(current, { width, height, reader: createLiveReader(networks, { width, height, focal }, current.scrambled) });
    }
    const picture = { width, height, data: new Uint8Array(request.data) };
    if (request.type === 'fill') {
      await current.reader!.fill(picture, index, time, request.corner);
      reply({ type: 'filled', solve });
    } else {
      const look = await current.reader!.look(picture, index, time);
      current.running = look.phase === 'running' || look.phase === 'stopped';
      reply({ type: 'look', solve, look });
    }
  } else if (request.type === 'begin') {
    current.reader?.begin(request.time);
    current.running = true;
  } else if (request.type === 'stop') current.reader?.stop(request.time);
  else {
    if (!current.reader) throw new ReadError('no-cube');
    reply({ type: 'solved', solve, read: current.reader.finish((part) => reply({ type: 'search', solve, part })) });
    current = null;
  }
}

// One at a time, in order.
let turn = Promise.resolve();
addEventListener('message', ({ data }: MessageEvent<LiveRequest>) => {
  turn = turn.then(() => answer(data)).catch((error) => {
    current = null;
    reply({ type: 'failed', solve: data.type === 'open' ? null : data.solve, problem: error instanceof ReadError ? error.problem : null, message: error instanceof Error ? error.message : String(error) });
  });
});
