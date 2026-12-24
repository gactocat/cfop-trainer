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
import type { Mat3 } from '@/lib/video-reader/linear';
import type { Networks } from '@/lib/video-reader/networks';
import { withHalf, type Box, type Picture } from '@/lib/video-reader/picture';
import { ReadError } from '@/lib/video-reader/read-error';
import { FRAME_COLOURS, readColours, soften } from '@/lib/video-reader/read-colours';
import { solveOf, type ReadSolve } from '@/lib/video-reader/reader';
import { createCubeTracker, createStopWatch, MOVED } from '@/lib/video-reader/track-cube';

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
  mirrored: boolean | null;
  /** The longer side of what is seen of the cube (px); null when it is not. */
  size: number | null;
  /** Where it is looked for next. */
  box: Box | null;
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

const shifted = (corners: Float64Array, x: number, y: number) => corners.map((v, i) => v + (i % 2 ? y : x));
function sizeOf(faces: readonly SeenFace[]): number {
  const side = (from: number) => {
    const all = faces.flatMap(({ corners }) => [0, 2, 4, 6].map((i) => corners[from + i]));
    return Math.max(...all) - Math.min(...all);
  };
  return Math.max(side(0), side(1));
}

/** One solve. `focal` is the camera's, in the picture's pixels, where it is known. `scrambled` is the scramble's facelets; `networks` are shared from solve to solve. */
export function createLiveReader(networks: Networks, { width, height, focal }: { width: number; height: number; focal?: number }, scrambled: Uint8Array) {
  const camera = cameraOf(width, height, focal);
  let finder = createFaceFinder(networks, SEARCHED_AT_ONCE);
  let poseTracker = createPoseTracker(camera);
  let readings: Reading[] = [];
  let phase: LivePhase = 'waiting';
  let startedAt: number | null = null, stoppedAt: number | null = null;
  let first = 0;
  const stopWatch = createStopWatch();
  /** The last frame followed. */
  let followed = 0;
  /** Stopped by the cube, not by hand. */
  let solved = false;

  // The scramble as it is and as a mirrored picture would show it: a mirror
  // swaps left and right, which no turn does, so only one of them can fit.
  // The centres alone would not do: red taken for orange looks the same.
  const straight = { tracker: createCubeTracker(scrambled), frames: 0, since: 0, moved: 0 };
  const mirror = { tracker: createCubeTracker(mirrorFacelets(scrambled)), frames: 0, since: 0, moved: 0 };
  let flipped = false;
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

  const follow = (facing: Int8Array, likelihoods: Float32Array, faces: number, index: number, time: number) => {
    if (phase === 'waiting') {
      followed = index;
      if (!faces) return;
      if (matches(straight, facing, likelihoods, faces, index)) {
        phase = 'ready';
        mirrored = flipped;
        first = straight.since;
        drop((reading) => reading.index < first);
      } else if (matches(mirror, facing, likelihoods, faces, index)) {
        // From here on the picture is turned round, and all begins again.
        flipped = !flipped;
        finder = createFaceFinder(networks, SEARCHED_AT_ONCE);
        poseTracker = createPoseTracker(camera);
        readings = [];
        for (const as of [straight, mirror]) {
          as.tracker.restart();
          as.frames = 0;
        }
      }
      return;
    }
    const { margin, moved } = straight.tracker.next(facing, likelihoods, index - followed - 1);
    followed = index;
    if (phase === 'ready' && moved > MOVED) {
      phase = 'running';
      startedAt = time;
    }
    if (phase === 'ready') {
      drop((reading) => reading.time < time - BEFORE_START);
      first = readings[0]?.index ?? index;
    }
    if (phase !== 'running') return;
    const solvedAt = stopWatch(margin, facing, likelihoods, time);
    if (solvedAt !== null) {
      phase = 'stopped';
      stoppedAt = solvedAt;
      solved = true;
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
      let faces = 0, size: number | null = null;
      if (phase !== 'stopped') {
        if (flipped) flipPicture(given);
        const picture = withHalf(given);
        const { faces: found } = await finder.next(picture);
        step('faces');
        const cube = poseTracker.next(found);
        faces = cube.faces.length;
        if (faces) size = sizeOf(cube.faces);
        step('poses');
        const one = await readOne(picture, cube.faces);
        step('colours');
        readings.push({ index, time, found, ...one, box: finder.following() });
        follow(Int8Array.from({ length: MOST_SEEN }, (_, place) => cube.faces[place]?.facing ?? -1), soften(one.colours), faces, index, time);
        step('track');
        if (phase === 'waiting') {
          drop((reading) => reading.time < time - BEFORE_START);
          first = index + 1;
        }
      }
      return { index, phase, faces, first, startedAt, stoppedAt, mirrored, size, box: finder.following(), ms };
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
      return solveOf({ times: readings.map(({ time }) => time - from), facing, poses, colours, seen }, { onProgress, endFrames: solved ? 0 : END_FRAMES, leadFrames: LEAD_FRAMES, searchAgain: true });
    },
  };
}
