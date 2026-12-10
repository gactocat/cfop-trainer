// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-f2l-slot.mts
// 1. A case's algorithm renamed for another slot does there what the
//    algorithm does in front-right: P then the renamed moves is the
//    algorithm then P, as cube states (rotations included).
// 2. An F2L practice's holding puts the slot's colours at its place, with
//    the top chosen (any of six, the bottom opposite it); the list holds it
//    with the slot in front-right; a slot never chosen keeps the holding; a
//    slot saved for another top is read as one of this top's.
// 3. A practice's setup, renamed for the place and made on a solved cube
//    held that way, leaves the cross and the other three slots solved and
//    the case in that slot; the algorithm shown then solves F2L. Every
//    bottom, every slot round it, every place, every case.
// 4. OLL and PLL held with any top and front: the setup leaves the first
//    two layers solved and the algorithm shown orients or solves the last
//    layer, as cubing.js turns them.
import assert from 'node:assert/strict';
import { cube3x3x3 } from 'cubing/puzzles';
import { ALL_F2LS } from '@/data/f2l-definitions';
import { prefixAuf, combineAuf, invertAuf, splitF2LAuf } from '@/lib/f2l-auf';
import { buildF2LSetup, seededRandom } from '@/lib/f2l-scramble';
import {
  algorithmInPlace, caseHolding, defaultF2LSlot, F2L_SLOT_PLACES, isF2LSlotColours, placeRotation, practiceHolding, slotColours,
  slotFor, slotPairs, type F2LSlotPlace,
} from '@/lib/f2l-slot';
import {
  ALL_HOLDINGS, CUBE_COLOURS, colourFrame, displayRotation, FACE_COLOUR, fitsTop, holdingColours, holdingOf, oppositeColour,
} from '@/lib/smart-cube/holding';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { buildLastLayerSetup } from '@/lib/last-layer-setup';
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
for (const top of CUBE_COLOURS) {
  const pairs = slotPairs(top);
  assert.equal(new Set(pairs).size, 4, `four slots round ${top}`);
  for (const front of CUBE_COLOURS.filter((colour) => fitsTop(top, colour))) {
    const holding = holdingOf({ top, front })!;
    assert.equal(practiceHolding(top, defaultF2LSlot(top, front)), holding, `default slot of ${holding}`);
  }
  for (const colours of pairs) {
    assert.ok(slotColours(colours).every((colour) => fitsTop(top, colour)), `${colours} round ${top}`);
    const listed = caseHolding(top, colours);
    assert.equal(colourFrame(holdingColours(listed))!.F, colourFrame({ top, front: slotColours(colours)[0] })!.F, `list: ${colours} left in front`);
    for (const place of F2L_SLOT_PLACES) {
      const held = practiceHolding(top, { colours, place });
      const frame = colourFrame(holdingColours(held))!;
      assert.equal(holdingColours(held).top, top);
      const at = SIDES[place].map((side) => FACE_COLOUR[frame[side]]).sort();
      assert.deepEqual(at, [...slotColours(colours)].sort(), `${top} ${colours} ${place} -> ${held}`);
    }
  }
  // Any slot saved, for any top, reads as one of this top's.
  for (const other of CUBE_COLOURS) for (const colours of slotPairs(other)) assert.ok(pairs.includes(slotFor(top, colours)), `${colours} read round ${top}`);
}
// The slots as versions before named them, yellow on top, read the same way for yellow and turned for white.
assert.deepEqual(slotPairs('yellow'), ['blue-red', 'red-green', 'green-orange', 'orange-blue']);
for (const colours of slotPairs('yellow')) {
  assert.equal(slotFor('yellow', colours), colours);
  const [a, b] = slotColours(colours);
  assert.equal(slotFor('white', colours), `${b}-${a}`, `${colours} with white on top`);
  for (const place of F2L_SLOT_PLACES) {
    for (const top of ['yellow', 'white'] as const) {
      // The holding versions before chose: the slot's colours at its place, whichever way round.
      const held = practiceHolding(top, { colours, place });
      const frame = colourFrame(holdingColours(held))!;
      assert.deepEqual(SIDES[place].map((side) => FACE_COLOUR[frame[side]]).sort(), [a, b].sort());
    }
  }
}
assert.ok(isF2LSlotColours('red-white') && !isF2LSlotColours('red-orange') && !isF2LSlotColours('red') && !isF2LSlotColours('red-red'));
assert.equal(slotFor('red', 'blue-red'), 'blue-white', 'a colour that stays keeps its side');
assert.equal(practiceHolding('yellow', { colours: 'blue-red', place: 'FR' }), 'yellow-blue');
assert.equal(practiceHolding('yellow', { colours: 'blue-red', place: 'BL' }), 'yellow-green');
assert.equal(caseHolding('yellow', 'blue-red'), 'yellow-blue', 'the list as before');
assert.equal(oppositeColour('yellow'), 'white');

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
let combinations = 0;
for (const top of CUBE_COLOURS) {
  for (const colours of slotPairs(top)) {
    for (const place of F2L_SLOT_PLACES) {
      combinations++;
      const held = practiceHolding(top, { colours, place });
      const rotation = displayRotation(held);
      const home = state(rotation);
      for (const def of ALL_F2LS) {
        const { auf, rest } = splitF2LAuf(def.primaryAlg);
        const start = starts[setups % starts.length];
        const made = buildF2LSetup(def.id, { auf, body: rest }, start, seededRandom(setups));
        const setup = algorithmInPlace(made.scramble, place);
        const body = algorithmInPlace(rest, place);
        const at = state(`${rotation} ${setup}`);
        const where = `${def.id} bottom ${oppositeColour(top)} ${colours} ${place}`;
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

// 4. OLL and PLL in every holding: the first two layers home after the setup, the goal after the algorithm.
const LL = [0, 1, 2, 3];
const homeExceptLastLayer = (a: Pattern, b: Pattern) =>
  (['CORNERS', 'EDGES'] as const).every((orbit) => a.patternData[orbit].pieces.every((_, i) => LL.includes(i) || same(a, b, orbit, i)));
// The last layer's colour on top: each top place shows the top centre's colour, read from its stickers' pieces.
const CORNER_NAMES = ['UFR', 'URB', 'UBL', 'ULF', 'DRF', 'DFL', 'DLB', 'DBR'];
const EDGE_NAMES = ['UF', 'UR', 'UB', 'UL', 'DF', 'DR', 'DB', 'DL', 'FR', 'FL', 'BR', 'BL'];
const CENTER_NAMES = ['U', 'L', 'F', 'R', 'B', 'D'];
function topFacesOneColour(p: Pattern): boolean {
  const top = CENTER_NAMES[p.patternData.CENTERS.pieces[0]];
  const corners = LL.every((i) => CORNER_NAMES[p.patternData.CORNERS.pieces[i]][p.patternData.CORNERS.orientation[i]] === top);
  const edges = LL.every((i) => EDGE_NAMES[p.patternData.EDGES.pieces[i]][p.patternData.EDGES.orientation[i]] === top);
  return corners && edges;
}
let llSetups = 0;
for (const holding of ALL_HOLDINGS) {
  const rotation = displayRotation(holding);
  const home = state(rotation);
  for (const [kind, presets] of [['oll', OLL_PRESET_ALGORITHMS], ['pll', PRESET_ALGORITHMS]] as const) {
    for (const [id, presetAlgs] of Object.entries(presets as Record<string, readonly string[]>)) {
      const { auf, rest } = splitAuf(presetAlgs[0]);
      const made = buildLastLayerSetup({ algorithm: rest, auf }, 'cube', 'U0');
      const where = `${kind} ${id} ${holding}`;
      const at = state(`${rotation} ${made.scramble}`);
      assert.ok(homeExceptLastLayer(at, home), `first two layers: ${where}`);
      const after = state(`${rotation} ${made.scramble} ${rotationNeutral(made.solution)}`);
      if (kind === 'oll') assert.ok(topFacesOneColour(after) && homeExceptLastLayer(after, home), `oriented: ${where}`);
      else assert.ok([0, 1, 2, 3].some((k) => after.applyAlg(['', 'U', 'U2', "U'"][k]).isIdentical(home)), `solved: ${where}`);
      llSetups++;
    }
  }
}
// The check itself: a solved cube held any way is oriented; a turned top layer's sides are not checked, a sune's top is not.
for (const holding of ALL_HOLDINGS) assert.ok(topFacesOneColour(state(displayRotation(holding))), `solved ${holding}`);
for (const holding of ALL_HOLDINGS) assert.ok(!topFacesOneColour(state(`${displayRotation(holding)} R U R' U R U2 R'`)), `sune ${holding}`);

console.log(`ok: ${algs.length} algorithms in ${F2L_SLOT_PLACES.length} places; F2L ${combinations} bottom, slot and place combinations, ${setups} setups (${faceTurns} as face turns); OLL and PLL in ${ALL_HOLDINGS.length} holdings, ${llSetups} setups`);
