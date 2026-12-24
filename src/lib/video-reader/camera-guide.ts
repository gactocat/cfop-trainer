// The scramble's guide for a cube in front of the camera: the smart cube's
// own (smart-cube/solve-session.ts), driven by what the camera tells of the
// cube (follow-cube.ts) in place of its Bluetooth. A camera can also find the
// cube somewhere along the plan without having seen the turns to there. Pure.

import { applyTurn, SOLVED, stateEquals, type Amount, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import type { Frame } from '@/lib/smart-cube/holding';
import { applyPlan, expectedState } from '@/lib/smart-cube/setup-guide';
import { cubeSolveResync, cubeSolveTurn, restartCubeSolve, startCubeSolve, type CubeSolveSession } from '@/lib/smart-cube/solve-session';
import { FACELET_FACES, turnFace, turnQuarters } from '@/lib/video-reader/cube-tables';
import type { LiveCube } from '@/lib/video-reader/live-reader';
import { cubeStateOf } from '@/lib/video-reader/reader';

type Turns = [Face, Amount][];
const turned = (state: CubeState, turns: Turns) => turns.reduce((s, [face, amount]) => applyTurn(s, face, amount), state);
/** The states on the way through some turns of one step: each quarter either way, and one face before the other. */
function between(state: CubeState, turns: Turns): CubeState[] {
  const halves = turns.filter(([, amount]) => amount === 2).flatMap(([face]) => ([1, 3] as const).map((amount) => applyTurn(state, face, amount)));
  return [...halves, ...(turns.length > 1 ? turns.map((turn) => turned(state, [turn])) : [])];
}
const mod4 = (n: number) => (((n % 4) + 4) % 4) as Amount | 0;
const made = (turns: Partial<Record<Face, number>>): Turns => (Object.entries(turns) as [Face, number][]).map(([face, n]) => [face, mod4(n)] as const).filter((turn): turn is [Face, Amount] => turn[1] !== 0);

/**
 * The states the guide asks for from now on, in order: wrong turns taken
 * back, then the rest of the route, the cube's own first.
 */
export function guideStates({ phase, route, state, progress, target }: CubeSolveSession): CubeState[] {
  if (phase !== 'scramble' || !route) return [state, target];
  const states = [state];
  let now = state;
  const go = (turns: Turns) => {
    states.push(...between(now, turns));
    now = turned(now, turns);
    states.push(now);
  };
  for (const { face, amount } of [...progress.wrong].reverse()) go([[face, mod4(-amount) as Amount]]);
  route.plan.steps.slice(progress.step).forEach(({ turns }, i) => {
    go(made(i ? turns : Object.fromEntries((Object.entries(turns) as [Face, number][]).map(([face, n]) => [face, n - (progress.acc[face] ?? 0)]))));
  });
  return states;
}

/** `states` is the end of `sent`, some of it made since. */
export function statesLeft(sent: readonly CubeState[], states: readonly CubeState[]): boolean {
  const from = sent.length - states.length;
  // The first is where the cube is now: in the middle of a step it is not the plan's own.
  return from >= 0 && states.every((state, i) => i === 0 || stateEquals(state, sent[from + i]));
}

/** The cube found in `state`: on the route, the guide goes on from there; elsewhere it is worked out again. */
function foundAt(session: CubeSolveSession, state: CubeState): CubeSolveSession {
  const { route, phase, progress } = session;
  if (phase !== 'scramble' || !route || stateEquals(state, session.target)) return cubeSolveResync(session, state);
  for (let step = progress.step; step < route.plan.steps.length; step++) {
    const base = applyPlan(route.base, route.plan, step);
    const at = { step, acc: {}, wrong: [] };
    if (stateEquals(base, state)) return { ...session, state, progress: at };
    const faces = Object.entries(route.plan.steps[step].turns) as Turns;
    for (const [face, whole] of faces) for (const amount of [1, 2, 3] as const) {
      // All of a step is the next one begun.
      if (faces.length === 1 && amount === whole) continue;
      const partly = { ...at, acc: { [face]: amount } };
      if (stateEquals(expectedState(route.base, route.plan, partly), state)) return { ...session, state, progress: partly };
    }
  }
  return cubeSolveResync(session, state);
}

/** The guide after what the camera saw on a frame; null while no solved cube was seen. */
export function followGuide(session: CubeSolveSession | null, cube: LiveCube, scramble: string, holding: Frame): CubeSolveSession | null {
  if (!cube.facelets) return null;
  const state = cubeStateOf(cube.facelets);
  if (!state) return session;
  if (!session) return startCubeSolve(scramble, holding, state);
  if (cube.found) return stateEquals(state, SOLVED) ? startCubeSolve(scramble, holding, state) : foundAt(session, state);
  let next = session;
  const turns = cube.turns.map(({ turn }) => turn);
  for (let k = 0; k < turns.length; k++) {
    // Two opposite faces turned at once are told in either order: the one asked for comes first.
    const asked = next.route?.plan.steps[next.progress.step]?.turns, [a, b] = [turns[k], turns[k + 1]].map((turn) => (turn === undefined ? null : turnFace(turn)));
    if (asked && a !== null && b !== null && Math.abs(a - b) === 3 && !asked[FACELET_FACES[a]] && asked[FACELET_FACES[b]]) [turns[k], turns[k + 1]] = [turns[k + 1], turns[k]];
    const turn = turns[k];
    const face = FACELET_FACES[turnFace(turn)], quarters = turnQuarters(turn);
    for (let i = 0; i < (quarters === 2 ? 2 : 1); i++) {
      const amount = quarters === 3 ? 3 : 1, after = applyTurn(next.state, face, amount);
      // Not the solve's first turn: the reader says when that is made.
      next = next.phase === 'scramble' ? cubeSolveTurn(next, { face, amount, cubeTime: 0, state: after }).session : restartCubeSolve(next, after);
    }
  }
  return stateEquals(next.state, state) ? next : cubeSolveResync(next, state);
}
