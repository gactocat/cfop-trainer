// Invented CFOP solves timed by a smart cube, for what must show some without
// being anyone's: the App Store review account (seed-review-solves.mts) and
// the App Store screenshots (store-screenshots.mts).
//
// A solve is made as the app makes one: a random-state scramble (scramble.ts),
// held white top, green front; the scrambled cube solved with CFOP by the
// developer cube's solver (cross, the four pairs, OLL, PLL by their preset
// algorithms), each turn timed as a person turns (a pause to recognise each
// stage, moves at a pace that varies), played through the solve session
// (solve-session.ts) and recorded by modeCubeSolve. The screens read the
// stages again from the turns, so the checks are theirs: all seven stages,
// none skipped, an OLL and a PLL case, a replay that ends solved.
import assert from 'node:assert/strict';
import { OLL_PRESET_ALGORITHMS } from '@/data/oll-preset-algorithms';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { applyTurn, SOLVED, stateEquals, type Face } from '@/lib/smart-cube/cube-state';
import { colourFace, colourFrame, turnedDown, type ColourHolding, type CubeColour } from '@/lib/smart-cube/holding';
import { cubeSolveTurn, startCubeSolve, type CubeSolveSession } from '@/lib/smart-cube/solve-session';
import { CFOP_STAGES } from '@/lib/solve/cfop-split';
import { recordStageCases } from '@/lib/solve/stage-case';
import { modeCubeSolve, modeRecordStages, recordReplay } from '@/lib/solve/mode-record';
import { generateScramble, scrambleState } from '@/lib/solve/scramble';
import { modeGoal } from '@/lib/solve/solve-goal';
import { parseSolveRecord, type SolveRecord } from '@/lib/solve/solve-record';
import { solveCfop, type CfopSolution } from '@/lib/solver/cfop-solver';

/** A repeatable source of numbers in [0, 1) (mulberry32). */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const OLL = Object.values(OLL_PRESET_ALGORITHMS);
const PLL = Object.values(PRESET_ALGORITHMS);
export const WCA: ColourHolding = { top: 'white', front: 'green' };
const WCA_FRAME = colourFrame(WCA)!;

// --- A person's pace

interface StagePace { recognition: [number, number]; tps: [number, number] }
const PACE: Record<string, StagePace> = {
  cross: { recognition: [0, 0], tps: [3.2, 4.6] },
  f2l: { recognition: [450, 1300], tps: [3.4, 5.2] },
  oll: { recognition: [500, 1100], tps: [5.5, 7.5] },
  pll: { recognition: [550, 1200], tps: [6, 8.5] },
};
/** The second quarter of a half turn, and the second face of a slice. */
const HALF_TURN_MS: [number, number] = [55, 85];
const SLICE_LAG_MS: [number, number] = [8, 18];

type Turn = readonly [face: Face, amount: 1 | 3, together?: boolean];

/** A stage's moves, each as its quarter turns (the solver joins turns of one face in a row). */
function stageMoves(stage: CfopSolution['stages'][number]): Turn[][] {
  return stage.moveEnds.map((end, k) => stage.turns.slice(k ? stage.moveEnds[k - 1] + 1 : 0, end + 1));
}

export interface Made { record: SolveRecord; notes: string }

/**
 * Makes solves from one source of numbers: `cubeSolve(cross, [from, to], now)`
 * is a solve in a time between the two (ms). `speed`: how many times faster
 * than about 20 s the solver turns and recognises; `tps`: the pace a solve
 * must come out at.
 */
export function solveMaker(random: () => number, { speed = 1, tps = [2.4, 5] }: { speed?: number; tps?: [number, number] } = {}) {
  const between = (lo: number, hi: number) => lo + (hi - lo) * random();
  const jitter = (ms: number, spread = 0.3) => ms * (1 - spread + 2 * spread * random());

  /** Each quarter turn of the solution with the wait before it. */
  function pace(solution: CfopSolution): { face: Face; amount: 1 | 3; waitMs: number; inner: boolean }[] {
    const out: { face: Face; amount: 1 | 3; waitMs: number; inner: boolean }[] = [];
    solution.stages.forEach((stage, s) => {
      const p = PACE[stage.stage];
      const perMove = 1000 / between(...p.tps);
      const moves = stageMoves(stage);
      // Now and then a pair or the cross is stopped in the middle to look for a piece.
      const lookAt = stage.stage !== 'oll' && stage.stage !== 'pll' && random() < 0.35 ? Math.floor(between(2, Math.max(3, moves.length - 1))) : -1;
      moves.forEach((move, m) => {
        move.forEach(([face, amount, together], i) => {
          let waitMs: number;
          if (i > 0) waitMs = together ? between(...SLICE_LAG_MS) : between(...HALF_TURN_MS);
          else if (m > 0) waitMs = jitter(perMove) + (m === lookAt ? between(250, 650) : 0);
          else waitMs = s === 0 ? 0 : between(...p.recognition);
          out.push({ face, amount, waitMs, inner: i > 0 });
        });
      });
    });
    return out;
  }

  return function cubeSolve(cross: CubeColour, targetMs: [number, number], now: Date): Made {
    for (;;) {
      const scramble = generateScramble(random);
      const start = scrambleState(scramble, WCA_FRAME);
      const solution = solveCfop(start, { cross: colourFace(cross), frame: turnedDown(WCA_FRAME, cross).frame, until: 'solved', oll: OLL, pll: PLL });
      if (!solution) continue;
      // A full table: the cross, four pairs one at a time, OLL and PLL, none skipped.
      if (solution.stages.map((s) => s.stage).join() !== 'cross,f2l,f2l,f2l,f2l,oll,pll') continue;
      // The time aimed at, reached by slowing or quickening the pace (not the turns of one move).
      const paced = pace(solution);
      for (const t of paced) if (!t.inner) t.waitMs /= speed;
      const target = between(...targetMs);
      const inner = paced.reduce((sum, t) => sum + (t.inner ? t.waitMs : 0), 0);
      const outer = paced.reduce((sum, t) => sum + (t.inner ? 0 : t.waitMs), 0);
      const scale = (target - inner) / outer;
      if (scale < 0.75 || scale > 1.35) continue;
      for (const t of paced) if (!t.inner) t.waitMs *= scale;

      let session: CubeSolveSession = startCubeSolve(scramble, WCA_FRAME, start, modeGoal('cfop'));
      const events: string[] = [];
      let t = Math.round(between(100_000, 900_000));
      for (const { face, amount, waitMs } of paced) {
        t += Math.round(waitMs);
        assert.notEqual(session.phase, 'done', 'the solve stops at its last turn');
        const result = cubeSolveTurn(session, { face, amount, cubeTime: t, state: applyTurn(session.state, face, amount) });
        session = result.session;
        if (result.event) events.push(result.event);
      }
      assert.equal(events.join(), 'start,stop', 'started by the first turn, stopped by the one that solved it');
      const record = modeCubeSolve('cfop', {
        scramble, scrambleHolding: WCA, start, turns: session.turns,
        inspectionMs: Math.round(between(6_000, 11_500)), now,
      });
      return { record, notes: check(record, cross, tps) };
    }
  };
}

/** The record as the screens read it: its stages, cases, replay and moves. */
function check(record: SolveRecord, cross: CubeColour, [slowest, fastest]: [number, number]): string {
  assert.ok(parseSolveRecord(JSON.parse(JSON.stringify(record))), 'reads back as a record');
  assert.equal(record.crossColour, cross, 'the cross read is the one built');
  const stages = modeRecordStages(record)!;
  assert.deepEqual(stages.map((s) => s.stage), [...CFOP_STAGES], 'every stage');
  assert.ok(stages.every((s) => !s.skipped && s.moves > 0), 'none skipped');
  assert.equal(stages[0].recognitionMs, 0, 'the cross starts the timer');
  const cases = recordStageCases(record);
  assert.ok(cases.f2l4 && !('skip' in cases.f2l4), 'the last pair\'s F2L case');
  assert.ok(cases.oll && !('skip' in cases.oll) && cases.pll && !('skip' in cases.pll), 'an OLL and a PLL case');
  const replay = recordReplay(record)!;
  assert.ok(replay, 'can be stepped through');
  assert.ok(stateEquals(replay.points[replay.points.length - 1].state, SOLVED), 'the last step leaves it solved');
  assert.equal(replay.moves.length, record.moveCount, 'a step for each move counted');
  const tps = record.moveCount! / (record.ms / 1000);
  assert.ok(tps > slowest && tps < fastest, `TPS ${tps.toFixed(2)}`);
  const f2l = 'id' in cases.f2l4! ? cases.f2l4!.id : '-';
  const oll = 'id' in cases.oll! ? cases.oll!.id : '-';
  const pll = 'id' in cases.pll! ? cases.pll!.id : '-';
  const stageText = stages.map((s) => `${s.stage} ${(s.ms / 1000).toFixed(1)}`).join(', ');
  return `${cross} cross, ${record.moveCount} moves, ${tps.toFixed(2)} TPS, ${f2l}, OLL ${oll}, PLL ${pll} (${stageText})`;
}
