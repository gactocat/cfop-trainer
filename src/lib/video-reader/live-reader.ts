// Reads a solve in front of a camera (docs/camera-solve.md): steps 1 to 3 on
// each frame as it comes, and the cube followed from the scramble
// (track-cube.ts), which says when it is ready, when the first turn is made
// and when it is solved. The clock on screen goes by that; the solve itself
// comes from the search over every frame after the stop (reader.ts), which
// does not need the scramble to have been right. Runs in a worker; no
// platform code.

import { FRAMES_PER_SECOND } from '@/lib/video-frames/frame-source';
import type { FoundFace } from '@/lib/video-reader/find-faces';
import { CELLS, COLOURS, mirrorFacelets } from '@/lib/video-reader/cube-tables';
import { cameraOf, createPoseTracker, MOST_SEEN, type SeenFace } from '@/lib/video-reader/face-pose';
import { createFaceFinder } from '@/lib/video-reader/find-faces';
import { createCubeFollower, createShownCube, solvedMistaken, stateKey, type Followed, type Mistaken } from '@/lib/video-reader/follow-cube';
import type { Mat3 } from '@/lib/video-reader/linear';
import type { Networks } from '@/lib/video-reader/networks';
import { withHalf, type Box, type Picture } from '@/lib/video-reader/picture';
import { ReadError } from '@/lib/video-reader/read-error';
import { FRAME_COLOURS, readColours, soften } from '@/lib/video-reader/read-colours';
import { solveOf, withGaps, type ReadSolve } from '@/lib/video-reader/reader';
import { createCubeTracker, createStopWatch, looksSolved, MOVED, SOLVED_FACES, type Refused, type Stop } from '@/lib/video-reader/track-cube';

/** Waiting for the scramble, scrambled as told, being solved, and over. */
export type LivePhase = 'waiting' | 'ready' | 'running' | 'stopped';

/** Ready: this many frames with two faces or more, over which the scramble stays this far above any other state. One turn off never gets below 0. */
const READY_FRAMES = 12;
const READY_MOVED = -2;
/** Seconds kept from before the first turn was seen: it is seen up to 2.3 s late. */
const BEFORE_START = 5;
/** Squares looked at a frame while the cube is not known. */
const SEARCHED_AT_ONCE = 2;
/** Stopped by hand, the last frames that must show the cube solved. */
const END_FRAMES = 5;
/** Frames before the first turn that go into the solve: a second. */
const LEAD_FRAMES = FRAMES_PER_SECOND;
/** Frames with a face that a solve needs. */
const LEAST_SEEN = 15;

/** The cube followed while it is scrambled, or while it is solved (then without `turns`). */
export interface LiveCube extends Omit<Followed, 'facelets'> { facelets: Uint8Array | null }

/** Why the cube is not read, as far as the picture tells. */
export type LiveTrouble = 'absent' | 'dark' | 'small' | 'one-side' | 'unsolved' | Mistaken;
/** Said when it has been so for this many frames: a second. */
const TROUBLE_FRAMES = 15;
/** The cube is too small below this (px): from about 75 it is not followed. */
const LEAST_SIZE = 90;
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
  /** When the first turn was seen and when the cube was solved, by the frames' clock (s). */
  startedAt: number | null;
  stoppedAt: number | null;
  /** What the stop went by, when the cube made it, and the times it looked solved before that. */
  stop: Stop | null;
  refused: readonly Refused[];
  /** How far the solved cube is above any other state, by the tracker. */
  margin: number | null;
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
  /** 2 when the first search fitted badly. */
  searches: number;
}

/** A picture turned left for right, in place. */
export function flipPicture({ width, height, data }: Picture): void {
  const pixels = new Uint32Array(data.buffer, data.byteOffset, width * height);
  for (let y = 0; y < height; y++) pixels.subarray(y * width, (y + 1) * width).reverse();
}

/** How bright a picture is, 0 to 255, from a few hundred of its pixels. */
function brightness({ width, height, data }: Picture): number {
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
 * where the cube was last. `kept`: a solve's frames read again, every one of
 * them and nothing else, `flipped` where they were found to be mirrored.
 */
export function createLiveReader(
  networks: Networks, { width, height, focal }: { width: number; height: number; focal?: number }, scrambled: Uint8Array,
  { mirrors = true, near = null, kept = false, flipped: turned = false }: { mirrors?: boolean; near?: Box | null; kept?: boolean; flipped?: boolean } = {},
) {
  const camera = cameraOf(width, height, focal);
  let finder = createFaceFinder(networks, kept ? undefined : SEARCHED_AT_ONCE, near);
  let poseTracker = createPoseTracker(camera);
  let readings: Reading[] = [];
  let phase: LivePhase = kept ? 'running' : 'waiting';
  let startedAt: number | null = null, stoppedAt: number | null = null;
  let first = 0;
  const stopWatch = createStopWatch();
  /** Stopped by the cube, not by hand. */
  let stop: Stop | null = null;
  let margin: number | null = null;

  // The scramble as it is and as a mirrored picture would show it: a mirror
  // swaps left and right, which no turn does, so only one of them can fit.
  // The centres alone would not do: red taken for orange looks the same.
  const straight = { tracker: createCubeTracker(scrambled), frames: 0, since: 0, moved: 0 };
  const mirror = { tracker: createCubeTracker(mirrorFacelets(scrambled)), frames: 0, since: 0, moved: 0 };
  // While it is being scrambled: from the solved cube on.
  const follower = createCubeFollower();
  let shown = createShownCube(scrambled);
  let cube: LiveCube = { phase: 'unsolved', facelets: null, turns: [], found: false, sure: false };
  let last = -1, lastTime = 0, mirrorFaces = 0;
  let trouble: { is: LiveTrouble | null; frames: number } = { is: null, frames: 0 };
  let flipped = turned;
  let mirrored: boolean | null = null;

  const readOne = async (picture: Picture, faces: readonly SeenFace[]) => ({ read: faces.map(({ corners }) => corners), colours: await readColours(networks, picture, faces) });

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

  /** From here on the picture is turned round, or not any more, and all begins again. */
  const flip = () => {
    flipped = !flipped;
    finder = createFaceFinder(networks, SEARCHED_AT_ONCE);
    poseTracker = createPoseTracker(camera);
    readings = [];
    mirrorFaces = 0;
    follower.restart();
    for (const as of [straight, mirror]) {
      as.tracker.restart();
      as.frames = 0;
    }
  };

  /** The scramble as it is made. True while it is not yet done, so there is nothing to match. */
  const guide = (facing: Int8Array, likelihoods: Float32Array, faces: number, missed: number): boolean => {
    const before = cube;
    cube = follower.next(facing, likelihoods, missed);
    if (mirrors && cube.phase === 'unsolved' && faces >= MOST_SEEN) {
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

  /** What keeps the cube from being read, once it has for a second. */
  const troubleOf = (picture: Picture, facing: Int8Array, likelihoods: Float32Array, faces: number, size: number | null): LiveTrouble | null => {
    const is = !faces ? (brightness(picture) < DARK ? 'dark' : 'absent')
      : size !== null && size < LEAST_SIZE ? 'small'
        : (cube.phase === 'unsolved' ? solvedMistaken(facing, likelihoods) : follower.mistaken()) ?? (faces === 1 ? 'one-side' : cube.phase === 'unsolved' && phase === 'waiting' ? 'unsolved' : null);
    trouble = sameTrouble(is, trouble.is) ? { is, frames: trouble.frames + 1 } : { is, frames: 1 };
    return trouble.frames >= TROUBLE_FRAMES ? is : null;
  };

  const follow = (facing: Int8Array, likelihoods: Float32Array, faces: number, index: number, time: number) => {
    // Those left out, or that never came: then only the time tells.
    const missed = last < 0 ? 0 : Math.max(index - last - 1, Math.round((time - lastTime) * FRAMES_PER_SECOND) - 1);
    [last, lastTime] = [index, time];
    if (phase === 'waiting') {
      if (guide(facing, likelihoods, faces, missed)) return;
      if (!faces) return;
      if (matches(straight, facing, likelihoods, faces, index)) {
        phase = 'ready';
        mirrored = flipped;
        first = straight.since;
        drop((reading) => reading.index < first);
      } else if (matches(mirror, facing, likelihoods, faces, index)) flip();
      return;
    }
    const tracked = straight.tracker.next(facing, likelihoods, missed), { moved, best, standing, ahead } = tracked;
    ({ margin } = tracked);
    cube = { phase: 'following', turns: [], found: false, ...shown.next(best, standing, ahead, facing, likelihoods) };
    if (phase === 'ready' && moved > MOVED) {
      phase = 'running';
      startedAt = time;
    }
    if (phase === 'ready') {
      drop((reading) => reading.time < time - BEFORE_START);
      first = readings[0]?.index ?? index;
    }
    if (phase !== 'running') return;
    stop = stopWatch.next(margin, facing, likelihoods, time);
    if (stop) {
      phase = 'stopped';
      stoppedAt = stop.time;
    }
  };

  return {
    /** The newest frame. Frames may be left out (read later, `fill`), never out of order. */
    async look(given: Picture, index: number, time: number): Promise<LiveLook> {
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
        const picture = withHalf(given);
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
          const facing = Int8Array.from({ length: MOST_SEEN }, (_, place) => ofCube[place]?.facing ?? -1), likelihoods = soften(one.colours);
          follow(facing, likelihoods, faces, index, time);
          why = troubleOf(given, facing, likelihoods, faces, size);
        }
        step('track');
        if (phase === 'waiting') {
          drop((reading) => reading.time < time - BEFORE_START);
          first = index + 1;
        }
      }
      return { index, phase, faces, first, startedAt, stoppedAt, stop, refused: stopWatch.refused, margin, mirrored, size, box: finder.following(), cube, trouble: why, ms };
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

    /** Started by hand, the scramble not read: from the next frame on. */
    begin(time: number): void {
      if (phase !== 'waiting' && phase !== 'ready') return;
      readings = [];
      straight.tracker.restart();
      phase = 'running';
      startedAt = time;
    },

    /** Stopped by hand. */
    stop(time: number): void {
      if (phase === 'stopped') return;
      phase = 'stopped';
      stoppedAt = time;
    },

    /**
     * After the stop, a frame that was left out, looked at where the cube was
     * just before it. In order. `given` may be a part of the frame, whose
     * corner is `corner` in it.
     */
    async fill(given: Picture, index: number, time: number, corner = { x: 0, y: 0 }): Promise<void> {
      if (index < first) return;
      if (flipped) flipPicture(given);
      const picture = withHalf(given);
      let at = readings.findIndex((reading) => reading.index > index);
      if (at < 0) at = readings.length;
      const box = readings[at - 1]?.box ?? readings[at]?.box ?? null;
      const found = box ? (await finder.lookIn(picture, { ...box, x: box.x - corner.x, y: box.y - corner.y })).map(({ score, corners }) => ({ score, corners: shifted(corners, corner.x, corner.y) })) : [];
      // Which of the faces make a cube does not depend on the frame before.
      const cube = createPoseTracker(camera).next(found);
      const { colours } = await readOne(picture, cube.faces.map(({ facing, corners }) => ({ facing, corners: shifted(corners, -corner.x, -corner.y) })));
      readings.splice(at, 0, { index, time, found, read: cube.faces.map(({ corners }) => corners), colours, box });
    },

    /** The solve, from every frame: how the cube stands is followed through them again, now that none is missing. */
    finish(onProgress?: (part: number) => void): LiveSolve {
      if (readings.filter(({ read }) => read.length).length < LEAST_SEEN) throw new ReadError('no-cube');
      const tracker = createPoseTracker(camera);
      const facing = new Int8Array(readings.length * MOST_SEEN).fill(-1);
      const poses: (Mat3 | null)[] = [];
      const colours: Float32Array[] = [];
      const size = CELLS * COLOURS;
      let seen = 0;
      readings.forEach(({ found, read, colours: theirs }, i) => {
        const cube = tracker.next(found);
        const ours = new Float32Array(FRAME_COLOURS);
        cube.faces.forEach((face, place) => {
          const from = read.indexOf(face.corners);
          facing[i * MOST_SEEN + place] = face.facing;
          ours.set(theirs.subarray(from * size, (from + 1) * size), place * size);
        });
        poses.push(cube.pose);
        colours.push(ours);
        if (cube.faces.length) seen++;
      });
      const from = readings[0].time;
      return solveOf(withGaps({ times: readings.map(({ time }) => time - from), facing, poses, colours, seen }), {
        onProgress, endFrames: stop ? 0 : END_FRAMES, leadFrames: LEAD_FRAMES, searchAgain: true, ...(kept && { from: scrambled }),
      });
    },
  };
}
