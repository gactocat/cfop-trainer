// Solves made with Roux, for the checks that look at a screen with them:
// scrambles solved by the developer cube's Roux solver, each written as a smart
// cube's record, the same on every run. Never a real account's.
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { applyTurn, FACES } from '@/lib/smart-cube/cube-state';
import { colourFrame } from '@/lib/smart-cube/holding';
import { modeCubeSolve, readModeRecord } from '@/lib/solve/mode-record';
import { generateScramble, scrambleState } from '@/lib/solve/scramble';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { paceRoux, solveRoux } from '@/lib/solver/roux-solver';
import { seeded } from './invented-solves.mts';

const ALGORITHMS = [...Object.values(OLL_PRESET_ALGORITHMS), ...Object.values(PRESET_ALGORITHMS)].flat();
const PACE = { cross: { tps: 5, recogMs: 0 }, f2l: { tps: 5, recogMs: 600 }, oll: { tps: 6, recogMs: 500 }, pll: { tps: 6, recogMs: 500 } };
const WCA = { top: 'white', front: 'green' } as const;

/** `count` solves read as Roux's (one in a hundred or so is not, and is left out). */
export function rouxSolves(count: number): SolveRecord[] {
  const solves: SolveRecord[] = [];
  for (let i = 0; solves.length < count; i++) {
    const random = seeded(70_000 + i);
    const scramble = generateScramble(random);
    const start = scrambleState(scramble, colourFrame(WCA)!);
    const solution = solveRoux(start, { bottom: FACES[i % 6], algorithms: ALGORITHMS, random });
    if (!solution) continue;
    const paced = paceRoux(solution, PACE, random);
    let t = -paced[0].waitMs;
    let state = start;
    const turns = paced.map(({ turn: [face, amount], waitMs }) => {
      t += waitMs;
      state = applyTurn(state, face, amount);
      return { face, amount, cubeTime: 1000 + t, state };
    });
    const record = modeCubeSolve('cfop', { scramble, scrambleHolding: WCA, start, turns });
    if (readModeRecord(record)?.roux) solves.push(record);
  }
  return solves;
}
