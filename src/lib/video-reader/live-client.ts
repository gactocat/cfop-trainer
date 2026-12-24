// The page's side of the live reader: hands it a camera's frames, tells the
// screen what it saw, and after the stop has the solve settled from every
// frame. Taking frames and reading them are kept apart: the reader gets the
// newest ones, and one it has no time for is held as a JPEG
// (camera/frame-keeper.ts) and read after the stop, so a slow phone gives its
// answer later and not wrong.

import type { CameraClock, CameraFacing, CameraSource, CameraWay, OpenedCamera } from '@/lib/camera/camera-source';
import { createFrameKeeper, type FrameKeeper } from '@/lib/camera/frame-keeper';
import type { FramePart } from '@/lib/camera/frame-keeper-worker';
import type { CubeState } from '@/lib/smart-cube/cube-state';
import type { VideoFrameData } from '@/lib/video-frames/frame-source';
import { cameraMeasures, readingMeasures, spreadOf, type CameraMeasures, type ReadingMeasures, type Spread } from '@/lib/video-reader/live-measures';
import { createScrambleLog, type ScrambleReport, type ScramblingMeasures } from '@/lib/video-reader/scramble-log';
import type { LiveCube, LiveLook, LivePhase, LiveSolve, LiveTrouble } from '@/lib/video-reader/live-reader';
import type { LiveRequest, LiveResponse } from '@/lib/video-reader/live-worker';
import type { Box } from '@/lib/video-reader/picture';
import { createSolveLog, type StoppedBy } from '@/lib/video-reader/solve-log';
import { ReadError, type ReadProblem } from '@/lib/video-reader/read-error';
import { readerFiles } from '@/lib/video-reader/reader-files';

/** Frames with the reader at once: one being read, one to go on with. */
const WITH_READER = 2;
/** Frames waiting for it before the oldest is left for later: a fifth of a second. */
const MOST_WAITING = 3;
/** Frames without a face before the screen says that the cube is not seen: half a second. */
const UNSEEN = 8;
/**
 * Of a frame left for later, the part held: this many times the square the
 * cube was last looked for in, which is enough for where it may be a fifth
 * of a second later. In steps, so that the parts are mostly of one size.
 */
const PART_HELD = 2.2;
const PART_STEP = 64;
/** Frames held before the scramble is read, for one to be kept: 10 s. */
const HELD_BEFORE = 150;
/** Seconds without a frame before the screen says so, and without one, or with none but errors, before a solve is given up. */
const STILL = 0.7;
const GIVEN_UP = 60;

export interface LiveView {
  phase: LivePhase;
  /** A face was seen in the last half second. */
  seen: boolean;
  mirrored: boolean | null;
  /** When the clock started (performance.now()), and how long it ran: both provisional. */
  since: number | null;
  ms: number | null;
  /** What keeps the cube from being read. */
  trouble: LiveTrouble | null;
  /** No frame came for a moment: the picture stands still. */
  still: boolean;
}

/** What is left to do after the stop. */
export type LiveStage = 'frames' | 'search';

export interface LiveMeasures {
  way: CameraWay;
  facing: CameraFacing;
  clock: CameraClock;
  width: number;
  height: number;
  /** What the app's own camera says of itself, and the cube's size in its picture (px). */
  opened: OpenedCamera | null;
  size: { median: number; least: number } | null;
  camera: CameraMeasures;
  reading: ReadingMeasures;
  /** From the page having a frame to its being read. */
  late: Spread;
  /** Frames left for after the stop. */
  left: number;
  /** Bytes held for later at most, and a frame. */
  held: { bytes: number; perFrame: number };
  /** Before the solve. */
  scrambling: ScramblingMeasures;
  /** ms from the stop: the frames left, and all of it. */
  after: { frames: number; all: number };
}

export interface LiveResult {
  /** Null when there is none, and why (null for a fault). */
  read: LiveSolve | null;
  problem: ReadProblem | null;
  /** The provisional time (ms), and whether the cube stopped it. */
  ms: number;
  byCube: boolean;
  mirrored: boolean | null;
  measures: LiveMeasures;
  /** The solve's frames when they were asked for; the caller's to close. */
  frames: { keeper: FrameKeeper; from: number; to: number } | null;
}

export interface LiveRun {
  /** Before the solve: another scramble, or the states to be made on the way to it. */
  aim(scrambled: CubeState): void;
  expect(states: readonly CubeState[]): void;
  /** How the scramble was followed so far, and more to say of it. */
  scrambling(): ScrambleReport;
  say(line: string): void;
  /** Starts the clock by hand, when the scramble cannot be read. */
  begin(): void;
  /** Stops it by hand. */
  stop(by: 'tap' | 'space'): void;
  /** The clock so far, for the report. */
  solving(): object;
  /** Resolves when the solve is settled; null when it was left. */
  done: Promise<LiveResult | null>;
  leave(): void;
}

export interface LiveOptions {
  /** Closed when the solve stops or is left. */
  source: CameraSource;
  scrambled: CubeState;
  /** Hold every frame, for a solve that cannot be read. */
  holdAll: boolean;
  onView(view: LiveView): void;
  /** The cube as followed, on every frame that says something new of it. */
  onCube(cube: LiveCube, phase: LivePhase): void;
  onSettling(stage: LiveStage, part: number): void;
}

export interface AgainOptions {
  scrambled: CubeState;
  flipped: boolean;
  frames: number;
  /** One of them, asked for in order. */
  frame(index: number): Promise<VideoFrameData>;
  onProgress(stage: LiveStage, part: number): void;
}

export interface LiveThread {
  /** The networks are loaded; rejects when they cannot be. */
  ready: Promise<void>;
  run(options: LiveOptions): LiveRun;
  /** Reads a solve's kept frames again, every one of them, from its scramble on. Null when it was left; rejects as a ReadError or a fault. */
  again(options: AgainOptions): { done: Promise<LiveSolve | null>; leave(): void };
  close(): void;
}

export function openLiveThread(): LiveThread {
  const worker = new Worker(new URL('./live-worker.ts', import.meta.url), { type: 'module' });
  const send = (request: LiveRequest, transfer: Transferable[] = []) => worker.postMessage(request, transfer);
  let solves = 0;
  let listener: ((response: Exclude<LiveResponse, { type: 'open' }>) => void) | null = null;
  const ready = new Promise<void>((resolve, reject) => {
    worker.addEventListener('message', ({ data }: MessageEvent<LiveResponse>) => {
      if (data.type === 'open') resolve();
      else if (data.solve === null) reject(new Error(data.type === 'failed' ? data.message : ''));
      else if (data.solve === solves) listener?.(data);
    });
    worker.addEventListener('error', (event) => reject(new Error(event.message || 'The reader could not start')));
  });
  // Said by whoever waits for it.
  ready.catch(() => {});
  send({ type: 'open', files: readerFiles() });
  return {
    ready,
    run(options) {
      const solve = ++solves;
      return runSolve(options, solve, send, (next) => { listener = next; });
    },
    again(options) {
      const solve = ++solves;
      return readAgain(options, solve, send, (next) => { listener = next; });
    },
    close: () => worker.terminate(),
  };
}

function readAgain(
  { scrambled, flipped, frames, frame, onProgress }: AgainOptions, solve: number,
  send: (request: LiveRequest, transfer?: Transferable[]) => void,
  listen: (listener: ((response: Exclude<LiveResponse, { type: 'open' }>) => void) | null) => void,
) {
  let left = false, looked: (() => void) | null = null;
  let resolve!: (read: LiveSolve | null) => void, reject!: (error: unknown) => void;
  const done = new Promise<LiveSolve | null>((...both) => { [resolve, reject] = both; });
  listen((response) => {
    if (response.type === 'look') looked?.();
    else if (response.type === 'search') onProgress('search', response.part);
    else if (response.type === 'solved') resolve(response.read);
    else if (response.type === 'failed') reject(response.problem ? new ReadError(response.problem) : new Error(response.message));
  });
  const read = async () => {
    send({ type: 'solve', solve, scrambled, mirrors: false, kept: { flipped } });
    // The next one is fetched and unpacked while one is read.
    let coming = frame(0);
    for (let index = 0; index < frames; index++) {
      const { time, width, height, focal, data } = await coming;
      if (left) return;
      if (index + 1 < frames) coming = frame(index + 1);
      const answered = new Promise<void>((resolve) => { looked = resolve; });
      const buffer = data.buffer as ArrayBuffer;
      send({ type: 'look', solve, index, time, width, height, focal, data: buffer }, [buffer]);
      await answered;
      onProgress('frames', (index + 1) / frames);
    }
    send({ type: 'finish', solve });
  };
  read().catch(reject);
  return {
    done,
    leave() {
      left = true;
      resolve(null);
    },
  };
}

interface Taken { index: number; frame: VideoFrameData; corner?: { x: number; y: number } }

/** The part of a frame round the cube that is worth holding; null for all of it. */
export function partHeld(box: Box | null, { width, height }: { width: number; height: number }): FramePart | null {
  if (!box) return null;
  const side = Math.ceil((box.side * PART_HELD) / PART_STEP) * PART_STEP;
  const along = (middle: number, length: number) => ({ from: Math.round(Math.max(0, Math.min(length - side, middle - side / 2))), long: Math.min(side, length) });
  const across = along(box.x, width), down = along(box.y, height);
  return across.long === width && down.long === height ? null : { x: across.from, y: down.from, width: across.long, height: down.long };
}

function runSolve(
  { source, scrambled, holdAll, onView, onCube, onSettling }: LiveOptions, solve: number,
  send: (request: LiveRequest, transfer?: Transferable[]) => void,
  listen: (listener: ((response: Exclude<LiveResponse, { type: 'open' }>) => void) | null) => void,
): LiveRun {
  const keeper = createFrameKeeper();
  /** By a frame's index: its own time (s), when the page had it, how late it was read and what that took. */
  const times: number[] = [], got: number[] = [], late: number[] = [], looks: LiveLook['ms'][] = [], sizes: number[] = [];
  const waiting: Taken[] = [];
  const left = new Set<number>();
  let size = { width: 0, height: 0 };
  let withReader = 0;
  let box: Box | null = null;
  /** The page's clock less the frames': by the frame that came quickest. */
  let offset = Infinity;
  let phase: LivePhase = 'waiting';
  let first = 0, mirrored: boolean | null = null, unseen = UNSEEN;
  let startedAt: number | null = null;
  let over = false;
  let filled: (() => void) | null = null;
  let resolveDone!: (result: LiveResult | null) => void, rejectDone!: (error: unknown) => void;
  const done = new Promise<LiveResult | null>((resolve, reject) => { [resolveDone, rejectDone] = [resolve, reject]; });
  /** The end of the clock, by the frames' own. */
  let end: { index: number; time: number; at: number; byCube: boolean } | null = null;
  let framesDone = 0;
  let trouble: LiveTrouble | null = null;
  let cube = '';
  const scramble = createScrambleLog(), log = createSolveLog();
  let still = false;
  /** When the last frame came (s). */
  let came: number | null = null;
  const watching = setInterval(() => {
    const now = came !== null && !end && performance.now() / 1000 - came > STILL;
    if (now === still) return;
    still = now;
    view();
  }, 250);

  const end_ = (then: () => void, keep = false) => {
    if (over) return;
    over = true;
    clearInterval(watching);
    listen(null);
    source.close();
    if (!keep) keeper.close();
    then();
  };
  const fail = (error: unknown) => end_(() => rejectDone(error));

  const view = () => onView({
    phase, seen: unseen < UNSEEN, mirrored,
    since: startedAt === null ? null : (startedAt + offset) * 1000,
    ms: end && startedAt !== null ? Math.max(0, (end.time - startedAt) * 1000) : null,
    trouble, still,
  });
  const sendFrame = (type: 'look' | 'fill', { index, frame: { time, width, height, focal, data }, corner = { x: 0, y: 0 } }: Taken) => {
    const buffer = data.buffer as ArrayBuffer;
    send({ type, solve, index, time, width, height, focal, corner, data: buffer }, [buffer]);
  };

  const pump = () => {
    // One the reader will not get to in time is left for after the stop;
    // before the scramble is read there is nothing to miss.
    while (waiting.length > MOST_WAITING) {
      const taken = waiting.shift()!;
      if (phase === 'waiting') {
        scramble.missed();
        continue;
      }
      left.add(taken.index);
      if (!holdAll) keeper.keep(taken.index, taken.frame, partHeld(box, taken.frame));
    }
    while (withReader < WITH_READER && waiting.length) {
      withReader++;
      sendFrame('look', waiting.shift()!);
    }
  };

  /** The next frame; a camera that gives none for a while is waited for once a solve is going on. */
  const next = async () => {
    for (;;) {
      try {
        return await source.next();
      } catch (error) {
        const since = came === null ? Infinity : performance.now() / 1000 - came;
        if (over || end) return null;
        if (phase !== 'running' || since > GIVEN_UP) throw error;
        log.failed(error instanceof Error ? error.message : String(error));
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
  };
  const take = async () => {
    for (let index = 0; ; index++) {
      const frame = await next();
      if (over || end) return;
      if (!frame) throw new Error('The camera was taken away');
      const now = performance.now() / 1000;
      offset = Math.min(offset, now - frame.time);
      times[index] = frame.time;
      got[index] = came = now;
      log.frame(frame.time, now, phase === 'running');
      size = { width: frame.width, height: frame.height };
      if (holdAll) {
        keeper.keep(index, { ...frame, data: frame.data.slice() });
        if (phase === 'waiting' && index % FORGET_EVERY === 0) keeper.forget(index - HELD_BEFORE);
      }
      waiting.push({ index, frame });
      pump();
    }
  };

  const looked = (look: LiveLook) => {
    withReader--;
    if (end) return;
    late[look.index] = performance.now() / 1000 - got[look.index];
    looks[look.index] = look.ms;
    if (look.size !== null) sizes[look.index] = look.size;
    ({ box } = look);
    const saying = () => `${phase} ${unseen < UNSEEN} ${mirrored} ${JSON.stringify(trouble)}`;
    const was = saying();
    unseen = look.faces ? 0 : unseen + 1;
    if (phase === 'waiting' || look.phase !== phase) scramble.look({ time: times[look.index], look });
    ({ trouble } = look);
    // Started by hand, frames already with the reader still say `waiting`.
    if (!(phase === 'running' && look.phase === 'waiting')) {
      ({ phase, mirrored } = look);
      if (look.first !== first && phase === 'ready') keeper.forget(look.first);
      first = look.first;
      if (startedAt === null && look.startedAt !== null) log.began(look.startedAt, 'turn');
      startedAt = look.startedAt;
    }
    if (startedAt !== null) log.look(times[look.index], look);
    if (phase === 'stopped') {
      end = { index: look.index, time: look.stoppedAt!, at: performance.now(), byCube: true };
      log.stopped(end.time, 'cube');
      void settle();
    } else pump();
    if (saying() !== was) view();
    const { cube: seen } = look, says = `${seen.phase} ${seen.sure} ${seen.facelets?.join('')}`;
    if (seen.found || seen.turns.length || says !== cube) onCube(seen, look.phase);
    cube = says;
  };

  /** After the stop: the frames left out, in order, then the search. */
  const settle = async () => {
    try {
      source.close();
      const { index: last } = end!;
      const missing = [...[...left].map((index) => ({ index, frame: null })), ...waiting.splice(0)].filter(({ index }) => index >= first && index <= last).sort((a, b) => a.index - b.index);
      waiting.length = 0;
      onSettling('frames', missing.length ? 0 : 1);
      for (const [i, { index, frame }] of missing.entries()) {
        const found: (VideoFrameData & Pick<Taken, 'corner'>) | null = frame ?? await keeper.frame(index);
        if (over) return;
        if (found) {
          const answered = new Promise<void>((resolve) => { filled = resolve; });
          sendFrame('fill', { index, frame: found, corner: found.corner });
          await answered;
        }
        onSettling('frames', (i + 1) / missing.length);
      }
      if (over) return;
      framesDone = performance.now();
      left.clear();
      missing.forEach(({ index }) => left.add(index));
      send({ type: 'finish', solve });
    } catch (error) {
      fail(error);
    }
  };

  const resultOf = (read: LiveSolve | null, problem: ReadProblem | null): LiveResult => {
    const { index: last, time, at, byCube } = end!;
    log.settled({ left: left.size, heldBytes: keeper.most().bytes, seconds: Math.round((performance.now() - at) / 100) / 10, problem: read ? null : problem ?? 'fault' }, read);
    const range = <T,>(values: T[]) => values.slice(first, last + 1).filter((value) => value !== undefined);
    return {
      read, problem, byCube, mirrored,
      ms: Math.max(0, (time - (startedAt ?? time)) * 1000),
      measures: {
        way: source.way, facing: source.facing, clock: source.clock(), ...size, opened: source.opened?.() ?? null, size: sizesOf(range(sizes)),
        camera: cameraMeasures(range(times)),
        reading: readingMeasures(range(looks)),
        late: spreadOf(range(late).map((s) => s * 1000)),
        left: left.size,
        held: keeper.most(),
        scrambling: scramble.measures(),
        after: { frames: framesDone - at, all: performance.now() - at },
      },
      frames: holdAll ? { keeper, from: first, to: last } : null,
    };
  };

  listen((response) => {
    if (response.type === 'look') looked(response.look);
    else if (response.type === 'filled') filled?.();
    else if (response.type === 'search') onSettling('search', response.part);
    else if (response.type === 'solved') end_(() => resolveDone(resultOf(response.read, null)), holdAll);
    else if (end) {
      if (!response.problem) console.warn('The solve could not be settled', response.message);
      end_(() => resolveDone(resultOf(null, response.problem)), holdAll);
    } else fail(new Error(response.message));
  });
  // The app's own camera never mirrors.
  send({ type: 'solve', solve, scrambled, mirrors: source.way === 'page' });
  take().catch(fail);

  /** Now, by the frames' clock. */
  const now = () => performance.now() / 1000 - offset;
  return {
    done,
    aim(scrambled) {
      if (phase === 'running' || over || end) return;
      phase = 'waiting';
      send({ type: 'aim', solve, scrambled });
      view();
    },
    scrambling: scramble.report,
    solving: log.report,
    say: scramble.say,
    expect: (states) => send({ type: 'expect', solve, states }),
    begin() {
      if (phase !== 'waiting' && phase !== 'ready') return;
      phase = 'running';
      startedAt = now();
      log.began(startedAt, 'hand');
      first = times.length;
      waiting.length = 0;
      left.clear();
      send({ type: 'begin', solve, time: startedAt });
      view();
    },
    stop(by: Exclude<StoppedBy, 'cube'>) {
      if (over || end || phase !== 'running') return;
      phase = 'stopped';
      end = { index: times.length - 1, time: now(), at: performance.now(), byCube: false };
      log.stopped(end.time, by);
      send({ type: 'stop', solve, time: end.time });
      view();
      void settle();
    },
    leave: () => end_(() => resolveDone(null)),
  };
}

const FORGET_EVERY = 15;

function sizesOf(sizes: number[]) {
  sizes.sort((a, b) => a - b);
  return sizes.length ? { median: sizes[sizes.length >> 1], least: sizes[0] } : null;
}
