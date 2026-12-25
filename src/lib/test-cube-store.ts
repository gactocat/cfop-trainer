// The test cube's controls: connecting it, turning it from keys and buttons,
// running a sequence of moves one by one, and solving it with CFOP as a
// person would (the solve worked out in the scramble worker, cfop-solver.ts,
// then made at a set pace). The cube (test-cube.ts) is connected through
// smart-cube-store like a real one; this keeps the grip (how it is held after
// rotations) and the sequence running.

import { FACES, stateEquals, type Face } from '@/lib/smart-cube/cube-state';
import { colourFace, FACE_COLOUR, holdingFrame, turnedDown, type CubeColour, type Frame } from '@/lib/smart-cube/holding';
import { TEST_CUBE_MAC, TEST_CUBE_NAME, TestCube, testCubeTurns, type TestCubeFault, type TestCubeTurn } from '@/lib/smart-cube/test-cube';
import { connectVirtual, getSnapshot as getCubeSnapshot } from '@/lib/smart-cube-store';
import { getSolveContext, type TestCubeHint } from '@/lib/test-cube-hints';
import { getSnapshot as getSettings } from '@/lib/smart-cube-settings-store';
import { getSnapshot as getOllRecords } from '@/lib/oll-storage';
import { getSnapshot as getPllRecords } from '@/lib/storage';
import { cfopLevel } from '@/lib/solve/cfop-split';
import { findCfopSolve, findRouxSolve } from '@/lib/solve/scramble-client';
import { paceSolution } from '@/lib/solver/cfop-solver';
import { paceRoux } from '@/lib/solver/roux-solver';
import type { TestCubePace } from '@/lib/test-cube-pace-store';

export interface TestCubeRun {
  done: number;
  total: number;
}

export interface TestCubeSnapshot {
  /** The sequence being run, or null. */
  run: TestCubeRun | null;
  /** Held differently from the chosen holding after a rotation. */
  rotated: boolean;
  /** A CFOP solve is being worked out. */
  solving: boolean;
  /** The last CFOP solve asked for could not be made (an illegal state); cleared after a while. */
  unsolvable: boolean;
}

/** The half of a half turn waits this long at most, as a hand turns it. */
const HALF_TURN_MS = 60;
/** A slice's second face comes this long after its first, as a real cube reports them. */
const SLICE_LAG_MS = 12;

let cube: TestCube | null = null;
let grip: Frame | null = null;
let runTimer: ReturnType<typeof setTimeout> | null = null;
let snapshot: TestCubeSnapshot = { run: null, rotated: false, solving: false, unsolvable: false };
const listeners = new Set<() => void>();
const SERVER: TestCubeSnapshot = { run: null, rotated: false, solving: false, unsolvable: false };

function update(patch: Partial<TestCubeSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((l) => l());
}

export const getSnapshot = () => snapshot;
export const getServerSnapshot = () => SERVER;
export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// A practice's own holding (its list's top) while one is on screen, else the Practice orientation.
const holding = () => getSettings().holding;
const homeFrame = () => {
  const context = getSolveContext();
  return context && context.until !== 'solved' && context.until !== 'cross' ? context.frame : holdingFrame(holding());
};
const currentGrip = () => grip ?? homeFrame();
const active = () => cube !== null && cube.connected && getCubeSnapshot().virtual;

/** Connect a new test cube (solved), in place of any cube connected. */
export async function connectTestCube() {
  stopRun();
  const next = new TestCube();
  cube = next;
  grip = null;
  update({ rotated: false });
  await connectVirtual(TEST_CUBE_NAME, TEST_CUBE_MAC, (handlers) => next.open(handlers));
}

/** Make the test cube's link misbehave as a real cube's can (see TestCubeFault), for checks. */
export function faultTestCube(kind: TestCubeFault, on = true): boolean {
  // Off works while the page reconnects too (the link is down then).
  if (on ? !active() : !cube || !getCubeSnapshot().virtual) return false;
  cube!.fault(kind, on);
  return true;
}

/** Make `alg` at once, in the user's notation from the current grip. False when it cannot be read. */
export function turnTestCube(alg: string): boolean {
  if (!active()) return false;
  const planned = testCubeTurns(alg, currentGrip());
  if (!planned) return false;
  for (const [face, amount] of planned.turns) cube!.turn(face, amount);
  setGrip(planned.frame);
  return true;
}

function setGrip(frame: Frame) {
  grip = frame;
  const home = homeFrame();
  update({ rotated: (Object.keys(home) as Face[]).some((f) => home[f] !== frame[f]) });
}

/** Hold the cube the chosen way again. */
export function resetGrip() {
  grip = null;
  update({ rotated: false });
}

/** Run `alg` one move every `gapMs`. False when it cannot be read. */
export function runTestCube(alg: string, gapMs: number): boolean {
  if (!active()) return false;
  const planned = testCubeTurns(alg, currentGrip());
  if (!planned) return false;
  runTurns(planned.turns, planned.frame, gapMs);
  return true;
}

/** Run moves the screen offers (see test-cube-hints.ts). False when they cannot be read. */
export function runTestCubeHint(hint: TestCubeHint, gapMs: number): boolean {
  if (!active()) return false;
  if (hint.turns) {
    runTurns(hint.turns, hint.frame ?? currentGrip(), gapMs);
    return true;
  }
  const planned = testCubeTurns(hint.alg, hint.grip ?? currentGrip());
  if (!planned) return false;
  runTurns(planned.turns, hint.grip ?? planned.frame, gapMs);
  return true;
}

/** Each turn with the wait before it: `gapMs` between moves, a half turn's second quarter and a slice's second face sooner. */
function evenly(turns: readonly TestCubeTurn[], gapMs: number): { turn: TestCubeTurn; waitMs: number }[] {
  return turns.map((turn, i) => {
    if (i === 0) return { turn, waitMs: 0 };
    const [face, amount, together] = turn;
    const before = turns[i - 1];
    const halfTurn = before[0] === face && before[1] === amount && turns[i - 2]?.[0] !== face;
    return { turn, waitMs: together ? SLICE_LAG_MS : halfTurn ? Math.min(gapMs, HALF_TURN_MS) : gapMs };
  });
}

function runTurns(turns: readonly TestCubeTurn[], frameAfter: Frame, gapMs: number) {
  setGrip(frameAfter);
  runSchedule(evenly(turns, gapMs));
}

/**
 * Make each turn after its wait, the waits counted from the start so a
 * timer's lateness does not add up over the run (the pace stays as set).
 */
function runSchedule(schedule: readonly { turn: TestCubeTurn; waitMs: number }[]) {
  stopRun();
  let i = 0;
  let due = performance.now();
  const next = () => {
    due += schedule[i]?.waitMs ?? 0;
    runTimer = setTimeout(step, Math.max(0, due - performance.now()));
  };
  update({ run: { done: 0, total: schedule.length } });
  const step = () => {
    if (!active() || i >= schedule.length) {
      runTimer = null;
      update({ run: null });
      return;
    }
    const [face, amount] = schedule[i].turn;
    cube!.turn(face, amount);
    i++;
    update({ run: { done: i, total: schedule.length } });
    next();
  };
  // The first turn waits too when asked (a solve's first recognition).
  if (schedule[0]?.waitMs) next();
  else step();
}

export type CfopCross = CubeColour | 'auto';
let unsolvableTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Solve the cube with CFOP as a person would, from where it is: the cross
 * (of `cross`; auto: the cross the cube has furthest along, else the
 * screen's colour, on a solve page the top of the scramble orientation,
 * which goes to the bottom to solve), the pairs, OLL and PLL with the
 * starred algorithms, made at each stage's `pace` (with `pace.human`, uneven
 * and with wasted moves; with `pace.method`, the first two
 * layers a layer at a time, or the whole solve with Roux, `cross` the bottom colour). It stops where the screen's timer does (a solve page's goal, a practice's) and holds the
 * cube as the screen's holding turned over to put the cross at the bottom.
 */
export async function solveTestCubeWithCfop(cross: CfopCross, pace: TestCubePace): Promise<void> {
  if (!active() || snapshot.solving) return;
  stopRun();
  const start = cube!.state;
  const context = getSolveContext() ?? { until: 'solved', frame: holdingFrame('white-green'), cross: 'white' };
  const preferred = colourFace(context.cross);
  const face = cross !== 'auto' ? colourFace(cross)
    : FACES.reduce((best, f) => (cfopLevel(start, f) > cfopLevel(start, best) ? f : best), preferred);
  const frame = turnedDown(context.frame, FACE_COLOUR[face]).frame;
  const starred = <R extends { isStarred: boolean; algorithm: string }, K extends string>(records: readonly R[], key: (r: R) => K) =>
    Object.fromEntries(records.filter((r) => r.isStarred).map((r) => [key(r), r.algorithm])) as Partial<Record<K, string>>;
  update({ solving: true, unsolvable: false });
  let schedule;
  try {
    // Roux is a whole solve; a part of CFOP on its own, or a practice, has none.
    schedule = pace.method === 'roux' && context.until === 'solved'
      ? await findRouxSolve({ state: start, bottom: face }).then((solution) => solution && paceRoux(solution, pace, Math.random, pace.human))
      : await findCfopSolve({
      state: start, cross: face, frame,
      until: context.until,
      starred: { oll: starred(getOllRecords(), (r) => r.ollId), pll: starred(getPllRecords(), (r) => r.pllId) },
      human: pace.human,
      method: pace.method === 'roux' ? 'f2l' : pace.method,
    }).then((solution) => solution && paceSolution(start, solution, pace, Math.random, pace.human));
  } catch {
    schedule = null;
  }
  update({ solving: false });
  // The cube turned meanwhile: the solve no longer fits it.
  if (!active() || !stateEquals(cube!.state, start)) return;
  if (!schedule) {
    if (unsolvableTimer) clearTimeout(unsolvableTimer);
    update({ unsolvable: true });
    unsolvableTimer = setTimeout(() => update({ unsolvable: false }), 4000);
    return;
  }
  runSchedule(schedule);
}

export function stopRun() {
  if (runTimer) clearTimeout(runTimer);
  runTimer = null;
  if (snapshot.run) update({ run: null });
}
