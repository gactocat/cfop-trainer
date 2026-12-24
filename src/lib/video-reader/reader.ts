// Reads a solve from a video's frames: the steps in their order. Frames are
// given one at a time and not kept; what is kept of each is where its faces
// point, its pose and its colours (about 1 KB). Runs anywhere (a worker in
// the app, Node in scripts/verify-video-reader.mts). docs/video-solve.md.

import { stateFromArrays, type CubeState } from '@/lib/smart-cube/cube-state';
import { toKociembaFacelets } from '@/lib/smart-cube/gan-gen4';
import { cubieFromFacelets } from '@/lib/smart-cube/facelets';
import { invertMoves, movesToString, solveTwoPhase } from '@/lib/solver/two-phase';
import { FRAMES_PER_SECOND } from '@/lib/video-frames/frame-source';
import { colourFit, DOUBTFUL_FIT } from '@/lib/video-reader/colour-fit';
import { CELLS, COLOURS, FACELET_FACES, ROTATION, SOLVED_FACELETS } from '@/lib/video-reader/cube-tables';
import { dropUnseenTurns, statesOf, turnsOf, type Evidence, type FrameTurn } from '@/lib/video-reader/drop-turns';
import { cameraOf, createPoseTracker, MOST_SEEN } from '@/lib/video-reader/face-pose';
import { createFaceFinder } from '@/lib/video-reader/find-faces';
import { crossMade, holdPath, solverView, type Hold } from '@/lib/video-reader/how-held';
import { multiply3, transpose3, type Mat3 } from '@/lib/video-reader/linear';
import { ReadError, SHORTEST_VIDEO } from '@/lib/video-reader/read-error';
import type { Networks } from '@/lib/video-reader/networks';
import type { Picture } from '@/lib/video-reader/picture';
import { FRAME_COLOURS, readColours, soften } from '@/lib/video-reader/read-colours';
import { leadOf, onlySeen, searchBetween } from '@/lib/video-reader/search-between';
import { searchTurns, timeTurns, type FoundTurns } from '@/lib/video-reader/search-turns';
import { KEPT_STATES, MORE_STATES } from '@/lib/video-reader/state-beam';
import { writeSolve, type VideoSolve } from '@/lib/video-reader/write-solve';

/** The cube must be seen for a second in all, and within the first 20. */
const LEAST_SEEN = FRAMES_PER_SECOND;
const FIRST_SEEN = 20 * FRAMES_PER_SECOND;

export type ReadStep = 'faces' | 'poses' | 'colours' | 'search' | 'moves' | 'scramble';

export interface ReadSolve extends VideoSolve {
  /** Face turns that take a solved cube (white top, green front) to where the video starts: not the scramble used. */
  scramble: string;
  /** The facelets there (cube-tables.ts). */
  start: Uint8Array;
  /** How well the solve explains the colours seen (colour-fit.ts). */
  fit: number;
  frames: number;
  /** Frames with a face seen. */
  seen: number;
  /** Read from a known scramble on: from the last frame before its first turn to the first with the cube solved (ms), and how far behind any other reading is (search-between.ts). */
  joined?: { from: number; to: number; lead: number };
  /** ms spent in each step. */
  ms: Record<ReadStep, number>;
}

/** Steps 5 to 7, from the search's answer: the turns that were seen, and how the cube was held. */
export function movesAndHolds(turns: Int8Array, evidence: Evidence, poses: readonly (Mat3 | null)[]): { turns: FrameTurn[]; path: Hold[] } {
  const kept = dropUnseenTurns(turnsOf(turns), evidence);
  if (!kept.length) throw new ReadError('no-turns');
  // From how the tracked frame stood to how the cube's own did.
  const cubePoses = poses.map((pose, frame) => pose && multiply3(pose, transpose3(ROTATION[evidence.standings[frame]])));
  const cross = crossMade(evidence.states[0], kept);
  const path = holdPath(cubePoses, solverView(cubePoses), kept[cross.turns]?.frame ?? poses.length, cross.face);
  return { turns: kept, path };
}

export function cubeStateOf(facelets: Uint8Array): CubeState | null {
  const cubies = cubieFromFacelets(Array.from(facelets, (colour) => FACELET_FACES[colour]).join(''));
  return cubies && stateFromArrays(cubies.CP, cubies.CO, cubies.EP, cubies.EO);
}

export function faceletsOf({ cp, co, ep, eo }: CubeState): Uint8Array {
  return Uint8Array.from(toKociembaFacelets([...cp], [...co], [...ep], [...eo]), (face) => FACELET_FACES.indexOf(face as (typeof FACELET_FACES)[number]));
}

/** Face turns from solved to a state, by the app's own two-phase solver. */
export function scrambleTo(facelets: Uint8Array): string {
  const state = cubeStateOf(facelets);
  const solution = state && solveTwoPhase(state, { targetLength: 20, timeLimitMs: 1500 });
  if (!solution) throw new Error('The first state is not a cube');
  return movesToString(invertMoves(solution));
}

/** Of a face's cells, how likely it is that all have one colour (a mean log): near 0 on a solved cube, below -1.5 on a mixed face. */
const ONE_COLOUR = -1;
/** Whether the cube is solved where the video last shows it (the faces seen in its last second of seeing them, or its last few `frames`). */
export function endsSolved(facing: Int8Array, logs: Float32Array, last = FRAMES_PER_SECOND): boolean {
  const faces: number[] = [];
  let frames = 0;
  for (let frame = facing.length / MOST_SEEN - 1; frame >= 0 && frames < last; frame--) {
    if (facing[frame * MOST_SEEN] < 0) continue;
    frames++;
    for (let place = 0; place < MOST_SEEN; place++) {
      if (facing[frame * MOST_SEEN + place] < 0) continue;
      const sums = new Array<number>(COLOURS).fill(0);
      for (let i = 0; i < CELLS * COLOURS; i++) sums[i % COLOURS] += logs[frame * FRAME_COLOURS + place * CELLS * COLOURS + i];
      faces.push(Math.max(...sums) / CELLS);
    }
  }
  return faces.sort((a, b) => a - b)[faces.length >> 1] > ONE_COLOUR;
}

/** What is kept of the frames read, in time order. */
export interface FramesRead {
  /** Seconds, by the frames' own clock. */
  times: readonly number[];
  /** Which way each frame's faces point, 3 places a frame, -1 for none. */
  facing: Int8Array;
  poses: readonly (Mat3 | null)[];
  /** Each frame's colours (readColours). */
  colours: readonly Float32Array[];
  /** Frames with a face seen. */
  seen: number;
}

/**
 * Where a camera gave no frames for a while, empty ones: the search allows
 * one turn a frame, so turns made meanwhile need a place. A second of them:
 * more are searched no better.
 */
const MOST_EMPTY = FRAMES_PER_SECOND;
export function withGaps({ times, facing, poses, colours, seen }: FramesRead): FramesRead {
  const all: { time: number; from: number }[] = [];
  times.forEach((time, from) => {
    const before = all.at(-1)?.time ?? time, missing = Math.min(MOST_EMPTY, Math.round((time - before) * FRAMES_PER_SECOND) - 1);
    for (let i = 1; i <= missing; i++) all.push({ time: before + ((time - before) * i) / (missing + 1), from: -1 });
    all.push({ time, from });
  });
  if (all.length === times.length) return { times, facing, poses, colours, seen };
  const facings = new Int8Array(all.length * MOST_SEEN).fill(-1), none = new Float32Array(FRAME_COLOURS);
  all.forEach(({ from }, i) => { if (from >= 0) facings.set(facing.subarray(from * MOST_SEEN, (from + 1) * MOST_SEEN), i * MOST_SEEN); });
  return { times: all.map(({ time }) => time), facing: facings, poses: all.map(({ from }) => poses[from] ?? null), colours: all.map(({ from }) => colours[from] ?? none), seen };
}

export interface SolveOptions {
  onProgress?: (part: number) => void;
  /** How many frames at the end must show the cube solved; 0 when it is known to be. */
  endFrames?: number;
  /**
   * Frames kept before the first turn once it is known. The solver's own view
   * of the cube is an average over the frames, which a long look at the cube
   * before the start would pull at.
   */
  leadFrames?: number;
  /**
   * Look once more among more states when the solve found fits the colours
   * badly: seen small, the right one can be dropped on the way.
   */
  searchAgain?: boolean;
  /** The facelets of the scramble it was solved from: turns are looked for that join it to the solved cube, and only without any is it read as if it were not known. */
  from?: Uint8Array;
}

/**
 * A turn is found between two frames, and takes about two: the frame before
 * the first of them is the last at rest for certain, and the one after the
 * second the first with it made for certain.
 */
const RESTS = -1;
const MADE = 2;

/** Steps 4 to 8 on the frames read; whether there are enough of them is the caller's to say. */
export function solveOf({ times, facing, poses, colours, seen }: FramesRead, { onProgress, endFrames = FRAMES_PER_SECOND, leadFrames = Infinity, searchAgain = false, from: scrambled }: SolveOptions = {}): Omit<ReadSolve, 'ms'> & { ms: Pick<ReadSolve['ms'], 'search' | 'moves' | 'scramble'>; searches: number } {
  const ms = { search: 0, moves: 0, scramble: 0 };
  let since = performance.now();
  const step = (name: keyof typeof ms) => {
    const now = performance.now();
    ms[name] = now - since;
    since = now;
  };
  const logs = new Float32Array(times.length * FRAME_COLOURS);
  colours.forEach((frame, i) => logs.set(frame, i * FRAME_COLOURS));
  if (endFrames && !endsSolved(facing, logs, endFrames)) throw new ReadError('not-solved');
  const likelihoods = soften(logs);
  const search = (kept?: number) => timeTurns(facing, likelihoods, searchTurns(facing, likelihoods, kept, onProgress));
  const settle = (found: FoundTurns) => {
    const from = Math.max(0, found.turns.findIndex((turn) => turn >= 0) - leadFrames);
    const made = found.turns.subarray(from);
    const evidence: Evidence = {
      facing: facing.subarray(from * MOST_SEEN), logs: logs.subarray(from * FRAME_COLOURS), standings: found.standings.subarray(from), states: statesOf(found.start, made),
    };
    const { turns, path } = movesAndHolds(made, evidence, poses.slice(from));
    const at = ({ frame }: FrameTurn, off: number) => times[Math.max(0, Math.min(times.length - 1, from + frame + off))] * 1000;
    return { found, solve: writeSolve(turns, path, times.slice(from)), fit: colourFit(evidence)!, from: at(turns[0], RESTS), to: at(turns[turns.length - 1], MADE) };
  };
  // Told apart from the other readings too, which takes three times as long as finding it.
  const between = scrambled && (searchBetween(facing, likelihoods, scrambled, SOLVED_FACELETS, KEPT_STATES, onProgress && ((part) => onProgress(part / 4)))
    ?? searchBetween(facing, likelihoods, scrambled, SOLVED_FACELETS, MORE_STATES));
  const first = between ? onlySeen(facing, likelihoods, between) : search();
  const lead = between && leadOf(facing, likelihoods, first, SOLVED_FACELETS, KEPT_STATES, onProgress && ((part) => onProgress((1 + 3 * part) / 4)));
  step('search');
  let settled = settle(first);
  let searches = 1;
  if (!between && searchAgain && settled.fit < DOUBTFUL_FIT) {
    const again = search(MORE_STATES);
    if (again.score > first.score) settled = settle(again);
    searches = 2;
    ms.search += performance.now() - since;
    since = performance.now();
  }
  step('moves');
  const { start } = settled.found;
  const scramble = scrambleTo(start);
  step('scramble');
  return { ...settled.solve, scramble, start, fit: settled.fit, frames: times.length, seen, ...(lead != null && { joined: { from: settled.from, to: settled.to, lead } }), searches, ms };
}

/** Reads one video. `width` and `height` are its frames'. */
export function createReader(networks: Networks, { width, height }: { width: number; height: number }) {
  const finder = createFaceFinder(networks);
  const tracker = createPoseTracker(cameraOf(width, height));
  const times: number[] = [];
  const facing: number[] = [];
  const poses: (Mat3 | null)[] = [];
  const colours: Float32Array[] = [];
  let seen = 0;
  const ms: Record<ReadStep, number> = { faces: 0, poses: 0, colours: 0, search: 0, moves: 0, scramble: 0 };
  let since = 0;
  const step = (name: ReadStep) => {
    const now = performance.now();
    ms[name] += now - since;
    since = now;
  };

  return {
    /** The next frame, in time order. */
    async add(picture: Picture, time: number): Promise<void> {
      since = performance.now();
      const { faces } = await finder.next(picture);
      step('faces');
      const cube = tracker.next(faces);
      step('poses');
      colours.push(await readColours(networks, picture, cube.faces));
      step('colours');
      times.push(time);
      poses.push(cube.pose);
      for (let place = 0; place < MOST_SEEN; place++) facing.push(cube.faces[place]?.facing ?? -1);
      if (cube.faces.length) seen++;
      if (!seen && times.length >= FIRST_SEEN) throw new ReadError('no-cube');
    },

    /** After the last frame: the solve. */
    finish(onProgress?: (part: number) => void): ReadSolve {
      if (times.length < SHORTEST_VIDEO * FRAMES_PER_SECOND) throw new ReadError('too-short');
      if (seen < LEAST_SEEN) throw new ReadError('no-cube');
      const { ms: after, ...solve } = solveOf({ times, facing: Int8Array.from(facing), poses, colours, seen }, { onProgress });
      return { ...solve, ms: { ...ms, ...after } };
    },
  };
}
