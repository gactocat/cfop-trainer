// One case practice attempt timed by a smart cube, as its time's page
// shows it: kept beside the algorithm's time (same id) on the device or in
// the account, as solves are (solve-store.ts), so the attempt can be opened
// again from the case's times. A time without one (timed by hand, or from
// before these were kept) shows its time and the algorithm only.

import { movesPerSecond } from '@/lib/move-count';
import type { PracticeResult, TimeScope } from '@/lib/practice-log';
import type { PracticeCubeSolve } from '@/lib/practice-replay';
import type { CubeHolding } from '@/lib/smart-cube/holding';
import { readSolve, turnsPerSecond, type RecordedTurn, type SmartSolveMode, type SmartSolveRecord } from '@/lib/smart-cube/solve-record';
import type { SolveTurn, TrainerPractice } from '@/lib/smart-cube/trainer-session';

/** The kind of record in the account's `solves` table: one per practice. */
export type PracticeEvent = 'pll-practice' | 'oll-practice' | 'f2l-practice';
export const PRACTICE_EVENTS: readonly PracticeEvent[] = ['pll-practice', 'oll-practice', 'f2l-practice'];
export const practiceEvent = (practice: TrainerPractice): PracticeEvent => `${practice}-practice`;

export interface PracticeSolveRecord {
  /** The algorithm's time's id. */
  id: string;
  version: 1;
  event: PracticeEvent;
  /** ISO time the attempt was recorded. */
  recordedAt: string;
  caseId: string;
  /** The algorithm practised (its record's id). */
  algorithmId: string;
  /** The algorithm as practised, its AUF included, in the user's notation. */
  solution: string;
  /** The time recorded. */
  seconds: number;
  holding: CubeHolding;
  /** The setup shown for the attempt. */
  scramble: string;
  /** The solving turns, `t` ms from the first. */
  turns: RecordedTurn[];
  recognitionMs: number | null;
  executionMs: number;
  mode?: SmartSolveMode;
  /** The practice it came from; missing on records from before it was kept. */
  scope?: TimeScope;
}

/** A cube-timed attempt, as kept beside its time. */
export function buildPracticeSolve(input: {
  id: string;
  practice: TrainerPractice;
  caseId: string;
  algorithmId: string;
  solution: string;
  seconds: number;
  holding: CubeHolding;
  scramble: string;
  turns: readonly SolveTurn[];
  recognitionMs: number | null;
  executionMs: number;
  mode?: SmartSolveMode;
  scope?: TimeScope;
  now?: Date;
}): PracticeSolveRecord {
  const start = input.turns[0]?.cubeTime ?? 0;
  return {
    id: input.id,
    version: 1,
    event: practiceEvent(input.practice),
    recordedAt: (input.now ?? new Date()).toISOString(),
    caseId: input.caseId,
    algorithmId: input.algorithmId,
    solution: input.solution,
    seconds: input.seconds,
    holding: input.holding,
    scramble: input.scramble,
    turns: input.turns.map((t) => ({ face: t.face, amount: t.amount, t: t.cubeTime - start })),
    recognitionMs: input.recognitionMs,
    executionMs: Math.round(input.executionMs),
    ...(input.mode ? { mode: input.mode } : {}),
    ...(input.scope ? { scope: input.scope } : {}),
  };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const FACES = new Set(['U', 'D', 'L', 'R', 'F', 'B']);

/** A record read back from storage, or null when it is not one. */
export function parsePracticeSolve(raw: unknown): PracticeSolveRecord | null {
  if (!isObject(raw)) return null;
  const r = raw as Partial<PracticeSolveRecord>;
  if (typeof r.id !== 'string' || r.version !== 1 || !PRACTICE_EVENTS.includes(r.event as PracticeEvent)) return null;
  if (typeof r.recordedAt !== 'string' || typeof r.caseId !== 'string' || typeof r.algorithmId !== 'string') return null;
  if (typeof r.solution !== 'string' || typeof r.seconds !== 'number' || typeof r.holding !== 'string' || typeof r.scramble !== 'string') return null;
  if (typeof r.executionMs !== 'number' || (r.recognitionMs !== null && typeof r.recognitionMs !== 'number')) return null;
  if (!Array.isArray(r.turns) || !r.turns.every((t) => isObject(t) && FACES.has(t.face as string) && (t.amount === 1 || t.amount === 3) && typeof t.t === 'number')) return null;
  return r as PracticeSolveRecord;
}

/** The cube's part of an attempt, for its replay: the turns on a clock from the first. */
function cubeOf(record: Pick<PracticeSolveRecord, 'holding' | 'scramble' | 'turns' | 'recognitionMs' | 'executionMs'>): PracticeCubeSolve {
  return {
    holding: record.holding,
    scramble: record.scramble,
    turns: record.turns.map((t) => ({ face: t.face, amount: t.amount, cubeTime: t.t })),
    recognitionMs: record.recognitionMs,
    executionMs: record.executionMs,
  };
}

/** Moves and TPS of a cube-timed attempt, counted as its result counts them. */
export function cubeFigures(record: Pick<PracticeSolveRecord, 'holding' | 'scramble' | 'turns' | 'executionMs'>): { moveCount: number; tps: number } {
  const moveCount = readSolve(record).moves.length;
  return { moveCount, tps: turnsPerSecond(moveCount, record.executionMs) };
}

/** What a time's page shows: the attempt as its result showed it. */
export function practiceResultOf(input: {
  name: string;
  caseId: string;
  solution: string;
  seconds: number;
  recordedAt: string;
  /** The cube's record of the attempt, when one was kept. */
  cube: Pick<PracticeSolveRecord, 'holding' | 'scramble' | 'turns' | 'recognitionMs' | 'executionMs'> | null;
  /** The algorithm's moves, for an attempt without a cube's. */
  handMoves: number | null;
}): PracticeResult {
  const { cube } = input;
  const figures = cube ? cubeFigures(cube) : null;
  const moveCount = figures?.moveCount ?? input.handMoves;
  return {
    key: 0,
    caseId: input.caseId,
    name: input.name,
    solution: input.solution,
    seconds: input.seconds,
    recognitionMs: cube?.recognitionMs ?? null,
    moveCount,
    tps: figures ? figures.tps : moveCount === null ? null : movesPerSecond(moveCount, input.seconds),
    undone: false,
    at: Date.parse(input.recordedAt),
    cube: cube ? cubeOf(cube) : null,
  };
}

/**
 * The device's smart cube record of a time from before attempts were kept
 * beside their times: the one of the case recorded with it, of its time.
 */
export function legacyMatch(time: { id: string; seconds: number; recordedAt: string }, records: readonly SmartSolveRecord[]): SmartSolveRecord | null {
  const at = Date.parse(time.recordedAt);
  return records.find((r) => r.id === time.id)
    ?? records.find((r) => Math.abs(Date.parse(r.recordedAt) - at) < 3000 && Math.abs(r.executionMs / 1000 - time.seconds) < 0.01)
    ?? null;
}
