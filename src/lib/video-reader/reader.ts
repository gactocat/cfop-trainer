// Reads a solve from a video's frames: the steps in their order. Frames are
// given one at a time and not kept; what is kept of each is where its faces
// point, its pose and its colours (about 1 KB). Runs anywhere (a worker in
// the app, Node in scripts/verify-video-reader.mts). docs/video-solve.md.

import { stateFromArrays, type CubeState } from '@/lib/smart-cube/cube-state';
import { toKociembaFacelets } from '@/lib/smart-cube/gan-gen4';
import { cubieFromFacelets } from '@/lib/smart-cube/facelets';
import { invertMoves, movesToString, solveTwoPhase } from '@/lib/solver/two-phase';
import { FRAMES_PER_SECOND, framesASecond } from '@/lib/video-frames/frame-source';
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
import { FRAME_COLOURS, FRAME_HUES, readColours, soften } from '@/lib/video-reader/read-colours';
import { solveToldAnew } from '@/lib/video-reader/red-orange';
import { leadInParts, leadOf, onlySeen, OTHER, otherEnds, searchBetween } from '@/lib/video-reader/search-between';
import { ALWAYS, searchTurns, timeTurns, type FoundTurns } from '@/lib/video-reader/search-turns';
import { MORE_STATES } from '@/lib/video-reader/state-beam';
import { paceOf } from '@/lib/video-reader/sureness';
import { writeSolve, type VideoSolve } from '@/lib/video-reader/write-solve';

/** The cube must be seen for a second in all, and within the first 20. */
const LEAST_SEEN = 1;
const FIRST_SEEN = 20;

export type ReadStep = 'faces' | 'poses' | 'colours' | 'search' | 'moves' | 'scramble';

export interface ReadSolve extends VideoSolve {
  /** Face turns that take a solved cube (white top, green front) to where the video starts: not the scramble used. */
  scramble: string;
  /** The facelets there (cube-tables.ts). */
  start: Uint8Array;
  /** How well the solve explains the colours seen (colour-fit.ts). */
  fit: number;
  /** Frames for each turn where they were made quickest (sureness.ts). */
  pace: number;
  frames: number;
  /** Frames with a face seen. */
  seen: number;
  /**
   * Its clock on the turns' (ms): the hand's, or for a solve read from a known
   * scramble without one, from the last frame before the first turn to the
   * first with the cube solved.
   */
  clock?: { from: number; to: number; byHand: boolean };
  /** How far behind any other reading is (search-between.ts), where the turns join the scramble to the solved cube and it was asked for. */
  lead?: number;
  /** ms spent in each step. */
  ms: Record<ReadStep, number>;
}

/** Steps 5 to 7, from the search's answer: the turns that were seen, and how the cube was held. `second`: frames in one. */
export function movesAndHolds(turns: Int8Array, evidence: Evidence, poses: readonly (Mat3 | null)[], second = FRAMES_PER_SECOND): { turns: FrameTurn[]; path: Hold[] } {
  const kept = dropUnseenTurns(turnsOf(turns), evidence, second);
  if (!kept.length) throw new ReadError('no-turns');
  // From how the tracked frame stood to how the cube's own did.
  const cubePoses = poses.map((pose, frame) => pose && multiply3(pose, transpose3(ROTATION[evidence.standings[frame]])));
  const cross = crossMade(evidence.states[0], kept);
  const path = holdPath(cubePoses, solverView(cubePoses, second), kept[cross.turns]?.frame ?? poses.length, cross.face, second);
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
/** That of each face seen on a frame. */
function oneColour(facing: Int8Array, logs: Float32Array, frame: number): number[] {
  const faces: number[] = [];
  for (let place = 0; place < MOST_SEEN; place++) {
    if (facing[frame * MOST_SEEN + place] < 0) continue;
    const sums = new Array<number>(COLOURS).fill(0);
    for (let i = 0; i < CELLS * COLOURS; i++) sums[i % COLOURS] += logs[frame * FRAME_COLOURS + place * CELLS * COLOURS + i];
    faces.push(Math.max(...sums) / CELLS);
  }
  return faces;
}
/** Whether the cube is solved where the video last shows it (the faces seen in its last second of seeing them). */
export function endsSolved(facing: Int8Array, logs: Float32Array, second = FRAMES_PER_SECOND): boolean {
  const faces: number[] = [];
  for (let frame = facing.length / MOST_SEEN - 1, frames = 0; frame >= 0 && frames < second; frame--) {
    if (facing[frame * MOST_SEEN] < 0) continue;
    frames++;
    faces.push(...oneColour(facing, logs, frame));
  }
  return faces.sort((a, b) => a - b)[faces.length >> 1] > ONE_COLOUR;
}
/** Stopped by hand, whether the very last frames (a third of a second) show a cube that is not solved: a quarter of its faces are mixed. Nothing seen of it says nothing. */
function restsUnsolved(facing: Int8Array, logs: Float32Array, second: number): boolean {
  const frames = facing.length / MOST_SEEN;
  const faces = Array.from({ length: Math.round(second / 3) }, (_, i) => oneColour(facing, logs, Math.max(0, frames - 1 - i))).flat().sort((a, b) => a - b);
  return faces.length > 0 && faces[faces.length >> 2] < ONE_COLOUR;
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
  /** Their hues, for red and orange to be told anew by. */
  hues?: readonly Float32Array[];
  /** Frames with a face seen. */
  seen: number;
}

/**
 * Where a camera gave no frames for a while, empty ones: the search allows
 * one turn a frame, so turns made meanwhile need a place. A second of them:
 * more are searched no better.
 */
const MOST_EMPTY = FRAMES_PER_SECOND;
export function withGaps({ times, facing, poses, colours, hues, seen }: FramesRead): FramesRead {
  const all: { time: number; from: number }[] = [];
  times.forEach((time, from) => {
    const before = all.at(-1)?.time ?? time, missing = Math.min(MOST_EMPTY, Math.round((time - before) * FRAMES_PER_SECOND) - 1);
    for (let i = 1; i <= missing; i++) all.push({ time: before + ((time - before) * i) / (missing + 1), from: -1 });
    all.push({ time, from });
  });
  if (all.length === times.length) return { times, facing, poses, colours, hues, seen };
  const facings = new Int8Array(all.length * MOST_SEEN).fill(-1), none = new Float32Array(FRAME_COLOURS), grey = new Float32Array(FRAME_HUES);
  all.forEach(({ from }, i) => { if (from >= 0) facings.set(facing.subarray(from * MOST_SEEN, (from + 1) * MOST_SEEN), i * MOST_SEEN); });
  return { times: all.map(({ time }) => time), facing: facings, poses: all.map(({ from }) => poses[from] ?? null), colours: all.map(({ from }) => colours[from] ?? none), hues: hues && all.map(({ from }) => hues[from] ?? grey), seen };
}

export interface SolveOptions {
  onProgress?: (part: number) => void;
  /**
   * Seconds kept before the first turn once it is known. The solver's own view
   * of the cube is an average over the frames, which a long look at the cube
   * before the start would pull at.
   */
  leadSeconds?: number;
  /**
   * Look once more among more states when the solve found fits the colours
   * badly: seen small, the right one can be dropped on the way.
   */
  searchAgain?: boolean;
  /** The facelets of the scramble it was solved from: turns are looked for that join it to the solved cube, and only where that cannot be is it read as if it were not known. */
  from?: Uint8Array;
  /** Started and stopped by hand (s, on the times' clock): no turn is made outside of it, and the cube need not be solved at its end. */
  hand?: { from: number; to: number };
  /** Say how far behind any other reading is: three times as long again as the search. */
  lead?: boolean;
  /** Told where the turns join the scramble to the solved cube: `lead` can then be worked out later, a part at a time. */
  onJoined?: (lead: () => Generator<void, number>) => void;
}

/**
 * A turn is found between two frames, and takes about two: the frame before
 * the first of them is the last at rest for certain, and the one after the
 * second the first with it made for certain. Of 15 frames a second.
 */
const RESTS = -1;
const MADE = 2;

/**
 * Red and orange told anew (red-orange.ts) that change fewer of them than this
 * are not searched with: the network knew them. Where it takes a cube's red
 * for orange, a fifth of them change or more.
 */
const HARDLY = 0.06;
export const joinFrames = (frames: readonly Float32Array[], size: number) => {
  const all = new Float32Array(frames.length * size);
  frames.forEach((frame, i) => all.set(frame, i * size));
  return all;
};

/** No turn before the hand's start. */
export const turningBy = (times: readonly number[], hand?: { from: number }) => (hand ? { from: Math.max(0, times.findIndex((time) => time > hand.from) - 1), to: Infinity } : ALWAYS);

/** The colours as one way of telling red from orange has them: every way is searched with, and the best score is the solve. */
interface Told { logs: Float32Array; likelihoods: Float32Array }
type Found = FoundTurns & { told: Told };
const better = (a: Found | null, b: Found): Found => (a && a.score >= b.score ? a : b);

/** Steps 4 to 8 on the frames read; whether there are enough of them is the caller's to say. */
export function solveOf({ times, facing, poses, colours, hues, seen }: FramesRead, { onProgress, leadSeconds = Infinity, searchAgain = false, from: scrambled, hand, lead: asked = false, onJoined }: SolveOptions = {}): Omit<ReadSolve, 'ms'> & { ms: Pick<ReadSolve['ms'], 'search' | 'moves' | 'scramble'>; searches: number } {
  const ms = { search: 0, moves: 0, scramble: 0 };
  let since = performance.now();
  const step = (name: keyof typeof ms) => {
    const now = performance.now();
    ms[name] = now - since;
    since = now;
  };
  const second = framesASecond(times), each = second / FRAMES_PER_SECOND;
  const logs = joinFrames(colours, FRAME_COLOURS), anew = hues && solveToldAnew({ facing, logs, hues: joinFrames(hues, FRAME_HUES) });
  const ways: Told[] = [logs, ...(anew && anew.changed >= HARDLY ? [anew.logs] : [])].map((logs) => ({ logs, likelihoods: soften(logs) }));
  if (!scrambled && !ways.some((told) => endsSolved(facing, told.logs, second))) throw new ReadError('not-solved');
  const unsolved = () => ways.every((told) => restsUnsolved(facing, told.logs, second));
  const turning = turningBy(times, hand);
  const settle = (found: Found) => {
    const from = Math.max(0, found.turns.findIndex((turn) => turn >= 0) - leadSeconds * second);
    const made = found.turns.subarray(from);
    const evidence: Evidence = {
      facing: facing.subarray(from * MOST_SEEN), logs: found.told.logs.subarray(from * FRAME_COLOURS), standings: found.standings.subarray(from), states: statesOf(found.start, made),
    };
    const { turns, path } = movesAndHolds(made, evidence, poses.slice(from), second);
    const at = ({ frame }: FrameTurn, off: number) => times[Math.max(0, Math.min(times.length - 1, from + frame + off * each))] * 1000;
    return { found, solve: writeSolve(turns, path, times.slice(from)), fit: colourFit(evidence)!, from: at(turns[0], RESTS), to: at(turns[turns.length - 1], MADE) };
  };
  let searches = 0;
  /** One search after another, each with its part of the progress. */
  const eachWay = <T,>(search: (told: Told, progress?: (part: number) => void) => T): T[] => ways.map((told, i) => {
    searches++;
    return search(told, onProgress && ((part) => onProgress((i + part) / ways.length / (asked ? 4 : 1))));
  });
  const timed = (told: Told, found: FoundTurns): Found => ({ ...timeTurns(facing, told.likelihoods, found, turning), told });
  /** From the scramble to the solved cube, unless the frames say that it was another, or that it was not solved in the end. */
  const joinedUp = (): { first: Found; joined: boolean } => {
    const between = (kept?: number) => eachWay((told, progress) => ({ told, ways: searchBetween(facing, told.likelihoods, scrambled!, SOLVED_FACELETS, { kept, turning, onProgress: kept ? undefined : progress }) }));
    let found = between();
    if (!found.some(({ ways }) => ways.between)) found = between(MORE_STATES);
    const first = found.reduce<Found | null>((best, { told, ways }) => (ways.between ? better(best, { ...onlySeen(facing, told.likelihoods, ways.between, turning, second), told }) : best), null);
    const toEnd = () => found.map(({ told, ways }) => timed(told, ways.toEnd)).reduce(better);
    if (!first) {
      if (hand && unsolved()) throw new ReadError('not-solved');
      return { first: toEnd(), joined: false };
    }
    if (!hand) return { first, joined: true };
    const other = otherEnds(facing, first.told.likelihoods, first, SOLVED_FACELETS, turning, second);
    // The last turns made fast can fit worse than a few others; then the cube at rest tells.
    if (other.end > OTHER * each && unsolved()) throw new ReadError('not-solved');
    return other.start > OTHER * each ? { first: toEnd(), joined: false } : { first, joined: true };
  };
  const search = (kept?: number) => eachWay((told, progress) => timed(told, searchTurns(facing, told.likelihoods, kept, progress, turning))).reduce(better);
  const { first, joined } = scrambled ? joinedUp() : { first: search(), joined: false };
  const lead = joined && asked ? leadOf(facing, first.told.likelihoods, first, SOLVED_FACELETS, { turning, onProgress: onProgress && ((part) => onProgress((1 + 3 * part) / 4)) }, second) : undefined;
  if (joined) onJoined?.(() => leadInParts(facing, first.told.likelihoods, first, SOLVED_FACELETS, { turning }, second));
  step('search');
  let settled = settle(first);
  if (!joined && searchAgain && settled.fit < DOUBTFUL_FIT) {
    const again = search(MORE_STATES);
    if (again.score > first.score) settled = settle(again);
    ms.search += performance.now() - since;
    since = performance.now();
  }
  step('moves');
  const { start } = settled.found;
  const clock = hand ? { from: hand.from * 1000, to: hand.to * 1000, byHand: true } : joined ? { from: settled.from, to: settled.to, byHand: false } : null;
  const scramble = scrambleTo(start);
  step('scramble');
  return { ...settled.solve, scramble, start, fit: settled.fit, pace: paceOf(settled.solve.turns, second), frames: times.length, seen, ...(clock && { clock }), ...(lead !== undefined && { lead }), searches, ms };
}

/** Reads one video. `width` and `height` are its frames'. */
export function createReader(networks: Networks, { width, height }: { width: number; height: number }) {
  const finder = createFaceFinder(networks);
  const tracker = createPoseTracker(cameraOf(width, height));
  const times: number[] = [];
  const facing: number[] = [];
  const poses: (Mat3 | null)[] = [];
  const colours: Float32Array[] = [], hues: Float32Array[] = [];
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
      const theirs = new Float32Array(FRAME_HUES);
      colours.push(await readColours(networks, picture, cube.faces, theirs));
      hues.push(theirs);
      step('colours');
      times.push(time);
      poses.push(cube.pose);
      for (let place = 0; place < MOST_SEEN; place++) facing.push(cube.faces[place]?.facing ?? -1);
      if (cube.faces.length) seen++;
      if (!seen && time - times[0] >= FIRST_SEEN) throw new ReadError('no-cube');
    },

    /** After the last frame: the solve. */
    finish(onProgress?: (part: number) => void): ReadSolve {
      const second = framesASecond(times);
      if (times.length < SHORTEST_VIDEO * second) throw new ReadError('too-short');
      if (seen < LEAST_SEEN * second) throw new ReadError('no-cube');
      const { ms: after, ...solve } = solveOf({ times, facing: Int8Array.from(facing), poses, colours, hues, seen }, { onProgress });
      return { ...solve, ms: { ...ms, ...after } };
    },
  };
}
