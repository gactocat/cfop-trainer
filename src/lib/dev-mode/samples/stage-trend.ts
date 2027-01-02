// Made-up solves for the mock-up of the stages over time (StageTrendMock),
// never for main: 15 months of someone timing with a smart cube, getting
// faster (PLL since eight months ago, F2L over the last six weeks), as the
// Stats page reads them (facts, no turns). Some weeks have no solve, some
// solves are timed by hand, an OLL or a PLL is skipped now and then, and one
// day has a single solve of a minute and a half. The same on every load but
// for the dates, counted back from today.

import { SAMPLE_ID_PREFIX } from '@/lib/dev-mode/dev-mode-settings';
import type { RecordFacts, StageFacts } from '@/lib/solve/record-facts';
import { periodStart, type Solve } from '@/lib/solve/solve-analysis';
import { F2L_IDS } from '@/types/f2l';
import { OLL_IDS } from '@/types/oll';
import { PLL_IDS } from '@/types/pll';
import { SAMPLE_SCRAMBLES } from './scrambles';
import { seeded } from './seeded';

export const MOCK_SPANS = ['5w', '3m', '15m'] as const;
export type MockSpan = (typeof MOCK_SPANS)[number];
const DAYS = 455;
/** Weeks without a solve, in weeks ago. */
const AWAY = new Set([3, 9, 21, 22, 40]);
/** Days ago of the one solve gone wrong, the only one of its day. */
const LOST = 9;

/** 0 before `from` days ago, 1 from `to` on. */
const since = (ago: number, from: number, to: number) => Math.min(1, Math.max(0, (from - ago) / (from - to)));

function everySolve(today: Date): Solve[] {
  const random = seeded(90027);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const pick = <T,>(from: readonly T[]) => from[Math.floor(random() * from.length)];
  const stage = (name: StageFacts['stage'], moves: number, recognitionMs: number, executionMs: number, more: Partial<StageFacts> = {}): StageFacts => {
    const [recognition, execution] = [Math.round(recognitionMs), Math.round(executionMs)];
    return { stage: name, ms: recognition + execution, recognitionMs: recognition, executionMs: execution, moves, tps: execution > 0 ? moves / (execution / 1000) : null, skipped: false, skip: false, ...more };
  };
  const solves: Solve[] = [];
  const week = periodStart(today, 'week');
  for (let ago = DAYS; ago >= 1; ago--) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ago);
    const weeksAgo = Math.round((week.getTime() - periodStart(day, 'week').getTime()) / (7 * 86_400_000));
    const lost = ago === LOST;
    if (AWAY.has(weeksAgo) || (random() > 0.62 && !lost && ago > 1)) continue;
    const old = 1 + 0.55 * (ago / DAYS) ** 1.3;
    const mood = Math.exp(gauss() * 0.04);
    const count = lost ? 1 : 2 + Math.floor(random() * 11);
    for (let i = 0; i < count; i++) {
      const pace = old * mood * Math.exp(gauss() * 0.06);
      const part = (base: number, spread = 0.2) => base * pace * Math.exp(gauss() * spread);
      const f2l = (1.28 - 0.28 * since(ago, 42, 2)) * (lost ? 4.2 : 1);
      const pll = 1.75 - 0.75 * since(ago, 260, 190);
      const xcross = random() < 1 / 41;
      const ollSkip = random() < 1 / 60;
      const pllSkip = random() < 1 / 36;
      const gone: Partial<StageFacts> = { skip: true, skipped: true, tps: null };
      const stages = [
        stage('cross', 6 + Math.floor(random() * 4), 0, part(xcross ? 6400 : 3900), xcross ? { kind: 'XCross' } : {}),
        ...(['f2l1', 'f2l2', 'f2l3', 'f2l4'] as const).map((name, k) => (xcross && k === 0 ? stage(name, 0, 0, 0, gone)
          : stage(name, 6 + Math.floor(random() * 4), part(950, 0.35) * f2l, part(2150, 0.25) * f2l))),
        ollSkip ? stage('oll', 0, 0, 0, gone) : stage('oll', 9 + Math.floor(random() * 5), part(950, 0.3), part(2250)),
        pllSkip ? stage('pll', 0, 0, 0, gone) : stage('pll', 12 + Math.floor(random() * 6), part(1050, 0.3) * pll, part(2500) * pll),
      ];
      const ms = stages.reduce((sum, s) => sum + s.ms, 0);
      const byHand = !lost && random() < 0.08;
      const fate = random();
      const id = `${SAMPLE_ID_PREFIX}stage-trend-${String(solves.length + 1).padStart(4, '0')}`;
      const moves = stages[0].moves;
      const facts: RecordFacts = byHand ? { id } : {
        id, moves: stages.reduce((sum, s) => sum + s.moves, 0), stages, cross: random() < 0.9 ? 'white' : 'yellow',
        cases: { f2l1: xcross ? 'skip' : pick(F2L_IDS), f2l2: pick(F2L_IDS), f2l3: pick(F2L_IDS), f2l4: pick(F2L_IDS), oll: ollSkip ? 'skip' : pick(OLL_IDS), pll: pllSkip ? 'skip' : pick(PLL_IDS) },
        ...(xcross ? {} : { crossFewest: Math.max(4, moves - Math.floor(random() * 3)) }),
      };
      solves.push({
        record: {
          id, version: 1, event: 'cfop', recordedAt: new Date(day.getFullYear(), day.getMonth(), day.getDate(), 20, i * 2).toISOString(),
          scramble: SAMPLE_SCRAMBLES[solves.length % SAMPLE_SCRAMBLES.length], ms, timer: byHand ? 'hand' : 'cube', inspectionMs: 9000 + Math.floor(random() * 5000),
          ...(lost ? {} : fate < 0.01 ? { penalty: 'dnf' as const } : fate < 0.04 ? { penalty: 'plus2' as const } : {}),
        },
        facts,
      });
    }
  }
  return solves.reverse();
}

/** Newest first: the last six weeks (one of them empty), 90 days, or all of it. */
export function mockSolves(today: Date): Record<MockSpan, Solve[]> {
  const all = everySolve(today);
  const from = (daysAgo: number, start = today) => {
    const first = new Date(start.getFullYear(), start.getMonth(), start.getDate() - daysAgo).getTime();
    return all.filter((s) => Date.parse(s.record.recordedAt) >= first);
  };
  return { '5w': from(35, periodStart(today, 'week')), '3m': from(90), '15m': all };
}
