// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-practice-link.mts
//
// A practice attempt's share link (lib/practice-link.ts): attempts of every
// PLL, OLL and F2L preset in every holding, with a smart cube (turns made
// at a pace that varies, extra moves now and then) and without, written to
// a link and read back as they came (turn times to the millisecond); a solve's link
// and an attempt's refused by each other's reader; broken, cut and random
// data refused quickly without throwing.
import assert from 'node:assert/strict';
import { F2L_PRESET_ALGORITHMS } from '@/data/f2l-preset-algorithms';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { invertAlg } from '@/lib/invert-alg';
import { rotationNeutral } from '@/lib/cube-rotation';
import { decodePracticeLink, encodePracticeLink, linkSolution, type SharedAttempt } from '@/lib/practice-link';
import { exampleCubeSolve, practiceReplay } from '@/lib/practice-replay';
import { attemptOf, resultSharePayload, sharedResult } from '@/lib/practice-share';
import { parseAnySharePayload } from '@/lib/share-image/payload';
import { ALL_HOLDINGS, CUBE_HOLDINGS } from '@/lib/smart-cube/holding';
import type { TrainerPractice } from '@/lib/smart-cube/trainer-session';
import { decodeSolveLink, fromBase64Url, SOLVE_LINK_MAX } from '@/lib/solve/solve-link';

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
const random = seeded(20261204);
const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)];
const AUFS = ['', 'U', 'U2', "U'"];

const PRESETS: Record<TrainerPractice, Record<string, readonly string[]>> = {
  pll: PRESET_ALGORITHMS, oll: OLL_PRESET_ALGORITHMS, f2l: F2L_PRESET_ALGORITHMS,
};

let made = 0;
let withCube = 0;
let skipped = 0;
let exact = 0;
const lengths: { cube: boolean; moves: number; chars: number }[] = [];
let example = '';
for (const practice of ['pll', 'oll', 'f2l'] as const) {
  for (const [caseId, algorithms] of Object.entries(PRESETS[practice])) {
    for (const algorithm of algorithms) {
      const auf = pick(AUFS);
      const solution = `${auf} ${algorithm}`.trim();
      const holding = pick(ALL_HOLDINGS);
      const cube = random() < 0.6;
      const extra = cube && random() < 0.3 ? pick(["U'", 'U', 'U2']) : '';
      const pauses: Record<number, number> = {};
      for (let i = 0; i < 3; i++) pauses[Math.floor(random() * 12)] = Math.round(random() * 500);
      const solve = cube ? exampleCubeSolve({
        holding, setup: invertAlg(rotationNeutral(`${solution} ${extra}`.trim())), solution, extra,
        recognitionMs: Math.round(300 + random() * 2000), pace: { move: Math.round(60 + random() * 200), pauses },
      }) : null;
      if (cube && !solve) { skipped++; continue; }
      const replay = practiceReplay({ holding, solution, seconds: 1, recognitionMs: null, cube: solve });
      if (!replay) { skipped++; continue; }
      // Turned as written (rotations, wide turns and slices included), every move is the algorithm's, named as it names them.
      if (solve && !extra) {
        assert.ok(replay.moves.every((m) => !m.extra),
          `${practice} ${caseId} "${solution}" in ${holding}: ${replay.moves.filter((m) => m.extra).map((m) => m.move).join(' ')}`);
        exact++;
      }
      const attempt: SharedAttempt = {
        practice, caseId, solution: linkSolution(solution), ms: solve ? solve.executionMs : Math.round(500 + random() * 5000),
        recognitionMs: solve ? solve.recognitionMs : null, moveCount: replay.moves.length, cube: solve,
      };
      const data = encodePracticeLink(attempt);
      assert.ok(data, `${practice} ${caseId} "${solution}" makes a link (${holding}, extra "${extra}", ${solve ? 'cube' : 'no cube'})`);
      // Yellow or white on top is written as before (2), so older versions read it; another top is 3.
      assert.equal(fromBase64Url(data)![0], solve && !CUBE_HOLDINGS.includes(holding) ? 3 : 2, `version byte for ${holding}`);
      const back = decodePracticeLink(data)!;
      assert.equal(back.practice, practice);
      assert.equal(back.caseId, caseId);
      assert.equal(back.solution, attempt.solution);
      assert.equal(back.ms, attempt.ms);
      assert.equal(back.recognitionMs, attempt.recognitionMs);
      assert.equal(back.moveCount, attempt.moveCount);
      assert.equal(decodeSolveLink(data), null, 'a solve link reader refuses an attempt');
      if (solve) {
        assert.ok(back.cube);
        assert.equal(back.cube.holding, solve.holding);
        assert.equal(back.cube.scramble, solve.scramble);
        assert.equal(back.cube.turns.length, solve.turns.length);
        const t0 = solve.turns[0].cubeTime;
        back.cube.turns.forEach((turn, i) => {
          assert.equal(turn.face, solve.turns[i].face);
          assert.equal(turn.amount, solve.turns[i].amount);
          assert.equal(turn.cubeTime, solve.turns[i].cubeTime - t0, 'turn times to the millisecond');
        });
        // It replays to the same moves.
        const again = practiceReplay({ holding, solution: back.solution, seconds: 1, recognitionMs: null, cube: back.cube });
        assert.deepEqual(again!.moves.map((m) => m.move), replay.moves.map((m) => m.move));
        withCube++;
      } else assert.equal(back.cube, null);
      // The result read back makes the same link, and a share image the server takes.
      const result = sharedResult(back);
      assert.equal(encodePracticeLink(attemptOf(result, practice)), data);
      const payload = resultSharePayload(result, practice, holding, 'en', 'dark');
      assert.ok(payload && parseAnySharePayload(JSON.parse(JSON.stringify(payload))), `${practice} ${caseId}: the share image's payload is taken`);
      lengths.push({ cube: !!solve, moves: replay.moves.length, chars: data.length });
      if (solve && practice === 'pll' && caseId === 'T' && !example) example = data;
      made++;
    }
  }
}
console.log(`Attempts: ${made} read back (${withCube} with a cube, ${exact} of them matched move for move), ${skipped} presets skipped (setups that cannot be followed)`);
const avg = (rows: typeof lengths) => (rows.reduce((s, r) => s + r.chars, 0) / Math.max(1, rows.length)).toFixed(0);
const cubeRows = lengths.filter((l) => l.cube);
console.log(`Link lengths: with a cube ${Math.min(...cubeRows.map((l) => l.chars))}-${Math.max(...cubeRows.map((l) => l.chars))} (mean ${avg(cubeRows)}), without ${avg(lengths.filter((l) => !l.cube))}`);
console.log(`Example (T Perm with a cube): ${example}`);

// --- Data that is not an attempt
const refused = (data: string) => {
  const start = performance.now();
  const attempt = decodePracticeLink(data);
  assert.ok(performance.now() - start < 200);
  return attempt === null;
};
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
assert.ok(refused(''));
assert.ok(refused('A'));
assert.ok(refused('Ag'), 'a version and nothing else');
assert.ok(refused(example + '!'));
assert.ok(refused(example + 'AAAA'), 'padded');
assert.ok(refused('AQ' + example.slice(2)), 'a solve link version');
assert.ok(refused('A'.repeat(SOLVE_LINK_MAX + 1)));
let cut = 0;
for (let n = 1; n < example.length; n++) if (refused(example.slice(0, n))) cut++;
console.log(`Cut short: ${cut} of ${example.length - 1} refused`);
let flipped = 0;
for (let i = 0; i < 3000; i++) {
  const at = Math.floor(random() * example.length);
  if (refused(example.slice(0, at) + pick([...ALPHABET].filter((c) => c !== example[at])) + example.slice(at + 1))) flipped++;
}
console.log(`One character changed: ${flipped} of 3000 refused`);
let noise = 0;
for (let i = 0; i < 5000; i++) if (refused(Array.from({ length: 1 + Math.floor(random() * 600) }, () => pick([...ALPHABET])).join(''))) noise++;
console.log(`Random data: ${noise} of 5000 refused`);
assert.ok(noise >= 4990);
console.log('practice link: ok');
