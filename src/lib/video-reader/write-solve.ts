// Step 7: the turns and holds as the app keeps a solve (docs/solve.md, "A
// solve from a video"): outer turns in the centres' frame and changes of
// hold, each with its time in the video. A change of hold right at a turn is
// that turn's own (a wide turn or a slice) and is timed with it; any other is
// a rotation between turns. Pure.

import {
  AXIS_TURN, carriedTo, compose, FACELET_FACES, INVERSE, OPPOSITE, TURN_SUFFIX, turnFace, turnQuarters, wholeTurn,
} from '@/lib/video-reader/cube-tables';
import type { FrameTurn } from '@/lib/video-reader/drop-turns';
import { FACE_COLOUR, type ColourHolding } from '@/lib/smart-cube/holding';
import type { Hold as HeldFrom } from '@/lib/smart-cube/holds';
import type { Face } from '@/lib/smart-cube/cube-state';
import { framesASecond } from '@/lib/video-frames/frame-source';
import { faceOnSide, holdRotation, type Hold } from '@/lib/video-reader/how-held';

export interface VideoTurn {
  face: Face;
  /** Quarter turns: a half turn is two. */
  amount: 1 | 3;
  /** ms into the video. */
  t: number;
}

export interface VideoSolve {
  turns: VideoTurn[];
  holds: HeldFrom[];
  /** The moves as the solver would write them. */
  notation: string;
}

/** A change of hold this near a turn (seconds) can be the turn's own, and opposite turns this near each other a slice. */
const NEAR = 0.2;

/** One motion of the hands: a face turn, a wide turn (the opposite face stays in the hands) or a slice (both outer layers do). */
interface Move {
  kind: 'turn' | 'wide' | 'slice';
  /** One turn, or a slice's two. */
  turns: FrameTurn[];
  /** The whole cube's turn that comes with a wide turn or a slice; 0 (none) for a face turn. */
  carries: number;
}
interface HoldChange {
  frame: number;
  rotation: number;
}

/** The solver's axis (0 to 2: R, U, F) a side is on, and whether it is that axis' R, U or F end. */
const SIDE_AXIS = [{ axis: 1, positive: true }, { axis: 0, positive: true }, { axis: 2, positive: true }, { axis: 1, positive: false }, { axis: 0, positive: false }, { axis: 2, positive: false }];

/** The turns as motions, each change of hold that belongs to one taken out of `changes`. */
function movesOf(turns: readonly FrameTurn[], changes: HoldChange[], path: readonly Hold[], second: number): Move[] {
  const near = Math.round(NEAR * second);
  const takeChange = (first: number, last: number, rotation: number) => {
    const middle = (first + last) / 2;
    let best = -1;
    changes.forEach((change, i) => {
      if (change.rotation !== rotation || change.frame < first - near || change.frame > last + near) return;
      if (best < 0 || Math.abs(change.frame - middle) < Math.abs(changes[best].frame - middle)) best = i;
    });
    if (best >= 0) changes.splice(best, 1);
    return best >= 0;
  };
  const moves: Move[] = [];
  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i], after = turns[i + 1];
    const face = turnFace(turn.turn), quarters = turnQuarters(turn.turn);
    const { axis, positive } = SIDE_AXIS[carriedTo(path[Math.max(turn.frame - 1, 0)], face)];
    // The layer turned against the centres by staying in the hands: they turn the other way.
    const carries = wholeTurn(axis, positive ? 4 - quarters : quarters);
    const isPair = after && after.frame - turn.frame <= near
      && turnFace(after.turn) === OPPOSITE[face] && (quarters + turnQuarters(after.turn)) % 4 === 0;
    if (isPair && takeChange(turn.frame, after.frame, carries)) {
      moves.push({ kind: 'slice', turns: [turn, after], carries });
      i++;
    } else if (takeChange(turn.frame, turn.frame, carries)) moves.push({ kind: 'wide', turns: [turn], carries });
    else moves.push({ kind: 'turn', turns: [turn], carries: 0 });
  }
  return moves;
}

const ROTATION_NAMES = ['x', 'y', 'z'];
/** A turn of the whole cube as x, y and z; two of them when one is not enough. */
function rotationWords(rotation: number): string[] {
  if (rotation === 0) return [];
  const word = ({ axis, quarters }: { axis: number; quarters: number }) => ROTATION_NAMES[axis] + TURN_SUFFIX[quarters];
  const one = AXIS_TURN[rotation];
  if (one) return [word(one)];
  for (let axis = 0; axis < 3; axis++) for (let quarters = 1; quarters < 4; quarters++) {
    const second = AXIS_TURN[compose(rotation, INVERSE[wholeTurn(axis, quarters)])];
    if (second && second.axis !== axis) return [word({ axis, quarters }), word(second)];
  }
  return [];
}

/** The slice made when the side's own turn and its opposite's come together, and whether it turns the same way. */
const SLICES: Record<Face, [name: string, same: boolean]> = { R: ['M', true], L: ['M', false], U: ['E', true], D: ['E', false], F: ['S', false], B: ['S', true] };

function notationOf(moves: readonly Move[], rotations: readonly HoldChange[], from: Hold): string {
  const words: string[] = [];
  let hold = from, next = 0;
  const turnTo = (frame: number) => {
    let rotation = 0;
    for (; next < rotations.length && rotations[next].frame <= frame; next++) rotation = compose(rotations[next].rotation, rotation);
    words.push(...rotationWords(rotation));
    hold = compose(rotation, hold);
  };
  for (const { kind, turns: [{ frame, turn }], carries } of moves) {
    turnTo(frame);
    const side = carriedTo(hold, turnFace(turn)), quarters = turnQuarters(turn);
    if (kind === 'turn') words.push(FACELET_FACES[side] + TURN_SUFFIX[quarters]);
    else if (kind === 'wide') words.push(FACELET_FACES[OPPOSITE[side]].toLowerCase() + TURN_SUFFIX[quarters]);
    else {
      const [name, same] = SLICES[FACELET_FACES[side]];
      words.push(name + TURN_SUFFIX[same ? quarters : 4 - quarters]);
    }
    hold = compose(carries, hold);
  }
  turnTo(Infinity);
  return words.join(' ');
}

/** How long a move takes (seconds), a half turn and the rest, and the part of it before its frame. */
const HALF_TURN = 0.2;
const QUARTER_TURN = 0.14;
const BEFORE = 0.6;
/** The two quarters of a half turn are timed this far (seconds) before and after it, or nearer where the next move is so near that they would mix with its own. */
const QUARTER_APART = 0.03;
const OF_GAP = 0.49;

const holding = (hold: Hold): ColourHolding => ({ top: FACE_COLOUR[FACELET_FACES[faceOnSide(hold, 0)]], front: FACE_COLOUR[FACELET_FACES[faceOnSide(hold, 2)]] });

/** @param times each frame's own time in the video, seconds */
export function writeSolve(turns: readonly FrameTurn[], path: readonly Hold[], times: readonly number[]): VideoSolve {
  const seconds = (frame: number) => times[frame];
  const changes: HoldChange[] = [];
  for (let frame = 1; frame < path.length; frame++) if (path[frame] !== path[frame - 1]) changes.push({ frame, rotation: holdRotation(path[frame - 1], path[frame]) });
  const own = [...changes];
  const moves = movesOf(turns, own, path, framesASecond(times));
  // After the last turn the cube is put down, which is no part of the solve.
  const last = turns[turns.length - 1].frame, rotations = own.filter(({ frame }) => frame <= last), after = own.filter(({ frame }) => frame > last);

  // Each move's own stretch of time, none over the one before.
  const middles = moves.map((move) => move.turns.reduce((sum, turn) => sum + seconds(turn.frame), 0) / move.turns.length);
  let end = 0;
  const stretches = moves.map((move, i) => {
    const long = Math.max(...move.turns.map((turn) => turnQuarters(turn.turn))) === 2 ? HALF_TURN : QUARTER_TURN;
    const from = Math.max(middles[i] - long * BEFORE, end);
    end = Math.max(from + 0.05, Math.min(from + long, (middles[i + 1] ?? Infinity) + 0.02));
    return { from, to: end };
  });

  // The holds, in time: a move's own change in the middle of its stretch.
  const left = changes.filter((change) => !after.includes(change));
  const timed: { t: number; rotation: number }[] = [];
  moves.forEach((move, i) => {
    if (move.kind === 'turn') return;
    const off = left.map((change) => Math.abs(seconds(change.frame) - middles[i]));
    const [change] = left.splice(off.indexOf(Math.min(...off)), 1);
    timed.push({ t: (stretches[i].from + stretches[i].to) / 2, rotation: change.rotation });
  });
  left.forEach((change) => timed.push({ t: seconds(change.frame), rotation: change.rotation }));
  timed.sort((a, b) => a.t - b.t);
  const ms = (t: number) => Math.round(t * 1000);
  let hold = path[0];
  const holds: HeldFrom[] = [{ t: 0, holding: holding(hold) }];
  for (const { t, rotation } of timed) {
    hold = compose(rotation, hold);
    holds.push({ t: ms(t), holding: holding(hold) });
  }

  const quarters = moves.flatMap((move, i) => move.turns.flatMap(({ frame, turn }) => {
    const face = FACELET_FACES[turnFace(turn)], amount = turnQuarters(turn);
    const t = move.kind === 'turn' ? seconds(frame) : middles[i];
    const apart = Math.min(QUARTER_APART, OF_GAP * (t - (middles[i - 1] ?? -Infinity)), OF_GAP * ((middles[i + 1] ?? Infinity) - t));
    return amount === 2
      ? [{ face, amount: 1 as const, t: t - apart }, { face, amount: 1 as const, t: t + apart }]
      : [{ face, amount: amount as 1 | 3, t }];
  }));
  quarters.sort((a, b) => a.t - b.t);
  return {
    turns: quarters.map((turn) => ({ ...turn, t: ms(turn.t) })),
    holds,
    notation: notationOf(moves, rotations, path[0]),
  };
}
