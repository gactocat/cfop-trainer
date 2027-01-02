'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { usePracticeHolding } from '@/hooks/usePracticeSettings';
import { useSmartCube } from '@/hooks/useSmartCube';
import { timerHaptic } from '@/lib/haptics';
import { canWriteData } from '@/lib/persistence';
import { lastLayerFace, type CubeHolding } from '@/lib/smart-cube/holding';
import { buildSmartSolve, type SmartSolveMode } from '@/lib/smart-cube/solve-record';
import { nextGuideMove, type NextMove } from '@/lib/smart-cube/guide-cube';
import { guideView, planSetup, type SetupPlan, type GuideProgress } from '@/lib/smart-cube/setup-guide';
import { liveMoves } from '@/lib/smart-cube/slice-moves';
import {
  manualStart,
  manualStop,
  sessionMove,
  startSession,
  type SessionPhase,
  type SolveTurn,
  type TrainerPractice,
  type TrainerSession,
} from '@/lib/smart-cube/trainer-session';
import { getSnapshot as getCubeSnapshot, subscribeTurns } from '@/lib/smart-cube-store';
import { addSmartSolve, deleteSmartSolve } from '@/lib/smart-solve-store';
import { buildPracticeSolve, practiceEvent } from '@/lib/practice-solve';
import type { PracticeLog, PracticeResult, PracticeTimes, TimeScope } from '@/lib/practice-log';
import { deletePracticeSolve, savePracticeSolve } from '@/lib/solve-store';

type TrainerState = 'idle' | 'running' | 'stopped';

export interface SmartTrainerView {
  phase: SessionPhase;
  plan: SetupPlan;
  /** Where the setup guide is (the test cube makes the rest from it). */
  progress: GuideProgress;
  /** Setup tokens done, from the start. */
  doneTokens: number;
  /** Turns left on a half-done setup step, in the user's notation. */
  remaining: string;
  /** Turns that take back wrong ones, in the user's notation. */
  undo: string;
  /** The next move of the setup, shown on the 3D cube. */
  nextMove: NextMove;
  /** Ready to first turn, ms on the cube clock. */
  recognitionMs: number | null;
  /** Host time (performance.now()) the setup was finished: recognition runs from here to the first turn. */
  readySince: number | null;
  /** Solving turns so far, in the user's notation, a slice as one move. */
  moves: string[];
  /** The attempt the cube timed from first turn to goal, once stopped. */
  solve: SmartSolve | null;
}

export interface SmartSolve {
  practice: TrainerPractice;
  holding: CubeHolding;
  scramble: string;
  turns: SolveTurn[];
  recognitionMs: number | null;
  executionMs: number;
  /** Absent means inverse setup. */
  mode?: SmartSolveMode;
}

/**
 * Keeps a cube-timed solve on the device (the case page's smart cube
 * solves); with the algorithm's time it was recorded as (`attempt`), by
 * that time's id, and also beside the time, on the device or in the account
 * (practice-solve.ts), for the time's page. Returns its id (for undoing it).
 */
export function recordSmartSolve(solve: SmartSolve, caseId: string, attempt: { id: string; algorithmId: string; solution: string; seconds: number; scope: TimeScope } | null): string {
  const id = attempt?.id ?? (typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
  const now = new Date();
  addSmartSolve(buildSmartSolve({ ...solve, id, caseId, recordedAt: now.toISOString() })).catch(() => {
    // Storage unavailable or full: the time itself is still recorded.
  });
  if (attempt) {
    void savePracticeSolve(buildPracticeSolve({ ...solve, ...attempt, caseId, now })).catch(() => {});
  }
  return id;
}

/** The cube's record of an attempt goes with its time, from the device's smart cube solves and from beside the time. */
export function deleteAttemptCube(practice: TrainerPractice, timeId: string) {
  void deletePracticeSolve(practiceEvent(practice), timeId).catch(() => {});
  void deleteSmartSolve(timeId).catch(() => {});
}

/** An attempt just made, taken out of the session, its algorithm's times and the cube's records. */
export function deleteAttempt({ practice, log, times, result }: { practice: TrainerPractice; log: PracticeLog; times: PracticeTimes; result: PracticeResult }) {
  if (result.saved) {
    times.remove(result.saved);
    deleteAttemptCube(practice, result.saved.timeId);
  }
  log.remove(result.key);
}

// Per-trainer holder for the current attempt, read with useSyncExternalStore.
class SessionHolder {
  session: TrainerSession | null = null;
  holding: CubeHolding = 'yellow-blue';
  private view: SmartTrainerView | null = null;
  private readySince: number | null = null;
  private listeners = new Set<() => void>();
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  getSnapshot = () => this.view;
  set(session: TrainerSession | null, holding = this.holding) {
    if (session === this.session && holding === this.holding) return;
    const becameReady = session?.phase === 'ready' && this.session?.phase !== 'ready';
    if (becameReady) this.readySince = performance.now();
    else if (session?.phase !== 'ready' && session?.phase !== 'running' && session?.phase !== 'done') this.readySince = null;
    this.session = session;
    this.holding = holding;
    this.view = session && {
      phase: session.phase,
      plan: session.plan,
      progress: session.progress,
      recognitionMs: session.recognitionMs,
      readySince: this.readySince,
      moves: liveMoves(session.solveTurns, session.plan.finalFrame),
      ...guideView(session.plan, session.progress),
      nextMove: nextGuideMove(session.plan, session.progress),
      solve: session.phase === 'done' && session.elapsedMs !== null && session.solveTurns.length > 0
        ? {
          practice: session.practice,
          holding: this.holding,
          scramble: session.plan.tokens.join(' '),
          turns: session.solveTurns,
          recognitionMs: session.recognitionMs,
          executionMs: session.elapsedMs,
        }
        : null,
    };
    this.listeners.forEach((l) => l());
  }
}

const serverView = () => null;

/**
 * Follow the inverse setup on a connected smart cube: guide the setup, start
 * the timer with the first turn after it, and stop it when the practice's goal
 * is reached. Returns null when no cube is connected or there is no setup, so
 * the trainer behaves exactly as without a cube.
 */
export function useSmartCubeTrainer({ practice, scramble, trainerState, onStart, onStop, onTurnAfterStop }: {
  practice: TrainerPractice;
  /** The setup shown on the start screen; null outside inverse mode. */
  scramble: string | null;
  trainerState: TrainerState;
  onStart: () => void;
  /**
   * The cube reached the goal: elapsed seconds on the cube clock (null when
   * the trainer should time it itself) and the solve the cube timed.
   */
  onStop: (seconds: number | null, solve: SmartSolve | null) => void;
  /** A turn after the stop (a last AUF, setting the cube down). */
  onTurnAfterStop?: () => void;
}): SmartTrainerView | null {
  const cube = useSmartCube();
  const holding = usePracticeHolding(practice);
  const connected = cube.status === 'connected';
  const synced = cube.state !== null;
  // Bumped by "mark as solved": a guide in progress starts again from solved.
  const calibration = cube.calibration;
  const plan = useMemo(() => (connected && scramble ? planSetup(scramble, holding) : null), [connected, scramble, holding]);
  const ll = lastLayerFace(holding);
  const [holder] = useState(() => new SessionHolder());
  const view = useSyncExternalStore(holder.subscribe, holder.getSnapshot, serverView);
  const callbacks = useRef({ onStart, onStop, onTurnAfterStop });
  useEffect(() => { callbacks.current = { onStart, onStop, onTurnAfterStop }; });

  // A new attempt begins with each case, holding or connection; the trainer's
  // own start and stop (tap, Space) are mirrored into the session.
  useEffect(() => {
    if (!plan) holder.set(null, holding);
    else if (trainerState === 'idle') holder.set(startSession(practice, ll, plan, getCubeSnapshot().state), holding);
    else if (holder.session) holder.set(trainerState === 'running' ? manualStart(holder.session) : manualStop(holder.session), holding);
  }, [holder, plan, practice, ll, holding, trainerState, synced, calibration]);

  useEffect(() => {
    if (!plan) return;
    return subscribeTurns((turn) => {
      const session = holder.session;
      if (!session) return;
      if (session.phase === 'done') {
        callbacks.current.onTurnAfterStop?.();
        return;
      }
      const result = sessionMove(session, turn);
      // Not while a dialog covers the trainer or data cannot be written (as for Space).
      if (result.event === 'start' && (!canWriteData() || document.querySelector('[data-app-overlay]'))) {
        holder.set(startSession(session.practice, session.ll, session.plan, turn.state));
        return;
      }
      holder.set(result.session);
      if (result.event === 'start' || result.event === 'stop') timerHaptic(result.event);
      if (result.event === 'start') callbacks.current.onStart();
      if (result.event === 'stop') {
        callbacks.current.onStop(result.session.elapsedMs === null ? null : result.session.elapsedMs / 1000, holder.getSnapshot()?.solve ?? null);
      }
    });
  }, [holder, plan]);

  return plan ? view : null;
}
