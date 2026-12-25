// Reads a solve in front of a camera (docs/camera-solve.md): steps 1 to 3 on
// each frame as it comes, and the cube followed: while it is scrambled, so
// that it can be guided and said to be ready (follow-cube.ts, track-cube.ts),
// and while it is solved, to be shown. The clock is the hand's: nothing seen
// starts or stops it. The solve comes from the search over every frame after
// the stop (reader.ts). Runs in a worker; no platform code.

import { FRAMES_PER_SECOND } from '@/lib/video-frames/frame-source';
import type { FoundFace } from '@/lib/video-reader/find-faces';
import { COLOURS, MIRRORED_STANDING, mirrorFacelets, SOLVED_FACELETS } from '@/lib/video-reader/cube-tables';
import { cameraOf, createPoseTracker, MOST_SEEN, type SeenFace } from '@/lib/video-reader/face-pose';
import { createFaceFinder } from '@/lib/video-reader/find-faces';
import { createCubeFollower, createShownCube, solvedMistaken, stateKey, type Followed, type Mistaken, type SeenColours } from '@/lib/video-reader/follow-cube';
import type { Mat3 } from '@/lib/video-reader/linear';
import type { Networks } from '@/lib/video-reader/networks';
import { isLayered, withHalf, type AnyPicture, type Box } from '@/lib/video-reader/picture';
import { ReadError } from '@/lib/video-reader/read-error';
import { FRAME_COLOURS, FRAME_HUES, readColours, soften } from '@/lib/video-reader/read-colours';
import { createStateReader } from '@/lib/video-reader/read-state';
import { joinFrames, solveOf, turningBy, withGaps, type FramesRead, type ReadSolve } from '@/lib/video-reader/reader';
import { bytesOfWays, searchBetween } from '@/lib/video-reader/search-between';
import { createCubeTracker, looksSolved, MOVED, SOLVED_FACES } from '@/lib/video-reader/track-cube';

/** Waiting for the scramble, scrambled as told, being solved, and over. */
export type LivePhase = 'waiting' | 'ready' | 'running' | 'stopped';

/** Ready: this many frames with two faces or more, over which the scramble stays this far above any other state. One turn off never gets below 0. */
const READY_FRAMES = 12;
const READY_MOVED = -2;
/** Ready, a cube that only its looks were known of is not any more once it has been above `MOVED` for this many frames: a second. */
const UNREADY_FRAMES = 15;
/** Seconds kept from before the start: the cube at rest, as scrambled. */
const BEFORE_START = 1;
/** Squares looked at a frame while the cube is not known. */
const SEARCHED_AT_ONCE = 2;
/** Seconds before the first turn that go into the solve. */
const LEAD = 1;
/** Frames with a face that a solve needs. */
const LEAST_SEEN = 15;

/** The cube followed while it is scrambled, or while it is solved (then without `turns`). */
export interface LiveCube extends Omit<Followed, 'facelets'> { facelets: Uint8Array | null }

/** Why the cube is not read, as far as the picture tells. */
export type LiveTrouble = 'absent' | 'dark' | 'small' | 'one-side' | Mistaken;
/** Said when it has been so for this many frames: a second. */
const TROUBLE_FRAMES = 15;
/** One colour taken for another on a cube not yet known: that is told apart by itself where it can be (red-orange.ts). */
const MISTAKEN_FRAMES = 60;
/** The cube is too small below this (px): from about 75 it is not followed, but with a larger picture's part, where 65 still reads. */
const LEAST_SIZE = 90;
const LEAST_IN_PART = 70;
/** The mean of a dark picture, of 255. */
const DARK = 40;

/** A frame read: what the search needs of it (about 1 KB). */
interface Reading {
  index: number;
  time: number;
  found: FoundFace[];
  /** The faces read, by their corners, and their colours in that order. */
  read: Float64Array[];
  colours: Float32Array;
  hues: Float32Array;
  /** The square to look in after it. */
  box: Box | null;
}

export const LIVE_STEPS = ['faces', 'poses', 'colours', 'track'] as const;
export type LiveStep = (typeof LIVE_STEPS)[number];

/** What a frame told, for the page. */
export interface LiveLook {
  index: number;
  phase: LivePhase;
  /** Faces seen on it. */
  faces: number;
  /** The first frame kept; those before it are not needed any more. */
  first: number;
  mirrored: boolean | null;
  /** The longer side of what is seen of the cube (px); null when it is not. */
  size: number | null;
  /** Where it is looked for next. */
  box: Box | null;
  cube: LiveCube;
  trouble: LiveTrouble | null;
  /** ms spent on it in each step. */
  ms: Record<LiveStep, number>;
}

export interface LiveSolve extends Omit<ReadSolve, 'ms'> {
  ms: ReturnType<typeof solveOf>['ms'];
  /** 2 when red and orange were told anew too, twice as many when the first fitted badly. */
  searches: number;
}

/** One search between the two ends: its time, the bytes its tables take, and what it found (the score to be compared, null with no way between them). */
export interface SearchMeasure { states: number; frames: number; ms: number; bytes: number; score: number | null; turns: number }

/** A picture turned left for right, in place. */
export function flipPicture(picture: AnyPicture): void {
  if (isLayered(picture)) {
    for (const layer of picture.layers) {
      flipPicture(layer.picture);
      layer.x = picture.width - layer.x - layer.picture.width * layer.scale;
    }
    return;
  }
  const { width, height, data } = picture, pixels = new Uint32Array(data.buffer, data.byteOffset, width * height);
  for (let y = 0; y < height; y++) pixels.subarray(y * width, (y + 1) * width).reverse();
}

/** How bright a picture is, 0 to 255, from a few hundred of its pixels. */
function brightness(picture: AnyPicture): number {
  const { width, height, data } = isLayered(picture) ? picture.layers[0].picture : picture;
  let sum = 0, count = 0;
  for (let y = height >> 5; y < height; y += height >> 4) for (let x = width >> 5; x < width; x += width >> 4) {
    const at = (y * width + x) * 4;
    sum += data[at] * 0.3 + data[at + 1] * 0.6 + data[at + 2] * 0.1;
    count++;
  }
  return sum / count;
}

const sameTrouble = (a: LiveTrouble | null, b: LiveTrouble | null) => a === b
  || (typeof a === 'object' && typeof b === 'object' && a?.colour === b?.colour && a?.as === b?.as);

/** Red and orange changed for each other, as a mirror does to a solved cube. */
const mirroredColours = (likelihoods: Float32Array) => likelihoods.map((_, i) => likelihoods[i - (i % COLOURS) + [0, 4, 2, 3, 1, 5][i % COLOURS]]);

/** A frame of a mirrored picture as the cube itself would have given it. */
export function unmirrored(facing: Int8Array, { logs, hues }: SeenColours): { facing: Int8Array; logs: Float32Array; hues: Float32Array } {
  const from = (cell: number) => cell + 2 - 2 * (cell % 3);
  return {
    facing: facing.map((standing) => (standing < 0 ? standing : MIRRORED_STANDING[standing])),
    logs: logs.map((_, i) => logs[from(Math.floor(i / COLOURS)) * COLOURS + (i % COLOURS)]),
    hues: hues.map((_, i) => hues[from(i >> 1) * 2 + (i % 2)]),
  };
}

const shifted = (corners: Float64Array, x: number, y: number) => corners.map((v, i) => v + (i % 2 ? y : x));
function sizeOf(faces: readonly SeenFace[]): number {
  const side = (from: number) => {
    const all = faces.flatMap(({ corners }) => [0, 2, 4, 6].map((i) => corners[from + i]));
    return Math.max(...all) - Math.min(...all);
  };
  return Math.max(side(0), side(1));
}

/**
 * One solve. `focal` is the camera's, in the picture's pixels, where it is
 * known. `scrambled` is the scramble's facelets; `networks` are shared from
 * solve to solve. `mirrors`: a solved cube seen in a mirror is told as one
 * (a camera that never mirrors has red read as orange instead). `near` is
 * where the cube was last, `known` how it was when it was last known. `kept`: a solve's frames read again, every one of
 * them and nothing else, `flipped` where they were found to be mirrored and
 * `hand` when it was started and stopped (s, on the frames' clock).
 */
export function createLiveReader(
  networks: Networks, { width, height, focal }: { width: number; height: number; focal?: number }, scrambled: Uint8Array,
  { mirrors = true, near = null, known = null, kept = null }: { mirrors?: boolean; near?: Box | null; known?: Uint8Array | null; kept?: { flipped: boolean; hand?: { from: number; to: number } } | null } = {},
) {
  const camera = cameraOf(width, height, focal);
  let finder = createFaceFinder(networks, kept ? undefined : SEARCHED_AT_ONCE, near);
  let poseTracker = createPoseTracker(camera);
  let readings: Reading[] = [];
  let leading: (() => Generator<void, number>) | null = null;
  let phase: LivePhase = kept ? 'running' : 'waiting';
  let startedAt = kept?.hand?.from ?? null, stoppedAt = kept?.hand?.to ?? null;
  let first = 0;

  // The scramble as it is and as a mirrored picture would show it: a mirror
  // swaps left and right, which no turn does, so only one of them can fit.
  // The centres alone would not do: red taken for orange looks the same.
  const straight = { tracker: createCubeTracker(scrambled), frames: 0, since: 0, moved: 0 };
  const mirror = { tracker: createCubeTracker(mirrorFacelets(scrambled)), frames: 0, since: 0, moved: 0 };
  // While it is being scrambled: from the cube as it is on. In a mirror that is another one.
  const follower = createCubeFollower(known);
  let inMirror = mirrors ? createStateReader() : null;
  let shown = createShownCube(scrambled);
  let cube: LiveCube = { phase: 'reading', facelets: null, turns: [], found: false, sure: false, read: null };
  let last = -1, lastTime = 0, mirrorFaces = 0;
  let trouble: { is: LiveTrouble | null; frames: number } = { is: null, frames: 0 };
  let flipped = kept?.flipped ?? false;
  let unready = 0;
  let mirrored: boolean | null = null;

  const readOne = async (picture: AnyPicture, faces: readonly SeenFace[]) => {
    const hues = new Float32Array(FRAME_HUES);
    return { read: faces.map(({ corners }) => corners), colours: await readColours(networks, picture, faces, hues), hues };
  };

  const matches = (as: typeof straight, facing: Int8Array, likelihoods: Float32Array, faces: number, index: number): boolean => {
    if (!as.frames) as.since = index;
    as.moved = as.tracker.next(facing, likelihoods).moved;
    if (as.moved > MOVED) {
      as.tracker.restart();
      as.frames = 0;
    } else if (faces >= 2) as.frames++;
    return as.frames >= READY_FRAMES && as.moved < READY_MOVED;
  };
  const drop = (before: (reading: Reading) => boolean) => {
    const from = readings.findIndex((reading) => !before(reading));
    readings = from < 0 ? [] : readings.slice(from);
  };

  /** From here on the picture is turned round, or not any more, and all begins again, from `state` where it is known. */
  const flip = (state: Uint8Array | null = null) => {
    flipped = !flipped;
    finder = createFaceFinder(networks, SEARCHED_AT_ONCE);
    poseTracker = createPoseTracker(camera);
    readings = [];
    mirrorFaces = 0;
    follower.restart(state);
    inMirror = createStateReader();
    for (const as of [straight, mirror]) {
      as.tracker.restart();
      as.frames = 0;
    }
  };

  /** The scramble as it is made. True while it is not yet done, so there is nothing to match. */
  const guide = (facing: Int8Array, likelihoods: Float32Array, colours: SeenColours, faces: number, missed: number): boolean => {
    const before = cube;
    cube = follower.next(facing, likelihoods, colours, missed);
    if (inMirror && cube.phase === 'reading') {
      const seen = unmirrored(facing, colours), { facelets } = inMirror.next(seen.facing, seen.logs, seen.hues);
      if (facelets) {
        flip(facelets);
        cube = { phase: 'following', facelets, turns: [], found: true, sure: true, read: null };
        return stateKey(facelets) !== stateKey(scrambled);
      }
    }
    if (mirrors && cube.phase === 'reading' && faces >= MOST_SEEN) {
      mirrorFaces = !looksSolved(facing, likelihoods) && looksSolved(facing, mirroredColours(likelihoods)) ? mirrorFaces + faces : 0;
      if (mirrorFaces >= SOLVED_FACES) {
        flip();
        return true;
      }
    }
    const made = ({ phase: following, facelets }: LiveCube) => following === 'following' && stateKey(facelets!) === stateKey(scrambled);
    if (made(cube) && !made(before)) for (const as of [straight, mirror]) {
      as.tracker.restart();
      as.frames = 0;
    }
    return cube.phase === 'following' && !made(cube);
  };

  /** A square of the picture as it is read, in the picture as it came, and the other way. */
  const asGiven = (box: Box | null): Box | null => box && (flipped ? { ...box, x: width - 1 - box.x } : box);

  /** What keeps the cube from being read, once it has for a second. */
  const troubleOf = (picture: AnyPicture, facing: Int8Array, likelihoods: Float32Array, faces: number, size: number | null): LiveTrouble | null => {
    const is = !faces ? (brightness(picture) < DARK ? 'dark' : 'absent')
      : size !== null && size < (isLayered(picture) ? LEAST_IN_PART : LEAST_SIZE) ? 'small'
        : (cube.phase === 'reading' ? solvedMistaken(facing, likelihoods) : follower.mistaken()) ?? (faces === 1 ? 'one-side' : null);
    trouble = sameTrouble(is, trouble.is) ? { is, frames: trouble.frames + 1 } : { is, frames: 1 };
    return trouble.frames >= (typeof is === 'object' && cube.phase === 'reading' ? MISTAKEN_FRAMES : TROUBLE_FRAMES) ? is : null;
  };

  /** Turned on from the scramble before the start: by the follower, which is never wrong about that but may not know the cube. */
  const turnedOn = (moved: number): boolean => {
    unready = moved > MOVED ? unready + 1 : 0;
    return cube.phase === 'following' ? cube.sure && stateKey(cube.facelets!) !== stateKey(scrambled) : unready >= UNREADY_FRAMES;
  };

  const follow = (facing: Int8Array, likelihoods: Float32Array, colours: SeenColours, faces: number, index: number, time: number, left = index - last - 1) => {
    // Those left out, or that never came: then only the time tells.
    const missed = last < 0 ? 0 : Math.max(left, Math.round((time - lastTime) * FRAMES_PER_SECOND) - 1);
    [last, lastTime] = [index, time];
    if (phase === 'waiting') {
      if (guide(facing, likelihoods, colours, faces, missed)) return;
      if (!faces) return;
      if (matches(straight, facing, likelihoods, faces, index)) {
        phase = 'ready';
        mirrored = flipped;
        unready = 0;
      } else if (matches(mirror, facing, likelihoods, faces, index)) flip();
      return;
    }
    const { moved, best, standing, ahead } = straight.tracker.next(facing, likelihoods, missed);
    if (phase === 'ready') {
      cube = follower.next(facing, likelihoods, colours, missed);
      if (!turnedOn(moved)) return;
      phase = 'waiting';
      for (const as of [straight, mirror]) {
        as.tracker.restart();
        as.frames = 0;
      }
      return;
    }
    cube = { phase: 'following', turns: [], found: false, read: null, ...shown.next(best, standing, ahead, facing, likelihoods) };
  };

  /** By the clock of the frames kept. */
  const handOf = () => (startedAt !== null && stoppedAt !== null ? { from: startedAt - readings[0].time, to: stoppedAt - readings[0].time } : undefined);

  /** All that was read: how the cube stands is followed through the frames again, now that none is missing. */
  const framesRead = (): FramesRead => {
    const tracker = createPoseTracker(camera);
    const facing = new Int8Array(readings.length * MOST_SEEN).fill(-1);
    const poses: (Mat3 | null)[] = [];
    const colours: Float32Array[] = [], hues: Float32Array[] = [];
    let seen = 0;
    readings.forEach(({ found, read, colours: theirs, hues: theirHues }, i) => {
      const cube = tracker.next(found);
      const ours = new Float32Array(FRAME_COLOURS), ourHues = new Float32Array(FRAME_HUES);
      cube.faces.forEach((face, place) => {
        const from = read.indexOf(face.corners);
        facing[i * MOST_SEEN + place] = face.facing;
        for (const [to, of] of [[ours, theirs], [ourHues, theirHues]]) {
          const size = of.length / MOST_SEEN;
          to.set(of.subarray(from * size, (from + 1) * size), place * size);
        }
      });
      poses.push(cube.pose);
      colours.push(ours);
      hues.push(ourHues);
      if (cube.faces.length) seen++;
    });
    const from = readings[0].time;
    return withGaps({ times: readings.map(({ time }) => time - from), facing, poses, colours, hues, seen });
  };

  return {
    /** The newest frame. Frames may be left out (read later, `fill`), never out of order; `left`: how many of the 15 a second were since the last one, all between them where it is not told. */
    async look(given: AnyPicture, index: number, time: number, left?: number): Promise<LiveLook> {
      const ms: Record<LiveStep, number> = { faces: 0, poses: 0, colours: 0, track: 0 };
      let since = performance.now();
      const step = (name: LiveStep) => {
        const now = performance.now();
        ms[name] = now - since;
        since = now;
      };
      let faces = 0, size: number | null = null, why: LiveTrouble | null = null;
      if (phase !== 'stopped') {
        if (flipped) flipPicture(given);
        const picture = isLayered(given) ? given : withHalf(given);
        const { faces: found } = await finder.next(picture);
        step('faces');
        const { faces: ofCube } = poseTracker.next(found);
        faces = ofCube.length;
        if (faces) size = sizeOf(ofCube);
        step('poses');
        const one = await readOne(picture, ofCube);
        step('colours');
        readings.push({ index, time, found, ...one, box: finder.following() });
        if (!kept) {
          const facing = Int8Array.from({ length: MOST_SEEN }, (_, place) => ofCube[place]?.facing ?? -1), colours = { logs: one.colours, hues: one.hues }, likelihoods = follower.likelihoodsOf(facing, colours);
          follow(facing, likelihoods, colours, faces, index, time, left);
          why = troubleOf(given, facing, likelihoods, faces, size);
        }
        step('track');
        if (phase !== 'running') {
          drop((reading) => reading.time < time - BEFORE_START);
          // Turned round just now, none is left.
          first = readings[0]?.index ?? index + 1;
        }
      }
      return { index, phase, faces, first, mirrored, size, box: asGiven(finder.following()), cube, trouble: why, ms };
    },

    /** Before the solve: the states still to be made to the scramble (follow-cube.ts). */
    expect: (states: readonly Uint8Array[]) => follower.expect(states),

    /** Another scramble before the solve; the cube is followed on from where it is. */
    aim(next: Uint8Array): void {
      if (phase === 'running' || phase === 'stopped') return;
      scrambled = next;
      straight.tracker = createCubeTracker(next);
      mirror.tracker = createCubeTracker(mirrorFacelets(next));
      straight.frames = mirror.frames = 0;
      shown = createShownCube(next);
      phase = 'waiting';
      readings = [];
    },

    /** Started, whether the scramble was read or not. */
    begin(time: number): void {
      if (phase !== 'waiting' && phase !== 'ready') return;
      drop((reading) => reading.time < time - BEFORE_START);
      first = readings[0]?.index ?? first;
      if (phase === 'waiting') straight.tracker.restart();
      phase = 'running';
      startedAt = time;
    },

    stop(time: number): void {
      if (phase === 'stopped') return;
      phase = 'stopped';
      stoppedAt = time;
    },

    /**
     * After the stop, a frame that was left out, looked at where the cube was
     * just before it. In order. `given` may be a part of the frame, whose
     * corner is `cutAt` in it.
     */
    async fill(given: AnyPicture, index: number, time: number, cutAt = { x: 0, y: 0 }): Promise<void> {
      if (index < first) return;
      if (flipped) flipPicture(given);
      const picture = isLayered(given) ? given : withHalf(given), corner = flipped ? { ...cutAt, x: width - cutAt.x - given.width } : cutAt;
      let at = readings.findIndex((reading) => reading.index > index);
      if (at < 0) at = readings.length;
      const box = readings[at - 1]?.box ?? readings[at]?.box ?? null;
      const found = box ? (await finder.lookIn(picture, { ...box, x: box.x - corner.x, y: box.y - corner.y })).map(({ score, corners }) => ({ score, corners: shifted(corners, corner.x, corner.y) })) : [];
      // Which of the faces make a cube does not depend on the frame before.
      const cube = createPoseTracker(camera).next(found);
      const { colours, hues } = await readOne(picture, cube.faces.map(({ facing, corners }) => ({ facing, corners: shifted(corners, -corner.x, -corner.y) })));
      readings.splice(at, 0, { index, time, found, read: cube.faces.map(({ corners }) => corners), colours, hues, box });
    },

    /** The solve, from every frame. */
    finish(onProgress?: (part: number) => void): LiveSolve {
      if (readings.filter(({ read }) => read.length).length < LEAST_SEEN) throw new ReadError('no-cube');
      return solveOf(framesRead(), {
        onProgress, leadSeconds: LEAD, searchAgain: true, from: scrambled, lead: !!kept, hand: handOf(), onJoined: (parts) => { leading = parts; },
      });
    },

    /** After it, where its turns join the scramble to the solved cube: how far behind any other reading is, a part at a time. */
    lead: () => leading?.() ?? null,

    /** After it, the same search once with so many states: only to see what that takes. */
    measure(states: number): SearchMeasure | null {
      if (!readings.length) return null;
      const { times, facing, colours } = framesRead(), turning = turningBy(times, handOf());
      const likelihoods = soften(joinFrames(colours, FRAME_COLOURS)), since = performance.now();
      const { between } = searchBetween(facing, likelihoods, scrambled, SOLVED_FACELETS, { kept: states, turning });
      return { states, frames: times.length, ms: performance.now() - since, bytes: bytesOfWays(times.length, states), score: between?.score ?? null, turns: between?.turns.filter((turn) => turn >= 0).length ?? 0 };
    },
  };
}
