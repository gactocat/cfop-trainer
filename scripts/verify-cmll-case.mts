// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-cmll-case.mts
//
// A Roux solve's CMLL case (data/cmll-cases.ts, lib/solve/cmll-case.ts). The
// 42 algorithms give 42 different states of the top's corners, and with the
// solved one that is every state there is (all 648 ways to place and turn
// them, but for a turn of the top before and after). Each set's cases are
// turned alike, as the set is by definition; the algorithms seen in a mirror
// give the names seen in one. A case reads the same for every bottom colour
// and side, held from either end, with the slice turned anywhere, after any
// turn of the top and whatever the edges do. The developer cube's Roux
// solves all get a name or a skip, a CFOP solve none for CMLL.
import assert from 'node:assert/strict';
import { CMLL_CASES, CMLL_SETS } from '@/data/cmll-cases';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { invertAlg } from '@/lib/invert-alg';
import { applyTurn, FACES, SOLVED, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { colourFace, colourFrame, turnedDown, type ColourHolding } from '@/lib/smart-cube/holding';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import type { TestCubeTurn } from '@/lib/smart-cube/test-cube';
import { OPPOSITE } from '@/lib/solve/cfop-split';
import { cmllCaseOf, cmllCases, cmllShortNames, topCornersKey } from '@/lib/solve/cmll-case';
import { modeCubeSolve, modeRecordStages, readModeRecord } from '@/lib/solve/mode-record';
import { rouxFrame } from '@/lib/solve/roux-method';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { isCaseStage, recordStageCases, stageCaseName } from '@/lib/solve/stage-case';
import { recordSkips } from '@/lib/solve/stage-skips';
import { paceSolution, solveCfop, type CfopPace } from '@/lib/solver/cfop-solver';
import { paceRoux, solveRoux } from '@/lib/solver/roux-solver';
import { initTwoPhase, invertMoves, randomCubeState, solveTwoPhase } from '@/lib/solver/two-phase';

let checks = 0;
const ok = (condition: boolean, message: string) => { assert.ok(condition, message); checks++; };
const eq = <T,>(actual: T, expected: T, message: string) => { assert.deepEqual(actual, expected, message); checks++; };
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
const all = CMLL_SETS.flatMap((set) => Object.entries(CMLL_CASES[set]).map(([name, algorithm]) => ({ set, name, id: `${set} ${name}`, algorithm })));

// --- The list is whole
eq(CMLL_SETS.map((set) => Object.keys(CMLL_CASES[set]).length), [2, 4, 6, 6, 6, 6, 6, 6], 'two in O, four in H, six in each other set');
eq(cmllCases().size, 42, '42 algorithms, 42 states');
eq(cmllShortNames('Antisune Right Bar'), { lettered: 'As Right Bar', set: 'Antisune', letter: 'As' }, 'Antisune shorter');
eq(cmllShortNames('Sune Left Bar'), { lettered: 'S Left Bar', set: 'Sune', letter: 'S' }, 'Sune shorter');
eq(cmllShortNames('Pi X Checkerboard'), { lettered: 'Pi X Checkerboard', set: 'Pi', letter: 'Pi' }, 'the other sets have no letter of their own');
eq(new Set(all.map(({ id }) => cmllShortNames(id).lettered)).size, 42, 'lettered, still 42 names');
const states = new Set<number>();
let ways = 0;
const places = [0, 1, 2, 3];
const orders = places.flatMap((a) => places.flatMap((b) => places.flatMap((c) => places.map((d) => [a, b, c, d])))).filter((p) => new Set(p).size === 4);
for (const order of orders) {
  for (let t = 0; t < 27; t++) {
    const twists = [t % 3, Math.floor(t / 3) % 3, Math.floor(t / 9)];
    twists.push((6 - twists[0] - twists[1] - twists[2]) % 3);
    states.add(topCornersKey({ ...SOLVED, cp: [...order, 4, 5, 6, 7], co: [...twists, 0, 0, 0, 0] } as CubeState, 'U')!);
    ways++;
  }
}
eq([ways, states.size], [648, 43], 'every state of four corners: 648, 43 but for turns of the top');
eq([...states].filter((key) => !cmllCases().has(key)), [topCornersKey(SOLVED, 'U')!], 'every one is named but the solved one');

/** The cube that `algorithm` solves the corners of, held white on top. */
const setup = (algorithm: string, frame = colourFrame({ top: 'white', front: 'green' })!) => {
  const plan = planSetup(invertAlg(algorithm), frame)!;
  assert.equal(plan.finalFrame.U + plan.finalFrame.F, frame.U + frame.F, `${algorithm}: ends as held`);
  return applyPlan(SOLVED, plan);
};
/** Each top corner's twist, going round, from whichever corner reads least: what the corners' turning is, without their places. */
const turning = (state: CubeState) => {
  const round = [0, 1, 2, 3].map((place) => state.co[place]);
  return places.map((n) => [...round.slice(n), ...round.slice(0, n)].join('')).sort()[0];
};
const turnings = CMLL_SETS.map((set) => {
  const each = new Set(Object.values(CMLL_CASES[set]).map((algorithm) => turning(setup(algorithm))));
  eq(each.size, 1, `${set}: all its corners turned alike`);
  return [...each][0];
});
eq(new Set(turnings).size, CMLL_SETS.length, 'each set turned its own way');
eq(turnings.map((t) => [...t].filter((c) => c === '0').length), [4, 0, 0, 2, 2, 1, 1, 2], 'corners already turned right: O all, H and Pi none, Sune and Antisune one, the others two');

// In a mirror left is right: so are the names, and Sune is Antisune.
const MIRROR: Record<string, string> = { R: 'L', L: 'R', r: 'l', l: 'r' };
const mirrored = (algorithm: string) => algorithm.split(' ').map((move) => (MIRROR[move[0]] ?? move[0]) + (move.endsWith('2') ? '2' : move.endsWith("'") ? '' : "'")).join(' ');
const SWAPS: readonly (readonly [string, string])[] = [['Forward Slash', 'Back Slash'], ['Left Bar', 'Right Bar'], ['Mirror', 'Inverse'], ['Front Commutator', 'Back Commutator']];
for (const { set, name, id, algorithm } of all) {
  // Pi's bars are held to look at from the front, so a mirror leaves them.
  const swap = set === 'Pi' && name.endsWith('Bar') ? undefined : SWAPS.find((pair) => pair.includes(name));
  const seen = `${set === 'Sune' ? 'Antisune' : set === 'Antisune' ? 'Sune' : set} ${swap ? swap[swap[0] === name ? 1 : 0] : name}`;
  eq(cmllCases().get(topCornersKey(setup(mirrored(algorithm)), 'U')!), seen, `${id} in a mirror is ${seen}`);
}

// --- However it is held
const random = seeded(11);
let held = 0;
for (const bottom of FACES) {
  for (const left of FACES.filter((f) => f !== bottom && f !== OPPOSITE[bottom])) {
    const top = OPPOSITE[bottom];
    for (const { id, algorithm } of all) {
      let state = setup(algorithm, rouxFrame({ left, bottom }, 0));
      state = applyTurn(state, top, Math.floor(random() * 4));
      // Two edges of the top the other way about, as the last six edges may be.
      const ep = [...state.ep];
      const [a, b] = [0, 1, 2, 3].map((k) => (k + Math.floor(random() * 4)) % 4);
      [ep[a], ep[b]] = [ep[b], ep[a]];
      state = { ...state, ep };
      for (const offset of [0, 1, 2, 3]) {
        const turned = applyTurn(applyTurn(state, left, offset), OPPOSITE[left], 4 - offset);
        eq(cmllCaseOf(turned, { left, bottom }, offset), id, `${id}: ${bottom} at the bottom, ${left} at the left, the slice ${offset} quarters off`);
        eq(cmllCaseOf(turned, { left: OPPOSITE[left], bottom }, (4 - offset) % 4), id, `${id}: held from the other end`);
        held += 2;
      }
    }
    for (const n of [0, 1, 2, 3]) eq(cmllCaseOf(applyTurn(SOLVED, top, n), { left, bottom }, 0), 'skip', 'right but for a turn of the top: a skip');
  }
}
eq(cmllCaseOf(applyTurn(SOLVED, 'R', 1), { left: 'L', bottom: 'D' }, 0), null, 'a corner of the top in a block: none');

// --- Solves
initTwoPhase();
const WCA: ColourHolding = { top: 'white', front: 'green' };
const PACE: CfopPace = { cross: { tps: 5, recogMs: 0 }, f2l: { tps: 5, recogMs: 600 }, oll: { tps: 6, recogMs: 500 }, pll: { tps: 6, recogMs: 500 } };
const OLL = Object.values(OLL_PRESET_ALGORITHMS);
const PLL = Object.values(PRESET_ALGORITHMS);
function recordOf(start: CubeState, paced: { turn: TestCubeTurn; waitMs: number }[]): SolveRecord {
  const scramble = invertMoves(solveTwoPhase(start, { targetLength: 22, timeLimitMs: 5000 })!).map((m) => `${m.face}${m.amount === 1 ? '' : m.amount === 2 ? '2' : "'"}`).join(' ');
  let t = 1000;
  let state = start;
  return modeCubeSolve('cfop', {
    scramble, scrambleHolding: WCA, start,
    turns: paced.map(({ turn: [face, amount], waitMs }) => ({ face, amount, cubeTime: (t += waitMs), state: (state = applyTurn(state, face, amount)) })),
  });
}
const met = new Map<string, number>();
const MADE = 300;
let solves = 0;
for (let i = 0; i < MADE; i++) {
  const r = seeded(90_000 + i);
  const start = randomCubeState(r);
  const record = recordOf(start, paceRoux(solveRoux(start, { bottom: FACES[i % 6], algorithms: [...OLL, ...PLL].flat(), random: r })!, PACE, r, (['off', 'mild', 'strong'] as const)[i % 3]));
  if (!readModeRecord(record)?.roux) continue;
  solves++;
  const cases = recordStageCases(record);
  const cmll = cases.cmll;
  ok(!!cmll && cmll.stage === 'cmll' && Object.keys(cases).length === 1, `${i}: its CMLL has a case, and nothing else has`);
  const skip = 'skip' in cmll!;
  eq(skip, modeRecordStages(record)!.find((s) => s.stage === 'cmll')!.skipped, `${i}: a skip where the table shows one`);
  eq(recordSkips(record).has('cmll'), skip, `${i}: and where the figures leave one out`);
  const name = 'id' in cmll! ? stageCaseName(cmll) : 'Skip';
  if ('id' in cmll!) ok(name.startsWith(`${cmllShortNames(name).set} `), `${i}: its set alone`);
  met.set(name, (met.get(name) ?? 0) + 1);
}
ok(solves > MADE - 5, `${solves} read as Roux`);
// CMLL skipped, made on purpose (1 in 162 by chance): blocks that leave the corners right, then M and U.
let skips = 0;
for (let i = 0; i < 60; i++) {
  const r = seeded(97_000 + i);
  const moves = (faces: string, count: number) => {
    const out: string[] = [];
    while (out.length < count) {
      const face = faces[Math.floor(r() * faces.length)];
      if (out.length === 0 || out[out.length - 1][0] !== face) out.push(face + ['', '2', "'"][Math.floor(r() * 3)]);
    }
    return out.join(' ');
  };
  const plan = planSetup(`${moves('UDLFB', 8)} ${moves('URrM', 11)} U M U M' U2 M U' M2 U`, 'white-green')!;
  const paced = plan.steps.flatMap(({ turns }) => (Object.entries(turns) as [Face, number][]).flatMap(([face, n], k) =>
    Array.from({ length: n === 2 ? 2 : 1 }, (_, q) => ({ turn: [face, n === 2 ? 1 : n] as TestCubeTurn, waitMs: k > 0 && q === 0 ? 5 : 150 }))));
  const start = [...paced].reverse().reduce((state, { turn: [face, amount] }) => applyTurn(state, face, 4 - amount), SOLVED);
  const record = recordOf(start, paced);
  if (!readModeRecord(record)?.roux) continue;
  eq(recordStageCases(record), { cmll: { stage: 'cmll', skip: true } }, `${i}: CMLL skipped`);
  ok(modeRecordStages(record)!.find((s) => s.stage === 'cmll')!.skipped && recordSkips(record).has('cmll'), `${i}: shown as a skip and left out of the figures`);
  skips++;
}
ok(skips >= 30, `${skips} skips read as Roux`);
for (let i = 0; i < 40; i++) {
  const r = seeded(95_000 + i);
  const start = randomCubeState(r);
  const cross = (['white', 'yellow', 'red', 'blue'] as const)[i % 4];
  const solution = solveCfop(start, { cross: colourFace(cross), frame: turnedDown(colourFrame(WCA)!, cross).frame, oll: OLL, pll: PLL })!;
  const cases = recordStageCases(recordOf(start, paceSolution(start, solution, PACE, r)));
  ok(!cases.cmll && !!cases.oll && !!cases.pll, `${i}: CFOP: its OLL and PLL as before, no CMLL`);
}
ok(isCaseStage('cmll'), 'CMLL is a stage with a case');
console.log(`42 cases and the solved one are all 43 states; ${held} readings held any way; ${solves} Roux solves: ${met.size - (met.has('Skip') ? 1 : 0)} of the 42 cases met, none without a name or a skip; ${skips} with CMLL skipped; 40 CFOP solves as before`);
console.log(`${checks} checks passed`);
