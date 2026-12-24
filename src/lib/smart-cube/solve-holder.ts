// Holds a guided scramble and its solve (solve-session.ts) while a cube's
// turns drive it, and asks the solver for a route when it needs one: for a
// smart cube (useCubeSolve) and for a cube in front of the camera
// (useCameraGuide).

import { stateEquals, type CubeState } from '@/lib/smart-cube/cube-state';
import { cubeSolveView, needsRoute, withRoute, type CubeSolveSession, type CubeSolveView } from '@/lib/smart-cube/solve-session';
import { movesInHolding } from '@/lib/solve/scramble';
import { findRoute } from '@/lib/solve/scramble-client';

export interface CubeSolveScreen extends CubeSolveView {
  /** No legal route from the cube's state (it was misread, or a piece is twisted). */
  routeFailed: boolean;
  /** performance.now() when the cube reached the scrambled state; the inspection runs from here. */
  readySince: number | null;
}

/** The current attempt, outside React so the cube's turns can drive it as they arrive; read with useSyncExternalStore. */
export class SolveHolder {
  session: CubeSolveSession | null = null;
  private screen: CubeSolveScreen | null = null;
  /** The last route asked for: from this state to this target. */
  private requested: { from: CubeState; to: CubeState } | null = null;
  private failedFor: CubeState | null = null;
  readySince: number | null = null;
  private listeners = new Set<() => void>();
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  getSnapshot = () => this.screen;
  set(session: CubeSolveSession | null) {
    if (session === this.session) return;
    if (session?.phase !== 'ready' && session?.phase !== 'running') this.readySince = null;
    else if (session.phase === 'ready' && this.session?.phase !== 'ready') this.readySince = performance.now();
    this.session = session;
    this.screen = session && {
      ...cubeSolveView(session),
      routeFailed: this.failedFor !== null && stateEquals(this.failedFor, session.state),
      readySince: this.readySince,
    };
    this.listeners.forEach((l) => l());
    if (session && needsRoute(session) && (this.requested?.from !== session.state || this.requested.to !== session.target)) this.askRoute(session);
  }
  // The solver works out a route from where the cube is; the answer counts
  // only if the cube has not moved since.
  private askRoute(session: CubeSolveSession) {
    const from = session.state;
    const to = session.target;
    const request = { from, to };
    this.requested = request;
    findRoute(from, to).then((moves) => {
      const current = this.session;
      if (!current || current.state !== from || current.target !== to || !needsRoute(current)) return;
      const next = withRoute(current, from, moves && movesInHolding(moves, current.holding));
      if (next === current) {
        // No legal route: the cube's state is misread or a piece is twisted.
        this.failedFor = from;
        this.screen = { ...cubeSolveView(current), routeFailed: true, readySince: this.readySince };
        this.listeners.forEach((l) => l());
        return;
      }
      this.failedFor = null;
      this.set(next);
    }, () => {
      if (this.requested === request) this.requested = null;
    });
  }
}
