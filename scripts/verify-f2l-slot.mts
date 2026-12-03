// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-f2l-slot.mts
// A case's algorithm renamed for another slot does there what the
// algorithm does in front-right: P then the renamed moves is the
// algorithm then P, as cube states (rotations included).
import assert from 'node:assert/strict';
import { cube3x3x3 } from 'cubing/puzzles';
import { ALL_F2LS } from '@/data/f2l-definitions';
import { algorithmInPlace, F2L_SLOT_PLACES, placeRotation } from '@/lib/f2l-slot';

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
console.log(`ok: ${algs.length} algorithms in ${F2L_SLOT_PLACES.length} places`);
