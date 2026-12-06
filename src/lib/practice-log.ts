// The solves of one practice session, newest first, with the way to take
// each back. Kept in memory only: the trainer creates one per session
// (usePracticeLog), so closing the practice or starting it again begins empty.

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
  /** Taken back with undo: no longer recorded. */
  undone: boolean;
  /** Epoch ms it was recorded. */
  at: number;
  /** Prototype (practice-result-variants): the smart cube's turns, to replay the attempt. */
  cube?: PracticeCubeSolve | null;
}

export interface PracticeLogSnapshot {
  results: readonly PracticeResult[];
}

export class PracticeLog {
  private snapshot: PracticeLogSnapshot = { results: [] };
  private resultKeys = 0;
  private undos = new Map<number, () => void>();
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

  /**
   * Add a solve; `undo` also takes back what was saved elsewhere (a case
   * practice's time, a smart cube record), null when nothing was.
   */
  add(result: Omit<PracticeResult, 'key' | 'undone' | 'at'>, undo: (() => void) | null) {
    const key = ++this.resultKeys;
    this.undos.set(key, undo ?? (() => {}));
    this.publish({ results: [{ ...result, key, undone: false, at: Date.now() }, ...this.snapshot.results] });
  }

  undo(key: number) {
    const undo = this.undos.get(key);
    if (!undo) return;
    this.undos.delete(key);
    undo();
    this.publish({ results: this.snapshot.results.map((r) => (r.key === key ? { ...r, undone: true } : r)) });
  }
}

/** Which practice a time came from: random practice or a case's own. */
export type TimeScope = NonNullable<TimeRecord['scope']>;

/** A time saved to an algorithm's times. */
export interface SavedTime {
  algorithmId: string;
  timeId: string;
}

/** The algorithm a case was drawn with: a record's (with its id) or a preset (without). */
export interface UsedAlgorithm {
  id?: string;
  auf: Auf;
  algorithm: string;
}

/**
 * How a practice saves each solve to the algorithm it was solved with (that
 * algorithm's times, as the case's times list them), and takes it back.
 */
export interface PracticeTimes {
  scope: TimeScope;
  /** Returns where the time went, or null when nothing was saved. */
  add: (caseId: string, used: UsedAlgorithm, seconds: number) => SavedTime | null;
  remove: (saved: SavedTime) => void;
}

/** The practised algorithm's figures, for case practice's result screen. */
export interface CaseTimes {
  best: number | null;
  ao5: number | null;
  count: number;
}

/**
 * What a cube-timed solve saves outside the session, and how to take it back:
 * the time, to the algorithm, and the cube's record of the solve (shown on
 * the time's page) by the time's id. Null when nothing was saved.
 */
export function saveCubeSolve<Solve>({ times, caseId, used, seconds, solve, saveSmart, deleteSmart }: {
  times: PracticeTimes;
  caseId: string;
  /** The algorithm solved with; null saves no time. */
  used: UsedAlgorithm | null;
  seconds: number;
  /** The cube's record of the attempt; null when it was stopped by hand. */
  solve: Solve | null;
  /** Keeps the cube's record, beside the time when one was saved; returns its id. */
  saveSmart: (solve: Solve, saved: SavedTime | null) => string;
  deleteSmart: (id: string) => void;
}): (() => void) | null {
  const saved = used ? times.add(caseId, used, seconds) : null;
  const smartId = solve ? saveSmart(solve, saved) : null;
  if (!saved && !smartId) return null;
  return () => {
    if (saved) times.remove(saved);
    if (smartId) deleteSmart(smartId);
  };
}
