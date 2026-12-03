// Prototype (practice-result-variants): one practice attempt as moves to
// step through on a 3D cube, with when each was made. A smart cube's turns
// give each move its own time; without one, the algorithm's moves are only
// spread over the time measured (`timed` false), which the screens say.

import { invertAlg, tokenizeAlg } from '@/lib/invert-alg';
import { rotationNeutral } from '@/lib/cube-rotation';
import { applyTurn, SOLVED, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { holdingFrame, userNotation, type CubeHolding, type Frame } from '@/lib/smart-cube/holding';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import { readTurns } from '@/lib/smart-cube/slice-moves';
import { solveFrame } from '@/lib/smart-cube/solve-record';

export interface PracticeCubeSolve {
  holding: CubeHolding;
  /** The setup shown for the attempt. */
  scramble: string;
  turns: readonly { face: Face; amount: 1 | 3; cubeTime: number }[];
  recognitionMs: number | null;
  executionMs: number;
}

export interface PracticeMove {
  /** As the algorithm writes it (a smart cube's move matched to it), else as read. */
  move: string;
  /** What the cube plays for it, from the frame before (a rotation the algorithm makes first leads it); the move when absent. */
  play?: string;
  /** When it was made on the attempt's clock (ms from the first turn); spread evenly when not timed. */
  t: number;
  /** Time since the move before ended (since the first turn began for the first). */
  dt: number;
  /** Not in the algorithm (an extra AUF, a turn undone...). */
  extra: boolean;
}

export interface PracticeReplay {
  /** The case, then the cube after each move. */
  points: { state: CubeState; frame: Frame }[];
  moves: PracticeMove[];
  /** Each move's time was measured (a smart cube). */
  timed: boolean;
  recognitionMs: number | null;
  /** The time recorded. */
  totalMs: number;
  /** The algorithm's moves, those not made (or made otherwise) marked. */
  expected: { move: string; missed: boolean }[];
}

/** An algorithm's moves one by one: a bracketed group's moves each on their own, a repeated one ((R U R' U')2) as many times. */
export const algorithmMoves = (solution: string) => tokenizeAlg(solution).flatMap((token) => {
  const repeat = token.match(/^\((.*)\)(\d+)$/);
  const moves = (repeat ? repeat[1] : token).replace(/[()]/g, ' ').split(/\s+/).filter(Boolean);
  return repeat ? Array.from({ length: Math.min(8, Number(repeat[2])) }, () => moves).flat() : moves;
});

/** Which of `a` and `b` line up (longest common subsequence, `same` the match): for each of `a`, its match in `b` or -1. */
function lineUp(a: readonly string[], b: readonly string[], same: (x: string, y: string) => boolean = (x, y) => x === y): number[] {
  const n = a.length;
  const m = b.length;
  const len = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) len[i][j] = same(a[i], b[j]) ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  }
  const pair = new Array<number>(n).fill(-1);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (same(a[i], b[j])) pair[i++] = j++;
    else if (len[i + 1][j] >= len[i][j + 1]) i++;
    else j++;
  }
  return pair;
}

/**
 * A move's quarter turns of each cube face, in one order: what it does to
 * the cube whatever its notation or the hand's rotations. R is "R+", R' is
 * "R-", and R2 is "R*" twice, either way round (sameQuarter), so a half turn
 * read in two moves or made the other way still lines up.
 */
function faceTurns(turns: Partial<Record<Face, number>>): string[] {
  return (Object.entries(turns) as [Face, number][])
    .map(([face, amount]) => [face, ((amount % 4) + 4) % 4] as const)
    .filter(([, amount]) => amount !== 0)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .flatMap(([face, amount]) => (amount === 2 ? [`${face}*`, `${face}*`] : [`${face}${amount === 1 ? '+' : '-'}`]));
}
const sameQuarter = (x: string, y: string) => x === y || (x[0] === y[0] && (x[1] === '*' || y[1] === '*'));
/** Quarter turns as a move's notation, held in `frame`: R+ R+ as R2. */
function quarterNotation(atoms: readonly string[], frame: Frame): string {
  const by = new Map<string, number>();
  for (const a of atoms) by.set(a[0], (by.get(a[0]) ?? 0) + (a[1] === '-' ? 3 : 1));
  return [...by].filter(([, n]) => n % 4).map(([face, n]) => userNotation(frame, face as Face, (n % 4) as 1 | 2 | 3)).join(' ');
}

/** The attempt, or null when its moves cannot be followed. */
export function practiceReplay({ holding, solution, seconds, recognitionMs, cube }: {
  holding: CubeHolding;
  /** The algorithm as practised (its AUF included). */
  solution: string;
  seconds: number;
  recognitionMs: number | null;
  cube?: PracticeCubeSolve | null;
}): PracticeReplay | null {
  const algorithm = algorithmMoves(solution);
  if (cube && cube.turns.length > 0) {
    const plan = planSetup(cube.scramble, cube.holding);
    if (!plan) return null;
    const t0 = cube.turns[0].cubeTime;
    const turns = cube.turns.map((turn) => ({ face: turn.face, amount: turn.amount, t: turn.cubeTime - t0 }));
    const frame = solveFrame(cube.holding, cube.scramble);
    const read = readTurns(turns, frame);
    let state = applyPlan(SOLVED, plan);
    const points = [{ state, frame }];
    let done = -1;
    for (const move of read.moves) {
      for (const turn of turns.slice(done + 1, move.end + 1)) state = applyTurn(state, turn.face, turn.amount);
      done = move.end;
      points.push({ state, frame: move.frame });
    }
    // The moves made against the algorithm's, by what each does to each face of the cube (a smart
    // cube reports face turns, not the hand's rotations, and reads two opposite faces turned at
    // once as a slice): lined up face turn by face turn, so U' D read as E' is still the
    // algorithm's. A move made that is the algorithm's is named and held as the algorithm has it.
    const algorithmPlan = planSetup(algorithm.join(' '), frame);
    const steps = algorithmPlan?.steps ?? [];
    // Each move made as its quarter turns in the order reported (a turn and its undoing dropped).
    const madeAtoms = read.moves.map((m, i) => {
      const kept: string[] = [];
      for (const turn of turns.slice(i === 0 ? 0 : read.moves[i - 1].end + 1, m.end + 1)) {
        const atom = `${turn.face}${turn.amount === 1 ? '+' : '-'}`;
        const top = kept[kept.length - 1];
        if (top && top[0] === atom[0] && top[1] !== atom[1]) kept.pop();
        else kept.push(atom);
      }
      return kept;
    });
    // Steps that turn one face each, one after another on the same face (an AUF before a U), are
    // one turn on the cube: they are lined up as one group.
    const groups: number[][] = [];
    steps.forEach((step, j) => {
      const faces = Object.keys(step.turns);
      const before = groups[groups.length - 1];
      const last = before && steps[before[before.length - 1]];
      if (last && faces.length === 1 && Object.keys(last.turns).length === 1 && Object.keys(last.turns)[0] === faces[0]) before.push(j);
      else groups.push([j]);
    });
    const stepAtoms = groups.map((group) => faceTurns(group.reduce<Partial<Record<Face, number>>>((acc, j) => {
      for (const [face, amount] of Object.entries(steps[j].turns) as [Face, number][]) acc[face] = (acc[face] ?? 0) + amount;
      return acc;
    }, {})));
    const flatStep = stepAtoms.flatMap((atoms, j) => atoms.map((atom) => ({ atom, step: j })));
    const steady = flatStep.map((a) => a.atom);
    const score = (made: readonly string[][]) => lineUp(made.flat(), steady, sameQuarter).filter((j) => j >= 0).length;
    // Two faces reported at once (a slice) may come in either order: each move's quarters in the
    // order reported, by face, or the other way round, whichever lines up best.
    let best = score(madeAtoms);
    madeAtoms.forEach((atoms, i) => {
      if (atoms.length < 2) return;
      for (const order of [[...atoms].sort(), [...atoms].sort().reverse(), [...atoms].reverse()]) {
        const tried = score(madeAtoms.map((a, k) => (k === i ? order : a)));
        if (tried > best) { best = tried; madeAtoms[i] = order; }
      }
    });
    const flatMade = madeAtoms.flatMap((atoms, i) => atoms.map((atom) => ({ atom, move: i })));
    const pair = lineUp(flatMade.map((a) => a.atom), steady, sameQuarter);
    const groupDone = groups.map((_, j) => flatStep.every((a, k) => a.step !== j || pair.includes(k)));
    const expected = algorithm.map((move, i) => ({ move, missed: groups.some((group, j) => !groupDone[j] && group.some((s) => steps[s].token === i)) }));
    /** The frame after a group, as the algorithm holds the cube. */
    const after = (j: number) => {
      const next = groups[j + 1];
      return next ? steps[next[0]].leadFrame : algorithmPlan!.finalFrame;
    };
    let held = frame;
    let at = 0;
    const moves = read.moves.map((m, i) => {
      const t = turns[m.end].t;
      const before = i === 0 ? 0 : turns[read.moves[i - 1].end].t;
      const atoms = madeAtoms[i];
      const matched = atoms.map((_, k) => pair[at + k]);
      at += atoms.length;
      const name = (frameNow: Frame) => quarterNotation(atoms, frameNow) || m.move;
      const dt = t - before;
      if (algorithmPlan && atoms.length > 0 && matched.every((k) => k >= 0)) {
        const owned = [...new Set(matched.map((k) => flatStep[k].step))].sort((a, b) => a - b);
        const whole = owned.every((j) => stepAtoms[j].length === matched.filter((k) => flatStep[k].step === j).length);
        const last = owned[owned.length - 1];
        if (whole) {
          // One group or more, each made whole here: named as the algorithm writes them.
          const parts = owned.flatMap((j) => groups[j]);
          const label = parts.map((j) => algorithmPlan.tokens[steps[j].token]).join(' ');
          const play = parts.map((j) => steps[j].moves).join(' ');
          held = after(last);
          points[i + 1].frame = held;
          return { move: label, ...(play !== label ? { play } : {}), t, dt, extra: false };
        }
        // Part of a group (a slice made one face at a time): its face turns as held; the last part ends it.
        const named = name(held);
        if (groupDone[last] && matched.every((k) => flatStep[k].step === last) && pair.lastIndexOf(flatStep.findLastIndex((a) => a.step === last)) < at) held = after(last);
        points[i + 1].frame = held;
        return { move: named, t, dt, extra: false };
      }
      // Not in the algorithm: its face turns as held now.
      points[i + 1].frame = held;
      return { move: name(held), t, dt, extra: true };
    });
    return { points, moves, timed: true, recognitionMs: cube.recognitionMs, totalMs: cube.executionMs, expected };
  }
  // Without a cube: the algorithm from its case, spread over the time.
  let frame = holdingFrame(holding);
  const setup = planSetup(invertAlg(rotationNeutral(solution)), frame);
  if (!setup) return null;
  let state = applyPlan(SOLVED, setup);
  frame = setup.finalFrame;
  const points = [{ state, frame }];
  for (const move of algorithm) {
    const step = planSetup(move, frame);
    if (!step) return null;
    state = applyPlan(state, step);
    frame = step.finalFrame;
    points.push({ state, frame });
  }
  const totalMs = seconds * 1000;
  const n = algorithm.length;
  const moves = algorithm.map((move, i) => {
    const t = n <= 1 ? totalMs : (totalMs * i) / (n - 1);
    return { move, t, dt: i === 0 ? 0 : totalMs / (n - 1), extra: false };
  });
  return { points, moves, timed: false, recognitionMs, totalMs, expected: algorithm.map((move) => ({ move, missed: false })) };
}

/**
 * A plausible smart cube attempt of `solution` from `setup` (the preview's
 * examples): quarter turns as a cube reports them, at a pace that varies,
 * with pauses where a hand would regrip; `extra` adds moves after it.
 */
export function exampleCubeSolve({ holding, setup, solution, recognitionMs, pace, extra = '' }: {
  holding: CubeHolding;
  setup: string;
  solution: string;
  recognitionMs: number;
  /** ms per move, then pauses (ms) before the moves at these indexes. */
  pace: { move: number; pauses: Record<number, number> };
  extra?: string;
}): PracticeCubeSolve | null {
  const frame = solveFrame(holding, setup);
  const plan = planSetup(`${solution} ${extra}`.trim(), frame);
  if (!plan) return null;
  let rnd = 7;
  const jitter = () => {
    rnd = (rnd * 9301 + 49297) % 233280;
    return rnd / 233280 - 0.5;
  };
  const turns: { face: Face; amount: 1 | 3; cubeTime: number }[] = [];
  let t = 10_000;
  plan.steps.forEach((step, i) => {
    t += i === 0 ? 0 : pace.move * (1 + 0.45 * jitter()) + (pace.pauses[i] ?? 0);
    // A hand turns one move after another: never before the last quarter reported.
    if (turns.length) t = Math.max(t, turns[turns.length - 1].cubeTime + 25);
    // Each quarter of every face in the step, in time order: a slice's second face 12 ms after its first, a half turn's second quarter 55 ms on.
    const faces = Object.entries(step.turns) as [Face, number][];
    for (let q = 0; q < 2; q++) {
      faces.forEach(([face, amount], f) => {
        if (q === 1 && amount !== 2) return;
        // A slice's half turn as a hand makes it: its two faces turned opposite ways (M2 as R L', twice).
        const quarter: 1 | 3 = amount === 3 || (amount === 2 && faces.length === 2 && f === 1) ? 3 : 1;
        turns.push({ face, amount: quarter, cubeTime: Math.round(t + f * 12 + q * 55) });
      });
    }
  });
  const executionMs = turns[turns.length - 1].cubeTime - turns[0].cubeTime;
  return { holding, scramble: setup, turns, recognitionMs, executionMs };
}

/** Each move's pause: time before it over 1.4 times the attempt's usual (the median), ms; none when not timed. */
export function movePauses(replay: PracticeReplay): number[] {
  const sorted = replay.moves.slice(1).map((m) => m.dt).sort((a, b) => a - b);
  const usual = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  return replay.moves.map((m, i) => (replay.timed && i > 0 ? Math.max(0, m.dt - usual * 1.4) : 0));
}

/** A pause's size: 0 none, 1 from 0.15 s over the usual, 2 from 0.3 s. */
export const pauseLevel = (pause: number): 0 | 1 | 2 => (pause >= 300 ? 2 : pause >= 150 ? 1 : 0);
