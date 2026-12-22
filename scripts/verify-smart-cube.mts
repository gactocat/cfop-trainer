// Unit checks for the smart cube model, holdings, setup guide, trainer
// session and support detection. Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-smart-cube.mts
import assert from 'node:assert/strict';
import { cube3x3x3 } from 'cubing/puzzles';
import { KTransformation, type KPattern } from 'cubing/kpuzzle';
import { ALL_F2LS } from '@/data/f2l-definitions';
import { F2L_PRESET_ALGORITHMS } from '@/data/f2l-preset-algorithms';
import { ALL_OLLS } from '@/data/oll-definitions';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { rotationNeutral } from '@/lib/cube-rotation';
import { invertAlg } from '@/lib/invert-alg';
import {
  SOLVED, applyFaceTurns, applyTurn, isF2LSolved, isLastLayerOriented, isSolvedUpToLastLayerTurn, stateEquals, stateFromArrays,
  type Amount, type CubeState, type Face,
} from '@/lib/smart-cube/cube-state';
import { GanGen4Cipher, createCommandMessage, isValidGanGen4Packet, macFromCompanyData, parseMac, toKociembaFacelets, type GanCubeEvent } from '@/lib/smart-cube/gan-gen4';
import { MAC_FORMAT_ERROR, startGanGen4Session, type GanTrafficRecord } from '@/lib/smart-cube/gan-gen4-session';
import { ALL_HOLDINGS, CUBE_HOLDINGS, colourFrame, frameRotation, lastLayerFace, rotateFrame, userNotation, holdingFrame, type CubeHolding, type Frame } from '@/lib/smart-cube/holding';
import { advanceGuide, applyPlan, guideView, isGuideComplete, planSetup, GUIDE_START, type GuideProgress, type SetupPlan } from '@/lib/smart-cube/setup-guide';
import { completionStart, cubingTransformationData, guideHint, HINT_SHARE, moveTimeAt, nextGuideMove, smootherStep, turnBetween } from '@/lib/smart-cube/guide-cube';
import { isPracticeGoal, manualStart, sessionMove, startSession, type TrainerSession } from '@/lib/smart-cube/trainer-session';
import { bluetoothOs, offMeansNoAdapter, smartCubeUnsupported } from '@/lib/smart-cube/support';
import { faceletsDecision } from '@/lib/smart-cube/state-sync';
import { TEST_CUBE_KEYS, TestCube, moveForKey, stepTurns, testCubeTurns, type TestCubeTurn } from '@/lib/smart-cube/test-cube';
import { guideTurns, remainingGuide } from '@/lib/test-cube-hints';
import { buildSmartSolve, mergeTurns, solveNotation, timedMoveCount, turnsPerSecond } from '@/lib/smart-cube/solve-record';
import { liveMoves, readMoveCount, readNotation, readTurns, SLICE_WINDOW_MS, type ReportedTurn } from '@/lib/smart-cube/slice-moves';
import { countMoves } from '@/lib/move-count';
import { isResetGesture, manualStartVirtual, resetVirtual, startVirtual, virtualMove, virtualNotation, type VirtualSession } from '@/lib/smart-cube/virtual-session';
import { displayRotation } from '@/lib/smart-cube/holding';
import { f2lStickeringMask } from '@/lib/f2l-stickering-mask';
import { OLL_STICKERING_MASK, ollStickeringMask } from '@/lib/oll-stickering-mask';

let checks = 0;
const ok = (value: unknown, label: string) => { assert.ok(value, label); checks++; };
const eq = <T,>(a: T, b: T, label: string) => { assert.deepEqual(a, b, label); checks++; };
const facelets = (s: CubeState) => toKociembaFacelets([...s.cp], [...s.co], [...s.ep], [...s.eo]);

// --- cube model
for (const face of ['U', 'R', 'F', 'D', 'L', 'B'] as Face[]) {
  eq(applyTurn(SOLVED, face, 4), SOLVED, `${face}4 is identity`);
  ok(stateEquals(applyTurn(applyTurn(SOLVED, face, 1), face, 3), SOLVED), `${face} ${face}' is identity`);
}
let sexy = SOLVED;
for (let i = 0; i < 6; i++) sexy = applyFaceTurns(sexy, "R U R' U'");
ok(stateEquals(sexy, SOLVED), "(R U R' U')6 is identity");
// Example from gan-web-bluetooth's documentation of the same model.
const fr = applyFaceTurns(SOLVED, 'F R');
eq([fr.cp, fr.co, fr.ep, fr.eo], [[0, 5, 2, 1, 7, 4, 6, 3], [1, 2, 0, 2, 1, 1, 0, 2], [1, 9, 2, 3, 11, 8, 6, 7, 4, 5, 10, 0], [1, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0]], 'F R matches the reference');
eq(facelets(SOLVED), 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB', 'solved facelets');

// --- predicates, both last-layer faces
const TPERM = "R U R' U' R' F R2 U' R' U' R U R' F'";
for (const ll of ['U', 'D'] as const) {
  const turn = (moves: string) => (ll === 'U' ? moves : moves.replace(/[UDRL]/g, (f) => ({ U: 'D', D: 'U', R: 'L', L: 'R' })[f]!));
  ok(isF2LSolved(SOLVED, ll) && isLastLayerOriented(SOLVED, ll) && isSolvedUpToLastLayerTurn(SOLVED, ll), `solved meets every goal (${ll})`);
  const auf = applyFaceTurns(SOLVED, turn('U2'));
  ok(isSolvedUpToLastLayerTurn(auf, ll), `an AUF counts as solved for PLL (${ll})`);
  const sune = applyFaceTurns(SOLVED, turn("R U R' U R U2 R'"));
  ok(isF2LSolved(sune, ll) && !isLastLayerOriented(sune, ll), `Sune keeps F2L, breaks orientation (${ll})`);
  const tperm = applyFaceTurns(SOLVED, turn(TPERM));
  ok(isLastLayerOriented(tperm, ll) && !isSolvedUpToLastLayerTurn(tperm, ll), `T-perm keeps orientation, is not solved (${ll})`);
  ok(!isSolvedUpToLastLayerTurn(applyFaceTurns(tperm, turn('U')), ll), `T-perm plus AUF is still not solved (${ll})`);
  ok(!isF2LSolved(applyFaceTurns(SOLVED, turn('R')), ll), `R breaks F2L (${ll})`);
  ok(!isF2LSolved(applyFaceTurns(SOLVED, turn('D')), ll), `a turn of the opposite face breaks F2L (${ll})`);
}

// --- holdings
eq(lastLayerFace('yellow-blue'), 'D', 'yellow top is the cube D face');
eq(lastLayerFace('white-green'), 'U', 'white top is the cube U face');
const cubeTurns = (plan: SetupPlan) => plan.steps.map((s) => Object.entries(s.turns).map(([f, n]) => `${f}${n === 1 ? '' : n === 2 ? '2' : "'"}`).join('+')).join(' ');
eq(cubeTurns(planSetup("R U R' U'", 'yellow-blue')!), "R D R' D'", 'yellow-blue maps U to D');
eq(cubeTurns(planSetup("R U F", 'yellow-green')!), 'L D F', 'yellow-green maps R to L');
eq(cubeTurns(planSetup("F B", 'yellow-blue')!), 'B F', 'yellow-blue swaps F and B');
eq(cubeTurns(planSetup("R U' F2", 'white-green')!), "R U' F2", 'white-green is the cube frame');
eq(userNotation(holdingFrame('yellow-blue'), 'D', 3), "U'", 'cube D\' reads as U\' with yellow on top');

// --- planning wide turns, slices, rotations and groups
eq(cubeTurns(planSetup('r U', 'white-green')!), 'L F', 'r is L then x');
eq(cubeTurns(planSetup("M U", 'white-green')!), "R+L' B", "M is R L' then x'");
eq(cubeTurns(planSetup('y R', 'white-green')!), 'B', 'a rotation changes the frame only');
eq(cubeTurns(planSetup("(R U)2 R'", 'white-green')!), "R U R U R'", 'groups repeat');
eq(cubeTurns(planSetup("(R U)'", 'white-green')!), "U' R'", 'a primed group is inverted');
eq(planSetup("R U Q", 'white-green'), null, 'unknown tokens are rejected');
const cancelling = planSetup("R U U' F", 'white-green')!;
eq(cubeTurns(cancelling), 'R F', 'turns of one face that cancel are dropped');
eq(cancelling.tokenEnds, [1, 1, 1, 2], 'cancelled tokens count as done with the step before');
eq(cubeTurns(planSetup("R' z' U", 'white-green')!), '', 'a turn and its inverse across a rotation cancel');
eq(cubeTurns(planSetup('R R', 'white-green')!), 'R2', 'repeated turns merge');

// --- independent check against cubing.js: does each preset reach the goal
// in both models? Covers every holding, wide turn, slice and rotation in the data.
const kpuzzle = await cube3x3x3.kpuzzle();
const kSolved = kpuzzle.defaultPattern();
const ROTATIONS = ['', 'x', 'x2', "x'", 'z', "z'"].flatMap((a) => ['', 'y', 'y2', "y'"].map((b) => `${a} ${b}`.trim()));
const PREFIX: Record<string, string> = {
  'yellow-blue': 'x2', 'yellow-green': 'z2', 'yellow-red': 'x2 y', 'yellow-orange': "x2 y'",
  'white-green': '', 'white-blue': 'y2', 'white-red': 'y', 'white-orange': "y'",
};
// The virtual cube is drawn with the same rotations these checks use.
for (const h of CUBE_HOLDINGS) eq(displayRotation(h), PREFIX[h], `display rotation for ${h}`);
function kNormalized(p: KPattern): KPattern {
  for (const r of ROTATIONS) {
    const q = r ? p.applyAlg(r) : p;
    if (q.patternData.CENTERS.pieces.every((x, i) => x === kSolved.patternData.CENTERS.pieces[i])) return q;
  }
  throw new Error('no rotation homes the centres');
}
// cubing.js piece order: corners/edges 0-3 U layer, 4-7 D layer, edges 8-11 middle.
function kGoal(p: KPattern, ll: 'U' | 'D', goal: 'f2l' | 'oll'): boolean {
  const q = kNormalized(p);
  const llSet = ll === 'U' ? [0, 1, 2, 3] : [4, 5, 6, 7];
  for (const orbit of ['CORNERS', 'EDGES'] as const) {
    const d = q.patternData[orbit];
    for (let i = 0; i < d.pieces.length; i++) {
      if (llSet.includes(i)) { if (goal === 'oll' && d.orientation[i] !== 0) return false; continue; }
      if (d.pieces[i] !== i || d.orientation[i] !== 0) return false;
    }
  }
  return true;
}
let compared = 0, reached = 0;
function compare(holding: CubeHolding, alg: string, goal: 'f2l' | 'oll', label: string) {
  const plan = planSetup(alg, holding);
  assert.ok(plan, `${label}: plan`);
  const ll = lastLayerFace(holding);
  const mine = applyPlan(SOLVED, plan);
  const ours = goal === 'f2l' ? isF2LSolved(mine, ll) : isLastLayerOriented(mine, ll);
  const theirs = kGoal(kSolved.applyAlg(`${PREFIX[holding]} ${alg}`), ll as 'U' | 'D', goal);
  assert.equal(ours, theirs, `${label} (${holding}): ours ${ours}, cubing.js ${theirs}`);
  compared++;
  if (ours) reached++;
}
for (const holding of CUBE_HOLDINGS) {
  for (const def of ALL_F2LS) {
    for (const p of F2L_PRESET_ALGORITHMS[def.id]) compare(holding, `${def.setupAlg} ${p}`, 'f2l', `${def.id} ${p}`);
  }
  for (const def of ALL_OLLS) {
    for (const p of OLL_PRESET_ALGORITHMS[def.id]) compare(holding, `${def.setupAlg} ${rotationNeutral(p)}`, 'oll', `${def.id} ${p}`);
  }
  for (const [id, presets] of Object.entries(PRESET_ALGORITHMS)) {
    for (const p of presets) compare(holding, rotationNeutral(p), 'oll', `PLL ${id} ${p}`);
  }
}
checks += compared;
console.log(`  ${compared} preset checks agree with cubing.js (${reached} reach the goal).`);
// Held with any other top (a side colour's last layer), an algorithm in the
// user's notation reaches the goal exactly when it does held yellow-blue,
// whose goal cubing.js agrees with above: presets and random turns.
{
  const goalIn = (holding: CubeHolding, alg: string, goal: 'f2l' | 'oll' | 'pll') => {
    const state = applyPlan(SOLVED, planSetup(alg, holding)!);
    return isPracticeGoal(goal, state, lastLayerFace(holding));
  };
  const algs: [string, 'f2l' | 'oll' | 'pll'][] = [
    ...ALL_F2LS.flatMap((def) => F2L_PRESET_ALGORITHMS[def.id].map((p): [string, 'f2l'] => [`${def.setupAlg} ${p}`, 'f2l'])),
    ...ALL_OLLS.flatMap((def) => OLL_PRESET_ALGORITHMS[def.id].map((p): [string, 'oll'] => [`${def.setupAlg} ${rotationNeutral(p)}`, 'oll'])),
    ...Object.values(PRESET_ALGORITHMS).flatMap((presets) => presets.map((p): [string, 'pll'] => [rotationNeutral(p), 'pll'])),
    ...Object.values(PRESET_ALGORITHMS).flatMap((presets) => presets.map((p): [string, 'oll'] => [rotationNeutral(p), 'oll'])),
  ];
  const noise = ["R U R'", "U", "F R U' R' F'", "R U R' U' M' U R U' r'", "U2 L' U' L", "y R U R'"];
  let same = 0;
  for (const holding of ALL_HOLDINGS.filter((h) => !CUBE_HOLDINGS.includes(h))) {
    for (const [alg, goal] of algs) {
      eq(goalIn(holding, alg, goal), goalIn('yellow-blue', alg, goal), `${holding} ${goal}: ${alg}`);
      same++;
    }
    for (const [i, extra] of noise.entries()) {
      for (const goal of ['f2l', 'oll', 'pll'] as const) {
        const alg = `${algs[i * 37 % algs.length][0]} ${extra}`;
        eq(goalIn(holding, alg, goal), goalIn('yellow-blue', alg, goal), `${holding} ${goal}: ${alg}`);
        same++;
      }
    }
  }
  console.log(`  ${same} goals held with a side colour on top match yellow on top.`);
}

// --- the 3D guide cube: the cube's state handed to cubing.js, the rotation
// for each way of holding it, and the next move it shows.
// The trainers' own setups (below) are walked the same way.
let walkGuide: (alg: string, holding: CubeHolding | Frame, label: string) => void = () => {};
{
  const kOf = (state: CubeState) => new KTransformation(kpuzzle, cubingTransformationData(state));
  // Centre stickers look the same however a centre is turned, so its twist is not compared.
  const same = (a: KTransformation, b: KTransformation) => {
    const [x, y] = [a.transformationData, b.transformationData];
    return JSON.stringify([x.EDGES, x.CORNERS, x.CENTERS.permutation]) === JSON.stringify([y.EDGES, y.CORNERS, y.CENTERS.permutation]);
  };
  const random = (n: number, seed: number) => {
    let x = seed;
    const next = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
    return Array.from({ length: n }, () => `${'URFDLB'[Math.floor(next() * 6)]}${['', '2', "'"][Math.floor(next() * 3)]}`).join(' ');
  };
  for (let i = 0; i < 200; i++) {
    const alg = random(25, i + 1);
    ok(same(kOf(applyFaceTurns(SOLVED, alg)), kpuzzle.algToTransformation(alg)), `the cube's state after ${alg} is cubing.js's`);
  }
  // Each of the 24 frames: the rotation brings the cube face frame[P] to P.
  const CENTRE_ORDER: Face[] = ['U', 'L', 'F', 'R', 'B', 'D'];
  const frames = new Map<string, Frame>();
  for (const top of ['white', 'yellow', 'green', 'blue', 'red', 'orange'] as const) {
    for (const front of ['white', 'yellow', 'green', 'blue', 'red', 'orange'] as const) {
      const frame = colourFrame({ top, front });
      if (frame) frames.set(`${top}-${front}`, frame);
    }
  }
  eq(frames.size, 24, 'every top and front colour that fit make 24 frames');
  for (const [name, frame] of frames) {
    const centres = kSolved.applyAlg(frameRotation(frame)).patternData.CENTERS.pieces;
    eq(CENTRE_ORDER.map((p, i) => CENTRE_ORDER[centres[i]] === frame[p]).every(Boolean), true, `rotation for ${name} (${frameRotation(frame)})`);
  }
  for (const h of CUBE_HOLDINGS) eq(frameRotation(holdingFrame(h)), PREFIX[h], `frame rotation for ${h} is the display rotation`);

  // Shown in the frame it is made in, the next move turns the cube shown now
  // into the cube shown for the move after it: through every preset setup,
  // with its rotations, wide turns and slices, in each holding.
  const shown = (state: CubeState, frame: Frame) => kOf(state).applyAlg(frameRotation(frame));
  const at = (step: number): GuideProgress => ({ step, acc: {}, wrong: [] });
  let stepsShown = 0;
  const walk = (alg: string, holding: CubeHolding | Frame, label: string) => {
    const plan = planSetup(alg, holding);
    assert.ok(plan, `${label}: plan`);
    let state = SOLVED;
    for (let k = 0; k < plan.steps.length; k++) {
      const move = nextGuideMove(plan, at(k));
      const after = applyPlan(SOLVED, plan, k + 1);
      const frameAfter = k + 1 < plan.steps.length ? plan.steps[k + 1].leadFrame : plan.finalFrame;
      assert.ok(same(shown(state, move.frame).applyAlg(move.alg), shown(after, frameAfter)), `${label}: step ${k + 1} (${move.alg})`);
      stepsShown++;
      checks++;
      state = after;
    }
  };
  for (const holding of [...CUBE_HOLDINGS, frames.get('green-red')!]) {
    walk("(U2 l' D' l)5 U'", holding, 'a group of wide turns');
    walk("R' z' U R y (R U R')2 x' M2 d", holding, 'rotations, cancelled turns, groups and slices');
    walk("y2 y2 z U' R2 U R' B U R U' R' U' B' R' U R U R' U' z' U2 y", holding, 'rotations that add up');
    const h = typeof holding === 'string' ? holding : 'green top, red front';
    for (const def of ALL_F2LS) for (const p of F2L_PRESET_ALGORITHMS[def.id]) walk(invertAlg(rotationNeutral(p)), holding, `${def.id} ${p} (${h})`);
    for (const def of ALL_OLLS) for (const p of OLL_PRESET_ALGORITHMS[def.id]) walk(invertAlg(p), holding, `${def.id} ${p} (${h})`);
    for (const [id, presets] of Object.entries(PRESET_ALGORITHMS)) for (const p of presets) walk(invertAlg(p), holding, `PLL ${id} ${p} (${h})`);
  }
  console.log(`  ${stepsShown} next moves shown on the 3D cube lead to the cube shown after them (presets).`);
  walkGuide = walk;

  const plan = (alg: string) => planSetup(alg, 'white-green')!;
  eq(nextGuideMove(plan("R U R'"), at(0)), { frame: holdingFrame('white-green'), alg: 'R' }, 'the first move');
  eq(nextGuideMove(plan("R y R U"), at(1)).alg, 'y R', 'a rotation shows with the move after it');
  eq(nextGuideMove(plan("R y R U"), at(1)).frame, holdingFrame('white-green'), 'from the frame before the rotation');
  eq(nextGuideMove(plan("R U' y'"), at(1)).alg, "U' y'", 'the last move shows the rotation after it');
  eq(nextGuideMove(plan("y2 y2 z U' R"), at(0)).alg, "z U'", 'rotations before a move show as the one they add up to');
  eq(nextGuideMove(plan("R y y"), at(0)).alg, 'R y2', 'and after the last');
  eq(nextGuideMove(plan("R y y'"), at(0)).alg, 'R', 'none when they cancel');
  eq(nextGuideMove(plan('M2 U'), at(0)).alg, 'M2', 'a slice shows as itself');
  eq(nextGuideMove(plan('U U R'), at(0)).alg, 'U U', 'turns merged into one step show together');
  eq(nextGuideMove(plan("(R U)2 F"), at(1)).alg, 'U', 'a group shows its next move');
  eq(nextGuideMove(plan("(U2 l' D' l)5 U'"), at(1)).alg, "l'", 'a wide turn in a group shows as itself');
  eq(nextGuideMove(plan("R' z' U R"), at(0)).alg, "R' z' U R", 'turns that cancel show with the step after them');
  eq(nextGuideMove(plan("R U R'"), at(3)).alg, '', 'nothing after the last');
  // Part of a slice or wide turn: shown held as the cube is, the rest still to turn.
  for (const [alg, face, amount, rest] of [['M2 U', 'R', 1, 'M'], ["M' U", 'R', 3, ''], ['r2 U', 'L', 1, 'r'], ['S2', 'F', 3, 'S'], ['E2 R', 'U', 1, 'E']] as const) {
    const p2 = plan(alg);
    const opposite = { R: 'L', L: 'R', U: 'D', D: 'U', F: 'B', B: 'F' } as const;
    let progress = advanceGuide(p2, GUIDE_START, face, amount);
    let state = applyTurn(SOLVED, face, amount);
    if (alg[0] !== 'r') {
      progress = advanceGuide(p2, progress, opposite[face], amount === 1 ? 3 : 1);
      state = applyTurn(state, opposite[face], amount === 1 ? 3 : 1);
    }
    const move = nextGuideMove(p2, progress);
    if (!rest) { ok(progress.step === 1, `${alg}: one quarter is the whole step`); continue; }
    eq(move.alg, rest, `${alg}: the rest after one quarter`);
    const after = applyPlan(SOLVED, p2, 1);
    ok(same(shown(state, move.frame).applyAlg(move.alg), shown(after, p2.steps[1]?.leadFrame ?? p2.finalFrame)), `${alg}: and it leads to the cube after the step`);
  }
  const r2 = plan('R2 U');
  eq(nextGuideMove(r2, advanceGuide(r2, GUIDE_START, 'R', 1)).alg, 'R', 'the rest of a half turn');
  const wrong = advanceGuide(r2, GUIDE_START, 'F', 1);
  eq(nextGuideMove(r2, wrong).alg, "F'", 'a wrong turn shows taking it back');
  const twoWrong = advanceGuide(r2, wrong, 'U', 3);
  eq(nextGuideMove(r2, twoWrong).alg, 'U', 'the last wrong turn first');
  const yb = planSetup("R U", 'yellow-blue')!;
  eq(nextGuideMove(yb, advanceGuide(yb, GUIDE_START, 'L', 1)).alg, "L'", 'in the user\'s notation for the holding');
  ok(same(shown(applyTurn(SOLVED, 'L', 1), nextGuideMove(yb, advanceGuide(yb, GUIDE_START, 'L', 1)).frame).applyAlg("L'"), shown(SOLVED, holdingFrame('yellow-blue'))), 'taking it back on the 3D cube returns to the cube before it');

  // A turn made on the cube is played on the 3D cube to its end: found from
  // the states before and after, written for the holding, it leads to the
  // cube after it (any holding, any face, either way, and half turns).
  const faces = ['U', 'R', 'F', 'D', 'L', 'B'] as const;
  for (const [i, holding] of [...CUBE_HOLDINGS, colourFrame({ top: 'green', front: 'red' })!].entries()) {
    const frame = typeof holding === 'string' ? holdingFrame(holding) : holding;
    for (const face of faces) {
      for (const amount of [1, 2, 3] as const) {
        const before = applyFaceTurns(SOLVED, ['R U F', "D' L2 B", "F' R' U2"][i % 3]);
        const after = applyTurn(before, face, amount);
        const turn = turnBetween(before, after);
        ok(turn?.face === face && turn.amount === amount, `the ${face}${amount} made is found`);
        ok(same(shown(before, frame).applyAlg(userNotation(frame, face, amount)), shown(after, frame)), `${face}${amount}, played in the holding, leads to the cube after it`);
      }
    }
  }
  eq(turnBetween(SOLVED, applyFaceTurns(SOLVED, 'R U')), null, 'two turns together are not one');
  eq(turnBetween(SOLVED, SOLVED), null, 'no turn, nothing to play');

  // The hint turns a quarter turn to 45° and a half turn to 135° (cubing.js
  // eases a move with smootherstep), after any rotation before it in full.
  ok(Math.abs(smootherStep(moveTimeAt(0.5)) - 0.5) < 1e-6 && Math.abs(moveTimeAt(0.5) - 0.5) < 1e-6, 'half a quarter turn is half its time');
  ok(Math.abs(smootherStep(moveTimeAt(0.75)) * 180 - 135) < 1e-3, `a half turn reaches 135° at ${moveTimeAt(0.75).toFixed(3)} of its time`);
  eq([moveTimeAt(0), moveTimeAt(1)], [0, 1], 'the ends');
  eq(guideHint("R"), { lastStart: 0, lastDuration: 1000, share: HINT_SHARE.quarter }, 'R: a quarter turn to 45°');
  eq(guideHint("U'"), { lastStart: 0, lastDuration: 1000, share: 0.5 }, "U': the same the other way");
  eq(guideHint('R2'), { lastStart: 0, lastDuration: 1500, share: HINT_SHARE.half }, 'R2: a half turn to 135°');
  eq(guideHint("y R2"), { lastStart: 1000, lastDuration: 1500, share: 0.75 }, 'a rotation before it plays in full first');
  eq(guideHint("R U' y'")?.share, 1, 'a step ending in a rotation plays to its end');
  eq(guideHint(''), null, 'no move, no hint');
  // Where a turn made on the cube starts playing, from the hint's angle.
  eq(completionStart({ alg: 'R', share: 0.5 }, 'R'), 0.5, 'R made as R was shown at 45°: from 45°');
  eq(completionStart({ alg: 'R', share: 0.2 }, 'R'), 0.2, 'from wherever it stood');
  eq(completionStart({ alg: 'R', share: 0.5 }, "R'"), 0, 'the other way: from the start');
  eq(completionStart({ alg: 'R', share: 0.5 }, 'U'), 0, 'another face: from the start');
  eq(completionStart({ alg: 'R2', share: 0.25 }, 'R'), 0.5, 'R made while R2 stood at 45°: from 45°');
  eq(completionStart({ alg: 'R2', share: 0.75 }, 'R'), 1, 'R2 past 90°: R is already there');
  eq(completionStart({ alg: "R2", share: 0.5 }, "R'"), 0, 'R2 is shown clockwise: R\' from the start');
  eq(completionStart({ alg: 'y R', share: 0.5 }, 'R'), 0, 'after a rotation: from the start');
  eq(completionStart(null, 'R'), 0, 'no hint: from the start');
}

// --- setup guide
const plan = planSetup("R U2 M' r", 'white-green')!;
const feed = (p: SetupPlan, moves: [Face, Amount][]) => moves.reduce((g, [f, n]) => advanceGuide(p, g, f, n), GUIDE_START);
let g = feed(plan, [['R', 1], ['U', 3], ['U', 3]]);
eq(g.step, 2, "U2 can be turned as U' U'");
eq(guideView(plan, g).doneTokens, 2, 'two tokens done');
g = feed(plan, [['R', 1], ['U', 1], ['U', 1], ['L', 1], ['R', 3]]);
eq(g.step, 3, "M' accepts L then R'");
g = feed(plan, [['R', 1], ['U', 1], ['U', 1], ['R', 3], ['L', 1]]);
eq(g.step, 3, "M' accepts R' then L");
g = feed(plan, [['R', 1], ['F', 1], ['F', 1]]);
eq(g.wrong, [{ face: 'F', amount: 2 }], 'wrong turns of one face merge');
eq(guideView(plan, g).undo, 'F2', 'undo shows the merged turn');
g = advanceGuide(plan, g, 'F', 2);
eq([g.step, g.wrong.length], [1, 0], 'undoing returns to the path');
g = feed(plan, [['R', 1], ['U', 1]]);
eq(guideView(plan, g).remaining, 'U', 'half done U2 needs one more U');
const yb = planSetup("R U", 'yellow-blue')!;
eq(guideView(yb, feed(yb, [['R', 1], ['B', 1]])).undo, "F'", 'undo is written in the user frame');

// --- trainer session: F2L with yellow on top
const f2lPlan = planSetup("R U R'", 'yellow-blue')!;
// Yellow on top: the last layer is the cube's D face.
let session: TrainerSession = startSession('f2l', 'D', f2lPlan, applyFaceTurns(SOLVED, 'D'));
eq(session.phase, 'setup', 'F2L solved with any last layer is a base');
let state = session.base!;
const turn = (face: Face, amount: 1 | 3, t: number) => {
  state = applyTurn(state, face, amount);
  const r = sessionMove(session, { face, amount, cubeTime: t, state });
  session = r.session;
  return r.event;
};
eq(turn('R', 1, 100), null, 'first setup turn');
eq(turn('D', 1, 200), null, 'second setup turn (U is the cube D face)');
eq(turn('R', 3, 300), 'ready', 'setup done is ready');
// Solve with the inverse, R U' R' (cube R D' R').
eq(turn('R', 1, 1300), 'start', 'first solving turn starts');
eq(session.recognitionMs, 1000, 'recognition is ready to first turn');
eq(turn('D', 3, 1700), null, 'not solved yet');
eq(turn('R', 3, 2100), 'stop', 'F2L solved stops');
eq(session.elapsedMs, 800, 'elapsed is first turn to last turn on the cube clock');
eq(session.solveTurns.map((x) => `${x.face}${x.amount === 3 ? "'" : ''}@${x.cubeTime}`), ['R@1300', "D'@1700", "R'@2100"], 'solving turns are kept with cube times');
const record = buildSmartSolve({
  id: 'x', recordedAt: '2026-11-23T00:00:00.000Z', practice: 'f2l', caseId: 'F2L-1', holding: 'yellow-blue', scramble: "R U R'",
  turns: session.solveTurns, recognitionMs: session.recognitionMs, executionMs: session.elapsedMs!,
});
eq([record.moveCount, record.tps, record.turns.map((x) => x.t), record.startCubeTime], [3, 3.75, [0, 400, 800], 1300], 'record counts, TPS and relative times');
eq(solveNotation(record), "R U' R'", 'the record reads in the holding it was made with');

// Wrong turns, then re-solving F2L by other means, restarts the setup.
session = startSession('f2l', 'D', f2lPlan, SOLVED);
state = SOLVED;
turn('F', 1, 10);
eq(session.progress.wrong.length, 1, 'a wrong turn is tracked');
turn('F', 3, 20);
eq([session.phase, session.progress.wrong.length], ['setup', 0], 'taking it back clears it');
// A last-layer pre-turn before starting is absorbed into the base.
turn('D', 1, 30);
turn('D', 1, 40); // a half turn arrives as two quarter turns
eq([session.phase, session.progress.step], ['setup', 0], 'a pre-AUF restarts the setup from the new base');
ok(stateEquals(session.base!, applyFaceTurns(SOLVED, 'D2')), 'the base includes the pre-AUF');

// Not at a base: wait until the goal state appears.
session = startSession('pll', 'D', planSetup(TPERM, 'yellow-blue')!, applyFaceTurns(SOLVED, 'R'));
state = applyFaceTurns(SOLVED, 'R');
eq(session.phase, 'need-base', 'a scrambled cube needs solving first');
turn('R', 3, 10);
eq(session.phase, 'setup', 'solving it captures the base');

// PLL stops at solved apart from the final AUF; manual start keeps no cube time.
session = manualStart(startSession('pll', 'D', planSetup(TPERM, 'yellow-blue')!, SOLVED));
state = applyFaceTurns(SOLVED, 'D');
eq(sessionMove(session, { face: 'D', amount: 1, cubeTime: 5, state }).event, 'stop', 'an AUF away from solved stops PLL');
eq(sessionMove(session, { face: 'D', amount: 1, cubeTime: 5, state }).session.elapsedMs, null, 'manual start leaves the time to the trainer');

// --- whole attempts on the setups the trainers actually show: turning the
// planned setup reaches ready exactly at the end, and solving stops the timer.
const { computePracticeSetup } = await import('@/lib/solve/practice-setup');
const { buildF2LSetup } = await import('@/lib/f2l-scramble');
const { splitF2LAuf } = await import('@/lib/f2l-auf');
const { buildLastLayerSetup } = await import('@/lib/last-layer-setup');
const { splitAuf } = await import('@/lib/auf-from-algorithm');
const { AUFS } = await import('@/types/pll');
function attempt(practice: 'f2l' | 'oll' | 'pll', holding: CubeHolding, scramble: string, solution: string, label: string) {
  walkGuide(scramble, holding, `${label}: the 3D guide`);
  const setupPlan = planSetup(scramble, holding);
  const solvePlan = planSetup(solution, holding);
  assert.ok(setupPlan && solvePlan, `${label}: plans`);
  let st = startSession(practice, lastLayerFace(holding), setupPlan, SOLVED);
  let cube = SOLVED;
  let time = 0;
  const events: string[] = [];
  const feed = (p: SetupPlan) => {
    for (const step of p.steps) {
      for (const [face, n] of Object.entries(step.turns) as [Face, Amount][]) {
        // A half turn arrives as two quarter turns.
        for (const amount of (n === 2 ? [1, 1] : [n]) as (1 | 3)[]) {
          cube = applyTurn(cube, face, amount);
          const r = sessionMove(st, { face, amount, cubeTime: (time += 100), state: cube });
          st = r.session;
          if (r.event) events.push(r.event);
        }
      }
    }
  };
  feed(setupPlan);
  assert.deepEqual(events, setupPlan.steps.length ? ['ready'] : [], `${label}: ready once, at the end of the setup`);
  feed(solvePlan);
  assert.equal(st.phase, 'done', `${label}: solving stops the timer (${events.join(',')})`);
  assert.ok(st.elapsedMs !== null && st.elapsedMs >= 0, `${label}: elapsed on the cube clock`);
  assert.equal(st.solveTurns[st.solveTurns.length - 1].cubeTime - st.solveTurns[0].cubeTime, st.elapsedMs, `${label}: kept turns span the elapsed time`);
  checks++;
  // No scramble: the same case on a virtual cube, solved by the same turns
  // whatever the physical cube's state.
  let v: VirtualSession | null = startVirtual(practice, holding, scramble, 0);
  assert.ok(v, `${label}: virtual case`);
  assert.ok(!stateEquals(v.caseState, SOLVED) || !setupPlan.steps.length, `${label}: the virtual case is not solved`);
  const vEvents: string[] = [];
  let vt = 1000;
  for (const step of solvePlan.steps) {
    for (const [face, n] of Object.entries(step.turns) as [Face, Amount][]) {
      for (const amount of (n === 2 ? [1, 1] : [n]) as (1 | 3)[]) {
        const r = virtualMove(v!, { face, amount, cubeTime: (vt += 100), hostTime: vt });
        v = r.session;
        if (r.event) vEvents.push(r.event);
      }
    }
  }
  assert.equal(v!.phase, 'done', `${label}: the virtual solve stops (${vEvents.join(',')})`);
  assert.equal(vEvents[0], 'start', `${label}: the first turn starts the virtual attempt`);
  checks++;
}
// The plain setup (the algorithm's inverse) and the setups practice computes
// from it as face turns, exact and with random practice's noise, made once
// and turned in every holding.
const trials: { practice: 'f2l' | 'oll' | 'pll'; setup: string; solution: string; label: string }[] = [];
for (const [practice, presets] of [['oll', OLL_PRESET_ALGORITHMS], ['pll', PRESET_ALGORITHMS]] as const) {
  for (const [id, algs] of Object.entries(presets as Record<string, readonly string[]>)) {
    const { auf, rest: algorithm } = splitAuf(algs[0]);
    for (const offset of AUFS) {
      const plain = buildLastLayerSetup({ auf, algorithm }, 'cube', offset);
      const solution = rotationNeutral(plain.solution);
      trials.push({ practice, setup: plain.scramble, solution, label: `${id} ${offset} plain` });
      for (const noise of offset === 'U0' ? [false, true] : [false]) {
        const setup = computePracticeSetup({ kind: practice, setup: plain.scramble, noise })!;
        trials.push({ practice, setup, solution, label: `${id} ${offset} ${noise ? 'noisy' : 'exact'} ${setup}` });
      }
    }
  }
}
for (const def of ALL_F2LS) {
  const { auf, rest: body } = splitF2LAuf(def.primaryAlg);
  const plain = buildF2LSetup(def.id, { auf, body }, 'in-algorithm').scramble;
  // Whatever the setup leaves in the last layer, the plain setup's inverse solves the pair.
  const solution = invertAlg(plain);
  for (const noise of [false, true]) {
    const setup = computePracticeSetup({ kind: 'f2l', setup: plain, noise })!;
    trials.push({ practice: 'f2l', setup, solution, label: `${def.id} ${noise ? 'noisy' : 'exact'} ${setup}` });
  }
}
let attempts = 0;
for (const holding of ALL_HOLDINGS) {
  for (const { practice, setup, solution, label } of trials) {
    attempt(practice, holding, setup, solution, label);
    attempts++;
  }
}
console.log(`  ${attempts} trainer attempts reach ready and stop in every holding.`);

// --- solve records
eq(mergeTurns([{ face: 'R', amount: 1 }, { face: 'R', amount: 1 }]), [{ face: 'R', amount: 2 }], 'R R is R2');
eq(mergeTurns([{ face: 'R', amount: 1 }, { face: 'R', amount: 3 }, { face: 'U', amount: 1 }]), [{ face: 'U', amount: 1 }], "R R' cancels");
const at = (spec: [Face, number, number][]): ReportedTurn[] => spec.map(([face, amount, t]) => ({ face, amount, t }));
eq(solveNotation({ holding: 'yellow-blue', scramble: '', turns: at([['D', 1, 0], ['D', 1, 100], ['B', 3, 300]]) }), "U2 F'", 'notation follows the holding');
eq(solveNotation({ holding: 'white-green', scramble: '', turns: at([['D', 3, 0]]) }), "D'", 'white-green keeps cube faces');
eq(solveNotation({ holding: 'yellow-blue', scramble: "y R U R' y'", turns: at([['R', 1, 0]]) }), 'R', 'a setup that turns the cube back leaves the holding');
eq(solveNotation({ holding: 'white-green', scramble: 'y', turns: at([['F', 1, 0]]) }), "L", 'a setup that leaves the cube turned reads the solve as held after it');
eq([turnsPerSecond(12, 2000), turnsPerSecond(5, 0)], [6, 0], 'TPS, and zero for no time');

// --- slices: two opposite faces turning the same way at once are M, E or S
{
  const yb = holdingFrame('yellow-blue');
  const wg = holdingFrame('white-green');
  const read = (spec: [Face, number, number][], frame: Frame = yb) => readNotation(at(spec), frame);
  eq(read([['R', 1, 0], ['L', 3, 8]]), 'M', "R and L' together are M");
  eq(read([['L', 3, 0], ['R', 1, 5]]), 'M', 'in either order');
  eq(read([['R', 3, 0], ['L', 1, 5]]), "M'", "R' and L are M'");
  // An M2 on an i4 from yellow on top: each quarter's two faces together, the
  // leading face changing, which read face by face is "L R2 L".
  const m2 = at([['L', 1, 0], ['R', 3, 9], ['R', 3, 105], ['L', 1, 112]]);
  eq(readTurns(m2, yb, { windowMs: -1 }).moves.map((m) => m.move).join(' '), 'L R2 L', 'without slices an M2 reads as L R2 L');
  eq(readNotation(m2, yb), 'M2', 'with them it is M2');
  eq(read([['R', 1, 0], ['L', 3, 8], ['R', 1, 100], ['L', 3, 108]]), 'M2', 'M M is M2');
  eq(read([['R', 1, 0], ['L', 3, 8], ['R', 3, 300], ['L', 1, 308]]), '', "M M' is nothing");
  eq(read([['R', 1, 0], ['L', 3, SLICE_WINDOW_MS]]), 'M', 'the faces may be the window apart');
  eq(read([['R', 1, 0], ['L', 3, SLICE_WINDOW_MS + 1]]), "R L'", 'turns further apart are two turns');
  eq(read([['R', 1, 0], ['L', 1, 5]]), 'R L', 'faces turning toward each other are no slice');
  eq(read([['R', 1, 0], ['U', 1, 3], ['L', 3, 6]], wg), "R U L'", 'nor across a turn on another axis');
  eq(read([['R', 1, 0], ['R', 1, 40], ['L', 3, 50]]), 'R M', 'the closest faces pair, the other is a turn of its own');
  eq(read([['U', 1, 0], ['D', 3, 6]], wg), 'E', "U and D' are E");
  eq(read([['F', 3, 0], ['B', 1, 6]], wg), 'S', "F' and B are S");
  // After a slice the centres sit elsewhere: the turns after it are read as held.
  eq(read([['R', 1, 0], ['L', 3, 8], ['B', 1, 200]], wg), 'M U', 'after M, the face where U was (B) is U');
  eq(readTurns(at([['R', 1, 0], ['L', 3, 8], ['B', 1, 200]]), wg, { windowMs: -1 }).moves.map((m) => m.move).join(' '), "R L' B", 'not read as slices, the same turns were R L\' B');
  eq(readTurns(at([['R', 1, 0], ['L', 3, 8]]), wg).frame, rotateFrame(wg, 'x', -1), 'M leaves the frame turned by x\'');

  // Algorithms with slices, made in every holding the way a cube reports them
  // (a slice's faces 10 ms apart, other turns 150 ms apart), read back as written.
  const reportsOf = (alg: string, frame: Frame) => {
    let t = 0;
    return testCubeTurns(alg, frame)!.turns.map(([face, amount, together], i): ReportedTurn => ({ face, amount, t: i === 0 ? 0 : (t += together ? 10 : 150) }));
  };
  const SLICE_ALGS = [
    "M2 U M U2 M' U M2", "M2 U' M U2 M' U' M2", "M2 U M2 U2 M2 U M2", "M' U M2 U M2 U M' U2 M2",
    "M' U M U2 M' U M", "R U R' U' M' U R U' R'", "E R E' R'", "S U S' U'", "F R U R' U' S R U R' U' F' S'",
  ];
  for (const holding of ALL_HOLDINGS) {
    const frame = holdingFrame(holding);
    for (const alg of SLICE_ALGS) {
      const reports = reportsOf(alg, frame);
      eq(readNotation(reports, frame), alg, `${holding}: "${alg}" reads back as written`);
      eq(readMoveCount(reports, frame), countMoves(alg), `${holding}: "${alg}" counts as many moves as the algorithm`);
    }
  }
  eq(countMoves("M2 U M U2 M' U M2"), readMoveCount(reportsOf("M2 U M U2 M' U M2", yb), yb), 'Ua is 7 moves with or without a cube');

  // The live view: each quarter its own move, a lone quarter becoming its slice once the other face comes.
  const live = (spec: [Face, number, number][]) => liveMoves(spec.map(([face, amount, cubeTime]) => ({ face, amount, cubeTime })), yb);
  eq(live([['R', 1, 1000]]), ['R'], 'a quarter alone shows as itself');
  eq(live([['R', 1, 1000], ['L', 3, 1008]]), ['M'], 'then as the slice');
  eq(live([['L', 1, 0], ['R', 3, 9], ['R', 3, 105], ['L', 1, 112], ['U', 1, 300]]), ["M'", "M'", 'U'], 'an M2 shows as two quarters, then U as held');
  eq(live([['R', 1, 0], ['R', 1, 100]]), ['R', 'R'], 'a half turn shows as its quarters');

  // A solve the trainer timed and its record count a slice as one move.
  const ua = reportsOf("M2 U M U2 M' U M2", yb);
  const timed = ua.map(({ face, amount, t }) => ({ face, amount: amount as 1 | 3, cubeTime: 5000 + t }));
  eq(timedMoveCount({ holding: 'yellow-blue', scramble: "M2 U' M U2 M' U' M2", turns: timed }), 7, 'a timed Ua is 7 moves');
  const uaRecord = buildSmartSolve({
    id: 'ua', recordedAt: '2026-11-27T00:00:00.000Z', practice: 'pll', caseId: 'Ua', holding: 'yellow-blue', scramble: "M2 U' M U2 M' U' M2",
    turns: timed, recognitionMs: 500, executionMs: timed[timed.length - 1].cubeTime - timed[0].cubeTime,
  });
  eq([uaRecord.moveCount, solveNotation(uaRecord)], [7, "M2 U M U2 M' U M2"], 'and its record reads as Ua');
  // A record kept before slices were read (moveCount 12) shows the slices too: the screens read its turns again.
  const older = { ...uaRecord, moveCount: 12 };
  eq(solveNotation(older), "M2 U M U2 M' U M2", 'an older record reads with slices');

  // The test cube makes a slice as a cube reports it: M2 from yellow on top is L R' then R' L, close together.
  eq(stepTurns({ R: 2, L: 2 }), [['L', 1], ['R', 3, true], ['R', 3], ['L', 1, true]], 'the test cube turns M2 as an i4 reports it');
  eq(stepTurns({ R: 1, L: 3 }), [['R', 1], ['L', 3, true]], 'and M as R then L\' with it');
  eq(stepTurns({ R: 2 }), [['R', 1], ['R', 1]], 'a half turn as two quarters');
  eq(stepTurns({ L: 3 }), [['L', 3]], 'the rest of a slice begun as one face');

  // The guide follows a slice however its faces arrive, so M in a setup moves it on.
  const plan = planSetup("M2 U M'", 'yellow-blue')!;
  const advance = (progress: GuideProgress, spec: [Face, Amount][]) => spec.reduce((g, [face, amount]) => advanceGuide(plan, g, face, amount), progress);
  for (const order of [[['L', 1], ['R', 3], ['R', 3], ['L', 1]], [['R', 1], ['L', 3], ['R', 1], ['L', 3]], [['R', 1], ['R', 1], ['L', 1], ['L', 1]]] as [Face, Amount][][]) {
    eq(advance(GUIDE_START, order).step, 1, `M2 as ${order.map(([f, a]) => f + (a === 3 ? "'" : '')).join(' ')} finishes its step`);
  }
  eq(guideView(plan, advance(GUIDE_START, [['L', 1], ['R', 3]])).remaining, "M'", "after M' as the first half of M2, the guide asks for M' again");
  eq(guideView(plan, advance(GUIDE_START, [['L', 1]])).remaining, 'R2 L', 'with only one face of it, for the faces left');
  const wide = planSetup('r2 U', 'white-green')!;
  eq(guideView(wide, advanceGuide(wide, GUIDE_START, 'L', 1)).remaining, 'r', 'after one r of r2, r');
  const afterM2 = advance(GUIDE_START, [['L', 1], ['R', 3], ['R', 3], ['L', 1]]);
  const afterU = advance(afterM2, [['U', 1]]);
  eq(afterU.step, 2, 'then U, as the cube reports it after M2 from yellow on top');
  ok(isGuideComplete(plan, advance(afterU, [['L', 1], ['R', 3]])), "and M' with its faces either way round");
}
eq(manualStart(startSession('pll', 'D', planSetup(TPERM, 'yellow-blue')!, SOLVED)).solveTurns, [], 'a hand-started attempt keeps no turns');

// --- no scramble
{
  const tperm = startVirtual('pll', 'yellow-blue', TPERM, 1000)!;
  ok(stateEquals(tperm.caseState, applyPlan(SOLVED, planSetup(TPERM, 'yellow-blue')!)), 'the virtual case is the setup applied to a solved cube');
  eq(tperm.phase, 'ready', 'the virtual case is ready at once');
  let v = tperm;
  const solveSteps = planSetup(TPERM, 'yellow-blue')!.steps; // T-perm is its own inverse
  const events: string[] = [];
  let t = 5000;
  for (const step of solveSteps) {
    for (const [face, n] of Object.entries(step.turns) as [Face, Amount][]) {
      for (const amount of (n === 2 ? [1, 1] : [n]) as (1 | 3)[]) {
        const r = virtualMove(v, { face, amount, cubeTime: (t += 100), hostTime: t - 3000 });
        v = r.session;
        if (r.event) events.push(r.event);
      }
    }
  }
  eq(events, ['start', 'stop'], 'the first turn starts and the goal stops');
  eq(v.recognitionMs, 1100, 'recognition is case shown to first turn on the host clock');
  eq(v.elapsedMs, v.solveTurns[v.solveTurns.length - 1].cubeTime - v.solveTurns[0].cubeTime, 'elapsed on the cube clock');
  eq(virtualNotation(v).slice(0, 4), ['R', 'U', "R'", "U'"], 'virtual turns read in the holding');
  const again = resetVirtual(v, 9000);
  ok(stateEquals(again.state, again.caseState) && again.phase === 'ready' && again.turns.length === 0, 'reset returns to the case');
  eq(virtualMove(v, { face: 'R', amount: 1, cubeTime: 1, hostTime: 1 }).event, null, 'turns after the stop are ignored');
  const byHand = manualStartVirtual(tperm);
  eq([byHand.phase, byHand.startAt], ['running', null], 'a hand-started virtual attempt has no cube start');
  eq(startVirtual('pll', 'yellow-blue', 'R Q', 0), null, 'an unplannable setup gives no virtual case');
}

// --- the no-scramble reset gesture
{
  const turns = (spec: [Face, 1 | 3, number][]) => spec.map(([face, amount, at]) => ({ face, amount, at }));
  ok(isResetGesture(turns([['R', 1, 0], ['U', 1, 100], ['U', 1, 300], ['U', 1, 500], ['U', 1, 700]])), 'four same turns of one face reset the case');
  ok(isResetGesture(turns([['F', 3, 0], ['F', 3, 200], ['F', 3, 400], ['F', 3, 600]])), 'counter-clockwise works too');
  ok(!isResetGesture(turns([['U', 1, 0], ['U', 1, 200], ['U', 1, 400]])), 'three turns are not enough');
  ok(!isResetGesture(turns([['U', 1, 0], ['U', 1, 200], ['U', 3, 400], ['U', 1, 600]])), 'mixed directions do not reset');
  ok(!isResetGesture(turns([['U', 1, 0], ['R', 1, 200], ['U', 1, 400], ['U', 1, 600]])), 'another face in between does not reset');
  ok(!isResetGesture(turns([['U', 1, 0], ['U', 1, 1000], ['U', 1, 2000], ['U', 1, 3000]])), 'slow turns do not reset');
}

// --- stickering masks for the virtual cube
{
  type Mask = { orbits: Record<string, { pieces: ({ facelets: string[] } | null)[] }> };
  // Which pieces show any colour, per orbit.
  const shown = (mask: Mask) => Object.fromEntries(Object.entries(mask.orbits).map(([orbit, { pieces }]) => [
    orbit, pieces.flatMap((p, i) => (p?.facelets.some((f) => f === 'regular') ? [i] : [])),
  ]));
  eq(ollStickeringMask('D'), OLL_STICKERING_MASK, 'the OLL view keeps its mask');
  eq(shown(f2lStickeringMask('D')), { CORNERS: [0, 1, 2, 3], EDGES: [0, 1, 2, 3, 8, 9, 10, 11], CENTERS: [0, 1, 2, 3, 4] }, 'F2L, yellow top: the yellow layer is grey');
  eq(shown(f2lStickeringMask('U')), { CORNERS: [4, 5, 6, 7], EDGES: [4, 5, 6, 7, 8, 9, 10, 11], CENTERS: [1, 2, 3, 4, 5] }, 'F2L, white top: the white layer is grey');
  eq(shown(ollStickeringMask('D')), { CORNERS: [4, 5, 6, 7], EDGES: [4, 5, 6, 7], CENTERS: [5] }, 'OLL, yellow top: only the yellow layer');
  eq(shown(ollStickeringMask('U')), { CORNERS: [0, 1, 2, 3], EDGES: [0, 1, 2, 3], CENTERS: [0] }, 'OLL, white top: only the white layer');
  // A red top (cubing.js's R): UFR URB DRF DBR, UR DR FR BR, the R centre.
  eq(shown(f2lStickeringMask('R')), { CORNERS: [2, 3, 5, 6], EDGES: [0, 2, 3, 4, 6, 7, 9, 11], CENTERS: [0, 1, 2, 4, 5] }, 'F2L, red top: the red layer is grey');
  eq(shown(ollStickeringMask('R')), { CORNERS: [0, 1, 4, 7], EDGES: [1, 5, 8, 10], CENTERS: [3] }, 'OLL, red top: only the red layer');
  ok((ollStickeringMask('R') as Mask).orbits.CORNERS.pieces[0]!.facelets.join() === 'ignored,ignored,regular', 'OLL, red top: UFR shows its R facelet alone');
  for (const ll of ['U', 'D'] as const) {
    const mask = ollStickeringMask(ll) as Mask;
    ok(Object.values(mask.orbits).every(({ pieces }) => pieces.every((p) => p!.facelets.slice(1).every((f) => f === 'ignored'))), `OLL ${ll}: only the top colour facelet shows`);
  }
}

// --- the GAN Gen4 session shared by the browser and iOS transports
{
  const MAC = '0C:3D:5E:BD:A2:6E';
  const cipher = new GanGen4Cipher(parseMac(MAC)!);
  // A plaintext packet from big-endian bit fields, as the cube sends them.
  const packet = (fields: [number, number][], littleEndian: number[] = []) => {
    let bits = '';
    fields.forEach(([length, value], i) => {
      let word = value.toString(2).padStart(length, '0');
      if (littleEndian.includes(i)) word = (word.match(/.{8}/g) ?? []).reverse().join('');
      bits += word;
    });
    return new Uint8Array((bits.padEnd(160, '0').match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  };
  const solvedFacelets = cipher.encrypt(packet(
    [[8, 0xed], [8, 0x0e], [16, 7], ...[0, 1, 2, 3, 4, 5, 6].map((c): [number, number] => [3, c]),
      ...Array.from({ length: 8 }, (): [number, number] => [2, 0]), ...Array.from({ length: 11 }, (_v, e): [number, number] => [4, e])],
    [2],
  ));

  const events: GanCubeEvent[] = [];
  const traffic: GanTrafficRecord[] = [];
  const reasons: string[] = [];
  const written: Uint8Array[] = [];
  let closes = 0;
  let releaseFirst: () => void = () => {};
  let clock = 1000;
  const session = startGanGen4Session('GANi4_A26E', MAC, {
    onEvent: (e) => events.push(e),
    onTraffic: (r) => traffic.push(r),
    onDisconnect: (reason) => reasons.push(reason),
  }, {
    // The first write is held, to show that the next one waits for it.
    write: (data) => {
      written.push(data);
      return written.length === 1 ? new Promise<void>((resolve) => { releaseFirst = resolve; }) : Promise.resolve();
    },
    close: () => { closes++; },
  }, { now: () => clock++ });

  let threw = '';
  try {
    startGanGen4Session('GAN', 'not a mac', { onEvent() {}, onDisconnect() {} }, { write: async () => {}, close() {} });
  } catch (error) {
    threw = (error as Error).message;
  }
  eq(threw, MAC_FORMAT_ERROR, 'a session needs a valid MAC');
  eq(session.connection.deviceName, 'GANi4_A26E', 'the session keeps the device name');

  session.receive(solvedFacelets);
  const facelets = events.find((e) => e.type === 'FACELETS');
  ok(facelets?.type === 'FACELETS' && facelets.serial === 7, 'a notification decrypts into the cube state event');
  ok(traffic.some((r) => r.op === 'notify' && r.valid === true && r.t >= 1000), 'notifications are logged with the session clock');
  session.receive(new Uint8Array(8));
  ok(traffic.at(-1)?.valid === false && events.length === 1, 'a short notification is logged as invalid and ignored');

  const first = session.connection.sendCommand({ type: 'REQUEST_BATTERY' });
  const second = session.connection.sendCommand({ type: 'REQUEST_HARDWARE' });
  await Promise.resolve();
  eq(written.length, 1, 'a write waits for the one before it');
  releaseFirst();
  await Promise.all([first, second]);
  eq(written.length, 2, 'the queued write goes after the first finishes');
  eq(Buffer.from(written[0]).toString('hex'), Buffer.from(cipher.encrypt(createCommandMessage({ type: 'REQUEST_BATTERY' }))).toString('hex'), 'commands are encrypted with the MAC');
  ok(traffic.filter((r) => r.op === 'write').length === 2, 'writes are logged');

  session.close('test');
  session.close('again');
  session.receive(solvedFacelets);
  eq([closes, reasons], [1, ['test']], 'closing is done once and reported once');
  eq(events.filter((e) => e.type === 'FACELETS').length, 1, 'nothing is handled after closing');

  let silentReasons = 0;
  const failed = startGanGen4Session('GAN', MAC, { onEvent() {}, onDisconnect: () => { silentReasons++; } }, { write: async () => {}, close() {} });
  failed.close('setup failed', false);
  eq(silentReasons, 0, 'a failed setup closes without reporting a disconnect');

  // iOS reports manufacturer data keyed by company id, without the id itself.
  const advertised = new Uint8Array([0x00, 0x00, 0x00, 0x6e, 0xa2, 0xbd, 0x5e, 0x3d, 0x0c]);
  eq(macFromCompanyData({ '257': new DataView(advertised.buffer) }), MAC, 'the MAC comes from the end of the manufacturer data');
  eq(macFromCompanyData({ '257': new DataView(new Uint8Array(3).buffer) }), null, 'too little manufacturer data gives no MAC');
  eq(macFromCompanyData(undefined), null, 'no manufacturer data gives no MAC');
}

// --- support detection
const env = { hasBluetooth: false, secureContext: true, maxTouchPoints: 0, nativeApp: false };
const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';
eq(smartCubeUnsupported({ ...env, hasBluetooth: true, userAgent: CHROME }), null, 'desktop Chrome is supported');
eq(smartCubeUnsupported({ ...env, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' }), 'ios', 'iPhone');
eq(smartCubeUnsupported({ ...env, maxTouchPoints: 5, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15' }), 'ios', 'iPad reporting a Mac');
eq(smartCubeUnsupported({ ...env, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15' }), 'safari', 'Safari on a Mac');
eq(smartCubeUnsupported({ ...env, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.0; rv:140.0) Gecko/20100101 Firefox/140.0' }), 'firefox', 'Firefox');
eq(smartCubeUnsupported({ ...env, hasBluetooth: true, secureContext: false, userAgent: CHROME }), 'insecure', 'http');
eq(smartCubeUnsupported({ ...env, nativeApp: true, hasBluetooth: false, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148' }), null, 'the iOS app connects through its plugin');
eq(bluetoothOs('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0'), 'windows', 'Bluetooth guide: Edge on Windows');
eq(bluetoothOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'), 'macos', 'Bluetooth guide: Chrome on a Mac');
eq(bluetoothOs('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'), 'android', 'Bluetooth guide: Android, not Linux');
eq(bluetoothOs('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'), 'chromeos', 'Bluetooth guide: ChromeOS');
eq(bluetoothOs('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'), 'linux', 'Bluetooth guide: Linux');
eq(bluetoothOs('Mozilla/5.0 (X11; Linux x86_64)', 'Android'), 'android', 'Bluetooth guide: client hints win over a desktop user agent');
// Chrome's "off" is no adapter (IsPresent) but on a Mac, whose adapter is absent while off, and Android phones, which all have one.
eq(offMeansNoAdapter('windows'), true, 'Bluetooth guide: off on Windows means no adapter');
eq(offMeansNoAdapter('linux') && offMeansNoAdapter('chromeos') && offMeansNoAdapter('other'), true, 'Bluetooth guide: and on Linux, ChromeOS and the rest');
eq(offMeansNoAdapter('macos') || offMeansNoAdapter('android'), false, 'Bluetooth guide: off on a Mac or Android phone means off');

// --- Mark as solved: the reset sent to the cube, and which state reports count
const reset = createCommandMessage({ type: 'REQUEST_RESET' });
eq(Buffer.from(reset).toString('hex'), 'd20d05397700000123456789ab00000000000000', 'the reset command, as smartcube-web-bluetooth sends it');
const turned = applyFaceTurns(SOLVED, "R U");
eq(faceletsDecision({ reported: turned, serial: 5, lastMoveSerial: 5, confirmingReset: false }), 'apply', 'a report with no turn in flight is taken');
eq(faceletsDecision({ reported: turned, serial: 6, lastMoveSerial: 5, confirmingReset: false }), 'skip', 'a report ahead of the turns applied waits');
eq(faceletsDecision({ reported: turned, serial: 9, lastMoveSerial: null, confirmingReset: false }), 'apply', 'after a reset the next report sets the baseline');
eq(faceletsDecision({ reported: turned, serial: 5, lastMoveSerial: null, confirmingReset: true }), 'skip', 'an older report cannot undo the reset');
eq(faceletsDecision({ reported: SOLVED, serial: 0, lastMoveSerial: null, confirmingReset: true }), 'confirm-reset', 'the cube confirms the reset');
eq(faceletsDecision({ reported: SOLVED, serial: 3, lastMoveSerial: 7, confirmingReset: true }), 'confirm-reset', 'whatever its move counter');

// --- The test cube: keys, moves in the user's notation, and a real session
eq(moveForKey('i'), 'R', 'I turns R');
eq(moveForKey('K'), "R'", 'keys ignore case');
eq(moveForKey('z'), null, 'an unmapped key turns nothing');
for (const [key, move] of Object.entries(TEST_CUBE_KEYS)) {
  ok(testCubeTurns(move, holdingFrame('yellow-blue')) !== null, `key ${key} (${move}) can be made`);
}
for (const holding of ALL_HOLDINGS) {
  const home = holdingFrame(holding);
  for (const alg of ["R U R' U'", "r U R' U' r' F R F'", "M2 U M U2 M' U M2", "y R U2 R' x' U z2 F", "(R U R' U')3 R2"]) {
    const planned = testCubeTurns(alg, home)!;
    const viaTurns = planned.turns.reduce((st, [face, amount]) => applyTurn(st, face, amount), SOLVED);
    ok(stateEquals(viaTurns, applyPlan(SOLVED, planSetup(alg, holding)!)), `${holding}: "${alg}" turns the cube as the setup guide expects`);
    ok(planned.turns.every(([, amount]) => amount === 1 || amount === 3), `${holding}: "${alg}" is made of quarter turns`);
  }
  const rotated = testCubeTurns('y', home)!;
  eq(rotated.turns.length, 0, 'a rotation turns no face');
  const after = testCubeTurns('R', rotated.frame)!;
  eq(after.turns, testCubeTurns('y R', home)!.turns, `${holding}: a rotation changes the grip for the next move`);
}
eq(testCubeTurns('R Q', holdingFrame('yellow-blue')), null, 'an unknown move is refused');
// Every preset's setup, made by the test cube, brings the guide to ready.
let testCubeSetups = 0;
for (const holding of ALL_HOLDINGS) {
  for (const [practice, presets] of [['pll', PRESET_ALGORITHMS], ['oll', OLL_PRESET_ALGORITHMS]] as const) {
    for (const algs of Object.values(presets) as readonly (readonly string[])[]) {
      for (const alg of algs) {
        const setup = invertAlg(rotationNeutral(alg));
        const plan = planSetup(setup, holding);
        if (!plan) continue;
        let session = startSession(practice, lastLayerFace(holding), plan, SOLVED);
        let state = SOLVED;
        let time = 0;
        for (const [face, amount] of testCubeTurns(setup, holdingFrame(holding))!.turns) {
          state = applyTurn(state, face, amount);
          session = sessionMove(session, { face, amount, cubeTime: (time += 100), state }).session;
        }
        ok(session.phase === 'ready', `${holding} ${practice}: the test cube makes "${setup}"`);
        testCubeSetups++;
      }
    }
  }
}
console.log(`  ${testCubeSetups} preset setups made by the test cube reach ready.`);
// The rest of a guide, from part way, with a wrong turn on the way: its turns reach ready.
let guideRests = 0;
for (const holding of ALL_HOLDINGS) {
  for (const algs of Object.values(OLL_PRESET_ALGORITHMS) as readonly (readonly string[])[]) {
    const setup = invertAlg(rotationNeutral(algs[0]));
    const plan = planSetup(setup, holding);
    if (!plan) continue;
    const all = testCubeTurns(setup, holdingFrame(holding))!.turns;
    for (const cut of [0, 1, Math.floor(all.length / 2)]) {
      let session = startSession('oll', lastLayerFace(holding), plan, SOLVED);
      let state = SOLVED;
      let time = 0;
      const make = ([face, amount]: TestCubeTurn) => {
        state = applyTurn(state, face, amount);
        session = sessionMove(session, { face, amount, cubeTime: (time += 100), state }).session;
      };
      all.slice(0, cut).forEach(make);
      if (cut === 1) make(['F', 1]);
      if (session.phase !== 'setup') continue;
      const rest = guideTurns(plan, session.progress);
      rest.turns.forEach(make);
      // `make` changes the session; read its phase afresh.
      ok((session.phase as string) === 'ready', `${holding}: "${setup}" finished from turn ${cut}${cut === 1 ? ' after a wrong turn' : ''}`);
      guideRests++;
    }
  }
}
console.log(`  ${guideRests} guides finished from part way by the test cube.`);
eq(remainingGuide(['R', 'U', "R'"], { doneTokens: 1, remaining: '', undo: '' }), "U R'", 'what is left of a guide');
eq(remainingGuide(['R2', 'U', "R'"], { doneTokens: 0, remaining: 'R', undo: "F'" }), "F' R U R'", 'with turns to take back and a step half done');

{
  const cube = new TestCube();
  const events: GanCubeEvent[] = [];
  const traffic: GanTrafficRecord[] = [];
  let disconnected = false;
  const conn = cube.open({ onEvent: (e) => events.push(e), onTraffic: (r) => traffic.push(r), onDisconnect: () => { disconnected = true; } });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  for (const type of ['REQUEST_FACELETS', 'REQUEST_HARDWARE', 'REQUEST_BATTERY'] as const) await conn.sendCommand({ type });
  await settle();
  const facelets = events.find((e) => e.type === 'FACELETS');
  ok(facelets?.type === 'FACELETS' && facelets.facelets === toKociembaFacelets([0, 1, 2, 3, 4, 5, 6, 7], [0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], Array(12).fill(0)), 'the test cube reports itself solved');
  const hardware = events.find((e) => e.type === 'HARDWARE');
  ok(hardware?.type === 'HARDWARE' && hardware.hardwareName === 'Developer cube', 'it names itself, not as a GAN cube (no MAC is remembered)');
  ok(events.some((e) => e.type === 'BATTERY' && e.batteryLevel === 100), 'it reports a full battery');
  for (const [face, amount] of testCubeTurns("R U' F2", holdingFrame('white-green'))!.turns) cube.turn(face, amount);
  await settle();
  const moves = events.filter((e) => e.type === 'MOVE').map((e) => (e.type === 'MOVE' ? e.move : ''));
  eq(moves, ['R', "U'", 'F', 'F'], 'turns arrive as the driver reads a real cube\'s');
  await conn.sendCommand({ type: 'REQUEST_FACELETS' });
  await settle();
  const reported = events.filter((e) => e.type === 'FACELETS').pop();
  ok(reported?.type === 'FACELETS' && stateEquals(stateFromArrays(reported.state.CP, reported.state.CO, reported.state.EP, reported.state.EO)!, applyFaceTurns(SOLVED, "R U' F2")), 'its state report follows the turns');
  await conn.sendCommand({ type: 'REQUEST_RESET' });
  ok(stateEquals(cube.state, SOLVED), 'the reset makes it solved');
  ok(traffic.filter((r) => r.op === 'notify').every((r) => r.valid), 'every notification passes the packet check');
  ok(traffic.filter((r) => r.op === 'notify').every((r) => isValidGanGen4Packet(Buffer.from(r.plain, 'hex'))), 'and decrypts with the cube\'s MAC');
  conn.disconnect();
  ok(disconnected && !cube.connected, 'disconnecting ends the link');
}

console.log(`All ${checks} smart cube checks passed.`);
