// Run with Node 24:
//   node --import ./scripts/register-src-alias.mjs scripts/verify-stats-cases.mts
//
// Stats' cases (solve-analysis.ts, stats-pages.ts): each case's count and
// means, all, the latest 100 or 12 solves; skips and ZBLLs left out; the same
// F2L case twice in a solve counted twice; solves timed by hand and none at
// all; a count always the number of times its page lists; the time written as
// recognition plus execution; and the pages' paths read back.
import assert from 'node:assert/strict';
import type { RecordFacts, StageFacts } from '@/lib/solve/record-facts';
import { byCase, casesMet, caseTimes, inRange, stagedSolves, stageRanges, stageStatsOf, type CaseKind, type Solve } from '@/lib/solve/solve-analysis';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { solveRecordPath } from '@/lib/solve/solve-pages';
import { formatSplit } from '@/lib/solve/solve-stats';
import { caseSolvesIn, caseSolvesPath, fromCaseSolves, fromStats, rangeIn, statsCasesPath, statsOrderIn, statsPageOf, statsPath, statsPathWith } from '@/lib/stats-pages';
import { countedPage } from '@/lib/counted-page';
import { noteSolvePage, statsBehind } from '@/lib/stats-behind';

const KINDS: readonly CaseKind[] = ['f2l', 'oll', 'pll'];
const stage = (name: StageFacts['stage'], recognitionMs: number, executionMs: number, more: Partial<StageFacts> = {}): StageFacts =>
  ({ stage: name, ms: recognitionMs + executionMs, recognitionMs, executionMs, moves: 8, tps: 4, skipped: false, skip: false, ...more });
let made = 0;
function solve(stages: StageFacts[] | undefined, cases: RecordFacts['cases'] = {}, more: Partial<SolveRecord> = {}): Solve {
  const id = `solve-${made++}`;
  const record = { id, version: 1, event: 'cfop', recordedAt: new Date(2026, 11, 28, 12, 0, -made).toISOString(), scramble: 'R U', ms: 20_000, timer: stages ? 'cube' : 'hand', ...more } as SolveRecord;
  return { record, facts: stages && { id, stages, cases } };
}

// --- Means, the same case twice, skips, a ZBLL, a DNF, a solve timed by hand

const pairs = (a: number, b: number) => [stage('f2l1', a, 1000), stage('f2l2', 500, 900), stage('f2l3', b, 2000), stage('f2l4', 0, 0, { skipped: true, skip: true })];
const solves = [
  solve([stage('cross', 0, 1500), ...pairs(1000, 2000), stage('oll', 401, 1000), stage('pll', 700, 1300)], { f2l1: 'F2L-1', f2l2: 'F2L-2', f2l3: 'F2L-1', f2l4: 'skip', oll: 'OLL-27', pll: 'T' }),
  solve(undefined),
  solve([stage('cross', 0, 1500), ...pairs(300, 400), stage('oll', 400, 1001), stage('pll', 0, 200, { skip: true })], { f2l1: 'F2L-3', f2l2: 'F2L-1', oll: 'OLL-27', pll: 'skip' }),
  solve([stage('cross', 0, 1500), stage('oll', 5000, 5000), stage('pll', 1, 1)], { oll: 'OLL-27', pll: 'T' }, { penalty: 'dnf' }),
  solve([stage('oll', 900, 2000, { kind: 'ZBLL T' }), stage('pll', 0, 0, { skipped: true, skip: true })], { oll: 'OLL-27', pll: 'skip' }),
];
const stats = stageStatsOf(solves)!;
const of = (kind: CaseKind, id: string) => stats[kind]!.cases.find((c) => c.id === id);
assert.equal(stats.solves, 3, 'neither the DNF nor the one timed by hand');
const f2l1 = of('f2l', 'F2L-1')!;
assert.equal(f2l1.count, 3, 'twice in one solve, once in another');
assert.equal(f2l1.ms, (2000 + 4000 + 1400) / 3);
assert.equal(f2l1.recognitionMs, (1000 + 2000 + 500) / 3);
assert.equal(f2l1.executionMs, (1000 + 2000 + 900) / 3);
assert.deepEqual(caseTimes(solves, 'f2l', 'F2L-1').map((t) => [t.solve.record.id, t.stage.stage]), [['solve-0', 'f2l1'], ['solve-0', 'f2l3'], ['solve-2', 'f2l2']], 'newest first, a solve’s pairs as made');
assert.deepEqual(stats.f2l!.cases.map((c) => c.id), ['F2L-1', 'F2L-2', 'F2L-3'], 'slowest first; a pair with no case in none');
assert.equal(of('oll', 'OLL-27')!.count, 2, 'no ZBLL, no DNF');
assert.equal(of('oll', 'OLL-27')!.recognitionMs, 400.5);
assert.deepEqual(stats.pll!.cases.map((c) => [c.id, c.count]), [['T', 1]], 'no skip, an AUF alone neither');

// --- A count is the number of times listed, in every range; the range asked for is all when it leaves none out

let seed = 7;
const random = (n: number) => { seed = (seed * 48_271) % 2_147_483_647; return seed % n; };
const many = Array.from({ length: 3000 }, () => {
  if (random(9) === 0) return solve(undefined);
  const skip = random(20) === 0;
  return solve(
    [...(['f2l1', 'f2l2', 'f2l3', 'f2l4'] as const).map((s) => stage(s, random(2000), 500 + random(3000))), stage('oll', random(2000), 900 + random(3000)), stage('pll', random(2000), 900, { skip })],
    { f2l1: `F2L-${1 + random(5)}`, f2l2: `F2L-${1 + random(5)}`, f2l3: `F2L-${1 + random(5)}`, f2l4: `F2L-${1 + random(5)}`, oll: `OLL-${1 + random(57)}`, pll: skip ? 'skip' : ['T', 'Ua', 'H'][random(3)] },
    random(30) === 0 ? { penalty: 'dnf' } : {},
  );
});
const staged = stagedSolves(many);
assert.deepEqual([0, 12, 13, 100, 101].map(stageRanges), [['all'], ['all'], ['all', '12'], ['all', '12'], ['all', '100', '12']]);
assert.equal(inRange(staged.slice(0, 40), '100').range, 'all');
for (const asked of ['all', '100', '12'] as const) {
  const { range, solves: shown } = inRange(staged, asked);
  assert.equal(range, asked);
  assert.equal(shown.length, asked === 'all' ? staged.length : Number(asked));
  assert.equal(shown[0], staged[0], 'the latest');
  const figures = stageStatsOf(shown)!;
  for (const kind of KINDS) {
    const { cases } = figures[kind]!;
    assert.deepEqual(byCase(shown.flatMap((s) => casesMet(s, kind))), cases, 'the page of every case is what Stats’ table begins');
    assert.ok(cases.every((c, i) => i === 0 || cases[i - 1].ms >= c.ms));
    for (const met of cases) {
      const times = caseTimes(shown, kind, met.id);
      assert.equal(times.length, met.count, `${kind} ${met.id} in ${asked}`);
      assert.ok(Math.abs(times.reduce((sum, { stage: s }) => sum + s.ms, 0) / met.count - met.ms) < 1e-6);
      // As written: the thousandths add up.
      const { time, recognition, execution } = formatSplit(met);
      const thousandths = (text: string) => { assert.match(text, /^\d+\.\d{3}s$/); return Number(text.replace(/[.s]/g, '')); };
      assert.equal(thousandths(recognition) + thousandths(execution), thousandths(time));
      assert.equal(thousandths(time), Math.round(met.ms));
    }
  }
}

// --- Nothing to show

for (const none of [[], [solve(undefined)], [solve([stage('oll', 1, 1)], { oll: 'OLL-1' }, { penalty: 'dnf' })]]) {
  assert.equal(stageStatsOf(none), null);
  assert.deepEqual(inRange(stagedSolves(none), '12'), { range: 'all', solves: [] });
  assert.deepEqual(caseTimes(stagedSolves(none), 'oll', 'OLL-1'), []);
}

// --- Paths

const query = (path: string) => new URL(path, 'https://cfop.app').searchParams;
assert.equal(statsPath(), '/stats');
assert.equal(statsPath('home', '12'), '/stats?range=12');
assert.equal(statsPath('solve', '12', 'tps'), '/solve/cfop/stats?range=12&order=tps');
assert.equal(statsPathWith('/solve/cfop/stats', query('/x?range=12&order=tps'), { order: 'date' }), '/solve/cfop/stats?range=12');
assert.equal(statsPathWith('/stats', query('/x?from=solve&order=x'), { range: '100' }), '/stats?range=100');
// Full Solve's list leads back to the Stats it was opened from, until a page outside the solve is shown.
const behind = (...pages: string[]) => { pages.forEach(noteSolvePage); return statsBehind(); };
assert.equal(behind('/solve/cfop/records'), '/stats', 'opened by its address');
assert.equal(behind('/solve/cfop', '/solve/cfop/stats', '/solve/cfop/records', '/solve/cfop/records/detail', '/solve/cfop/records'), '/solve/cfop/stats');
assert.equal(statsBehind('moves', '12'), '/solve/cfop/stats?range=12&order=moves');
for (const page of ['/stats', '/', '/solve/cross/records']) assert.equal(behind('/solve/cfop/stats', page, '/solve/cfop/records'), '/stats', page);
// Counted as Stats, whichever its address.
for (const [address, page] of [['/solve/cfop/stats', '/stats'], ['/ja/solve/cfop/stats/', '/stats'], ['https://cfop.app/zh-hans/solve/cfop/stats?order=time', 'https://cfop.app/stats?order=time'],
  ['https://cfop.app/ja/solve/cfop/records', 'https://cfop.app/ja/solve/cfop/records'], ['/solve/cfop/statsx', '/solve/cfop/statsx'], ['/s/abc', '/s'], ['/stats', '/stats']]) assert.equal(countedPage(address), page);
assert.equal(fromStats('/solve/cfop/records/detail?id=a', 'date'), '/solve/cfop/records/detail?id=a&from=stats');
for (const order of ['date', 'time', 'moves', 'tps'] as const) assert.equal(statsOrderIn(query(fromStats('/x?id=a', order))), order);
assert.equal(statsOrderIn(query('/x?id=a&order=time')), null);
assert.equal(caseSolvesIn(query(fromStats('/x?id=a', 'time'))), null);
assert.equal(statsCasesPath('oll', 'all'), '/stats/oll');
assert.equal(rangeIn(query(statsCasesPath('oll', '100'))), '100');
assert.equal(rangeIn(query('/stats?range=7')), 'all');
for (const page of [{ kind: 'oll', id: 'OLL-27', range: '100', fromCases: true }, { kind: 'pll', id: 'T', range: 'all', fromCases: false }, { kind: 'f2l', id: 'F2L-41', range: '12', fromCases: false }] as const) {
  const path = caseSolvesPath(page);
  assert.deepEqual(caseSolvesIn(query(path)), page);
  assert.deepEqual(statsPageOf(path.split('?')[0]), { kind: page.kind, page: 'solves' });
  const opened = query(fromCaseSolves(solveRecordPath('cfop', 'a b'), page));
  assert.equal(opened.get('id'), 'a b');
  assert.deepEqual(caseSolvesIn(opened), page, 'a solve opened there leads back');
}
assert.equal(fromCaseSolves('/x?id=1', null), '/x?id=1');
assert.equal(caseSolvesIn(query('/stats/oll/solves?case=OLL-99')), null);
assert.deepEqual(statsPageOf('/stats/oll/'), { kind: 'oll', page: 'cases' });
assert.deepEqual(['/stats', '/stats/cmll', '/stats/oll/x', '/oll'].map(statsPageOf), [null, null, null, null]);

console.log('Stats’ cases: counts, means, ranges, skips, two in one solve, nothing to show and paths');
