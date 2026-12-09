// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-stage-algorithm.mts
//
// A solve's OLL and PLL read against the case's algorithms
// (lib/solve/stage-algorithm.ts) and the slips in its turns
// (markSlips, lib/smart-cube/slice-moves.ts): a stage that is a preset
// algorithm with or without AUFs, made from another side, or with a slip in
// it, matches; another does not. A face turned more than its move needed
// (U U', U U U, U2 U', R' R2) is a slip; U U (a cube's U2) and turns of
// another face between (R U R') are not.
import assert from 'node:assert/strict';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { withoutOuterRotations } from '@/lib/cube-rotation';
import type { Face } from '@/lib/smart-cube/cube-state';
import { colourFrame, type Frame } from '@/lib/smart-cube/holding';
import { planSetup } from '@/lib/smart-cube/setup-guide';
import { markSlips } from '@/lib/smart-cube/slice-moves';
import { matchedAlgorithm } from '@/lib/solve/stage-algorithm';

let checks = 0;
const eq = (actual: unknown, expected: unknown, message: string) => { assert.deepEqual(actual, expected, message); checks++; };

// Held as the cube's faces are named (white on top, green in front), the cross on cube face D.
const frame: Frame = colourFrame({ top: 'white', front: 'green' })!;

/** Quarter turns as a cube reports them (U2 as U U), 100 ms apart, from moves written as the cube is held. */
function reported(moves: string): { face: Face; amount: 1 | 3; t: number }[] {
  const plan = planSetup(moves, frame)!;
  const out: { face: Face; amount: 1 | 3; t: number }[] = [];
  for (const step of plan.steps) {
    for (const [face, amount] of Object.entries(step.turns) as [Face, number][]) {
      if (amount === 2) out.push({ face, amount: 1, t: 0 }, { face, amount: 1, t: 0 });
      else out.push({ face, amount: amount as 1 | 3, t: 0 });
    }
  }
  return out.map((turn, i) => ({ ...turn, t: i * 100 }));
}
/** Quarters given one by one ("U U'" stays two turns). */
const quarters = (moves: string) => moves.split(' ').flatMap((m) => reported(m)).map((turn, i) => ({ ...turn, t: i * 100 }));

// Slips.
const slips = (moves: string) => markSlips(quarters(moves), frame);
eq(slips("R U U' F'"), { slips: [null, null], dropped: [[], ['U', "U'"], []] }, "U U': dropped before F'");
eq(slips("R U U'"), { slips: [null], dropped: [[], ['U', "U'"]] }, "U U' at the end");
eq(slips("R U U U R'"), { slips: [null, ['U', 'U', 'U'], null], dropped: [[], [], [], []] }, 'U U U: U\' slipped');
eq(slips("R U U R'"), { slips: [null, null, null], dropped: [[], [], [], []] }, 'U U: U2, no slip');
eq(slips("R U R'"), { slips: [null, null, null], dropped: [[], [], [], []] }, "R U R': no slip");
eq(slips("R' R R F"), { slips: [['R\'', 'R', 'R'], null], dropped: [[], [], []] }, "R' R2: R slipped");
eq(slips("U U U U'"), { slips: [['U', 'U', 'U', "U'"]], dropped: [[], []] }, "U2 U': U slipped");
eq(slips("R U U' R"), { slips: [['R', 'U', "U'", 'R']], dropped: [[], []] }, "R U U' R: R2 slipped");

// Algorithms.
const match = (moves: string, stage: 'oll' | 'pll', id: string) => {
  const turns = reported(moves).map(({ face, amount }) => ({ face, amount }));
  return matchedAlgorithm(turns, frame, 'D', stage, id);
};
const aa = PRESET_ALGORITHMS.Aa[0];
eq(match(withoutOuterRotations(aa), 'pll', 'Aa'), aa, 'Aa as the preset');
eq(match(`U ${withoutOuterRotations(aa)} U2`, 'pll', 'Aa'), aa, 'Aa with AUFs');
// Made from another side, as a developer note's (R read as B).
eq(match(`U' ${withoutOuterRotations(`y ${aa}`)}`, 'pll', 'Aa'), aa, 'Aa made with y');
eq(match(withoutOuterRotations(`y2 ${PRESET_ALGORITHMS.T[0]}`), 'pll', 'T'), PRESET_ALGORITHMS.T[0], 'T made with y2');
const sune = OLL_PRESET_ALGORITHMS['OLL-27'][0];
eq(match(`U ${withoutOuterRotations(sune)}`, 'oll', 'OLL-27'), sune, 'Sune with an AUF');
eq(match(`${withoutOuterRotations(sune)} R U R'`, 'oll', 'OLL-27'), null, 'Sune and more: no match');
eq(match("R U R' U'", 'pll', 'Aa'), null, 'another: no match');
// A slip does not stop a match: the turns join as the slip leaves them.
{
  const moves = `U U' ${withoutOuterRotations(PRESET_ALGORITHMS.T[0])}`;
  const turns = quarters(moves).map(({ face, amount }) => ({ face, amount }));
  eq(matchedAlgorithm(turns, frame, 'D', 'pll', 'T'), PRESET_ALGORITHMS.T[0], "T with U U' first");
}
// A slice and a wide turn as the cube reports them (M as R L', r as L).
{
  const ua = PRESET_ALGORITHMS.Ua.find((a) => a.includes('M'));
  if (ua) eq(match(withoutOuterRotations(ua), 'pll', 'Ua'), ua, `Ua with slices: ${ua}`);
}

console.log(`${checks} checks passed`);
