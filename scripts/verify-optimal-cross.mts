// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-optimal-cross.mts
//
// The cross solve's shortest crosses (lib/solver/optimal-cross.ts): on random
// states held every way, each sequence as written (its rotation first) makes
// its colour's cross at the bottom, makes no cross before its end, is as
// short as that colour's cross can be (checked against a plain search on a
// sample), is at most 8 moves, and the list is shortest first, the first of
// the fewest moves of any colour; the colour already at the bottom needs no
// rotation, another the fewest. Then cross solves recorded by a cube from
// each shortest cross: the replay starts held as the solve was (the cross at
// the bottom, no rotation played), and the crosses written from it lead
// with no rotation for the colour the solve made. And how long it takes.
import assert from 'node:assert/strict';
import { applyTurn, FACES, SOLVED, stateEquals, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { colourFace, colourFrame, CUBE_COLOURS, fitsTop, frameColours, turnedDown, type Frame } from '@/lib/smart-cube/holding';
import { modeCubeSolve, recordReplay } from '@/lib/solve/mode-record';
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
    ok(cross.rotation === turnedDown(frame, cross.colour).rotation, 'the fewest rotations');
    ok((cross.rotation === '') === (frame.D === face), 'no rotation only for the colour at the bottom');
    if (n < 60) ok(plainDistance(state, face) === cross.moves.length, `shortest by a plain search: ${written}`);
  }
}
// Cross solves recorded by a cube: each of a scramble's shortest crosses turned as the solve.
const FACE_NAMES = 'UDRLFB';
let recorded = 0;
for (let n = 0; n < 300; n++) {
  const words: string[] = [];
  while (words.length < 20) {
    const face = FACE_NAMES[Math.floor(random() * 6)];
    if (words.length && words[words.length - 1][0] === face) continue;
    words.push(face + ['', '2', "'"][Math.floor(random() * 3)]);
  }
  const scramble = words.join(' ');
  const scrambleFrame = FRAMES[Math.floor(random() * FRAMES.length)];
  const plan = planSetup(scramble, scrambleFrame)!;
  const start = applyPlan(SOLVED, plan);
  if (goalWithinOneTurn(CROSS_GOAL, start)) continue;
  for (const cross of optimalCrosses(start, plan.finalFrame)) {
    let state = start;
    let time = 0;
    const turns = cross.turns.flatMap((turn) => (turn.amount === 2 ? [1, 1] as const : [turn.amount as 1 | 3]).map((amount) => {
      state = applyTurn(state, turn.face, amount);
      return { face: turn.face, amount, cubeTime: (time += 150), state };
    }));
    const record = modeCubeSolve('cross', { scramble, scrambleHolding: frameColours(scrambleFrame), start, turns });
    const replay = recordReplay(record);
    ok(!!replay, `replays: ${scramble}`);
    const first = replay!.points[0];
    const down = colourFace(record.crossColour!);
    ok(stateEquals(first.state, start), 'starts on the scrambled cube');
    ok(first.frame.D === down, `held with the ${record.crossColour} cross at the bottom from the start`);
    ok(replay!.moves.every((m) => !/(^|\s)[xyz]/.test(m.move)), 'no rotation played');
    ok(replay!.points.every((p) => p.frame.D === down), 'held so throughout');
    const end = replay!.points[replay!.points.length - 1];
    ok(crossSolved(end.state, end.frame.D), 'ends with the cross at the bottom');
    for (const again of optimalCrosses(start, first.frame)) {
      const rotation = turnedDown(first.frame, again.colour).rotation;
      ok(again.rotation === rotation, 'written from the replay\'s holding');
      if (again.colour === record.crossColour) ok(again.rotation === '', `no rotation for the ${again.colour} cross the solve made`);
      const written = [again.rotation, ...again.moves].filter(Boolean).join(' ');
      const p = planSetup(written, first.frame)!;
      ok(p.finalFrame.D === colourFace(again.colour) && crossSolved(applyPlan(start, p), colourFace(again.colour)), `${written} from the replay's cube`);
    }
    recorded++;
  }
}

const histogram = lengths.reduce<Record<number, number>>((h, d) => ({ ...h, [d]: (h[d] ?? 0) + 1 }), {});
console.log(`tables ${tablesMs.toFixed(0)} ms; ${COUNT} states, ${(solveMs / COUNT).toFixed(2)} ms each on average, worst ${worst.toFixed(1)} ms`);
console.log(`shortest of any colour: ${JSON.stringify(histogram)}; ${rotated} of ${COUNT * 3} turned over first`);
console.log(`${recorded} cross solves recorded from them replayed held as solved`);
console.log(`${checks} checks passed`);
