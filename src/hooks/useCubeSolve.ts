'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useSmartCube } from '@/hooks/useSmartCube';
import { timerHaptic } from '@/lib/haptics';
import { stateEquals } from '@/lib/smart-cube/cube-state';
import { colourFrame, holdingFrame, type ColourHolding, type CubeColour } from '@/lib/smart-cube/holding';
import {
  cubeSolveResync,
  cubeSolveTurn,
  restartCubeSolve,
  startCubeSolve,
  type CubeSolveTurn,
} from '@/lib/smart-cube/solve-session';
import { SolveHolder, type CubeSolveScreen } from '@/lib/smart-cube/solve-holder';
import { getSnapshot as getCubeSnapshot, subscribe as subscribeCube, subscribeTurns } from '@/lib/smart-cube-store';
import { modeCubeSolve } from '@/lib/solve/mode-record';
import { runningShownMs } from '@/lib/solve/shown-solve';
import { recogStretch } from '@/lib/shown-time';
import { modeGoal } from '@/lib/solve/solve-goal';
import type { SolveMode } from '@/lib/solve/solve-modes';
import type { SolveRecord } from '@/lib/solve/solve-record';

const serverScreen = () => null;

/**
 * A solve from `scramble` on a connected smart cube: guide the scramble turn
 * by turn (working out a new route when the cube is elsewhere), start on the
 * first turn from the scrambled state and stop when solved (or, for a part
 * of CFOP on its own, when that part is done). Null while no cube
 * is connected, its state is unknown or there is no scramble yet.
 */
export function useCubeSolve({ mode, cross, active, scramble, holding, onStart, onStop }: {
  /** The kind of solve: when it stops and how it is recorded (solve-modes.ts). */
  mode: SolveMode;
  /** F2L and the last layer: the colour the scramble leaves the cross in. CFOP and the cross read it from the solve. */
  cross: CubeColour;
  active: boolean;
  scramble: string | null;
  /** How the cube is held for the scramble. */
  holding: ColourHolding;
  /** The first turn from the scrambled state: how long after reaching it (the inspection). */
  onStart: (inspectionMs: number) => void;
  /** The mode's part done (solved, for CFOP): the record of the solve, timed on the cube's clock. */
  onStop: (record: SolveRecord) => void;
}): {
  screen: CubeSolveScreen | null;
  restart: () => void;
  /** The attempt's turns so far, from the first after the scramble (the cube frame, each with its state after). */
  turns: () => readonly CubeSolveTurn[];
  /** The clock while the cube times a solve, as shown: `elapsed` with its recognition so far scaled as developer mode shows it (shown-solve.ts). */
  shownElapsed: (elapsed: number) => number;
} {
  const cube = useSmartCube();
  const synced = cube.status === 'connected' && cube.state !== null;
  const [holder] = useState(() => new SolveHolder());
  const screen = useSyncExternalStore(holder.subscribe, holder.getSnapshot, serverScreen);
  const callbacks = useRef({ onStart, onStop });
  useEffect(() => { callbacks.current = { onStart, onStop }; });
  const on = active && synced && scramble !== null;
  const { top, front } = holding;
  const frame = useMemo(() => colourFrame({ top, front }) ?? holdingFrame('white-green'), [top, front]);
  const colours = useRef(holding);
  useEffect(() => { colours.current = holding; });

  // What stops the timer: solved, or the mode's part done.
  const goal = useMemo(() => modeGoal(mode, cross), [mode, cross]);
  const modeRef = useRef(mode);
  const crossRef = useRef(cross);
  useEffect(() => {
    modeRef.current = mode;
    crossRef.current = cross;
  });

  // A new attempt for each scramble, holding, goal and connection.
  useEffect(() => {
    const state = getCubeSnapshot().state;
    holder.set(on && scramble && state ? startCubeSolve(scramble, frame, state, goal) : null);
  }, [holder, on, scramble, frame, goal]);

  useEffect(() => {
    if (!on) return;
    const offTurns = subscribeTurns((turn) => {
      const session = holder.session;
      if (!session) return;
      const result = cubeSolveTurn(session, turn);
      // Not while a dialog covers the page: guide back to the scramble instead.
      if (result.event === 'start' && document.querySelector('[data-app-overlay]')) {
        holder.set(restartCubeSolve(session, turn.state));
        return;
      }
      const readySince = holder.readySince;
      holder.set(result.session);
      if (result.event === 'start' || result.event === 'stop') timerHaptic(result.event);
      if (result.event === 'start') {
        // The inspection on the screen's clock, as its countdown showed it
        // (the cube's clock is for the solve itself).
        callbacks.current.onStart(readySince === null ? 0 : performance.now() - readySince);
      }
      if (result.event === 'stop') {
        const held = colours.current;
        callbacks.current.onStop(modeCubeSolve(modeRef.current, {
          scramble: session.scramble, scrambleHolding: { top: held.top, front: held.front }, cross: crossRef.current,
          start: session.target, turns: result.session.turns,
        }));
      }
    });
    // The cube's state can change without a turn (it resyncs about once a
    // second). A turn updates the store just before it reaches the session,
    // so look once the turn has been handled.
    const offState = subscribeCube(() => {
      queueMicrotask(() => {
        const state = getCubeSnapshot().state;
        const session = holder.session;
        if (state && session && !stateEquals(state, session.state)) holder.set(cubeSolveResync(session, state));
      });
    });
    return () => {
      offTurns();
      offState();
    };
  }, [holder, on]);

  // The solve as recorded up to its last turn, made again only when a turn comes.
  const sofar = useRef<{ turns: readonly CubeSolveTurn[]; record: SolveRecord } | null>(null);
  const shownElapsed = (elapsed: number) => {
    const session = holder.session;
    if (recogStretch() === 1 || session?.phase !== 'running' || session.turns.length === 0) return elapsed;
    if (sofar.current?.turns !== session.turns) {
      const held = colours.current;
      sofar.current = {
        turns: session.turns,
        record: modeCubeSolve(modeRef.current, {
          scramble: session.scramble, scrambleHolding: { top: held.top, front: held.front }, cross: crossRef.current,
          start: session.target, turns: session.turns,
        }),
      };
    }
    return runningShownMs(sofar.current.record, elapsed);
  };

  return {
    screen: on ? screen : null,
    shownElapsed,
    turns: () => holder.session?.turns ?? [],
    // Abandon the attempt: guide from wherever the cube is now.
    restart: () => {
      const session = holder.session;
      const state = getCubeSnapshot().state;
      if (session && state) holder.set(restartCubeSolve(session, state));
    },
  };
}
