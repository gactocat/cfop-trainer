// One timed solve from a scramble, as kept on the device or in the account
// (solve-store.ts). A solve timed by hand has its time only; one timed by a
// smart cube also keeps its turns and where each CFOP stage ended.

import { applyTurn, SOLVED, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import {
  colourFrame,
  FACE_COLOUR,
  frameColours,
  holdingFrame,
  turnedDown,
  type ColourHolding,
  type CubeColour,
  type CubeHolding,
  type Frame,
} from '@/lib/smart-cube/holding';
import { parseHolds, planHolds, type Hold, type HoldPlan } from '@/lib/smart-cube/holds';
import { cfopMoveCount, splitCfop, splitOnFace, type CfopSplit, type SolveMethod, type TimedTurn } from '@/lib/solve/cfop-split';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import { measuredRecord } from '@/lib/solve/measured-record';

/** The kind of solve: CFOP, or one of its parts on its own (see solve-modes.ts). */
export type SolveEvent = 'cfop' | 'cross' | 'f2l' | 'll';
export const SOLVE_EVENTS: readonly SolveEvent[] = ['cfop', 'cross', 'f2l', 'll'];

/** +2 seconds, or did not finish. */
export type Penalty = 'plus2' | 'dnf';

export interface SolveRecord {
  id: string;
  version: 1;
  event: SolveEvent;
  /** ISO time the solve was recorded. */
  recordedAt: string;
  /** The scramble shown, in standard notation. */
  scramble: string;
  /** The time as measured: on the cube's clock (first to last turn) or the screen's (start to stop). */
  ms: number;
  timer: 'hand' | 'cube';
  /** Set by the inspection or by hand; absent when none. */
  penalty?: Penalty;
  /** Inspection to the start, when there was one. */
  inspectionMs?: number;
  /** Starred by the user (a favourite); absent when not, as in every older record. */
  favorite?: true;
  /**
   * How the cube was held while solving, the frame its turns are read in:
   * the scramble's holding turned over to put the cross colour at the
   * bottom. In older records the one holding used for both the scramble and
   * the solve; in records from the first version, a smart cube holding.
   * Cube solves only, as are the fields below.
   */
  holding?: ColourHolding | CubeHolding;
  /** How the cube was held for the scramble; absent in older records, where `holding` was. */
  scrambleHolding?: ColourHolding;
  /**
   * The colour of the cross, read from the solve (in records from when it
   * was a setting, the colour set). `split` was read with it. The screens
   * read every record again from its turns (`readRecord`); older versions
   * show `split` in `holding`.
   */
  crossColour?: CubeColour;
  /** Every turn from the first to the one that solved the cube. */
  turns?: TimedTurn[];
  /**
   * How the cube was held in the hands over the solve, on the turns' clock:
   * the first from the start, then each change (holds.ts). Only solves read
   * from a video have it; with it, the turns are read as wide turns, slices
   * and rotations by it, not by `holding`.
   */
  holds?: Hold[];
  /**
   * How well the solve explains the colours seen (video-reader/colour-fit.ts);
   * set on a solve the app read from a video, and what tells one from a smart
   * cube's (video-solve.ts).
   */
  videoFit?: number;
  /**
   * What it was read from: `camera`, in front of the phone's
   * (docs/camera-solve.md); absent with `videoFit`, a video's file. Without
   * `videoFit` it is a Full Solve like any other, counted with the rest, and
   * timed by hand whether its turns were read or not. A
   * value not known here is kept as it is and taken for a file's.
   */
  readFrom?: 'camera';
  /** Its turns were read, and may not be those made (video-reader/sureness.ts). It counts all the same: its time is the hand's. */
  turnsUnsure?: true;
  moveCount?: number;
  split?: CfopSplit;
}

/** Whether a smart cube timed it: not one read by the camera, some of which say `cube`. */
export const bySmartCube = (record: Pick<SolveRecord, 'timer' | 'readFrom'>) => record.timer === 'cube' && !record.readFrom;

/** A random (v4) UUID: the account keeps solves by it. */
function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The frame a record's turns are written in (yellow top, blue front when unknown). */
export function recordFrame(record: Pick<SolveRecord, 'holding'>): Frame {
  const holding = record.holding;
  if (typeof holding === 'string') return holdingFrame(holding);
  return (holding && colourFrame(holding)) ?? holdingFrame('yellow-blue');
}

export function handSolve(scramble: string, ms: number, extra: Pick<SolveRecord, 'penalty' | 'inspectionMs'> = {}, now = new Date()): SolveRecord {
  return {
    id: newId(), version: 1, event: 'cfop', recordedAt: now.toISOString(), scramble, ms: Math.round(ms), timer: 'hand',
    ...withExtra(extra),
  };
}

const withExtra = ({ penalty, inspectionMs }: Pick<SolveRecord, 'penalty' | 'inspectionMs'>) => ({
  ...(penalty ? { penalty } : {}),
  ...(inspectionMs !== undefined ? { inspectionMs: Math.round(inspectionMs) } : {}),
});

/** The scramble's holding as a frame (records from before it was kept: their one holding). */
function scrambleFrameOf(record: Pick<SolveRecord, 'holding' | 'scrambleHolding'>): Frame {
  return (record.scrambleHolding && colourFrame(record.scrambleHolding)) ?? recordFrame(record);
}

/** A solve's stages on the face it was built on (any colour), the bottom of the scramble's holding winning a tie, and the holding it was solved in. */
function readSolve(start: CubeState, states: readonly CubeState[], scrambleFrame: Frame): { split: CfopSplit; solving: Frame } {
  const split = splitCfop(start, states, scrambleFrame.D);
  return { split, solving: turnedDown(scrambleFrame, FACE_COLOUR[split.cross]).frame };
}

export function cubeSolve(input: {
  scramble: string;
  /** How the cube was held for the scramble. */
  scrambleHolding: ColourHolding;
  /** The scrambled state the solve started from. */
  start: CubeState;
  /** Turns with absolute cube times, and the state after each. */
  turns: readonly { face: Face; amount: 1 | 3; cubeTime: number; state: CubeState }[];
  /** When it started, where that is known apart from the first turn. */
  startedAt?: number;
  penalty?: Penalty;
  inspectionMs?: number;
  now?: Date;
}): SolveRecord {
  const first = input.startedAt ?? input.turns[0]?.cubeTime ?? 0;
  const turns: TimedTurn[] = input.turns.map((t) => ({ face: t.face, amount: t.amount, t: t.cubeTime - first }));
  const scrambleHolding = { top: input.scrambleHolding.top, front: input.scrambleHolding.front };
  const { split, solving } = readSolve(input.start, input.turns.map((t) => t.state), colourFrame(scrambleHolding) ?? holdingFrame('white-green'));
  return {
    id: newId(),
    version: 1,
    event: 'cfop',
    recordedAt: (input.now ?? new Date()).toISOString(),
    scramble: input.scramble,
    ms: turns.length ? turns[turns.length - 1].t : 0,
    timer: 'cube',
    ...withExtra(input),
    holding: frameColours(solving),
    scrambleHolding,
    crossColour: FACE_COLOUR[split.cross],
    turns,
    moveCount: cfopMoveCount(turns, split),
    split,
  };
}

/** A cube solve as the screens read it: where its stages ended and how the cube was held to solve. */
export interface RecordReading extends SolveMethod {
  split: CfopSplit;
  /** The frame its turns are read in (with holds, how it was held at the first turn). */
  frame: Frame;
  /**
   * How it was held turn by turn, for slice-moves.ts' readTurns: its holds
   * read against its turns, or for Roux what its blocks tell
   * (roux-holds.ts); absent without either. `layers` and `roux` are read by
   * mode-record.ts.
   */
  held?: HoldPlan;
}

type ReadableRecord = Pick<SolveRecord, 'scramble' | 'holding' | 'scrambleHolding' | 'turns' | 'split' | 'holds'>;

const plans = new WeakMap<object, HoldPlan | null>();

/**
 * A cube solve's holds read against its turns (holds.ts' planHolds); null
 * without holds, or with holds that are not valid. Read from the record
 * measured, with the times the record is shown at, so a solve shown scaled
 * reads its moves as measured.
 */
export function recordHoldPlan(shown: Pick<SolveRecord, 'turns' | 'holds'>): HoldPlan | null {
  if (!shown.holds || !shown.turns) return null;
  const known = plans.get(shown);
  if (known !== undefined) return known;
  const record = measuredRecord(shown);
  const holds = parseHolds(record.holds);
  const times = record === shown ? holds : parseHolds(shown.holds);
  const plan = holds && times && record.turns && times.length === holds.length ? planHolds(record.turns, holds, times) : null;
  plans.set(shown, plan);
  return plan;
}

/** `reading` with the record's holds, when it has them: read from how it was held at its first turn. */
export function withHolds(reading: RecordReading, record: Pick<SolveRecord, 'turns' | 'holds'>): RecordReading {
  const held = recordHoldPlan(record);
  return held ? { ...reading, frame: held.frames[0], held } : reading;
}

/**
 * A cube solve's turns replayed from its scrambled state: the state before
 * the first turn and after each. Null for a solve timed by hand (or a
 * scramble that cannot be read). Whether it matches what the cube reported
 * is for the caller to check against the stages (the cube may have resynced
 * to another state mid-solve).
 */
export function replayRecord(record: Pick<SolveRecord, 'scramble' | 'holding' | 'scrambleHolding' | 'turns'>): { start: CubeState; states: CubeState[] } | null {
  if (!record.turns) return null;
  // The scrambled state, as solve-session.ts sets it (scramble.ts's
  // scrambleState, without the solver this module would pull in).
  const plan = planSetup(record.scramble, scrambleFrameOf(record));
  if (!plan) return null;
  const start = applyPlan(SOLVED, plan);
  const states: CubeState[] = [];
  record.turns.reduce((state, turn) => {
    const next = applyTurn(state, turn.face, turn.amount);
    states.push(next);
    return next;
  }, start);
  return { start, states };
}

/** Two splits' stage ends, the same. */
export const sameEnds = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((end, i) => end === b[i]);

function readAgain(record: ReadableRecord & Required<Pick<SolveRecord, 'turns' | 'split'>>): RecordReading {
  const stored = { split: record.split, frame: recordFrame(record) };
  const replay = replayRecord(record);
  if (!replay) return stored;
  const { start, states } = replay;
  // The replay stands only if it gives back the stages stored (the cube
  // did not resync to another state mid-solve).
  if (!sameEnds(splitOnFace(start, states, record.split.cross).ends, record.split.ends)) return stored;
  const { split, solving } = readSolve(start, states, scrambleFrameOf(record));
  return { split, frame: solving };
}

const readings = new WeakMap<object, RecordReading>();

/**
 * Where a cube solve's stages ended and how the cube was held to solve;
 * null for a solve timed by hand. Every record is read again from its turns,
 * replayed from its scrambled state: the cross is the colour the solve was
 * built on (`crossFace`), whatever older versions or the cross colour
 * setting of one of them stored, and its moves are read with the cube turned
 * over from the scramble's holding to put that colour at the bottom (white
 * top, green front with a white cross: x2). A record whose turns do not
 * replay to its stored stages (the cube resynced mid-solve) keeps them.
 */
export function readRecord(shown: ReadableRecord): RecordReading | null {
  // Read from the turns alone, so a solve shown scaled reads as its record measured.
  const record = measuredRecord(shown);
  const { turns, split } = record;
  if (!turns || !split) return null;
  let reading = readings.get(record);
  if (!reading) {
    reading = readAgain({ ...record, turns, split });
    readings.set(record, reading);
  }
  return shown.holds ? withHolds(reading, shown) : reading;
}

/**
 * The moves of a cube solve as the screens count them, read again from its
 * turns (records made before slices were read count a slice as two) with
 * its stages as `readRecord` reads them; undefined for a solve timed by hand.
 */
export function recordMoveCount(record: ReadableRecord & Pick<SolveRecord, 'moveCount'>): number | undefined {
  const reading = readRecord(record);
  return reading && record.turns ? cfopMoveCount(record.turns, reading.split, {}, reading.held) : record.moveCount;
}

/** A record with a penalty set or taken off (the record measured, for one shown scaled). */
export function withPenalty(record: SolveRecord, penalty: Penalty | null): SolveRecord {
  const next = { ...measuredRecord(record) };
  delete next.penalty;
  return penalty ? { ...next, penalty } : next;
}

/** A record starred as a favourite, or no longer (the record measured, for one shown scaled). */
export function withFavorite(record: SolveRecord, favorite: boolean): SolveRecord {
  const next = { ...measuredRecord(record) };
  delete next.favorite;
  return favorite ? { ...next, favorite: true } : next;
}

/**
 * A record read back from storage or the account, or null when it is not one
 * this version can show. Unknown fields are kept, so a newer version's
 * additions survive being saved again here.
 */
export function parseSolveRecord(raw: unknown): SolveRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || r.version !== 1 || !SOLVE_EVENTS.includes(r.event as SolveEvent)) return null;
  if (typeof r.recordedAt !== 'string' || Number.isNaN(Date.parse(r.recordedAt))) return null;
  if (typeof r.scramble !== 'string' || typeof r.ms !== 'number' || !Number.isFinite(r.ms) || r.ms < 0) return null;
  if (r.timer !== 'hand' && r.timer !== 'cube') return null;
  const record = { ...r } as unknown as SolveRecord;
  if (r.penalty !== undefined && r.penalty !== 'plus2' && r.penalty !== 'dnf') delete record.penalty;
  if (r.favorite !== undefined && r.favorite !== true) delete record.favorite;
  if (r.inspectionMs !== undefined && (typeof r.inspectionMs !== 'number' || !Number.isFinite(r.inspectionMs))) delete record.inspectionMs;
  // Holds that cannot be read are dropped, so the turns read as without them.
  if (r.holds !== undefined && !parseHolds(r.holds)) delete record.holds;
  return record;
}
