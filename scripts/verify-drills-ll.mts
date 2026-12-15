// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-drills-ll.mts
//
// The AUF and algorithm repeat drills' readings (lib/drills/): every PLL
// algorithm's AUF questions have the answer they were made with among
// their answers (and one answer only for a case that does not look the
// same turned); a few worked by hand; an attempt on a cube read for its
// AUFs' extra quarters, the stop before the AUF after and the algorithm;
// an algorithm turned three times followed move by move, with a stop
// before the same move each time and a repetition with a mistake.
import assert from 'node:assert/strict';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { goOnTrack, readReps, startTrack, trackDone, trackQuarter, type RepQuarter, type RepTrack } from '@/lib/drills/alg-reps';
import { AUF_MOVES, aufAnswers, aufClean, aufQuestion, aufState, questionAlgorithm, readAufAttempt, type AufQuarter, type AufTurn } from '@/lib/drills/auf-predict';
import { applyTurn, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { holdingFrame, type CubeHolding, type Frame } from '@/lib/smart-cube/holding';
import { planSetup } from '@/lib/smart-cube/setup-guide';
import { PLL_IDS, type PllId } from '@/types/pll';

let checks = 0;
const eq = (actual: unknown, expected: unknown, message: string) => { assert.deepEqual(actual, expected, message); checks++; };

/** A seeded random, so a failure can be run again. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

// --- AUF questions: every case, every preset, both asks, many looks

const LOOKS_ALIKE = new Set<PllId>(['H', 'Z', 'E', 'Na', 'Nb']);
const random = seeded(7);
const inv = (k: number) => ((4 - k) % 4) as AufTurn;
for (const id of PLL_IDS) {
  for (const algorithm of PRESET_ALGORITHMS[id]) {
    for (const ask of ['pre', 'post'] as const) {
      for (let n = 0; n < 6; n++) {
        const draws: number[] = [];
        const question = aufQuestion(id, algorithm, ask, 'yellow', () => { const r = random(); draws.push(Math.floor(r * 4)); return r; });
        // The draws: the front, the AUF after the algorithm undone, the one before it (asked before): the answer it was made with is among the answers.
        const expected = inv(ask === 'pre' ? draws[2] : draws[1]);
        assert.ok(question.answers.includes(expected), `${id} ${ask} ${algorithm} from ${question.setup} (${question.holding}): ${expected} in ${question.answers}`);
        if (!LOOKS_ALIKE.has(id)) eq(question.answers.length, 1, `${id} ${ask}: one answer`);
      }
    }
  }
}
console.log(`  AUF questions: all 21 cases, every preset, both asks`);

// By hand: T perm, the case made by "U T'" (the top turned U after T is undone): the AUF after T is U'.
const T = "R U R' U' R' F R2 U' R' U' R U R' F'";
const shown = (setup: string, holding: CubeHolding = 'yellow-blue') => aufState({ setup, holding });
let s = shown(`U ${invert(T)}`);
eq(aufAnswers(s.state, s.frame, T).filter((p) => p.pre === 0).map((p) => p.post), [3], "T after 'U T'': U' after");
// "U2 T' U": U' before, then T, then U2.
s = shown(`U2 ${invert(T)} U`);
eq(aufAnswers(s.state, s.frame, T), [{ pre: 3, post: 2 }], "T from 'U2 T' U': U' before, U2 after");
// H looks the same turned any way: every AUF before works, each with its own after.
const H = PRESET_ALGORITHMS.H[0];
s = shown(`${invert(H)} U`);
eq(aufAnswers(s.state, s.frame, H).map((p) => [p.pre, p.post]), [[0, 3], [1, 2], [2, 1], [3, 0]], "H from 'H' U': any before, the rest after (U' before: none after)");
// Ua's M slices leave the cube held as before: the AUF after is a turn of the top as held.
const Ua = PRESET_ALGORITHMS.Ua[0];
s = shown(`U ${invert(Ua)}`, 'white-green');
eq(aufAnswers(s.state, s.frame, Ua).filter((p) => p.pre === 0).map((p) => p.post), [3], 'Ua with white on top: U\' after');
// An algorithm with a rotation in it (Jb from the other side and back): the answers as for the plain one.
const Jb = "R U R' F' R U R' U' R' F R2 U' R'";
s = shown(`U2 ${invert(Jb)}`);
eq(aufAnswers(s.state, s.frame, `y2 ${Jb.split(' ').map((m) => ({ R: 'L', L: 'R', F: 'B', B: 'F' }[m[0]] ?? m[0]) + m.slice(1)).join(' ')} y2`).filter((p) => p.pre === 0).map((p) => p.post), [2], 'Jb with y2 around it');
// The starred algorithm is kept when it solves the case, else the first preset.
eq(questionAlgorithm('T', T), T, 'starred T kept');
eq(questionAlgorithm('T', Jb), PRESET_ALGORITHMS.T[0], 'a Jb starred on T: the preset');
eq(questionAlgorithm('Jb', null), PRESET_ALGORITHMS.Jb[0], 'none starred: the preset');
eq(questionAlgorithm('Ua', null), "M2 U M U2 M' U M2", 'a preset written with its AUF: without it');

function invert(alg: string) {
  return alg.split(' ').reverse().map((m) => (m.endsWith("'") ? m.slice(0, -1) : m.endsWith('2') ? m : `${m}'`)).join(' ');
}

// --- AUF on a cube

/** The quarter turns of `moves` from `state`, cube held as `frame`, `gap` ms apart (a half turn's second quarter 60 ms on), with `pauses` before move indexes. */
function quarters(state: CubeState, moves: string, frame: Frame, gap = 150, pauses: Record<number, number> = {}): AufQuarter[] {
  const plan = planSetup(moves, frame)!;
  const out: AufQuarter[] = [];
  let t = 0;
  let st = state;
  plan.steps.forEach((step, i) => {
    t += pauses[i] ?? gap;
    (Object.entries(step.turns) as [Face, number][]).forEach(([face, amount], k) => {
      const qs: (1 | 3)[] = amount === 3 ? [3] : amount === 2 ? [1, 1] : [1];
      qs.forEach((a, j) => {
        st = applyTurn(st, face, a);
        out.push({ face, amount: a, cubeTime: t + k * 10 + j * 60, state: st });
      });
    });
  });
  return out;
}
/** As `quarters`, each quarter of the moves written out on its own (U U' turned as two). */
function quartersOneByOne(state: CubeState, moves: string, frame: Frame, gap = 150, pauses: Record<number, number> = {}): AufQuarter[] {
  const out: AufQuarter[] = [];
  let st = state;
  let t = 0;
  let grip = frame;
  moves.split(' ').forEach((m, i) => {
    // A slice turns the grip: the next move is from where it leaves the cube held.
    const one = quarters(st, m, grip, 0);
    grip = planSetup(m, grip)!.finalFrame;
    t += pauses[i] ?? gap;
    for (const q of one) {
      out.push({ ...q, cubeTime: t + q.cubeTime });
      st = q.state;
    }
    t += one[one.length - 1]?.cubeTime ?? 0;
  });
  return out;
}

const frame = holdingFrame('yellow-blue');
s = shown(`U2 ${invert(T)} U`);
let read = readAufAttempt(quartersOneByOne(s.state, `U' ${T} U2`, frame, 150, { 15: 900 }), frame, 'T', null)!;
eq([read.pre, read.post, read.solved, aufClean(read)], [{ net: 3, quarters: 1, extra: 0 }, { net: 2, quarters: 2, extra: 0 }, true, true], "U' T U2: clean");
assert.ok(read.gapMs! >= 900 && read.gapMs! < 1000, `the stop before the AUF after: ${read.gapMs}`);
checks++;
eq(read.algorithm, T, 'read as the T preset');
read = readAufAttempt(quartersOneByOne(s.state, `U U' U' ${T} U2`, frame), frame, 'T', null)!;
eq([read.pre.extra, read.post?.extra, read.solved, aufClean(read)], [2, 0, true, false], "U then U' back twice before: 2 extra");
read = readAufAttempt(quartersOneByOne(s.state, `U' ${T} U U U U U U`, frame), frame, 'T', null)!;
eq([read.post?.net, read.post?.extra, read.solved], [2, 4, true], 'six quarters for U2 after: 4 extra');
read = readAufAttempt(quartersOneByOne(s.state, `U' ${T} U'`, frame), frame, 'T', null)!;
eq([read.solved, read.post?.net], [false, 3], 'the wrong AUF after: not solved');
read = readAufAttempt(quartersOneByOne(s.state, `${T}`, frame), frame, 'T', null)!;
eq([read.solved, read.pre.net], [false, 0], 'no AUF before: not solved');
// Ua ends with M2 (two faces turned twice): not an AUF after.
s = shown(invert("M2 U M U2 M' U M2"));
read = readAufAttempt(quartersOneByOne(s.state, "M2 U M U2 M' U M2", frame), frame, 'Ua', null)!;
eq([read.solved, read.post, read.gapMs, aufClean(read)], [true, { net: 0, quarters: 0, extra: 0 }, null, true], 'Ua ending with M2: no AUF after');
// Another T algorithm, starred: read as it.
const myT = "R2 U R2 U' R2 U' D R2 U' R2 U R2 D'";
s = shown(`${invert(T)}`);
const pair = aufAnswers(s.state, s.frame, myT)[0];
const asStarred = readAufAttempt(quartersOneByOne(s.state, [AUF_MOVES[pair.pre], myT, AUF_MOVES[pair.post]].filter(Boolean).join(' '), frame), frame, 'T', myT)!;
eq([asStarred.solved, asStarred.algorithm], [true, myT], 'a T of the user\'s own, starred: solved, read as it');
console.log('  AUF on a cube: clean, extra quarters, wrong AUF, the stop before the AUF after');

// --- Algorithm repeat

const SUNE = "R U R' U R U2 R'";
const repQuarters = (alg: string, gap: number, pauseBefore: number | null, pauseMs: number, start: number): RepQuarter[] => {
  const plan = planSetup(alg, frame)!;
  const out: RepQuarter[] = [];
  let t = start;
  plan.steps.forEach((step, i) => {
    if (i > 0) t += i === pauseBefore ? pauseMs : gap;
    (Object.entries(step.turns) as [Face, number][]).forEach(([face, amount]) => {
      const qs: (1 | 3)[] = amount === 3 ? [3] : amount === 2 ? [1, 1] : [1];
      qs.forEach((a, j) => out.push({ face, amount: a, cubeTime: t + j * 60 }));
      t += (qs.length - 1) * 60;
    });
  });
  return out;
};
let track: RepTrack = startTrack(SUNE, frame, 3)!;
let t0 = 0;
for (let r = 0; r < 3; r++) {
  // Each repetition stops 700 ms before its fourth move (U), moves 120 ms apart, 120 ms between repetitions.
  for (const q of repQuarters(SUNE, 120, 3, 700, t0)) track = trackQuarter(track, q);
  t0 += 120 * 5 + 700 + 60 + 120;
}
eq(trackDone(track), true, 'three repetitions done');
let reading = readReps(track.done, 7, true);
eq(reading.stopsBefore, [0, 0, 0, 3, 0, 0, 0], 'a stop before the fourth move every time');
eq(reading.stopCount, 3, 'three stops');
eq(reading.longest?.before, 3, 'the longest before the fourth');
eq(reading.reps.map((r) => r.ms), [120 * 5 + 700 + 60, 120 * 5 + 700 + 60, 120 * 5 + 700 + 60], 'each repetition from its first move to its last');
eq(reading.spreadMs, 0, 'no spread');

// A mistake in the second: kept as broken, the third goes on.
track = startTrack(SUNE, frame, 3)!;
for (const q of repQuarters(SUNE, 120, null, 0, 0)) track = trackQuarter(track, q);
track = trackQuarter(track, { face: frame.R, amount: 1, cubeTime: 2000 });
track = trackQuarter(track, { face: frame.F, amount: 1, cubeTime: 2100 });
eq(track.broken, true, "F for U: a mistake");
track = goOnTrack(track);
for (const q of repQuarters(SUNE, 120, null, 0, 4000)) track = trackQuarter(track, q);
eq(track.done.map((r) => r.broken), [false, true, false], 'the second broken');
eq(trackDone(track), true, 'and done');
reading = readReps(track.done, 7, true);
eq([reading.broken, reading.stopCount, reading.reps[1].ms], [1, 0, null], 'one broken, no stop, no time for it');
console.log('  algorithm repeat: stops before one move, a mistake');

console.log(`verify-drills-ll: ok, ${checks} checks`);
