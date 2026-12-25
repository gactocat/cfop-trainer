// Records of the parts of CFOP solved on their own (solve-modes.ts): the
// same SolveRecord as a CFOP solve, with the mode as its `event`, so each
// mode's solves are listed, counted and synced on their own.
//
// A cube solve keeps where each CFOP stage ended (`split`), as CFOP's do;
// the stages before the mode's first were done before the first turn
// (-1), and the reading stops at the mode's last stage:
//
//   cross  ends [cross]                    the cross of the colour made
//   f2l    ends [-1, f2l1, ..., f2l4]      the cross the scramble left
//   ll     ends [-1 x 5, oll, pll]         the cross the scramble left
//
// `crossColour` is that colour and `holding` the scramble orientation turned
// over to put it at the bottom, as for CFOP. The functions here take every
// kind's records: CFOP's are made and read by solve-record.ts (cubeSolve,
// readRecord, which reads every CFOP record again from its turns), the
// others as stored.

import { SOLVED, stateEquals, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import {
  colourFace, colourFrame, FACE_COLOUR, frameColours, holdingFrame, turnedDown,
  type ColourHolding, type CubeColour, type Frame,
} from '@/lib/smart-cube/holding';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import { readTurns } from '@/lib/smart-cube/slice-moves';
import {
  cfopLevel, cfopMoveCount, cfopStages, CFOP_STAGES, stageEnds,
  type CfopSplit, type SolveMethod, type SolveStage, type StageResult, type TimedTurn,
} from '@/lib/solve/cfop-split';
import { solvedCrosses } from '@/lib/solve/solve-goal';
import { rouxHolds } from '@/lib/solve/roux-holds';
import { readRoux } from '@/lib/solve/roux-method';
import { DEFAULT_MODE_CROSS, modeHasStage, SOLVE_MODE, type SolveMode } from '@/lib/solve/solve-modes';
import { readTwoLayers } from '@/lib/solve/two-layer-method';
import { measuredRecord } from '@/lib/solve/measured-record';
import {
  cubeSolve, handSolve, readRecord, recordFrame, recordMoveCount, replayRecord, sameEnds, withHolds,
  type Penalty, type RecordReading, type SolveRecord,
} from '@/lib/solve/solve-record';

/** Where the mode's last stage sits in CFOP_STAGES. */
const lastStage = (mode: SolveMode) => CFOP_STAGES.indexOf(SOLVE_MODE[mode].stages[SOLVE_MODE[mode].stages.length - 1]);

/**
 * Where each stage ended, read with the cross on cube face `cross`: for each
 * CFOP stage up to the mode's last, the turn after which the cube was first
 * at least that far (-1: before the first turn). `states` are the states
 * after each turn, `start` the state before the first.
 */
export function splitMode(mode: SolveMode, start: CubeState, states: readonly CubeState[], cross: Face): CfopSplit {
  const levels = lastStage(mode) + 1;
  const ends: number[] = [];
  [start, ...states].forEach((state, i) => {
    const level = Math.min(cfopLevel(state, cross), levels);
    while (ends.length < level) ends.push(i - 1);
  });
  return { cross, ends };
}

/**
 * The colour of the cross a cross solve made: the cross solved at its end,
 * the bottom of the scramble orientation first when two were made at once.
 */
function crossMade(end: CubeState, scrambleFrame: Frame): CubeColour {
  return FACE_COLOUR[solvedCrosses(end, scrambleFrame.D)[0] ?? scrambleFrame.D];
}

/** A mode's solve timed by hand: the time only. */
export function modeHandSolve(
  mode: SolveMode,
  scramble: string,
  ms: number,
  extra: { penalty?: Penalty; inspectionMs?: number } = {},
  now = new Date(),
): SolveRecord {
  return { ...handSolve(scramble, ms, extra, now), event: SOLVE_MODE[mode].event };
}

/**
 * A mode's solve timed by a smart cube, from its first turn to the one that
 * reached the goal (for CFOP, solve-record.ts's cubeSolve).
 */
export function modeCubeSolve(mode: SolveMode, input: {
  scramble: string;
  /** How the cube was held for the scramble. */
  scrambleHolding: ColourHolding;
  /** f2l and ll: the colour the scramble left the cross in (white unless chosen). The cross alone reads it from the solve. */
  cross?: CubeColour;
  /** The scrambled state the solve started from. */
  start: CubeState;
  /** Turns with absolute cube times, and the state after each. */
  turns: readonly { face: Face; amount: 1 | 3; cubeTime: number; state: CubeState }[];
  penalty?: Penalty;
  inspectionMs?: number;
  now?: Date;
}): SolveRecord {
  if (mode === 'cfop') return cubeSolve(input);
  const first = input.turns[0]?.cubeTime ?? 0;
  const turns: TimedTurn[] = input.turns.map((t) => ({ face: t.face, amount: t.amount, t: t.cubeTime - first }));
  const states = input.turns.map((t) => t.state);
  const scrambleHolding = { top: input.scrambleHolding.top, front: input.scrambleHolding.front };
  const scrambleFrame = colourFrame(scrambleHolding) ?? holdingFrame('white-green');
  const cross = mode === 'cross' ? crossMade(states[states.length - 1] ?? input.start, scrambleFrame) : input.cross ?? DEFAULT_MODE_CROSS;
  const split = splitMode(mode, input.start, states, colourFace(cross));
  const record = modeHandSolve(mode, input.scramble, turns.length ? turns[turns.length - 1].t : 0, input, input.now);
  return {
    ...record,
    timer: 'cube',
    holding: frameColours(turnedDown(scrambleFrame, cross).frame),
    scrambleHolding,
    crossColour: cross,
    turns,
    moveCount: cfopMoveCount(turns, split),
    split,
  };
}

type ReadableRecord = Pick<SolveRecord, 'event' | 'scramble' | 'holding' | 'scrambleHolding' | 'turns' | 'split' | 'holds'>;

/**
 * Where a cube solve ended each stage and the frame its turns are read in;
 * null for a solve timed by hand. CFOP's records as readRecord reads them,
 * the other kinds' as stored.
 */
export function readModeRecord(record: ReadableRecord): RecordReading | null {
  const reading = record.event === 'cfop' ? readRecord(record)
    : record.turns && record.split ? withHolds({ split: record.split, frame: recordFrame(record) }, record) : null;
  if (!reading) return null;
  const method = recordMethod(record, reading.split);
  if (!method) return reading;
  // Holds say how the cube was held; without them, a Roux solve's blocks do.
  return method.held && !reading.held ? { ...reading, ...method, frame: method.held.frames[0] } : { ...reading, ...method, held: reading.held };
}

const methods = new WeakMap<object, SolveMethod & Pick<RecordReading, 'held'> | null>();

/**
 * How a cube solve was made when not pair by pair, read from its turns
 * replayed: with Roux (Full Solve only; roux-method.ts), with how it was
 * held turn by turn (roux-holds.ts), or its first two layers a layer at a
 * time (LBL, M2L; two-layer-method.ts). Null for pairs, or turns that do
 * not replay to its stages.
 */
function recordMethod(shown: ReadableRecord, split: CfopSplit): SolveMethod & Pick<RecordReading, 'held'> | null {
  const record = measuredRecord(shown);
  const known = methods.get(record);
  if (known !== undefined) return known;
  const replay = replayRecord(record);
  let method: ReturnType<typeof recordMethod> = null;
  if (replay && record.turns && sameEnds(splitMode(record.event, replay.start, replay.states, split.cross).ends, split.ends)) {
    const roux = record.event === 'cfop' ? readRoux(replay.start, replay.states, split.ends[4]) : null;
    const layers = roux ? null : readTwoLayers(replay.start, replay.states, split);
    method = roux ? { roux, held: rouxHolds(record.turns, roux) } : layers && { layers };
  }
  methods.set(record, method);
  return method;
}

/**
 * The mode's stages of a solve, as cfop-split.ts reads them: each with its
 * time, recognition and execution, moves, TPS (of execution) and moves as
 * made. The stages before the mode's first, done before the first turn,
 * are left out.
 */
export function modeStages(mode: SolveMode, turns: readonly TimedTurn[], reading: RecordReading): StageResult[] {
  return cfopStages(turns, reading.split, reading.frame, reading, reading.held).filter((stage) => modeHasStage(mode, stage.stage));
}

/** The stages of a recorded cube solve of any kind (its event); null for a solve timed by hand. */
export function modeRecordStages(record: ReadableRecord): StageResult[] | null {
  const reading = readModeRecord(record);
  if (!reading || !record.turns) return null;
  return modeStages(record.event, record.turns, reading);
}

/** Moves of a recorded solve of any kind as the screens count them (slices once); undefined for a solve timed by hand. */
export function modeMoveCount(record: ReadableRecord & Pick<SolveRecord, 'moveCount'>): number | undefined {
  const reading = readModeRecord(record);
  if (!reading?.layers && !reading?.roux) return record.event === 'cfop' ? recordMoveCount(record) : record.turns && record.split ? cfopMoveCount(record.turns, record.split, {}, reading?.held) : record.moveCount;
  return cfopMoveCount(record.turns!, reading.split, reading, reading.held);
}

/** The cube at one point of a stage: its state and how it was held. */
export interface StagePoint {
  state: CubeState;
  frame: Frame;
}

interface StageMoves {
  stage: SolveStage;
  moves: string[];
  /** When each move was made: its last turn's time (a rotation's own). */
  times: number[];
  /** Which moves are whole-cube rotations (a solve with holds): none in the counts. */
  rotations: boolean[];
  points: StagePoint[] | null;
}

/**
 * Every stage of a recorded cube solve read as moves, each from the frame
 * the stage before left (a slice turns it), with the cube as each stage
 * began and after each of its moves (null when the turns do not replay to
 * the stages). Null for a solve timed by hand.
 */
function stageMoves(record: ReadableRecord): StageMoves[] | null {
  const reading = readModeRecord(record);
  const turns = record.turns;
  if (!reading || !turns) return null;
  const { split } = reading;
  const replay = replayRecord(record);
  const states = replay && sameEnds(splitMode(record.event, replay.start, replay.states, split.cross).ends, split.ends) ? replay : null;
  const stateAt = (turn: number) => (turn < 0 ? states!.start : states!.states[turn]);
  // The frame each stage began in: the solve's, turned by the slices before it.
  let frame = reading.frame;
  const ends = stageEnds(split, reading);
  return ends.map(({ stage, end }, i): StageMoves => {
    const from = i === 0 ? -1 : ends[i - 1].end;
    const read = readTurns(turns.slice(from + 1, end + 1), frame, { held: reading.held && { plan: reading.held, offset: from + 1 } });
    let last = from;
    const points = states && [
      { state: stateAt(from), frame },
      ...read.moves.map((move) => {
        last = Math.max(last, from + 1 + move.end);
        return { state: stateAt(last), frame: move.frame };
      }),
    ];
    frame = read.frame;
    const times = read.moves.map((move) => move.t);
    return { stage, moves: read.moves.map((move) => move.move), times, rotations: read.moves.map((move) => !!move.rotation), points };
  });
}

/**
 * The cube as each of a recorded cube solve's CFOP stages began, with the
 * cube face of its cross; null for a solve timed by hand or one whose turns
 * do not replay to its stages.
 */
export function recordStageStarts(record: ReadableRecord): { cross: Face; starts: Partial<Record<SolveStage, CubeState>> } | null {
  const reading = readModeRecord(record);
  const read = stageMoves(record);
  if (!reading || !read || read.some((s) => !s.points)) return null;
  return { cross: reading.split.cross, starts: Object.fromEntries(read.map((s) => [s.stage, s.points![0].state])) };
}

/**
 * The cube as each of a recorded cube solve's CFOP stages began and ended,
 * with the cube face of its cross; null as for recordStageStarts.
 */
export function recordStageSpans(record: ReadableRecord): { cross: Face; spans: Partial<Record<SolveStage, { start: CubeState; end: CubeState }>> } | null {
  const reading = readModeRecord(record);
  const read = stageMoves(record);
  if (!reading || !read || read.some((s) => !s.points)) return null;
  return {
    cross: reading.split.cross,
    spans: Object.fromEntries(read.map((s) => [s.stage, { start: s.points![0].state, end: s.points![s.points!.length - 1].state }])),
  };
}

/**
 * The scrambled cube of a solve, held as for its scramble: its scramble
 * orientation, or in records from before it was kept, their one holding.
 * A solve timed by hand keeps neither, so it is shown held in `fallback`
 * (the orientation set for the solves). Null when the scramble cannot be
 * read.
 */
export function recordScrambled(record: Pick<SolveRecord, 'scramble' | 'holding' | 'scrambleHolding' | 'turns'>, fallback: Frame): StagePoint | null {
  const frame = (record.scrambleHolding && colourFrame(record.scrambleHolding)) ?? (record.turns ? recordFrame(record) : fallback);
  const plan = planSetup(record.scramble, frame);
  return plan && { state: applyPlan(SOLVED, plan), frame };
}

/** A recorded cube solve, move by move, from the scrambled cube to its end. */
export interface SolveReplay {
  /**
   * The cube before the first move, as it was scrambled but held as it was
   * solved (the cross at the bottom), then after each move (one more than
   * the moves).
   */
  points: StagePoint[];
  /**
   * Each move as read (a slice one move), in the notation of how the cube
   * was held before it, and the stage it belongs to. `t` is when it was
   * made, on the solve's clock (its last turn's time), to play it at its
   * own pace. A whole-cube rotation (a solve with holds) is a step of its
   * own but no move in the counts (`rotation`).
   */
  moves: { move: string; stage: SolveStage; t: number; rotation?: true }[];
  /**
   * Each of the kind's stages and the steps it runs between: `from`, the
   * cube as it began (where the stage before ended; the scrambled cube for
   * the first), and `to`, as it ended. A skipped stage begins and ends on
   * the same step.
   */
  stages: { stage: SolveStage; from: number; to: number }[];
}

/**
 * The whole of a recorded cube solve of any kind, to step through: the
 * scrambled cube (recordScrambled) held from the start as it was solved,
 * so no whole-cube rotation is played, then each move of the mode's stages
 * in turn, held as the solve was. Null for a solve
 * timed by hand, or one whose turns do not replay to its stages (the cube
 * resynced mid-solve).
 */
export function recordReplay(record: ReadableRecord): SolveReplay | null {
  const read = stageMoves(record);
  const scrambled = recordScrambled(record, holdingFrame('white-green'));
  if (!read || !scrambled) return null;
  const stages = read.filter((s) => modeHasStage(record.event, s.stage));
  if (stages.length === 0 || stages.some((s) => !s.points)) return null;
  const first = stages[0].points![0];
  if (!stateEquals(first.state, scrambled.state)) return null;
  const moves = stages.flatMap((s) => s.moves.map((move, i) => ({ move, stage: s.stage, t: s.times[i], ...(s.rotations[i] ? { rotation: true as const } : {}) })));
  let step = 0;
  const spans = stages.map((s) => ({ stage: s.stage, from: step, to: (step += s.moves.length) }));
  return { points: [first, ...stages.flatMap((s) => s.points!.slice(1))], moves, stages: spans };
}
