// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-optimal-f2l.mts
//
// One F2L pair's shortest moves (lib/solver/optimal-f2l.ts): on random
// states with the cross and 0 to 3 pairs in place, held every way with the
// cross at the bottom, each sequence as written (its turn about the vertical
// first) puts the target pair in and keeps the cross and the pairs, never
// turns the cube over, is as short as any (checked against a plain search of
// the whole cube on states a few moves from the goal), and the list is
// easiest first. Then how long it takes, the last pair (three kept) most.
import assert from 'node:assert/strict';
import { applyTurn, FACES, SOLVED, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { colourFace, colourFrame, CUBE_COLOURS, FACE_COLOUR, fitsTop, turnedDown, type Frame } from '@/lib/smart-cube/holding';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import { slotPieces } from '@/lib/solve/cfop-split';
import { optimalPairs } from '@/lib/solver/optimal-f2l';
import { crossDistances } from '@/lib/solver/optimal-cross';
import { stageOptimal } from '@/lib/solver/stage-optimal';
import { randomCubeState } from '@/lib/solver/two-phase';

let checks = 0;
const ok = (condition: boolean, message: string) => { assert.ok(condition, message); checks++; };

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = seeded(11);
const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)];
function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
const parity = (p: readonly number[]) => {
  let n = 0;
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) if (p[i] > p[j]) n++;
  return n % 2;
};

/** A random state with these corners and edges in place, the rest anywhere (a legal cube). */
function randomWith(corners: readonly number[], edges: readonly number[]): CubeState {
  const cp = [...SOLVED.cp];
  const co = new Array(8).fill(0);
  const ep = [...SOLVED.ep];
  const eo = new Array(12).fill(0);
  const freeC = cp.filter((c) => !corners.includes(c));
  const freeE = ep.filter((e) => !edges.includes(e));
  const pc = shuffle([...freeC]);
  freeC.forEach((pos, i) => { cp[pos] = pc[i]; co[pos] = Math.floor(random() * 3); });
  const pe = shuffle([...freeE]);
  freeE.forEach((pos, i) => { ep[pos] = pe[i]; eo[pos] = Math.floor(random() * 2); });
  co[freeC[0]] = (3 - (co.reduce((a, b) => a + b, 0) - co[freeC[0]]) % 3) % 3;
  eo[freeE[0]] = (eo.reduce((a, b) => a + b, 0) - eo[freeE[0]]) % 2;
  if (parity(cp) !== parity(ep)) [ep[freeE[0]], ep[freeE[1]]] = [ep[freeE[1]], ep[freeE[0]]];
  return { cp, co, ep, eo };
}

const edgeHome = (s: CubeState, e: number) => s.ep[e] === e && s.eo[e] === 0;
const cornerHome = (s: CubeState, c: number) => s.cp[c] === c && s.co[c] === 0;
const crossSolvedOn = (s: CubeState, face: Face) => slotPieces(face).crossEdges.every((e) => edgeHome(s, e));
function goal(s: CubeState, cross: Face, slots: readonly number[]): boolean {
  const parts = slotPieces(cross);
  return parts.crossEdges.every((e) => edgeHome(s, e)) && slots.every((k) => cornerHome(s, parts.slots[k].corner) && edgeHome(s, parts.slots[k].edge));
}

/** The fewest moves to `goal` by a plain iterative-deepening search over the whole cube, up to `max`. */
function plainDistance(state: CubeState, cross: Face, slots: readonly number[], max: number): number {
  const search = (s: CubeState, togo: number, last: Face | null): boolean => {
    if (goal(s, cross, slots)) return true;
    if (togo === 0) return false;
    for (const f of FACES) {
      if (f === last) continue;
      for (const amount of [1, 2, 3]) if (search(applyTurn(s, f, amount), togo - 1, f)) return true;
    }
    return false;
  };
  for (let d = 0; d <= max; d++) if (search(state, d, null)) return d;
  return Infinity;
}

const FRAMES: Frame[] = CUBE_COLOURS.flatMap((top) => CUBE_COLOURS.filter((front) => fitsTop(top, front)).map((front) => colourFrame({ top, front })!));

interface Case { state: CubeState; frame: Frame; cross: Face; target: number; keep: number[] }
function randomCase(kept: number): Case {
  const frame = pick(FRAMES);
  const cross = frame.D;
  const order = shuffle([0, 1, 2, 3]);
  const keep = order.slice(0, kept);
  const target = order[kept];
  const parts = slotPieces(cross);
  let state: CubeState;
  do {
    state = randomWith(keep.map((k) => parts.slots[k].corner), [...parts.crossEdges, ...keep.map((k) => parts.slots[k].edge)]);
  } while (goal(state, cross, [...keep, target]));
  return { state, frame, cross, target, keep };
}

function checkCase({ state, frame, cross, target, keep }: Case, plainMax = 0) {
  const pairs = optimalPairs(state, frame, cross, target, keep);
  ok(pairs.length > 0, 'found');
  const length = pairs[0].moves.length;
  for (const pair of pairs) {
    const written = [pair.rotation, ...pair.moves].filter(Boolean).join(' ');
    ok(pair.moves.length === length, 'one length');
    ok(['', 'y', "y'", 'y2'].includes(pair.rotation), `a turn about the vertical only: ${written}`);
    const plan = planSetup(written, frame);
    ok(!!plan, `readable: ${written}`);
    ok(plan!.finalFrame.D === cross, 'the cross stays at the bottom');
    ok(plan!.steps.length === pair.moves.length, 'one step a move');
    const end = applyPlan(state, plan!);
    ok(goal(end, cross, [...keep, target]), `${written} puts the pair in, keeping the rest`);
    for (let k = 1; k < plan!.steps.length; k++) ok(!goal(applyPlan(state, plan!, k), cross, [...keep, target]), 'not done before its end');
  }
  ok(new Set(pairs.map((p) => p.turns.map((t) => t.face + t.amount).join(''))).size === pairs.length, 'no sequence twice');
  // Easiest first: fewest turns but R and U, then no rotation about the vertical, then fewest B and D.
  const key = (p: (typeof pairs)[number]) => [p.moves.filter((m) => !/^[RU]/.test(m)).length, /y/.test(p.rotation) ? 1 : 0, p.moves.filter((m) => /^[BD]/.test(m)).length];
  for (let i = 1; i < pairs.length; i++) {
    const [a, b] = [key(pairs[i - 1]), key(pairs[i])];
    const k = a.findIndex((x, j) => x !== b[j]);
    ok(k < 0 || a[k] < b[k], 'easiest first');
  }
  if (plainMax) ok(plainDistance(state, cross, [...keep, target], plainMax) === length, `shortest by a plain search (${length})`);
  return length;
}

// The first, with every table it needs built (three pairs kept: 15 tables).
{
  const start = performance.now();
  checkCase(randomCase(3));
  console.log(`first last pair, its tables built: ${(performance.now() - start).toFixed(0)} ms`);
}

// Shortest, against a plain search: states a few moves from the goal.
for (let n = 0; n < 120; n++) {
  const kept = n % 4;
  const c = randomCase(kept);
  const parts = slotPieces(c.cross);
  const all = [...c.keep, c.target];
  let state = randomWith(all.map((k) => parts.slots[k].corner), [...parts.crossEdges, ...all.map((k) => parts.slots[k].edge)]);
  const depth = 1 + (n % 5);
  let last: Face | null = null;
  for (let k = 0; k < depth; k++) {
    let face: Face;
    do face = pick(FACES); while (face === last);
    last = face;
    state = applyTurn(state, face, 1 + Math.floor(random() * 3));
  }
  if (goal(state, c.cross, all)) continue;
  const length = checkCase({ ...c, state }, 5);
  ok(length <= depth, 'no longer than the moves that made it');
}

// The writing: a back slot's pair is turned to the front first when that is easier.
{
  const frame = turnedDown(colourFrame({ top: 'white', front: 'green' })!, 'white').frame;
  const cross = frame.D;
  const state = planSetup("B U' B'", frame)!;
  const start = applyPlan(SOLVED, state);
  const parts = slotPieces(cross);
  const target = parts.slots.findIndex(({ corner, edge }) => !(start.cp[corner] === corner && start.co[corner] === 0 && start.ep[edge] === edge && start.eo[edge] === 0));
  const [best] = optimalPairs(start, frame, cross, target, [0, 1, 2, 3].filter((k) => k !== target));
  ok(best.moves.length === 3 && best.rotation !== '' && !best.moves.some((m) => /^[BD]/.test(m)), `${best.rotation} ${best.moves.join(' ')} for B U B'`);
  console.log(`B U B' written as: ${best.rotation} ${best.moves.join(' ')} (${FACE_COLOUR[cross]} cross)`);
}

// A solve's cross: one row for each of the six colours, each at its fewest, its own colour first, then shortest first.
for (let n = 0; n < 300; n++) {
  const frame = pick(FRAMES);
  const colour = FACE_COLOUR[frame.D];
  const state = randomCubeState(random);
  const distances = crossDistances(state);
  const distance = (c: string) => distances[FACES.indexOf(colourFace(c as never))];
  for (const ends of [false, true]) {
    const { solutions, fewest } = stageOptimal({ stage: 'cross', state, frame, colour, ends });
    ok(solutions.map((s) => s.colour).sort().join() === [...CUBE_COLOURS].sort().join(), `six colours (${solutions.map((s) => s.colour)})`);
    ok(fewest === distance(colour), 'the fewest of its colour');
    ok(solutions.every((s) => s.moves.length === distance(s.colour!)), 'each colour at its fewest');
    ok(solutions[0].colour === colour, 'its own colour first');
    ok(solutions.every((s, i) => i <= 1 || solutions[i - 1].moves.length < s.moves.length
      || (solutions[i - 1].moves.length === s.moves.length && CUBE_COLOURS.indexOf(solutions[i - 1].colour!) < CUBE_COLOURS.indexOf(s.colour!))), 'the others shortest first, then by colour');
    const used = solutions.find((s) => s.colour === colour)!;
    ok(used.rotation === '', 'its own colour unturned');
    for (const s of solutions) {
      const plan = planSetup([s.rotation, ...s.moves].filter(Boolean).join(' '), frame)!;
      ok(plan.finalFrame.D === s.frame.D && plan.finalFrame.F === s.frame.F, 'held as its frame says');
      ok(crossSolvedOn(applyPlan(state, plan), colourFace(s.colour!)), 'makes its cross');
    }
  }
}

// Random states, timed: each count of pairs kept.
for (const kept of [0, 1, 2, 3]) {
  const COUNT = kept === 3 ? 600 : 300;
  const lengths: Record<number, number> = {};
  let total = 0;
  let worst = 0;
  let worstLength = 0;
  for (let n = 0; n < COUNT; n++) {
    const c = randomCase(kept);
    const start = performance.now();
    const length = checkCase(c);
    const ms = performance.now() - start;
    total += ms;
    if (ms > worst) [worst, worstLength] = [ms, length];
    lengths[length] = (lengths[length] ?? 0) + 1;
  }
  console.log(`${kept} pairs kept: ${COUNT} states, ${(total / COUNT).toFixed(1)} ms each on average, worst ${worst.toFixed(0)} ms (${worstLength} moves); lengths ${JSON.stringify(lengths)}`);
}
console.log(`${checks} checks passed`);
