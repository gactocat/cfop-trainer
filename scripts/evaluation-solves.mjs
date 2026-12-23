// Solve histories for the result's evaluation (lib/solve/solve-evaluation.ts),
// made from the review account's cube solves (seed-review-solves.mts): each
// one a copy of one of them, its turns' gaps stretched so the whole takes a
// time aimed at, each stage's recognition and execution by a factor of
// their own. Never a real account's solves.
//
// `cfop`, newest first: a solve made to show the stages' colours (two
// figures faster than usual, two slower, recognition's share low), then a
// solve in the best tenth, one in the best quarter, a personal best, a
// slow one, and 70 ordinary solves between 17 and 25 s. `cross`: ten solves
// timed by hand, too few to judge.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyTurn, SOLVED } from '@/lib/smart-cube/cube-state';
import { colourFrame } from '@/lib/smart-cube/holding';
import { CORNER_FACES, EDGE_FACES, OPPOSITE } from '@/lib/solve/cfop-split';
import { recognitionTurns } from '@/lib/solve/shown-solve';
import { modeHandSolve, readModeRecord } from '@/lib/solve/mode-record';
import { generateScramble, movesInHolding } from '@/lib/solve/scramble';
import { replayRecord } from '@/lib/solve/solve-record';
import { invertMoves, solveTwoPhase } from '@/lib/solver/two-phase';

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * `base` again as `id`, recorded at `at`, its gaps stretched (per stage,
 * cross, F2L 1-4, OLL, PLL: `stretch.recog` on its recognition, `stretch.exec`
 * on its execution) and the whole then scaled to `targetMs`.
 * @param {import('@/lib/solve/solve-record').SolveRecord} base
 * @param {string} id
 * @param {Date} at
 * @param {number} targetMs
 * @param {{ recog?: number[], exec?: number[] }} [stretch]
 * @returns {import('@/lib/solve/solve-record').SolveRecord}
 */
export function copySolve(base, id, at, targetMs, stretch = {}) {
  const turns = base.turns;
  const firsts = [...recognitionTurns(base)].sort((a, b) => a - b);
  const stageOf = (k) => firsts.filter((f) => f <= k).length;
  const gaps = turns.map((turn, k) => {
    if (k === 0) return 0;
    const stage = stageOf(k);
    const factor = firsts.includes(k) ? stretch.recog?.[stage] ?? 1 : stretch.exec?.[stage] ?? 1;
    return (turn.t - turns[k - 1].t) * factor;
  });
  const total = gaps.reduce((sum, g) => sum + g, 0);
  const scale = (targetMs - turns[0].t) / total;
  let t = turns[0].t;
  const copied = turns.map((turn, k) => {
    t += gaps[k] * scale;
    return { ...turn, t: Math.round(t) };
  });
  return { ...base, id, recordedAt: at.toISOString(), turns: copied, ms: copied[copied.length - 1].t, favorite: undefined };
}

/**
 * `base` (a CFOP cube solve) as a PLL skip, `id`: the same turns to the end
 * of OLL, then one turn of the top `gapMs` later (the AUF, the whole PLL),
 * from a scramble whose last layer pieces are swapped so that OLL leaves the
 * cube solved but for that turn. The cross, the pairs and OLL end where they
 * did, on the same turns.
 * @param {import('@/lib/solve/solve-record').SolveRecord} base
 * @param {string} id
 * @param {number} [gapMs]
 * @returns {import('@/lib/solve/solve-record').SolveRecord}
 */
export function pllSkipSolve(base, id, gapMs = 900) {
  const reading = readModeRecord(base);
  const replay = replayRecord(base);
  const ollEnd = reading.split.ends[5];
  const top = OPPOSITE[reading.split.cross];
  const atPll = replay.states[ollEnd];
  const target = applyTurn(SOLVED, top, 3);
  // Each last layer piece renamed for the one the solved cube (but for the AUF) has where it stands after OLL.
  const corners = new Map();
  const edges = new Map();
  CORNER_FACES.forEach((faces, at) => { if (faces.includes(top)) corners.set(atPll.cp[at], target.cp[at]); });
  EDGE_FACES.forEach((faces, at) => { if (faces.includes(top)) edges.set(atPll.ep[at], target.ep[at]); });
  const start = {
    cp: replay.start.cp.map((p) => corners.get(p) ?? p), co: replay.start.co,
    ep: replay.start.ep.map((p) => edges.get(p) ?? p), eo: replay.start.eo,
  };
  const solution = solveTwoPhase(start, { targetLength: 21, timeLimitMs: 5000 });
  const scramble = movesInHolding(invertMoves(solution), colourFrame(base.scrambleHolding));
  const kept = base.turns.slice(0, ollEnd + 1);
  const turns = [...kept, { face: top, amount: 1, t: kept[kept.length - 1].t + gapMs }];
  const split = { ...base.split, cross: reading.split.cross, ends: [...reading.split.ends.slice(0, 6), ollEnd + 1] };
  return { ...base, id, scramble, turns, split, ms: turns[turns.length - 1].t, moveCount: undefined, favorite: undefined };
}

/**
 * The fixtures: `cfop` and `cross` newest first, and the special solves' `ids`.
 * @returns {{ cfop: import('@/lib/solve/solve-record').SolveRecord[], cross: import('@/lib/solve/solve-record').SolveRecord[], ids: { stages: string, great: string, good: string, best: string, slow: string } }}
 */
export function evaluationFixtures(now = new Date()) {
  const tmp = mkdtempSync(join(tmpdir(), 'eval-solves-'));
  execFileSync(process.execPath, ['--import', './scripts/register-src-alias.mjs', 'scripts/seed-review-solves.mts', '--out', join(tmp, 'solves.json')], { stdio: 'ignore' });
  const seed = JSON.parse(readFileSync(join(tmp, 'solves.json'), 'utf8'));
  rmSync(tmp, { recursive: true, force: true });
  const bases = seed.filter((s) => s.timer === 'cube' && !s.penalty);
  const random = seeded(20261217);
  const between = (lo, hi) => lo + (hi - lo) * random();
  const at = (minutesAgo) => new Date(now.getTime() - minutesAgo * 60_000);
  const jitter = () => Array.from({ length: 7 }, () => between(0.75, 1.3));

  const cfop = [];
  // The special solves first (newest), then the ordinary ones before them.
  const ids = { stages: 'eval-stages', great: 'eval-great', good: 'eval-good', best: 'eval-best', slow: 'eval-slow' };
  // Cross and OLL quick (good), F2L 4's recognition and PLL slow (bad), the rest's recognition short.
  cfop.push(copySolve(bases[0], ids.stages, at(1), 18_300, {
    recog: [1, 0.3, 0.3, 0.3, 2.2, 0.3, 0.3],
    exec: [0.45, 1, 1, 1, 1, 0.5, 2.4],
  }));
  cfop.push(copySolve(bases[1], ids.great, at(3), 16_900, { recog: jitter(), exec: jitter() }));
  cfop.push(copySolve(bases[2], ids.good, at(5), 17_700, { recog: jitter(), exec: jitter() }));
  cfop.push(copySolve(bases[3], ids.best, at(7), 16_050, { recog: jitter(), exec: jitter() }));
  cfop.push(copySolve(bases[4], ids.slow, at(9), 24_600, { recog: jitter(), exec: jitter() }));
  for (let i = 0; i < 70; i++) {
    cfop.push(copySolve(bases[i % bases.length], `eval-${i}`, at(20 + i * 30), between(17_000, 25_000), { recog: jitter(), exec: jitter() }));
  }

  const cross = Array.from({ length: 10 }, (_, i) => ({
    ...modeHandSolve('cross', generateScramble(random), between(2_400, 4_200), {}, at(5 + i * 10)),
    id: `eval-cross-${i}`,
  }));
  return { cfop, cross, ids };
}
