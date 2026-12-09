// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-optimal-ll.mts
//
// OLL and PLL in the fewest moves (lib/solver/optimal-ll.ts) and the
// rotations they leave out (withoutOuterRotations, lib/cube-rotation.ts):
// every preset algorithm (OLL, PLL, F2L) without its outer rotations turns
// the cube as it does with them, from every holding; and for every OLL and
// PLL case, set up on a cube held every way, each of the stage's ways is
// written from the cube as it was held, its first move a turn (no rotation
// before it), finishes the stage a move at a time as `after` says, and
// takes as many moves as the presets read from the cube turned with its
// cross at the bottom took before.
import assert from 'node:assert/strict';
import { F2L_PRESET_ALGORITHMS } from '@/data/f2l-preset-algorithms';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { withoutOuterRotations, rotationNeutral } from '@/lib/cube-rotation';
import { invertAlg } from '@/lib/invert-alg';
import { applyTurn, FACES, SOLVED, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { colourFrame, CUBE_COLOURS, FACE_COLOUR, fitsTop, turnedDown, type Frame } from '@/lib/smart-cube/holding';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import { cfopLevel } from '@/lib/solve/cfop-split';
import { ollCaseOf, pllCaseOf } from '@/lib/solve/stage-case';
import { stageOptimal } from '@/lib/solver/stage-optimal';

let checks = 0;
const ok = (condition: boolean, message: string) => { assert.ok(condition, message); checks++; };
const same = (a: CubeState, b: CubeState) => a.cp.join() === b.cp.join() && a.co.join() === b.co.join() && a.ep.join() === b.ep.join() && a.eo.join() === b.eo.join();
const sameFrame = (a: Frame, b: Frame) => FACES.every((f) => a[f] === b[f]);

const FRAMES: Frame[] = CUBE_COLOURS.flatMap((top) => CUBE_COLOURS.filter((front) => fitsTop(top, front)).map((front) => colourFrame({ top, front })!));
const AUFS = ['', 'U', 'U2', "U'"];

// The rewriting itself.
ok(withoutOuterRotations("y2 R U2 R2 U' R") === "L U2 L2 U' L", 'y2 R U2 R2 U\' R');
ok(withoutOuterRotations("U x' R2 D2 R' x") === "U R2 F2 R'", 'U x\' R2 D2 R\' x');
ok(withoutOuterRotations("R U y R' M2 x") === "R U y R' M2", 'rotations within stay');
const algs = [...Object.values(OLL_PRESET_ALGORITHMS), ...Object.values(PRESET_ALGORITHMS), ...Object.values(F2L_PRESET_ALGORITHMS)].flat();
for (const alg of algs) {
  const bare = withoutOuterRotations(alg);
  const first = bare.split(/\s+/)[0] ?? '';
  ok(!/^[xyz]/.test(first) && !/[xyz]['2]*$/.test(bare.trim()), `no outer rotation: ${alg} -> ${bare}`);
  for (const frame of FRAMES) {
    const [a, b] = [planSetup(alg, frame), planSetup(bare, frame)];
    ok(!!a && !!b, `readable: ${alg} -> ${bare}`);
    ok(same(applyPlan(SOLVED, a!), applyPlan(SOLVED, b!)), `the same turns: ${alg} -> ${bare}`);
  }
}

// The fewest before: the presets read from the cube turned with its cross at the bottom, rotations and all.
function before(state: CubeState, down: Frame, cross: Face, stage: 'oll' | 'pll', id: string): number {
  const presets = stage === 'oll' ? OLL_PRESET_ALGORITHMS[id as never] as string[] : PRESET_ALGORITHMS[id as never] as string[];
  let best = Infinity;
  for (const alg of presets) for (const a of AUFS) for (const b of stage === 'pll' ? AUFS : ['']) {
    const plan = planSetup(`${a} ${alg} ${b}`, down);
    if (plan && plan.steps.length > 0 && cfopLevel(applyPlan(state, plan), cross) >= (stage === 'oll' ? 6 : 7)) best = Math.min(best, plan.steps.length);
  }
  return best;
}

const changed: string[] = [];
let cases = 0;
for (const stage of ['oll', 'pll'] as const) {
  const table = stage === 'oll' ? OLL_PRESET_ALGORITHMS : PRESET_ALGORITHMS;
  for (const presets of Object.values(table) as (readonly string[])[]) {
    FRAMES.forEach((frame, n) => {
      // The cross on any face: mostly the bottom as held.
      const cross = n % 3 === 0 ? FACES[n % 6] : frame.D;
      const down = turnedDown(frame, FACE_COLOUR[cross]).frame;
      const setup = planSetup(invertAlg(rotationNeutral(`${AUFS[n % 4]} ${presets[0]} ${stage === 'oll' ? AUFS[(n >> 2) % 4] : ''}`)), down);
      let state = applyPlan(SOLVED, setup!);
      // An OLL case also has its last layer permuted any way.
      if (stage === 'oll') state = applyPlan(state, planSetup(invertAlg(rotationNeutral(PRESET_ALGORITHMS[(Object.keys(PRESET_ALGORITHMS) as never[])[n % 21]][0])), down)!);
      const met = (stage === 'oll' ? ollCaseOf : pllCaseOf)(state, cross);
      if (!met || 'skip' in met) return;
      cases++;
      const { solutions, fewest } = stageOptimal({ stage, state, frame, cross, id: met.id });
      ok(solutions.length > 0, `${stage} ${met.id}: found`);
      for (const s of solutions) {
        const written = s.moves.join(' ');
        ok(s.rotation === '' && !/^[xyz]/.test(s.moves[0]), `${stage} ${met.id}: no rotation before it: ${written}`);
        const plan = planSetup(written, frame);
        ok(!!plan, `readable: ${written}`);
        ok(cfopLevel(applyPlan(state, plan!), cross) >= (stage === 'oll' ? 6 : 7), `${stage} ${met.id}: ${written} finishes it`);
        ok(s.after!.length === s.moves.length, 'one point a move');
        let t = state;
        plan!.steps.forEach((step, i) => {
          for (const [face, amount] of Object.entries(step.turns)) t = applyTurn(t, face as Face, amount!);
          ok(same(t, s.after![i].state), 'after: each move');
        });
        ok(sameFrame(s.frame, frame), 'held as the stage began');
      }
      const old = before(state, down, cross, stage, met.id);
      if (old !== fewest) changed.push(`${stage} ${met.id}: ${old} -> ${fewest} (${solutions[0].moves.join(' ')})`);
    });
  }
}
console.log(`${cases} OLL and PLL cases held every way`);
console.log(changed.length ? `fewest moves changed:\n  ${changed.join('\n  ')}` : 'fewest moves as before in every case');
console.log(`${checks} checks passed`);
