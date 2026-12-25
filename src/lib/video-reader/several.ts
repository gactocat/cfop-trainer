// The solves of one video, each read by itself (docs/video-solve.md, "Several
// solves in one video"): found between one solved cube and the next, or
// between a start and an end set by hand, with the scramble where it is
// known. Runs where the reader does.

import { colourFrame, userFace } from '@/lib/smart-cube/holding';
import { scrambleState } from '@/lib/solve/scramble';
import { framesASecond } from '@/lib/video-frames/frame-source';
import { OPPOSITE_THE_SOLVER, quartersTo, sideChoices, turnedHolds } from '@/lib/video-reader/camera-side';
import { MOST_SEEN } from '@/lib/video-reader/face-pose';
import { ReadError } from '@/lib/video-reader/read-error';
import { FRAME_COLOURS, FRAME_HUES } from '@/lib/video-reader/read-colours';
import { faceletsOf, HARDLY, joinFrames, solveOf, type FramesRead, type ReadSolve } from '@/lib/video-reader/reader';
import { solveToldAnew } from '@/lib/video-reader/red-orange';
import { solvedRests } from '@/lib/video-reader/split-solves';

/** Seconds into the video. */
export interface Range { from: number; to: number }
export interface VideoSolveFound extends Omit<ReadSolve, 'ms'> {
  /** From its first turn to the one that solved the cube, or as set by hand. */
  range: Range;
}

/** Fewer quarter turns are no solve: the cube came into the picture solved, or was put back. */
const LEAST_TURNS = 15;

/**
 * A second search with more states, for a solve that fits badly: seen from
 * above or made fast, the right turns can be dropped on the way. It takes five
 * times as long and as much more memory, so only up to a length (s) that a
 * phone was measured with; 0 is never.
 */
export interface WideSearch { states: number; upTo: number }
export const NOT_WIDE: WideSearch = { states: 8000, upTo: 0 };
/** Below this score a sticker (ReadSolve) the first search may have missed the turns. */
export const LOW_SCORE = -0.3;

/** Where the video shows the cube solved, told with the colours the search will most likely use. */
function restsOf({ times, facing, colours, hues }: FramesRead) {
  const logs = joinFrames(colours, FRAME_COLOURS), anew = hues && solveToldAnew({ facing, logs, hues: joinFrames(hues, FRAME_HUES) });
  return solvedRests(facing, anew && anew.changed >= HARDLY ? anew.logs : logs, framesASecond(times));
}

const part = ({ times, facing, poses, colours, hues }: FramesRead, from: number, to: number): FramesRead => {
  const theirs = facing.subarray(from * MOST_SEEN, to * MOST_SEEN);
  return { times: times.slice(from, to), facing: theirs, poses: poses.slice(from, to), colours: colours.slice(from, to), hues: hues?.slice(from, to), seen: theirs.reduce((sum, face, i) => sum + Number(i % MOST_SEEN === 0 && face >= 0), 0) };
};

/** The better of two searches, where the first fits badly and the solve is short enough for a second. */
function searched<T extends Pick<ReadSolve, 'turns' | 'score'>>(search: (kept?: number) => T, { states, upTo }: WideSearch): T {
  const first = search(), { from, to } = rangeOf(first);
  if (first.score >= LOW_SCORE || to - from > upTo) return first;
  const again = search(states);
  return again.score > first.score ? again : first;
}

/** The solves of a video, in their order. None is no error. */
export function findSolves(read: FramesRead, { wide = NOT_WIDE, onProgress }: { wide?: WideSearch; onProgress?: (part: number) => void } = {}): VideoSolveFound[] {
  const rests = restsOf(read), found: VideoSolveFound[] = [];
  rests.forEach(({ solved }, i) => {
    const stretch = part(read, i ? rests[i - 1].to : 0, solved);
    const progress = onProgress && ((part: number) => onProgress((i + part) / rests.length));
    try {
      const best = searched((kept) => solveOf(stretch, { leadSeconds: LEAD, oneOfSeveral: true, kept, onProgress: progress }), wide);
      if (best.turns.length >= LEAST_TURNS) found.push({ ...best, range: rangeOf(best) });
    } catch (error) {
      // Nothing was turned, or nothing seen: the cube only lay there.
      if (!(error instanceof ReadError)) console.warn('A part of the video could not be read', error);
    }
  });
  return found;
}
/** Seconds kept before a solve's first turn. */
const LEAD = 1;
const rangeOf = ({ turns }: Pick<ReadSolve, 'turns'>): Range => ({ from: turns[0].t / 1000, to: turns[turns.length - 1].t / 1000 });

export interface OneSolve {
  range: Range;
  /** The range was set by hand: no turn is made outside of it, and it is the time. */
  byHand: boolean;
  /** Its scramble, white on top and green in front. */
  scramble?: string;
  wide?: WideSearch;
  onProgress?: (part: number) => void;
}

/** Seconds given before the start and after the end: how the cube lay there helps, and an end is seldom set to the frame. */
const BEFORE = 1.5;
const AFTER = 0.5;
/** The cube has to look solved this near the end (s), for so long. */
const SOLVED_BY = 1;
const SOLVED_FOR = 0.3;

/** One solve read again: between a start and an end, from its scramble. With one, `lead` says how sure it is; where its turns do not lead from there it is read as if there were none, and without one there is no `lead`. */
export function readOne(read: FramesRead, { range, byHand, scramble, wide = NOT_WIDE, onProgress }: OneSolve): VideoSolveFound {
  const at = (time: number) => { const frame = read.times.findIndex((t) => t >= time); return frame < 0 ? read.times.length : frame; };
  const rest = restsOf(read).find(({ from, to }) => read.times[from] <= range.to + SOLVED_BY && (read.times[to] ?? Infinity) >= range.to - SOLVED_BY);
  if (!rest) throw new ReadError('not-solved');
  // Some of the rest, and not past its end: the next scramble may begin there.
  const solved = Math.max(at(range.to + AFTER), at(read.times[rest.from] + SOLVED_FOR));
  const from = at(range.from - BEFORE), to = Math.max(Math.min(solved, rest.to), at(range.to));
  if (to - from < framesASecond(read.times)) throw new ReadError('too-short');
  const frames = part(read, from, to), options = { leadSeconds: LEAD, oneOfSeveral: true, hand: byHand ? range : undefined, onProgress };
  const joined = () => {
    try {
      return scramble ? solveOf(frames, { ...options, from: faceletsOf(scrambleState(scramble, 'white-green')), lead: true }) : null;
    } catch (error) {
      if (error instanceof ReadError) return null;
      throw error;
    }
  };
  const best = joined() ?? searched((kept) => solveOf(frames, { ...options, kept }), wide);
  const { clock, ...solve } = best;
  return { ...solve, ...(byHand && { clock }), range: byHand ? range : rangeOf(best) };
}

/** Most turns are made with the right hand on R: of the four ways to stand to the camera, the one where most of a video's are. */
export function guessedDirection(solves: readonly Pick<ReadSolve, 'turns' | 'holds' | 'side'>[]): number {
  if (!solves.length) return OPPOSITE_THE_SOLVER;
  const choices = sideChoices(solves[0].side).map(({ direction }) => {
    let right = 0;
    for (const { turns, holds, side } of solves) {
      const frames = turnedHolds(holds, quartersTo(side, direction)).map(({ t, holding }) => ({ t, frame: colourFrame(holding)! }));
      for (const { face, t } of turns) if (userFace((frames.findLast((hold) => hold.t <= t) ?? frames[0]).frame, face) === 'R') right++;
    }
    return { direction, right };
  });
  return choices.reduce((best, choice) => (choice.right > best.right ? choice : best)).direction;
}
