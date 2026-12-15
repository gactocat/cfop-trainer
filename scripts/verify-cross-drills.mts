// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-cross-drills.mts
//
// The cross drills' readings (lib/drills/cross-drill.ts, docs/drills.md):
// an attempt's turns read as solved, not solved, or made and then broken,
// in the colour wanted or any of a set, its moves counted as a solve's;
// each colour's fewest moves as the result shows them (the stage-optimal
// answer the solve's Optimal Cross shows) are the cross tables' distances,
// for scrambles made as Cross Solve makes them; an X-cross's fewest reaches
// a cross and a pair, no shorter than any slot's own search.
import assert from 'node:assert/strict';
import {
  byColour, coloursOf, countMoves, crossSummary, easiest, fewestByColour, readCrossTurns, shapeDone, type DrillTurn,
} from '@/lib/drills/cross-drill';
import { applyFaceTurns, applyTurn, FACES, SOLVED, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { colourFace, FACE_COLOUR, holdingFrame, type CubeColour } from '@/lib/smart-cube/holding';
import { generateModeScramble } from '@/lib/solve/mode-scramble';
import { slotPieces } from '@/lib/solve/cfop-split';
import { crossDistances, shortestCrosses } from '@/lib/solver/optimal-cross';
import { shortestPairs } from '@/lib/solver/optimal-f2l';
import { stageOptimal } from '@/lib/solver/stage-optimal';

let checks = 0;
const eq = (actual: unknown, expected: unknown, message: string) => { assert.deepEqual(actual, expected, message); checks++; };
const ok = (value: boolean, message: string) => { assert.ok(value, message); checks++; };

// --- Colour sets

eq(coloursOf('one', 'white'), ['white'], 'one colour: the set one');
eq(coloursOf('pair', 'white'), ['white', 'yellow'], 'two: it and its opposite');
eq(coloursOf('pair', 'green'), ['green', 'blue'], 'two from green');
eq(coloursOf('all', 'red').length, 6, 'six');
eq(coloursOf('all', 'red')[0], 'red', 'the set one first');

// --- Reading turns

/** Turns as a cube reports them: quarters, a half turn as two, 100 ms apart. */
function quarters(start: CubeState, moves: readonly { face: Face; amount: number }[], from = 0): DrillTurn[] {
  const out: DrillTurn[] = [];
  let state = start;
  let time = from;
  for (const move of moves) {
    const parts = move.amount === 2 ? [1, 1] : [move.amount];
    for (const amount of parts) {
      state = applyTurn(state, move.face, amount);
      time += 100;
      out.push({ face: move.face, amount, cubeTime: time, state });
    }
  }
  return out;
}

const frame = holdingFrame('white-green');
for (let n = 0; n < 6; n++) {
  const scramble = generateModeScramble('cross');
  const start = applyFaceTurns(SOLVED, scramble);
  const distances = crossDistances(start);
  const white = shortestCrosses(start, 'U')[0];
  eq(white.length, distances[FACES.indexOf('U')], 'the white cross in its fewest');
  // Solved: its moves (half turns as one), the time to the last.
  const turns = quarters(start, white);
  const solved = readCrossTurns(turns, ['white'], 'cross');
  eq([solved.solved, solved.colour, solved.broke, solved.moves], [true, 'white', false, white.length], 'solved in the fewest');
  eq(solved.execMs, turns[turns.length - 1].cubeTime - turns[0].cubeTime, 'first turn to the last');
  // Made, then broken by an R: not solved, broken, made at the fewest.
  const broken = readCrossTurns([...turns, ...quarters(turns[turns.length - 1].state, [{ face: 'R', amount: 1 }], 10_000)], ['white'], 'cross');
  eq([broken.solved, broken.broke, broken.madeAt, broken.colour], [false, true, white.length, 'white'], 'made then broken');
  // Made, broken and made again: solved, counted to the end.
  const again = readCrossTurns([...turns, ...quarters(turns[turns.length - 1].state, [{ face: 'R', amount: 1 }, { face: 'R', amount: 3 }], 10_000)], ['white'], 'cross');
  eq([again.solved, again.broke], [true, false], 'broken and made again: solved');
  // Not made: one move short.
  const short = readCrossTurns(turns.slice(0, -1), ['white'], 'cross');
  eq([short.solved, short.broke, short.madeAt], [false, false, null], 'one quarter short: not solved');
  // Another colour wanted: the white cross does not count; any of six does.
  if (distances[FACES.indexOf('D')] > 0) eq(readCrossTurns(turns, ['yellow'], 'cross').solved, false, 'yellow wanted: white does not count');
  eq(readCrossTurns(turns, coloursOf('all', 'yellow'), 'cross').colour, 'white', 'any colour: white read');
  // A turn past the cross that keeps it (a D, the far face) is not counted: it was made for good before it.
  const past = readCrossTurns([...turns, ...quarters(turns[turns.length - 1].state, [{ face: 'D', amount: 1 }], 10_000)], ['white'], 'cross');
  eq([past.solved, past.moves, past.execMs], [true, white.length, solved.execMs], 'a D turn after it: counted to where it was made');
}

eq(countMoves([{ face: 'R', amount: 1 }, { face: 'R', amount: 1 }, { face: 'U', amount: 3 }, { face: 'R', amount: 1 }]), 3, 'one face in a row is one move');
eq(countMoves([{ face: 'R', amount: 3 }, { face: 'R', amount: 1 }]), 2, 'turns that cancel are each a move, as shown');

// --- Each colour's fewest, as the result shows them

for (let n = 0; n < 8; n++) {
  const start = applyFaceTurns(SOLVED, generateModeScramble('cross'));
  const distances = crossDistances(start);
  const answer = stageOptimal({ stage: 'cross', state: start, frame, colour: 'white', ends: true });
  const fewest = fewestByColour(answer.solutions);
  eq(FACES.map((face) => fewest[FACE_COLOUR[face]]), distances, `six colours' fewest are the tables' distances (${distances.join(' ')})`);
  for (const way of answer.solutions) {
    let state = start;
    for (const turn of way.turns) state = applyTurn(state, turn.face, turn.amount);
    ok(shapeDone(state, way.colour!, 'cross'), `${way.colour}'s moves make its cross`);
  }
  const best = easiest(fewest, coloursOf('all', 'white'));
  eq(best.count, Math.min(...distances), 'the easiest of six');
  ok(best.colours.every((c) => fewest[c] === best.count), 'every easiest colour has the fewest');
}

// --- X-cross

for (let n = 0; n < 4; n++) {
  const start = applyFaceTurns(SOLVED, generateModeScramble('cross'));
  const colour: CubeColour = 'white';
  const answer = stageOptimal({ stage: 'xcross', state: start, frame, colour });
  const bySlot = slotPieces(colourFace(colour)).slots.map((_, slot) => shortestPairs(start, colourFace(colour), slot, [])[0].length);
  eq(answer.fewest, Math.min(...bySlot), `the X-cross's fewest is the best slot's (${bySlot.join(' ')})`);
  ok(answer.fewest >= crossDistances(start)[FACES.indexOf('U')], 'no fewer than the cross alone');
  for (const way of answer.solutions) {
    let state = start;
    for (const turn of way.turns) state = applyTurn(state, turn.face, turn.amount);
    ok(shapeDone(state, colour, 'xcross'), 'its moves make a cross and a pair');
    eq(way.rotation, 'x2', 'written after turning white down from white top');
  }
  const turns = quarters(start, answer.solutions[0].turns);
  eq(readCrossTurns(turns, [colour], 'xcross').solved, true, 'read as an X-cross');
}

// --- Summing up

const attempts = [
  { solved: true, moves: 7, fewest: 6, planMs: 10_000, execMs: 2000, colour: 'white' as CubeColour },
  { solved: true, moves: 5, fewest: 5, planMs: 8000, execMs: 1000, colour: 'green' as CubeColour },
  { solved: false, moves: 9, fewest: 5, planMs: 15_000, execMs: 4000, colour: 'white' as CubeColour },
  { solved: true, planMs: null, execMs: 3000, colour: 'white' as CubeColour },
];
const summary = crossSummary(attempts);
eq([summary.count, summary.share, summary.overMean, summary.planMean, summary.execMean], [4, 0.75, 0.5, 11_000, 2500], 'a session summed up (over: solved only; plan: where known)');
const colours = byColour(attempts, ['white', 'green', 'red']);
eq(colours.map((c) => [c.colour, c.count, c.overMean]), [['white', 3, 1], ['green', 1, 0], ['red', 0, null]], 'by colour');

console.log(`verify-cross-drills: ${checks} checks passed`);
