// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-f2l-slot.mts
// 1. A case's algorithm renamed for another slot does there what the
//    algorithm does in front-right: P then the renamed moves is the
//    algorithm then P, as cube states (rotations included).
// 2. An F2L practice's holding puts the slot's colours at its place, with
//    the Practice orientation's top; a slot never chosen keeps the holding.
// 3. A practice's setup, renamed for the place and made on a solved cube
//    held that way, leaves the cross and the other three slots solved and
//    the case in that slot; the algorithm shown then solves F2L.
import assert from 'node:assert/strict';
import { cube3x3x3 } from 'cubing/puzzles';
import { ALL_F2LS } from '@/data/f2l-definitions';
import { prefixAuf, combineAuf, invertAuf, splitF2LAuf } from '@/lib/f2l-auf';
import { buildF2LSetup, seededRandom } from '@/lib/f2l-scramble';
import {
  algorithmInPlace, defaultF2LSlot, F2L_SLOT_COLOURS, F2L_SLOT_PLACES, placeRotation, practiceHolding, slotColours,
  type F2LSlotPlace,
} from '@/lib/f2l-slot';
import { CUBE_HOLDINGS, colourFrame, displayRotation, FACE_COLOUR, holdingColours } from '@/lib/smart-cube/holding';
import type { AufStart } from '@/lib/auf-start';
import { rotationNeutral } from '@/lib/cube-rotation';
import { computePracticeSetup } from '@/lib/solve/practice-setup';

const kpuzzle = await cube3x3x3.kpuzzle();
const state = (alg: string) => kpuzzle.defaultPattern().applyAlg(alg);

const extra = ["M U M'", "r U R' U' r'", "S R S'", "x U z' E2 d b' f2 Rw' Lw2", "(R U R')2 [R, U] [F: U]", "M2' S3 x2'"];
const algs = [...ALL_F2LS.map((d) => d.primaryAlg), ...extra];
for (const place of F2L_SLOT_PLACES) {
  const p = placeRotation(place);
  for (const alg of algs) {
    const moved = algorithmInPlace(alg, place);
    assert.ok(state(`${p} ${moved}`).isIdentical(state(`${alg} ${p}`)), `${place}: ${alg} -> ${moved}`);
  }
}
assert.equal(algorithmInPlace("R U R'", 'FL'), "F U F'");
assert.equal(algorithmInPlace("R U R'", 'BL'), "L U L'");
assert.equal(algorithmInPlace("R U R'", 'BR'), "B U B'");

// 2. Holdings.
const SIDES: Record<F2LSlotPlace, ['F' | 'B', 'R' | 'L']> = { FR: ['F', 'R'], BR: ['B', 'R'], FL: ['F', 'L'], BL: ['B', 'L'] };
for (const holding of CUBE_HOLDINGS) {
  assert.equal(practiceHolding(holding, defaultF2LSlot(holding)), holding, `default slot of ${holding}`);
  for (const colours of F2L_SLOT_COLOURS) {
    for (const place of F2L_SLOT_PLACES) {
      const held = practiceHolding(holding, { colours, place });
      const frame = colourFrame(holdingColours(held))!;
      assert.equal(holdingColours(held).top, holdingColours(holding).top);
      const at = SIDES[place].map((side) => FACE_COLOUR[frame[side]]).sort();
      assert.deepEqual(at, [...slotColours(colours)].sort(), `${holding} ${colours} ${place} -> ${held}`);
    }
  }
}
assert.equal(practiceHolding('yellow-blue', { colours: 'blue-red', place: 'FR' }), 'yellow-blue');
assert.equal(practiceHolding('yellow-blue', { colours: 'blue-red', place: 'BL' }), 'yellow-green');
assert.equal(practiceHolding('yellow-green', { colours: 'blue-red', place: 'FL' }), 'yellow-red');

// 3. Setups. Places as the screen has them (the holding's rotation is part of the pattern).
const SLOT_PLACES: Record<F2LSlotPlace, { corner: number; edge: number }> = {
  FR: { corner: 4, edge: 8 }, FL: { corner: 5, edge: 9 }, BL: { corner: 6, edge: 11 }, BR: { corner: 7, edge: 10 },
};
const CROSS = [4, 5, 6, 7];
type Pattern = ReturnType<typeof state>;
const same = (a: Pattern, b: Pattern, orbit: 'CORNERS' | 'EDGES', i: number) =>
  a.patternData[orbit].pieces[i] === b.patternData[orbit].pieces[i] &&
  a.patternData[orbit].orientation[i] === b.patternData[orbit].orientation[i];
const f2lSolved = (a: Pattern, b: Pattern) =>
  CROSS.every((i) => same(a, b, 'EDGES', i)) &&
  F2L_SLOT_PLACES.every((p) => same(a, b, 'CORNERS', SLOT_PLACES[p].corner) && same(a, b, 'EDGES', SLOT_PLACES[p].edge));

let setups = 0;
let faceTurns = 0;
const starts: AufStart[] = ['pre-applied', 'in-algorithm', 'random'];
for (const holding of ['yellow-blue', 'white-green', 'yellow-orange'] as const) {
  for (const colours of F2L_SLOT_COLOURS) {
    for (const place of F2L_SLOT_PLACES) {
      const held = practiceHolding(holding, { colours, place });
      const rotation = displayRotation(held);
      const home = state(rotation);
      for (const def of ALL_F2LS) {
        const { auf, rest } = splitF2LAuf(def.primaryAlg);
        const start = starts[setups % starts.length];
        const made = buildF2LSetup(def.id, { auf, body: rest }, start, seededRandom(setups));
        const setup = algorithmInPlace(made.scramble, place);
        const body = algorithmInPlace(rest, place);
        const at = state(`${rotation} ${setup}`);
        const where = `${def.id} ${holding} ${colours} ${place}`;
        assert.ok(CROSS.every((i) => same(at, home, 'EDGES', i)), `cross: ${where}`);
        for (const other of F2L_SLOT_PLACES.filter((p) => p !== place)) {
          assert.ok(same(at, home, 'CORNERS', SLOT_PLACES[other].corner) && same(at, home, 'EDGES', SLOT_PLACES[other].edge), `${other} kept: ${where}`);
        }
        const { corner, edge } = SLOT_PLACES[place];
        assert.ok(!(same(at, home, 'CORNERS', corner) && same(at, home, 'EDGES', edge)), `case in ${place}: ${where}`);
        const solution = prefixAuf(combineAuf(invertAuf(made.uOffset), auf), body);
        // An algorithm that ends turned (a d) is read with the centres home.
        assert.ok(f2lSolved(state(`${rotation} ${setup} ${rotationNeutral(solution)}`), home), `solved: ${where} by ${solution}`);
        // The setup shown (face turns, with noise in the last layer) makes the same F2L.
        if (setups % 41 === 0) {
          const shown = computePracticeSetup({ kind: 'f2l', setup, noise: true });
          assert.ok(shown, `face turns: ${where}`);
          const by = state(`${rotation} ${shown}`);
          // Every place that holds an F2L piece holds the same one, turned the same
          // way; the last layer's pieces (wherever they are) are noise.
          const last = { CORNERS: home.patternData.CORNERS.pieces.slice(0, 4), EDGES: home.patternData.EDGES.pieces.slice(0, 4) };
          for (const orbit of ['CORNERS', 'EDGES'] as const) {
            at.patternData[orbit].pieces.forEach((piece, i) => {
              if (last[orbit].includes(piece)) assert.ok(last[orbit].includes(by.patternData[orbit].pieces[i]), `noise: ${where}`);
              else assert.ok(same(by, at, orbit, i), `face turns make the case: ${where}`);
            });
          }
          faceTurns++;
        }
        setups++;
      }
    }
  }
}
console.log(`ok: ${algs.length} algorithms in ${F2L_SLOT_PLACES.length} places, ${CUBE_HOLDINGS.length} holdings, ${setups} setups (${faceTurns} as face turns)`);
