// The solves of one practice session, newest first. Kept in memory only: the trainer creates one per session
// (usePracticeLog), so closing the practice or starting it again begins empty.

import { demoCubeOn } from '@/lib/demo-cube';
import type { PracticeCubeSolve } from '@/lib/practice-replay';
import type { Auf, TimeRecord } from '@/types/pll';

/** What the trainer knows about the case on screen, read when it is solved. */
export interface PracticeCase {
  caseId: string;
  name: string;
  solution: string;
}

/** One solve of this session, newest first in `results`. */
export interface PracticeResult extends PracticeCase {
  key: number;
  seconds: number;
  recognitionMs: number | null;
  moveCount: number | null;
  tps: number | null;
  /** Epoch ms it was recorded. */
  at: number;
  /** Prototype (practice-result-variants): the smart cube's turns, to replay the attempt. */
  cube?: PracticeCubeSolve | null;
  /** Faster than every time of its algorithm before it (personal-best.ts); set by the practice only. */
  pb?: boolean;
  /** Where its time was saved; none where it was not. */
  saved?: SavedTime | null;
}

export interface PracticeLogSnapshot {
  results: readonly PracticeResult[];
}

export class PracticeLog {
  private snapshot: PracticeLogSnapshot = { results: [] };
  private resultKeys = 0;
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  getSnapshot = () => this.snapshot;

  private publish(patch: Partial<PracticeLogSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((l) => l());
  }

  add(result: Omit<PracticeResult, 'key' | 'at'>) {
    const key = ++this.resultKeys;
    this.publish({ results: [{ ...result, key, at: Date.now() }, ...this.snapshot.results] });
  }

  remove(key: number) {
    this.publish({ results: this.snapshot.results.filter((result) => result.key !== key) });
  }
}

/** Which practice a time came from: random practice or a case's own. */
export type TimeScope = NonNullable<TimeRecord['scope']>;

/** A time saved to an algorithm's times. */
export interface SavedTime {
  algorithmId: string;
  timeId: string;
  /** Faster than every earlier time of the algorithm (a personal best). */
  pb: boolean;
}

/** The algorithm a case was drawn with: a record's (with its id) or a preset (without). */
export interface UsedAlgorithm {
  id?: string;
  auf: Auf;
  algorithm: string;
}

/**
 * How a practice saves each solve to the algorithm it was solved with (that
 * algorithm's times, as the case's times list them).
 */
export interface PracticeTimes {
  scope: TimeScope;
  /** Returns where the time went, or null when nothing was saved. */
  add: (caseId: string, used: UsedAlgorithm, seconds: number) => SavedTime | null;
  /** Takes a time out again. */
  remove: (saved: SavedTime) => void;
}

/** The practised algorithm's figures, for case practice's result screen. */
export interface CaseTimes {
  best: number | null;
  ao5: number | null;
  count: number;
}

/**
 * What a cube-timed solve saves outside the session: the time, to the
 * algorithm, and the cube's record of the solve (shown on the time's page)
 * by the time's id.
 */
export function saveCubeSolve<Solve>({ times, caseId, used, seconds, solve, saveSmart }: {
  times: PracticeTimes;
  caseId: string;
  /** The algorithm solved with; null saves no time. */
  used: UsedAlgorithm | null;
  seconds: number;
  /** The cube's record of the attempt; null when it was stopped by hand. */
  solve: Solve | null;
  /** Keeps the cube's record, beside the time when one was saved; returns its id. */
  saveSmart: (solve: Solve, saved: SavedTime | null) => string;
}): SavedTime | null {
  if (demoCubeOn()) return null; // demo-cube
  const saved = used ? times.add(caseId, used, seconds) : null;
  if (solve) saveSmart(solve, saved);
  return saved;
}
