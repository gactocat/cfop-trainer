// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-drills.mts
//
// The drills' readings (lib/drills/): the F2L lookahead drill groups a
// cube's quarter turns into moves (a half turn, a slice) on the page's
// clock and scores them against beats or for stops; the PLL two-side
// drill's looks are the case asked, whatever the AUFs and the side it is
// held from, and a case's algorithm turned on a cube (with AUFs, from
// another side, in another holding) reads as that case.
import assert from 'node:assert/strict';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { drillMoves, readLookahead, readMetronome, beatTolerance, type TimedQuarter } from '@/lib/drills/lookahead';
import { ANSWER_ROWS, caseSetup, turnedCase, twoSideState, pickCase, caseWeights, sessionSummary } from '@/lib/drills/pll-two-side';
import { holdingFrame, holdingOf, type CubeColour } from '@/lib/smart-cube/holding';
import { planSetup } from '@/lib/smart-cube/setup-guide';
import type { Face } from '@/lib/smart-cube/cube-state';
import { pllCaseOf } from '@/lib/solve/stage-case';
import { PLL_IDS } from '@/types/pll';

let checks = 0;
const eq = (actual: unknown, expected: unknown, message: string) => { assert.deepEqual(actual, expected, message); checks++; };

// --- Lookahead: moves

const q = (face: Face, cubeTime: number, delay = 0): TimedQuarter => ({ face, cubeTime, hostTime: cubeTime + 1000 + delay });
// R, U2 (two quarters 60 ms apart), M (R and L 10 ms apart), F: four moves; the page clock is the cube's + 1000 (the least delay).
const moves = drillMoves([q('R', 0), q('U', 1000, 90), q('U', 1060), q('R', 2000), q('L', 2010, 70), q('F', 3000)]);
eq(moves.map((m) => [m.at, m.end]), [[1000, 1000], [2000, 2060], [3000, 3010], [4000, 4000]], 'half turn and slice are one move each, on the page clock');

// --- Lookahead: a metronome at 60 BPM, beats every second from 1000

const beats = Array.from({ length: 12 }, (_, i) => 1000 + i * 1000);
const steady = readMetronome(moves, beats, 60, true);
eq([steady.onBeatShare, steady.missedCount, steady.passed, steady.beats.length], [1, 0, true, 4], 'four moves on four beats: passed');
eq(steady.stops.length, 0, 'a move a second has no stop (gaps under a second)');
// A move 200 ms late is off the beat with a clock (150 ms), on it without one (250 ms).
const late = drillMoves([q('R', 0), q('U', 1200), q('F', 2000)]);
eq(readMetronome(late, beats, 60, true).onBeat, [true, false, true], 'late by 200 ms: off the beat');
eq(readMetronome(late, beats, 60, true).missedCount, 1, 'and its beat missed');
eq(readMetronome(late, beats, 60, false).onBeat, [true, true, true], 'without a cube clock: allowed');
eq([beatTolerance(60, true), beatTolerance(120, true), beatTolerance(60, false), beatTolerance(180, false)], [150, 100, 250, 100], 'tolerances');
// A stop: two beats with nothing.
const stopped = drillMoves([q('R', 0), q('U', 1000), q('F', 4000), q('R', 5000)]);
const reading = readMetronome(stopped, beats, 60, true);
eq([reading.onBeatShare, reading.missedCount, reading.passed], [1, 2, false], 'two beats empty: not passed');
eq([reading.stops.length, reading.longestGapMs, reading.ms, reading.moveCount], [1, 3000, 5000, 4], 'one stop of 3 s');
// Two moves on one beat: one of them is off.
const doubled = drillMoves([q('R', 0), q('U', 900), q('F', 1000), q('R', 2000)]);
eq(readMetronome(doubled, beats, 60, true).onBeat.filter(Boolean).length, 3, 'two moves on a beat: one counts');
// Flow: TPS and stops.
const flow = readLookahead(drillMoves([q('R', 0), q('U', 400), q('F', 800), q('R', 2400), q('U', 2800)]));
eq([flow.stops.length, flow.longestGapMs, flow.moveCount, Number(flow.tps.toFixed(3))], [1, 1600, 5, Number((5 / 2.8).toFixed(3))], 'flow: one stop, TPS over first to last move');

// --- PLL two-side: every look is its case

const tops: CubeColour[] = ['yellow', 'white'];
for (const caseId of PLL_IDS) {
  for (const top of tops) {
    for (const front of ['green', 'red', 'blue', 'orange'] as CubeColour[]) {
      const holding = holdingOf({ top, front })!;
      const frame = holdingFrame(holding);
      for (let before = 0; before < 4; before++) {
        for (let after = 0; after < 4; after++) {
          const { state, frame: shown } = twoSideState({ caseId, holding, setup: caseSetup(caseId, before, after) });
          // Shown as held after the setup: the top as asked, the last layer up.
          assert.equal(shown.U, frame.U, `${caseId} ${holding}: held with its top up`);
          const met = pllCaseOf(state, shown.D);
          assert.ok(met && 'id' in met && met.id === caseId, `${caseId} ${holding} U${before} U${after}: read as ${JSON.stringify(met)}`);
          checks++;
        }
      }
    }
  }
}
eq(ANSWER_ROWS.flat().sort(), [...PLL_IDS].sort(), 'the answers are the 21 cases, once each');

// --- PLL two-side: a case's algorithm turned on a cube reads as that case

/** Quarter turns in the cube's frame, as a cube in `holding` reports `moves`. */
function cubeTurns(moves: string, holding: Parameters<typeof holdingFrame>[0]): { face: Face; amount: number }[] {
  const plan = planSetup(moves, holding)!;
  return plan.steps.flatMap((step) => (Object.entries(step.turns) as [Face, number][]).map(([face, amount]) => ({ face, amount })));
}
for (const caseId of PLL_IDS) {
  for (const algorithm of PRESET_ALGORITHMS[caseId].slice(0, 3)) {
    for (const holding of ['yellow-blue', 'white-green', 'yellow-red'] as const) {
      const frame = holdingFrame(holding);
      eq(turnedCase(cubeTurns(algorithm, holding), frame.D), caseId, `${caseId} "${algorithm}" in ${holding}`);
      // The AUFs on the top as held (a rotation inside the algorithm is the hands', not the cube's).
      eq(turnedCase([...cubeTurns('U', holding), ...cubeTurns(algorithm, holding), ...cubeTurns('U2', holding)], frame.D), caseId, `${caseId} with AUFs in ${holding}`);
    }
  }
}
eq(turnedCase(cubeTurns("R U R'", 'yellow-blue'), 'U'), null, 'not a PLL: null');

// --- PLL two-side: picking and the session's figures

const at = '2026-12-15T00:00:00.000Z';
const history = [
  { id: '1', session: 's', at, way: 'quiz' as const, caseId: 'T' as const, answer: 'F' as const, correct: false, ms: 3000 },
  { id: '2', session: 's', at, way: 'quiz' as const, caseId: 'Ua' as const, answer: 'Ua' as const, correct: true, ms: 1000 },
  { id: '3', session: 's', at, way: 'quiz' as const, caseId: 'Gc' as const, answer: 'Gc' as const, correct: true, ms: 4000 },
];
const weights = caseWeights(PLL_IDS, history);
assert.ok(weights.get('T')! > weights.get('Ua')!, 'a missed case weighs more');
assert.ok(weights.get('Gc')! > weights.get('Ua')!, 'a slow case weighs more');
checks += 2;
for (let i = 0; i < 200; i++) assert.notEqual(pickCase(PLL_IDS, weights, ['T']), 'T', 'never the case just asked');
eq(pickCase(['T'], weights, ['T']), 'T', 'unless it is the only one');
const summary = sessionSummary(history);
eq([summary.count, Number(summary.share.toFixed(3)), summary.medianMs, summary.missed, summary.slow.map((a) => a.caseId)], [3, 0.667, 2500, ['T'], ['Gc', 'Ua']], 'summary');

console.log(`verify-drills: ${checks} checks passed`);
