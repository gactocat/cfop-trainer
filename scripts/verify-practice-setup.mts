// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-practice-setup.mts
//
// Practice setups computed by the two-phase solver (lib/solve/practice-setup.ts):
// checked on cubing.js's cube model, apart from the app's own, against the
// plain setup (the algorithm's inverse) for each AUF offset: the same state
// for PLL, the same orientation and first two layers for OLL, the same first
// two layers for F2L. Face turns only, no longer than a solve's scramble, and
// random practice's setup is not the same twice for one case.
import assert from 'node:assert/strict';
import { cube3x3x3 } from 'cubing/puzzles';
import type { KPattern } from 'cubing/kpuzzle';
import { F2L_PRESET_ALGORITHMS } from '@/data/f2l-preset-algorithms';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { splitAuf } from '@/lib/auf-from-algorithm';
import { buildF2LSetup, seededRandom } from '@/lib/f2l-scramble';
import { splitF2LAuf } from '@/lib/f2l-auf';
import { buildPracticeSetup } from '@/lib/last-layer-setup';
import { computePracticeSetup, PRACTICE_SETUP_MAX_MOVES, type PracticeSetupKind } from '@/lib/solve/practice-setup';
import { AUFS } from '@/types/pll';

const solved = (await cube3x3x3.kpuzzle()).defaultPattern();
let checks = 0;
const ok = (condition: boolean, message: string) => { assert.ok(condition, message); checks++; };

// cubing.js lists the U layer's pieces first in each orbit.
const LL = 4;
function sameCase(kind: PracticeSetupKind, a: KPattern, b: KPattern): boolean {
  if (a.patternData.CENTERS.pieces.some((p, i) => p !== b.patternData.CENTERS.pieces[i])) return false;
  return (['CORNERS', 'EDGES'] as const).every((orbit) => {
    const x = a.patternData[orbit];
    const y = b.patternData[orbit];
    return x.pieces.every((piece, i) => {
      if (kind === 'pll') return piece === y.pieces[i] && x.orientation[i] === y.orientation[i];
      if (kind === 'oll') return (i < LL || piece === y.pieces[i]) && x.orientation[i] === y.orientation[i];
      // F2L: a first-two-layer piece where it was, the right way round; any last-layer piece in a last-layer piece's place.
      return y.pieces[i] < LL ? piece < LL : piece === y.pieces[i] && x.orientation[i] === y.orientation[i];
    });
  });
}

const FACE_TURN = /^[URFDLB]['2]?$/;
const lengths: Record<string, number[]> = {};
let slowest = 0;

function check(kind: PracticeSetupKind, plain: string, label: string) {
  const target = solved.applyAlg(plain);
  for (const noise of [false, true]) {
    const started = performance.now();
    const setup = computePracticeSetup({ kind, setup: plain, noise });
    slowest = Math.max(slowest, performance.now() - started);
    ok(setup !== null, `${label}: a setup`);
    const tokens = setup!.split(' ').filter(Boolean);
    ok(tokens.every((t) => FACE_TURN.test(t)), `${label}: face turns only (${setup})`);
    ok(tokens.length <= PRACTICE_SETUP_MAX_MOVES, `${label}: at most ${PRACTICE_SETUP_MAX_MOVES} moves (${setup})`);
    ok(sameCase(kind, solved.applyAlg(setup!), target), `${label}: ${noise ? 'noisy' : 'exact'} setup ${setup} makes the case of ${plain}`);
    // Without noise the exact state, whatever the kind.
    if (!noise) ok(sameCase('pll', solved.applyAlg(setup!), target), `${label}: exact state`);
    (lengths[`${kind}${noise ? ' random' : ''}`] ??= []).push(tokens.length);
  }
}

// Sample cases: a few of each kind, every AUF offset.
const PLLS = ['H', 'Z', 'Ua', 'Ub', 'T', 'Na', 'E', 'V'];
for (const id of PLLS) {
  const preset = PRESET_ALGORITHMS[id as keyof typeof PRESET_ALGORITHMS][0];
  const { auf, rest: algorithm } = splitAuf(preset);
  for (const offset of AUFS) check('pll', buildPracticeSetup({ algorithm, auf }, offset).scramble, `PLL ${id} ${preset} ${offset}`);
}
const OLLS = ['OLL-1', 'OLL-21', 'OLL-27', 'OLL-33', 'OLL-45', 'OLL-57'];
for (const id of OLLS) {
  for (const preset of OLL_PRESET_ALGORITHMS[id as keyof typeof OLL_PRESET_ALGORITHMS].slice(0, 3)) {
    const { auf, rest: algorithm } = splitAuf(preset);
    for (const offset of AUFS) check('oll', buildPracticeSetup({ algorithm, auf }, offset).scramble, `${id} ${preset} ${offset}`);
  }
}
const F2LS = ['F2L-1', 'F2L-3', 'F2L-10', 'F2L-25', 'F2L-37', 'F2L-41'];
for (const id of F2LS) {
  for (const preset of F2L_PRESET_ALGORITHMS[id as keyof typeof F2L_PRESET_ALGORITHMS].slice(0, 3)) {
    const { auf, rest: body } = splitF2LAuf(preset);
    for (const start of ['in-algorithm', 'pre-applied', 'random'] as const) {
      const plain = buildF2LSetup(id as never, { auf, body }, start, seededRandom(7)).scramble;
      check('f2l', plain, `${id} ${preset} ${start}`);
    }
  }
}

// Random practice: the same case twice in a row gets a different setup.
for (const [kind, plain] of [
  ['pll', buildPracticeSetup({ algorithm: 'M2 U M2 U2 M2 U M2', auf: 'U0' }, 'U0').scramble],
  ['oll', buildPracticeSetup({ algorithm: "R U2 R' U' R U' R'", auf: 'U0' }, 'U0').scramble],
  ['f2l', "R U' R' U'"],
] as const) {
  const setups = Array.from({ length: 6 }, () => computePracticeSetup({ kind, setup: plain, noise: true }));
  for (let i = 1; i < setups.length; i++) ok(setups[i] !== setups[i - 1], `${kind}: random setups differ (${setups[i]})`);
  ok(new Set(setups).size >= 5, `${kind}: random setups vary`);
}

for (const [kind, list] of Object.entries(lengths)) {
  const mean = list.reduce((a, b) => a + b, 0) / list.length;
  console.log(`${kind}: ${list.length} setups, mean ${mean.toFixed(1)} moves, longest ${Math.max(...list)}`);
}
console.log(`Slowest setup: ${slowest.toFixed(0)} ms (tables included).`);
console.log(`Verified ${checks} practice setup checks.`);
