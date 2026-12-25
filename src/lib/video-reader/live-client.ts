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
import { FRAMES_PER_SECOND, MANY_A_SECOND, type VideoFrameData } from '@/lib/video-frames/frame-source';
import { cameraMeasures, readingMeasures, spreadOf, type CameraMeasures, type ReadingMeasures, type Spread } from '@/lib/video-reader/live-measures';
import { createScrambleLog, type ScrambleReport, type ScramblingMeasures } from '@/lib/video-reader/scramble-log';
import type { LiveCube, LiveLook, LivePhase, LiveSolve, LiveTrouble, SearchMeasure } from '@/lib/video-reader/live-reader';
import type { LiveRequest, LiveResponse } from '@/lib/video-reader/live-worker';
import type { Box } from '@/lib/video-reader/picture';
import { createSolveLog } from '@/lib/video-reader/solve-log';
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
/** Frames held before the start, for one to be kept: 10 s. */
const HELD_BEFORE = 150;
/** Seconds before the start whose frames are kept: the cube at rest, as scrambled. */
const BEFORE_START = 1;
/**
 * Frames between the 15 a second (camera-source.ts `more`) are held while less
 * than this is (every frame of a solve of 50 s, where all are wanted), and
 * while they become JPEGs as fast as they come. The others are lost, which the solve can do without.
 */
const MOST_BYTES = 300e6;
const MOST_BEHIND = 8;
/** Seconds without a frame before the screen says so, and without one, or with none but errors, before a solve is given up. */
const STILL = 0.7;
const GIVEN_UP = 60;

export interface LiveView {
  phase: LivePhase;
  /** A face was seen in the last half second. */
  seen: boolean;
  mirrored: boolean | null;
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
  /** Of the 15 a second, those left for after the stop. */
  left: number;
  /** Those between them, all read after the stop, where 30 a second were asked for: how many were held, and how many of what there should be were not. */
  between: { held: number; lost: number } | null;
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
  /** By the hand's clock, start to stop; never changed by what is read. */
  ms: number;
  mirrored: boolean | null;
  measures: LiveMeasures;
  /** The solve's frames when they were asked for; the caller's to close. */
  frames: { keeper: FrameKeeper; from: number; to: number } | null;
  /** The start and the stop on the frames' clock (s). */
  hand: { from: number; to: number };
}

export interface LiveRun {
  /** Before the solve: another scramble, or the states to be made on the way to it. */
  aim(scrambled: CubeState): void;
  expect(states: readonly CubeState[]): void;
  /** How the scramble was followed so far, and more to say of it. */
  scrambling(): ScrambleReport;
  say(line: string): void;
  /** The clock was started, and stopped (performance.now()), whether the scramble was read or not. */
  begin(at: number): void;
  stop(at: number): void;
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
  /** The cube as it was last known: one look that agrees is enough, and any other is read. */
  known: CubeState | null;
  /** Hold every frame, for a solve that cannot be read. */
  holdAll: boolean;
  /** Take 30 frames a second while the clock runs, asked at the start: those between the 15 are read after the stop. */
  many: () => boolean;
  onView(view: LiveView): void;
  /** The cube as followed, on every frame that says something new of it. */
  onCube(cube: LiveCube, phase: LivePhase): void;
  onSettling(stage: LiveStage, part: number): void;
}

export interface AgainOptions {
  scrambled: CubeState;
  flipped: boolean;
  /** Started and stopped by hand, on the frames' clock (s). */
  hand?: { from: number; to: number };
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
  /** One more search with so many states, on the solve settled last: for what it takes. Null once another was begun. */
  measure(states: number): Promise<SearchMeasure | null>;
  /** How far behind any other reading of the solve settled last is. Null where that cannot be told, or another was begun. */
  lead(): Promise<number | null>;
  close(): void;
}

type Listener = (response: Exclude<LiveResponse, { type: 'open' | 'lead' }>) => void;

export function openLiveThread(): LiveThread {
  const worker = new Worker(new URL('./live-worker.ts', import.meta.url), { type: 'module' });
  const send = (request: LiveRequest, transfer: Transferable[] = []) => worker.postMessage(request, transfer);
  let solves = 0;
  let listener: Listener | null = null, measuring: { solve: number; tell: (measure: SearchMeasure | null) => void } | null = null, leading: ((lead: number | null) => void) | null = null;
  const ready = new Promise<void>((resolve, reject) => {
    worker.addEventListener('message', ({ data }: MessageEvent<LiveResponse>) => {
      if (data.type === 'open') resolve();
      else if (data.type === 'lead') leading?.(data.lead);
      else if (data.type === 'measured' || (data.type === 'failed' && measuring && data.solve === measuring.solve)) {
        // A fault may be that it was too much for the phone.
        measuring?.tell(data.type === 'measured' ? data.measure : null);
        measuring = null;
      }
      else if (data.solve === null) reject(new Error(data.type === 'failed' ? data.message : ''));
      else if (data.solve === solves) listener?.(data);
    });
    worker.addEventListener('error', (event) => {
      reject(new Error(event.message || 'The reader could not start'));
      // A fault of its own, not of a frame: what waits for it is told.
      listener?.({ type: 'failed', solve: solves, problem: null, message: event.message });
    });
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
    measure: (states) => new Promise((resolve) => {
      measuring = { solve: solves, tell: resolve };
      send({ type: 'measure', solve: solves, states });
    }),
    lead: () => new Promise((resolve) => {
      leading = resolve;
      send({ type: 'lead', solve: solves });
    }),
    close: () => worker.terminate(),
  };
}

function readAgain(
  { scrambled, flipped, hand, frames, frame, onProgress }: AgainOptions, solve: number,
  send: (request: LiveRequest, transfer?: Transferable[]) => void,
  listen: (listener: Listener | null) => void,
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
    send({ type: 'solve', solve, scrambled, mirrors: false, kept: { flipped, hand } });
    // The next one is fetched and unpacked while one is read.
    let coming = frame(0);
    for (let index = 0; index < frames; index++) {
      const now = await coming;
      if (left) return;
      if (index + 1 < frames) coming = frame(index + 1);
      const answered = new Promise<void>((resolve) => { looked = resolve; });
      const { frame: sent, buffers } = handedOver(now);
      send({ type: 'look', solve, index, ...sent }, buffers);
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

/** A frame as it is sent, its bytes going along. */
function handedOver({ time, width, height, focal, data, whole, part }: VideoFrameData) {
  const buffers = [data.buffer as ArrayBuffer, ...(part ? [part.data.buffer as ArrayBuffer] : [])];
  return { frame: { time, width, height, focal, whole, data: buffers[0], ...(part && { part: { ...part, data: buffers[1] } }) }, buffers };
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
  { source, scrambled, known, holdAll, many, onView, onCube, onSettling }: LiveOptions, solve: number,
  send: (request: LiveRequest, transfer?: Transferable[]) => void,
  listen: (listener: Listener | null) => void,
): LiveRun {
  const keeper = createFrameKeeper();
  /** By a frame's index: its own time (s), when the page had it, how late it was read and what that took. */
  const times: number[] = [], got: number[] = [], lates: number[] = [], looks: LiveLook['ms'][] = [], sizes: number[] = [];
  const waiting: Taken[] = [];
  const left = new Set<number>(), extras = new Set<number>(), between = new Set<number>();
  /** Of the 15 a second, left out since the last one the reader got. */
  let skipped = 0;
  let rate = FRAMES_PER_SECOND;
  let size = { width: 0, height: 0 };
  let withReader = 0;
  let box: Box | null = null;
  /** The page's clock less the frames': by the frame that came quickest. */
  let offset = Infinity;
  let phase: LivePhase = 'waiting';
  let first = 0, mirrored: boolean | null = null, unseen = UNSEEN;
  /** The hand's, on the page's clock (ms). */
  let startedAt: number | null = null;
  let over = false;
  let filled: (() => void) | null = null;
  let resolveDone!: (result: LiveResult | null) => void, rejectDone!: (error: unknown) => void;
  const done = new Promise<LiveResult | null>((resolve, reject) => { [resolveDone, rejectDone] = [resolve, reject]; });
  /** The stop: the last frame, and when on the page's clock. */
  let end: { index: number; at: number } | null = null;
  /** The page's clock by the frames'. */
  const framesTime = (at: number) => at / 1000 - offset;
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
    phase, seen: unseen < UNSEEN, mirrored, trouble, still,
  });
  const sendFrame = (type: 'look' | 'fill', { index, frame, corner = { x: 0, y: 0 } }: Taken) => {
    const { frame: sent, buffers } = handedOver(frame);
    if (type === 'fill') send({ type, solve, index, corner, ...sent }, buffers);
    else {
      send({ type, solve, index, left: skipped, ...sent }, buffers);
      skipped = 0;
    }
  };

  const pump = () => {
    // One the reader will not get to in time is left for after the stop;
    // before the start there is nothing to miss.
    while (waiting.length > MOST_WAITING) {
      const taken = waiting.shift()!;
      skipped++;
      if (phase !== 'running') {
        scramble.missed();
        continue;
      }
      left.add(taken.index);
      if (!holdAll) keeper.keep(taken.index, taken.frame, taken.frame.whole ? null : partHeld(box, taken.frame));
    }
    while (withReader < WITH_READER && waiting.length) {
      withReader++;
      sendFrame('look', waiting.shift()!);
    }
  };

  /** One between two of the 15 a second: never for the reader now, and left out before any of those is. */
  const hold = (index: number, frame: VideoFrameData) => {
    if (keeper.most().bytes > MOST_BYTES || keeper.behind() >= MOST_BEHIND) return;
    keeper.keep(index, frame, holdAll || frame.whole ? null : partHeld(box, frame));
    left.add(index);
    between.add(index);
  };

  /** Tells the reader of the start, by the frames' clock. */
  const begun = (at: number) => {
    log.began(framesTime(at), phase === 'ready');
    send({ type: 'begin', solve, time: framesTime(at) });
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
      came = now;
      if (frame.extra) {
        extras.add(index);
        hold(index, frame);
        continue;
      }
      got[index] = now;
      log.frame(frame.time, now, phase === 'running');
      size = frame.whole ?? { width: frame.width, height: frame.height };
      if (holdAll) {
        keeper.keep(index, { ...frame, data: frame.data.slice(), ...(frame.part && { part: { ...frame.part, data: frame.part.data.slice() } }) });
        if (phase !== 'running' && index % FORGET_EVERY === 0) keeper.forget(index - HELD_BEFORE);
      }
      waiting.push({ index, frame });
      pump();
      // Started before the camera gave any.
      if (!index && startedAt !== null) begun(startedAt);
    }
  };

  const looked = (look: LiveLook) => {
    withReader--;
    if (end) return;
    lates[look.index] = performance.now() / 1000 - got[look.index];
    looks[look.index] = look.ms;
    if (look.size !== null) sizes[look.index] = look.size;
    ({ box } = look);
    source.follow?.(box);
    const saying = () => `${phase} ${unseen < UNSEEN} ${mirrored} ${JSON.stringify(trouble)}`;
    const was = saying();
    unseen = look.faces ? 0 : unseen + 1;
    if (phase !== 'running') scramble.look({ time: times[look.index], look });
    ({ trouble } = look);
    ({ mirrored } = look);
    // Once started, frames already with the reader still say what was before.
    if (phase !== 'running') ({ phase } = look);
    else log.look(times[look.index], look);
    pump();
    if (saying() !== was) view();
    const { cube: seen } = look, says = `${seen.phase} ${seen.sure} ${seen.facelets?.join('')} ${seen.read?.join('')}`;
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
    const { index: last, at } = end!;
    const inside = (indices: Set<number>) => [...indices].filter((index) => index >= first && index <= last).length;
    const late = left.size - inside(between);
    const seconds = (at - startedAt!) / 1000, asked = rate > FRAMES_PER_SECOND ? { held: inside(between), lost: Math.max(0, Math.round(seconds * (rate - FRAMES_PER_SECOND)) - inside(between)) } : null;
    log.settled({ rate, between: asked, left: late, heldBytes: keeper.most().bytes, seconds: Math.round((performance.now() - at) / 100) / 10, problem: read ? null : problem ?? 'fault' }, read);
    const range = <T,>(values: (T | undefined)[]) => values.slice(first, last + 1).filter((value) => value !== undefined);
    return {
      read, problem, mirrored,
      ms: at - startedAt!,
      hand: { from: framesTime(startedAt!), to: framesTime(at) },
      measures: {
        way: source.way, facing: source.facing, clock: source.clock(), ...size, opened: source.opened?.() ?? null, size: sizesOf(range(sizes)),
        camera: cameraMeasures(range(times.map((time, index) => (extras.has(index) ? undefined : time)))),
        reading: readingMeasures(range(looks)),
        late: spreadOf(range(lates).map((s) => s * 1000)),
        left: late,
        between: asked,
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
    else if (response.type === 'measured') return;
    else if (end) {
      if (!response.problem) console.warn('The solve could not be settled', response.message);
      end_(() => resolveDone(resultOf(null, response.problem)), holdAll);
    } else fail(new Error(response.message));
  });
  // The app's own camera never mirrors.
  send({ type: 'solve', solve, scrambled, known, mirrors: source.way === 'page' });
  take().catch(fail);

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
    begin(at) {
      if (over || startedAt !== null) return;
      scramble.started();
      if (times.length) begun(at);
      phase = 'running';
      startedAt = at;
      // Not before: the scramble is followed as ever, and stays as quick.
      if (source.more && many()) {
        rate = MANY_A_SECOND;
        source.more();
      }
      const from = times.findIndex((time) => time >= framesTime(at) - BEFORE_START);
      first = from < 0 ? times.length : from;
      if (holdAll) keeper.forget(first);
      view();
    },
    stop(at) {
      if (over || end || startedAt === null) return;
      phase = 'stopped';
      end = { index: times.length - 1, at };
      log.stopped(framesTime(at));
      send({ type: 'stop', solve, time: framesTime(at) });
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
