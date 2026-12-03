// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-replay-home.mts
//
// A replay's end turned back to how the solve was held at its start
// (useCubeSteps with `home`): CFOP solves with slices (M', M2, E, S and
// mixes, which turn the cube in the hand), wide turns (read as the opposite
// face) and none, each of every cross colour. Turned back by the rotation
// from the last step's frame to the first's, the cube shows the cross colour
// at the bottom and the first front colour in front; a solve that ends held
// as it began needs no rotation.
import assert from 'node:assert/strict';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { applyTurn, SOLVED, stateEquals, type Face } from '@/lib/smart-cube/cube-state';
import { colourFace, colourFrame, CUBE_COLOURS, FACE_COLOUR, rotateFrame, rotationBetween, turnedDown, type ColourHolding, type Frame } from '@/lib/smart-cube/holding';
import { cubeSolveTurn, startCubeSolve } from '@/lib/smart-cube/solve-session';
import { modeCubeSolve, recordReplay } from '@/lib/solve/mode-record';
import { generateScramble, scrambleState } from '@/lib/solve/scramble';
import { modeGoal } from '@/lib/solve/solve-goal';
import { solveCfop } from '@/lib/solver/cfop-solver';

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
const random = seeded(20261203);
const WCA: ColourHolding = { top: 'white', front: 'green' };
const WCA_FRAME = colourFrame(WCA)!;
const OLL = Object.values(OLL_PRESET_ALGORITHMS);
const PLL = Object.values(PRESET_ALGORITHMS);

type Turn = { face: Face; amount: 1 | 3; together?: boolean };
// Slices as the cube reports them (cube faces, the scramble held white top, green front).
const SLICE: Record<string, Turn[]> = {
  "M'": [{ face: 'R', amount: 3 }, { face: 'L', amount: 1, together: true }],
  M: [{ face: 'R', amount: 1 }, { face: 'L', amount: 3, together: true }],
  M2: [{ face: 'R', amount: 1 }, { face: 'L', amount: 3, together: true }, { face: 'R', amount: 1 }, { face: 'L', amount: 3, together: true }],
  E: [{ face: 'U', amount: 1 }, { face: 'D', amount: 3, together: true }],
  "S'": [{ face: 'F', amount: 1 }, { face: 'B', amount: 3, together: true }],
};
// A wide turn reports its opposite face only (r as L).
const WIDE: Record<string, Turn[]> = { r: [{ face: 'L', amount: 1 }], "u'": [{ face: 'D', amount: 3 }] };
const CASES: [string, string[]][] = [
  ['none', []], ["M'", ["M'"]], ['M2', ['M2']], ['E', ['E']], ["S'", ["S'"]], ["M' E S'", ["M'", 'E', "S'"]], ['r u\'', ['r', "u'"]], ["r M'", ['r', "M'"]],
];

let checked = 0;
let turnedBack = 0;
for (const [name, lead] of CASES) {
  for (const cross of CUBE_COLOURS) {
    const scramble = generateScramble(random);
    const start = scrambleState(scramble, WCA_FRAME);
    const leadTurns = lead.flatMap((m) => SLICE[m] ?? WIDE[m]);
    const afterLead = leadTurns.reduce((s, t) => applyTurn(s, t.face, t.amount), start);
    const solution = solveCfop(afterLead, { cross: colourFace(cross), frame: turnedDown(WCA_FRAME, cross).frame, until: 'solved', oll: OLL, pll: PLL });
    assert.ok(solution, `${name} ${cross}: solved`);
    const turns: Turn[] = [...leadTurns, ...solution.stages.flatMap((s) => s.turns.map(([face, amount, together]) => ({ face, amount, together })))];
    let session = startCubeSolve(scramble, WCA_FRAME, start, modeGoal('cfop'));
    let t = 500_000;
    for (const turn of turns) {
      t += turn.together ? 10 : 300;
      session = cubeSolveTurn(session, { face: turn.face, amount: turn.amount, cubeTime: t, state: applyTurn(session.state, turn.face, turn.amount) }).session;
    }
    const record = modeCubeSolve('cfop', { scramble, scrambleHolding: WCA, start, turns: session.turns, inspectionMs: 8000, now: new Date() });
    const replay = recordReplay(record);
    assert.ok(replay, `${name} ${cross}: replays`);
    const first = replay.points[0];
    const end = replay.points[replay.points.length - 1];
    assert.ok(stateEquals(end.state, SOLVED), `${name} ${cross}: ends solved`);
    assert.equal(FACE_COLOUR[first.frame.D], cross, `${name} ${cross}: starts with the cross at the bottom`);
    // A slice is read as one, its letter as the cube was held (M' of the scramble's holding is E with a red cross down).
    const slices = lead.filter((m) => SLICE[m]).length;
    assert.ok(replay.moves.filter((x) => /^[MES]/.test(x.move)).length >= slices, `${name} ${cross}: its slices read`);
    const back = rotationBetween(end.frame, first.frame);
    const turned = back.split(/\s+/).filter(Boolean).reduce<Frame>((f, token) => {
      const times = token.endsWith('2') ? 2 : token.endsWith("'") ? 3 : 1;
      return rotateFrame(f, token[0] as 'x' | 'y' | 'z', times);
    }, end.frame);
    assert.equal(FACE_COLOUR[turned.D], cross, `${name} ${cross}: turned back, the cross at the bottom`);
    assert.equal(turned.F, first.frame.F, `${name} ${cross}: turned back, the first front in front`);
    const moved = (['U', 'F', 'D'] as const).some((f) => end.frame[f] !== first.frame[f]);
    assert.equal(back === '', !moved, `${name} ${cross}: a rotation exactly when the solve turned the cube`);
    if (back) turnedBack++;
    checked++;
    if (cross === 'white' || cross === 'orange') console.log(`${name.padEnd(8)} ${cross.padEnd(6)} ends ${FACE_COLOUR[end.frame.U]} top ${FACE_COLOUR[end.frame.F]} front, back: ${back || '(none)'}`);
  }
}
console.log(`ok: ${checked} solves, ${turnedBack} turned back at the end`);
