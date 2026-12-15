// Smart cube Full Solves made for the drills' checks (verify-drills-weakness,
// verify-drills-slots-browser): scrambled, solved by the app's CFOP solver,
// turned through a solve session as a cube would report them, and then timed
// by rule so the figures the Drills advice reads are known in advance: every
// turn GAP_MS after the one before, a stage's first turn STAGE_RECOG_MS after
// the stage before ended (PLL's: `pllRecogMs`), and in F2L a pause of each of
// `f2lPauses` (ms) before some turn inside a pair. Only the pauses reach a
// second, so a solve's F2L stops are its pauses, and its PLL recognition is
// `pllRecogMs`.
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { applyTurn } from '@/lib/smart-cube/cube-state';
import { colourFace, colourFrame, turnedDown } from '@/lib/smart-cube/holding';
import { cubeSolveTurn, startCubeSolve } from '@/lib/smart-cube/solve-session';
import { modeCubeSolve } from '@/lib/solve/mode-record';
import { OPPOSITE } from '@/lib/solve/cfop-split';
import { replayRecord } from '@/lib/solve/solve-record';
import { isSolvedUpToLastLayerTurn, SOLVED, stateEquals } from '@/lib/smart-cube/cube-state';
import { generateScramble, scrambleState } from '@/lib/solve/scramble';
import { modeGoal } from '@/lib/solve/solve-goal';
import { solveCfop } from '@/lib/solver/cfop-solver';

export const GAP_MS = 180;
export const STAGE_RECOG_MS = 400;

const OLL = Object.values(OLL_PRESET_ALGORITHMS);
const PLL = Object.values(PRESET_ALGORITHMS);
/** @type {import('@/lib/smart-cube/holding').ColourHolding} */
const WCA = { top: 'white', front: 'green' };
const WCA_FRAME = /** @type {NonNullable<ReturnType<typeof colourFrame>>} */ (colourFrame(WCA));

/** A repeatable source of numbers in [0, 1) (mulberry32). */
/** @param {number} seed */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @typedef {object} MadeSolve
 * @property {import('@/lib/solve/solve-record').SolveRecord} record
 * @property {number[]} pauses The F2L pauses put in (ms).
 * @property {number} pllRecogMs
 */

/**
 * One white-cross solve recorded at `at`, every stage its own (none skipped).
 * @param {() => number} random
 * @param {Date} at
 * @param {{ f2lPauses?: number[]; pllRecogMs?: number; aufGapMs?: number }} [options]
 *   `aufGapMs`: the gap before the AUF that ends the solve (only solves that end with one).
 * @returns {MadeSolve}
 */
export function makeSolve(random, at, { f2lPauses = [], pllRecogMs = STAGE_RECOG_MS, aufGapMs } = {}) {
  for (;;) {
    const scramble = generateScramble(random);
    const start = scrambleState(scramble, WCA_FRAME);
    const solution = solveCfop(start, { cross: colourFace('white'), frame: turnedDown(WCA_FRAME, 'white').frame, until: 'solved', oll: OLL, pll: PLL });
    if (!solution || solution.stages.map((s) => s.stage).join() !== 'cross,f2l,f2l,f2l,f2l,oll,pll') continue;
    let session = startCubeSolve(scramble, WCA_FRAME, start, modeGoal('cfop'));
    let t = 100_000;
    for (const stage of solution.stages) {
      for (const [face, amount] of stage.turns) {
        if (session.phase === 'done') break;
        t += GAP_MS;
        session = cubeSolveTurn(session, { face, amount, cubeTime: t, state: applyTurn(session.state, face, amount) }).session;
      }
    }
    if (session.phase !== 'done') continue;
    const record = modeCubeSolve('cfop', { scramble, scrambleHolding: WCA, start, turns: session.turns, now: at });
    const ends = /** @type {NonNullable<typeof record.split>} */ (record.split).ends;
    if (ends.length !== 7 || new Set(ends).size !== 7 || ends[0] < 0) continue;
    // Each pair's turns but its first: where a pause can go.
    /** @type {number[]} */
    const inside = [];
    for (let s = 1; s <= 4; s++) for (let i = ends[s - 1] + 2; i <= ends[s]; i++) inside.push(i);
    if (inside.length < f2lPauses.length) continue;
    /** @type {Map<number, number>} */
    const pauseAt = new Map();
    if (aufGapMs !== undefined) {
      // The AUF: the last turns, all of the top, from a cube solved but for them.
      const turnsDone = /** @type {NonNullable<typeof record.turns>} */ (record.turns);
      const states = replayRecord(record)?.states ?? [];
      const top = OPPOSITE[/** @type {NonNullable<typeof record.split>} */ (record.split).cross];
      let k = turnsDone.length - 1;
      if (turnsDone[k].face !== top) continue;
      while (k > 0 && turnsDone[k - 1].face === top) k--;
      if (k <= ends[5] + 1 || !isSolvedUpToLastLayerTurn(states[k - 1], top) || stateEquals(states[k - 1], SOLVED)) continue;
      pauseAt.set(k, aufGapMs);
    }
    const pool = [...inside];
    for (const pause of f2lPauses) pauseAt.set(pool.splice(Math.floor(random() * pool.length), 1)[0], pause);
    let time = 0;
    const turns = /** @type {NonNullable<typeof record.turns>} */ (record.turns).map((turn, i) => {
      if (i > 0) {
        const stageStart = ends.includes(i - 1);
        time += pauseAt.get(i) ?? (!stageStart ? GAP_MS : i - 1 === ends[5] ? pllRecogMs : STAGE_RECOG_MS);
      }
      return { ...turn, t: time };
    });
    return { record: { ...record, turns, ms: time }, pauses: f2lPauses, pllRecogMs };
  }
}
