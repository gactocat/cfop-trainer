'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { SOLVED, stateEquals, type CubeState } from '@/lib/smart-cube/cube-state';
import type { Frame } from '@/lib/smart-cube/holding';
import { SolveHolder, type CubeSolveScreen } from '@/lib/smart-cube/solve-holder';
import { startCubeSolve } from '@/lib/smart-cube/solve-session';
import { followGuide, guideStates, statesLeft } from '@/lib/video-reader/camera-guide';
import type { LiveCube, LivePhase } from '@/lib/video-reader/live-reader';
import { sidesRead } from '@/lib/video-reader/read-state';
import { cubeStateOf } from '@/lib/video-reader/reader';

const serverScreen = () => null;

/** The cube in front of the camera as the screen shows it. */
export interface SeenCube {
  state: CubeState;
  sure: boolean;
  phase: LiveCube['phase'];
  /** Followed, but not certain for some time: seeing its other sides would tell. Not known yet: all of them were seen, and still it is not. */
  stuck: boolean;
  /** While it is not known: its colours as far as they were read. */
  read: Uint8Array | null;
}
const UNSEEN: SeenCube = { state: SOLVED, sure: false, phase: 'reading', stuck: false, read: null };
/** ms after which it is said: turns and fingers pass sooner. */
const STUCK = 1500;
const UNTOLD = 8000;

/** The cube as it was last known, kept while the app runs: after a solve, or with the camera opened again, it most likely still is. */
let last: CubeState | null = null;
export const lastKnownCube = (): CubeState | null => last;

/**
 * The scramble guided on a cube in front of the camera, as useCubeSolve does
 * on a smart cube: `screen` is null until it is known which cube it is. `onExpect`
 * gets the states still to be made, whenever they change by more than turns made.
 */
export function useCameraGuide(scramble: string | null, frame: Frame, onExpect: (states: readonly CubeState[]) => void): {
  screen: CubeSolveScreen | null;
  cube: SeenCube;
  /** What the camera saw of the cube on a frame. */
  see: (cube: LiveCube, phase: LivePhase) => void;
  /** The camera begins anew: the cube is most likely as it was, but that is to be seen. */
  forget: () => void;
} {
  const [holder] = useState(() => new SolveHolder());
  const screen = useSyncExternalStore(holder.subscribe, holder.getSnapshot, serverScreen);
  const [cube, setCube] = useState<SeenCube>(UNSEEN);
  /** The states the reader was last told. */
  const sent = useRef<readonly CubeState[] | null>(null);
  /** Since when every side was read, while the cube is not known. */
  const allSeen = useRef<number | null>(null);

  const expect = useCallback(() => {
    if (!scramble) return;
    const states = guideStates(holder.session ?? startCubeSolve(scramble, frame, last ?? SOLVED));
    if (sent.current && statesLeft(sent.current, states)) return;
    sent.current = states;
    onExpect(states);
  }, [scramble, frame, holder, onExpect]);
  useEffect(() => holder.subscribe(expect), [holder, expect]);

  // Another scramble goes on from the cube as it is.
  useEffect(() => {
    const at = holder.session?.state;
    if (scramble && at) holder.set(startCubeSolve(scramble, frame, at));
    else expect();
  }, [scramble, frame, holder, expect]);

  const see = useCallback((now: LiveCube, phase: LivePhase) => {
    if (phase !== 'waiting') {
      // Scrambled, or being solved: the guide is done, and the cube is only shown.
      const state = now.facelets && cubeStateOf(now.facelets);
      if (state && now.sure) last = state;
      if (state) setCube((was) => (was.sure === now.sure && was.phase === now.phase && stateEquals(was.state, state) ? was : { state, sure: now.sure, phase: now.phase, stuck: false, read: null }));
      return;
    }
    const session = scramble && followGuide(holder.session, now, scramble, frame);
    if (session) {
      holder.set(session);
      last = session.state;
    }
    const state = session ? session.state : SOLVED;
    if (now.phase === 'following') allSeen.current = null;
    else if (now.read && sidesRead(now.read) === 6) allSeen.current ??= performance.now();
    const stuck = allSeen.current !== null && performance.now() - allSeen.current > UNTOLD;
    setCube((was) => (was.state === state && was.sure === now.sure && was.phase === now.phase && was.read === now.read ? was : { state, sure: now.sure, phase: now.phase, stuck, read: now.read }));
  }, [holder, scramble, frame]);
  useEffect(() => {
    if (cube.phase !== 'following' || cube.sure || cube.stuck) return;
    const timer = setTimeout(() => setCube((was) => (was === cube ? { ...was, stuck: true } : was)), STUCK);
    return () => clearTimeout(timer);
  }, [cube]);
  const forget = useCallback(() => {
    sent.current = null;
    allSeen.current = null;
    setCube(UNSEEN);
    expect();
  }, [expect]);
  // Which way to go is not said while it is not known where the cube is; a guide begun before goes on from there.
  return { screen: cube.phase === 'reading' ? null : screen, cube, see, forget };
}
