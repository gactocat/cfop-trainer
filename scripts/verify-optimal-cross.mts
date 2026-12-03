// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-optimal-cross.mts
//
// The cross solve's shortest crosses (lib/solver/optimal-cross.ts): on random
// states held every way, each sequence as written (its rotation first) makes
// its colour's cross at the bottom, makes no cross before its end, is as
// short as that colour's cross can be (checked against a plain search on a
// sample), is at most 8 moves, and the list is shortest first, the first of
// the fewest moves of any colour; and how long it takes.
import assert from 'node:assert/strict';
import { applyTurn, FACES, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { colourFace, colourFrame, CUBE_COLOURS, fitsTop, type Frame } from '@/lib/smart-cube/holding';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import { goalWithinOneTurn, CROSS_GOAL, crossSolved } from '@/lib/solve/solve-goal';
import { crossDistances, crossTables, optimalCrosses } from '@/lib/solver/optimal-cross';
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

const FRAMES: Frame[] = CUBE_COLOURS.flatMap((top) => CUBE_COLOURS.filter((front) => fitsTop(top, front)).map((front) => colourFrame({ top, front })!));
ok(FRAMES.length === 24, 'every holding');

/** The fewest moves to the cross on `face`, by a plain iterative-deepening search over the whole cube. */
function plainDistance(state: CubeState, face: Face): number {
  const search = (s: CubeState, togo: number, last: Face | null): boolean => {
    if (crossSolved(s, face)) return true;
    if (togo === 0) return false;
    for (const f of FACES) {
      if (f === last) continue;
      for (const amount of [1, 2, 3]) if (search(applyTurn(s, f, amount), togo - 1, f)) return true;
    }
    return false;
  };
  for (let d = 0; ; d++) if (search(state, d, null)) return d;
}

const t0 = performance.now();
crossTables();
const tablesMs = performance.now() - t0;

const random = seeded(7);
const COUNT = 1000;
let solveMs = 0;
let worst = 0;
let rotated = 0;
const lengths: number[] = [];
for (let n = 0; n < COUNT; n++) {
  let state: CubeState;
  do state = randomCubeState(random); while (goalWithinOneTurn(CROSS_GOAL, state));
  const frame = FRAMES[Math.floor(random() * FRAMES.length)];
  const start = performance.now();
  const crosses = optimalCrosses(state, frame);
  const ms = performance.now() - start;
  solveMs += ms;
  worst = Math.max(worst, ms);
  const distances = crossDistances(state);
  const best = Math.min(...distances);
  ok(crosses.length === 3, `three crosses (${crosses.length})`);
  ok(crosses[0].moves.length === best, 'the first is the shortest of any colour');
  lengths.push(best);
  for (let i = 1; i < crosses.length; i++) ok(crosses[i].moves.length >= crosses[i - 1].moves.length, 'shortest first');
  ok(new Set(crosses.map((c) => `${c.rotation} ${c.moves.join(' ')}`)).size === crosses.length, 'no sequence twice');
  for (const cross of crosses) {
    const face = colourFace(cross.colour);
    const written = [cross.rotation, ...cross.moves].filter(Boolean).join(' ');
    if (cross.rotation) rotated++;
    const plan = planSetup(written, frame);
    ok(!!plan, `readable: ${written}`);
    ok(plan!.finalFrame.D === face, `${cross.colour} at the bottom after ${written}`);
    ok(plan!.steps.length === cross.moves.length, 'one step a move');
    for (let k = 0; k < plan!.steps.length; k++) {
      const s = applyPlan(state, plan!, k + 1);
      const any = FACES.some((f) => crossSolved(s, f));
      if (k + 1 < plan!.steps.length) ok(!any, `no cross before the end of ${written}`);
      else ok(crossSolved(s, face), `${cross.colour} cross made by ${written}`);
    }
    ok(cross.moves.length === distances[FACES.indexOf(face)], 'the fewest moves for its colour');
    ok(cross.moves.length <= 8, 'at most 8 moves');
    if (n < 60) ok(plainDistance(state, face) === cross.moves.length, `shortest by a plain search: ${written}`);
  }
}
const histogram = lengths.reduce<Record<number, number>>((h, d) => ({ ...h, [d]: (h[d] ?? 0) + 1 }), {});
console.log(`tables ${tablesMs.toFixed(0)} ms; ${COUNT} states, ${(solveMs / COUNT).toFixed(2)} ms each on average, worst ${worst.toFixed(1)} ms`);
console.log(`shortest of any colour: ${JSON.stringify(histogram)}; ${rotated} of ${COUNT * 3} turned over first`);
console.log(`${checks} checks passed`);
