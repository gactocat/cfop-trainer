// Made-up solves for the mock-up of the cross's spread (CrossSpreadMock):
// 1,200 of someone timing with a smart cube, newest first, as the Stats page
// reads them (facts, no turns). The crosses are mostly 6 to 8 moves and 4 to
// 6 s, with a long slow end: a stop in the middle now and then, and one of
// 14 moves in half a minute among the latest 100. The same on every load.

import type { RecordFacts, StageFacts } from '@/lib/solve/record-facts';
import type { Solve } from '@/lib/solve/solve-analysis';
import { F2L_IDS } from '@/types/f2l';
import { OLL_IDS } from '@/types/oll';
import { PLL_IDS } from '@/types/pll';
import { seeded } from './seeded';

export const MOCK_COUNTS = [3, 12, 100, 1200] as const;
const TOTAL = 1200;
const PER_DAY = 9;
/** Crosses in 100 by their moves. */
const MOVES: readonly (readonly [moves: number, share: number])[] = [[4, 3], [5, 10], [6, 24], [7, 28], [8, 17], [9, 9], [10, 5], [11, 2.5], [12, 1], [13, 0.5]];

export function mockSolves(today: Date): Solve[] {
  const random = seeded(31821);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const pick = <T,>(from: readonly T[]) => from[Math.floor(random() * from.length)];
  const stage = (name: StageFacts['stage'], moves: number, recognitionMs: number, executionMs: number, more: Partial<StageFacts> = {}): StageFacts => {
    const [recognition, execution] = [Math.round(recognitionMs), Math.round(executionMs)];
    return { stage: name, ms: recognition + execution, recognitionMs: recognition, executionMs: execution, moves, tps: execution > 0 ? moves / (execution / 1000) : null, skipped: false, skip: false, ...more };
  };
  const crossMoves = () => {
    let left = random() * 100;
    for (const [moves, share] of MOVES) { left -= share; if (left < 0) return moves; }
    return 14;
  };
  return Array.from({ length: TOTAL }, (_, i) => {
    // Slower the longer ago.
    const level = 1 + 0.25 * (i / TOTAL);
    const lost = i === 37;
    const moves = lost ? 14 : crossMoves();
    const stop = random() < 0.1 ? 900 + random() * 4200 : 0;
    const crossMs = lost ? 31_240 : (moves * 560 + 900) * level * Math.exp(gauss() * 0.24) + stop;
    const xcross = i % 41 === 20;
    const pairs = (['f2l1', 'f2l2', 'f2l3', 'f2l4'] as const).map((name) =>
      stage(name, 6 + Math.floor(random() * 5), (650 + random() * 900) * level, (1500 + random() * 1300) * level));
    const pllSkip = random() < 1 / 72;
    const stages = [
      stage('cross', xcross ? moves + 5 : moves, 0, crossMs, xcross ? { kind: 'XCross' } : {}),
      ...pairs,
      stage('oll', 9 + Math.floor(random() * 5), (700 + random() * 900) * level, (1700 + random() * 1300) * level),
      stage('pll', pllSkip ? 0 : 12 + Math.floor(random() * 6), pllSkip ? 0 : (800 + random() * 900) * level, pllSkip ? 0 : (2100 + random() * 1700) * level, pllSkip ? { skip: true, skipped: true, tps: null } : {}),
    ];
    const ms = stages.reduce((sum, s) => sum + s.ms, 0);
    const id = `mock-${i}`;
    const facts: RecordFacts = {
      id, moves: stages.reduce((sum, s) => sum + s.moves, 0), stages, cross: random() < 0.9 ? 'white' : 'yellow',
      cases: { f2l1: pick(F2L_IDS), f2l2: pick(F2L_IDS), f2l3: pick(F2L_IDS), f2l4: pick(F2L_IDS), oll: pick(OLL_IDS), pll: pllSkip ? 'skip' : pick(PLL_IDS) },
      ...(xcross ? {} : { crossFewest: Math.max(4, moves - Math.floor(random() * 3)) }),
      pairFewest: Object.fromEntries(pairs.map((p) => [p.stage, Math.max(3, p.moves - Math.floor(random() * 4))])),
    };
    const day = Math.floor(i / PER_DAY);
    const recordedAt = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1 - day, 21, 0, -60 * (i % PER_DAY)).toISOString();
    return { record: { id, version: 1, event: 'cfop', recordedAt, scramble: "R U R' U'", ms, timer: 'cube', inspectionMs: 9000 + Math.floor(random() * 5000) }, facts };
  });
}
