// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/share-image-sample.mts
//
// A realistic CFOP solve record for the share image mock-ups
// (src/app/dev/share-image): a random-state scramble, then a white cross
// solve stage by stage, timed as a person would turn it.
import { writeFileSync } from 'node:fs';
import { applyTurn, SOLVED, stateEquals, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { colourFrame, turnedDown, type ColourHolding, type Frame } from '@/lib/smart-cube/holding';
import { planSetup } from '@/lib/smart-cube/setup-guide';
import { applyMoves, movesInHolding, scrambleState } from '@/lib/solve/scramble';
import { cubeSolve, handSolve } from '@/lib/solve/solve-record';
import { readModeRecord } from '@/lib/solve/mode-record';
import { cfopStages } from '@/lib/solve/cfop-split';
import { solveTwoPhase } from '@/lib/solver/two-phase';

function quarterTurns(alg: string, frame: Frame): { face: Face; amount: 1 | 3 }[] {
  const plan = planSetup(alg, frame)!;
  const out: { face: Face; amount: 1 | 3 }[] = [];
  for (const step of plan.steps) {
    for (const [face, amount] of Object.entries(step.turns) as [Face, number][]) {
      if (amount === 3) out.push({ face, amount: 3 });
      else for (let k = 0; k < amount; k++) out.push({ face, amount: 1 });
    }
  }
  return out;
}
const invert = (alg: string) => alg.split(' ').reverse().map((t) => (t.endsWith("'") ? t.slice(0, -1) : t.endsWith('2') ? t : `${t}'`)).join(' ');

// [moves, recognition ms, execution ms]
const PARTS: [string, number, number][] = [
  ["R' F2 D L' F D", 0, 1750],
  ["U R U' R' U' F' U F", 640, 1480],
  ["U L' U L U' L' U' L", 560, 1450],
  ["U R' U' R", 470, 620],
  ["U' L U L' U L U' L'", 610, 1330],
  ["R U R' U R U2 R'", 420, 880],
  ["U' R U R' U' R' F R2 U' R' U' R U R' F'", 510, 1620],
];

const WCA: ColourHolding = { top: 'white', front: 'green' };
const scrambleFrame = colourFrame(WCA)!;
const solving = turnedDown(scrambleFrame, 'white').frame;
const solution = PARTS.map((p) => p[0]).join(' ');
const start = applyMoves(SOLVED, quarterTurns(invert(solution), solving));

// A random-state scramble to `start`, as the app makes them.
const toSolved = solveTwoPhase(start, { targetLength: 20, timeLimitMs: 20_000 })!;
const scrambleMoves = [...toSolved].reverse().map((m) => ({ face: m.face, amount: ((4 - m.amount) % 4) as 1 | 2 | 3 }));
const scramble = movesInHolding(scrambleMoves, scrambleFrame);
if (!stateEquals(scrambleState(scramble, scrambleFrame), start)) throw new Error('scramble does not lead to the start');

// Turn times: each stage after its recognition, its quarter turns spread over its execution (a half turn's two quarters close together).
const turns: { face: Face; amount: 1 | 3; cubeTime: number; state: CubeState }[] = [];
let clock = 50_000;
let state = start;
let first = true;
for (const [moves, recog, exec] of PARTS) {
  clock += first ? 0 : recog;
  const tokens = moves.split(' ');
  const gap = exec / Math.max(1, tokens.length - 1);
  tokens.forEach((token, i) => {
    const q = quarterTurns(token, solving);
    const at = clock + (first && i === 0 ? 0 : 0) + gap * i;
    q.forEach((turn, k) => {
      state = applyTurn(state, turn.face, turn.amount);
      turns.push({ ...turn, cubeTime: Math.round(at + k * 55 - (i === tokens.length - 1 && q.length > 1 ? 55 : 0)), state });
    });
  });
  clock += exec;
  first = false;
}
if (!stateEquals(state, SOLVED)) throw new Error('not solved');
// Scale to 12.345 s.
const t0 = turns[0].cubeTime;
const span = turns[turns.length - 1].cubeTime - t0;
for (const t of turns) t.cubeTime = Math.round(t0 + ((t.cubeTime - t0) * 12_345) / span);

const now = new Date('2026-11-30T21:14:00+09:00');
const cube = cubeSolve({ scramble, scrambleHolding: WCA, start, turns, inspectionMs: 7_420, now });
const reading = readModeRecord(cube)!;
const stages = cfopStages(cube.turns!, reading.split, reading.frame);
console.log(scramble, cube.ms, cube.moveCount);
for (const s of stages) console.log(s.stage, s.ms, s.moves, s.recognitionMs, s.executionMs, s.tps, s.notation);
const hand = handSolve(scramble, 13_872, { penalty: 'plus2', inspectionMs: 15_610 }, now);
writeFileSync(new URL('../src/app/dev/share-image/sample.json', import.meta.url), `${JSON.stringify({ cube: { ...cube, id: 'share-cube' }, hand: { ...hand, id: 'share-hand' } }, null, 2)}\n`);
