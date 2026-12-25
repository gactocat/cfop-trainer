// The live reader on a thread of its own (live-client.ts is the page's side),
// kept from solve to solve so the networks are loaded once.

import type { CubeState } from '@/lib/smart-cube/cube-state';
import type { FrameCut } from '@/lib/video-frames/frame-source';
import { createLiveReader, type LiveLook, type LiveSolve, type SearchMeasure } from '@/lib/video-reader/live-reader';
import { openNetworks, type Networks } from '@/lib/video-reader/networks';
import type { AnyPicture, Box } from '@/lib/video-reader/picture';
import { ReadError, type ReadProblem } from '@/lib/video-reader/read-error';
import { faceletsOf } from '@/lib/video-reader/reader';
import { loadReaderFiles, type ReaderFiles } from '@/lib/video-reader/reader-files';

/** As VideoFrameData, its bytes handed over. */
interface SentFrame { index: number; time: number; width: number; height: number; focal?: number; data: ArrayBuffer; whole?: { width: number; height: number }; part?: Omit<FrameCut, 'data'> & { data: ArrayBuffer } }

const pictureOf = ({ width, height, data, whole, part }: SentFrame): AnyPicture => {
  const picture = { width, height, data: new Uint8Array(data) };
  if (!whole) return picture;
  return {
    ...whole,
    layers: [
      ...(width ? [{ x: 0, y: 0, scale: whole.width / width, picture }] : []),
      ...(part ? [{ x: part.x, y: part.y, scale: part.scale, picture: { width: part.width, height: part.height, data: new Uint8Array(part.data) } }] : []),
    ],
  };
};

/** Each but the first is for one solve, told apart by its number. `known`: the cube as it was last known. */
export type LiveRequest =
  | { type: 'open'; files: ReaderFiles }
  | { type: 'solve'; solve: number; scrambled: CubeState; mirrors: boolean; known?: CubeState | null; kept?: { flipped: boolean; hand?: { from: number; to: number } } }
  /** Before the solve: another scramble, and the states to be made on the way to it. */
  | { type: 'aim'; solve: number; scrambled: CubeState }
  | { type: 'expect'; solve: number; states: readonly CubeState[] }
  /** The newest frame, and how many of the 15 a second were left out since the last one (all between them where it is not told). */
  | ({ type: 'look'; solve: number; left?: number } & SentFrame)
  | { type: 'begin'; solve: number; time: number }
  | { type: 'stop'; solve: number; time: number }
  /** After the stop: a frame left out, or the part of it from `corner` on. */
  | ({ type: 'fill'; solve: number; corner: { x: number; y: number } } & SentFrame)
  | { type: 'finish'; solve: number }
  /** The solve just finished: how far behind any other reading of it is. Let go of once another is begun. */
  | { type: 'lead'; solve: number }
  /** The solve just finished, before another is begun: one search with so many states, for its time. */
  | { type: 'measure'; solve: number; states: number };

export type LiveResponse =
  | { type: 'open' }
  | { type: 'look'; solve: number; look: LiveLook }
  | { type: 'filled'; solve: number }
  /** How far the search is, 0 to 1. */
  | { type: 'search'; solve: number; part: number }
  | { type: 'solved'; solve: number; read: LiveSolve }
  | { type: 'lead'; solve: number; lead: number | null }
  /** Null when it cannot be told any more. */
  | { type: 'measured'; solve: number; measure: SearchMeasure | null }
  /** `solve` null: the networks could not be opened. */
  | { type: 'failed'; solve: number | null; problem: ReadProblem | null; message: string };

const reply = (response: LiveResponse) => postMessage(response);
/** The newest solve asked for, which may still wait its turn. */
let newest = 0;

let networks: Networks;
/** Where the cube was last, and in how large a picture: the next solve begins to look there. */
let lastSeen: { box: Box; width: number; height: number } | null = null;
let current: { solve: number; scrambled: Uint8Array; mirrors: boolean; known: Uint8Array | null; kept?: { flipped: boolean; hand?: { from: number; to: number } }; expected: readonly Uint8Array[]; width: number; height: number; running: boolean; reader: ReturnType<typeof createLiveReader> | null } | null = null;
/** The last one settled, for `measure`. */
let finished: { solve: number; reader: ReturnType<typeof createLiveReader> } | null = null;

async function answer(request: LiveRequest): Promise<void> {
  if (request.type === 'open') {
    networks = await openNetworks(await loadReaderFiles(request.files));
    reply({ type: 'open' });
    return;
  }
  const { solve } = request;
  if (request.type === 'measure') {
    reply({ type: 'measured', solve, measure: finished?.solve === solve ? finished.reader.measure(request.states) : null });
    return;
  }
  if (request.type === 'lead') {
    let lead: number | null = null;
    try {
      const parts = finished?.solve === solve ? finished.reader.lead() : null;
      // Another solve's frames do not wait for it: between two parts the thread hears of them.
      for (let part = parts?.next(); part && newest === solve; part = parts!.next()) {
        if (part.done) {
          lead = part.value;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    } catch (error) {
      console.warn('How sure the turns are could not be told', error);
    }
    reply({ type: 'lead', solve, lead });
    return;
  }
  if (request.type === 'solve') {
    finished = null;
    current = { solve, scrambled: faceletsOf(request.scrambled), mirrors: request.mirrors, known: request.known ? faceletsOf(request.known) : null, kept: request.kept, expected: [], width: 0, height: 0, running: false, reader: null };
    return;
  }
  if (current?.solve !== solve) return;
  if (request.type === 'look' || request.type === 'fill') {
    const { index, time, focal } = request, { width, height } = request.whole ?? request;
    // The phone turned round before the start: read afresh.
    if (!current.reader || (request.type === 'look' && !current.running && (width !== current.width || height !== current.height))) {
      const near = lastSeen?.width === width && lastSeen.height === height ? lastSeen.box : null;
      Object.assign(current, { width, height, reader: createLiveReader(networks, { width, height, focal }, current.scrambled, { mirrors: current.mirrors, near, known: current.known, kept: current.kept }) });
      current.reader!.expect(current.expected);
    }
    const picture = pictureOf(request);
    if (request.type === 'fill') {
      await current.reader!.fill(picture, index, time, request.corner);
      reply({ type: 'filled', solve });
    } else {
      const look = await current.reader!.look(picture, index, time, request.left);
      current.running = look.phase === 'running';
      if (look.cube.sure && look.cube.facelets) current.known = look.cube.facelets;
      if (look.box) lastSeen = { box: look.box, width, height };
      reply({ type: 'look', solve, look });
    }
  } else if (request.type === 'aim') {
    current.scrambled = faceletsOf(request.scrambled);
    current.reader?.aim(current.scrambled);
  } else if (request.type === 'expect') {
    current.expected = request.states.map(faceletsOf);
    current.reader?.expect(current.expected);
  } else if (request.type === 'begin') {
    current.reader?.begin(request.time);
    current.running = true;
  } else if (request.type === 'stop') current.reader?.stop(request.time);
  else {
    if (!current.reader) throw new ReadError('no-cube');
    finished = { solve, reader: current.reader };
    reply({ type: 'solved', solve, read: current.reader.finish((part) => reply({ type: 'search', solve, part })) });
    current = null;
  }
}

// One at a time, in order.
let turn = Promise.resolve();
addEventListener('message', ({ data }: MessageEvent<LiveRequest>) => {
  if (data.type === 'solve') newest = data.solve;
  turn = turn.then(() => answer(data)).catch((error) => {
    current = null;
    reply({ type: 'failed', solve: data.type === 'open' ? null : data.solve, problem: error instanceof ReadError ? error.problem : null, message: error instanceof Error ? error.message : String(error) });
  });
});
