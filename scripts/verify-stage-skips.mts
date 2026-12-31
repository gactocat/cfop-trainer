// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-stage-skips.mts
//
// A skipped stage (lib/solve/stage-skips.ts) left out of a stage's figures,
// on the fixtures of scripts/evaluation-solves.mjs and PLL skips made from
// them (pllSkipSolve: the PLL an AUF alone, one move, as a cube records it).
// Checked: the skips are the stages table's (its SKIP and Skip chips); a
// skip is never marked, not even when it is the fastest PLL; the next
// ordinary PLL is compared with the ordinary ones only, its placing out of
// them; a stage with fewer than 20 ordinary ones to compare with is not
// judged while the others are; every PLL a skip gives no NaN; the solve's
// time, its PB, ao5 and moves still count the skip; the Stats page's means
// (Time as Recog plus Exec, none when every one is a skip), best, share and
// skip share, and the drills' PLL recognition.
import assert from 'node:assert/strict';
import { copySolve, evaluationFixtures, pllSkipSolve } from './evaluation-solves.mjs';
import { solvePersonalBest } from '@/lib/personal-best';
import { solveWeakFacts } from '@/lib/drills/weakness';
import { modeMoveCount, modeRecordStages } from '@/lib/solve/mode-record';
import { recordFacts } from '@/lib/solve/record-facts';
import { recogExec } from '@/lib/solve/recog-exec';
import { stageStatsOf, type Solve } from '@/lib/solve/solve-analysis';
import { EVALUATION, evaluateSolve } from '@/lib/solve/solve-evaluation';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { recordStageCases } from '@/lib/solve/stage-case';
import { recordSkips } from '@/lib/solve/stage-skips';

const { cfop } = evaluationFixtures();
const pllOf = (record: SolveRecord) => modeRecordStages(record)!.find((s) => s.stage === 'pll')!;
const minutesAfter = (record: SolveRecord, minutes: number) => new Date(Date.parse(record.recordedAt) + minutes * 60_000).toISOString();

// --- The skips are the stages table's.

for (const record of cfop) {
  const stages = modeRecordStages(record)!;
  const cases = recordStageCases(record) as Record<string, object | undefined>;
  for (const s of stages) {
    const met = cases[s.stage];
    assert.equal(recordSkips(record).has(s.stage), s.skipped || (!!met && 'skip' in met), `${record.id}: ${s.stage} a skip as the table marks it`);
  }
}
const skip = { ...pllSkipSolve(cfop[10], 'skip', 450), recordedAt: minutesAfter(cfop[0], 1) };
const skipPll = pllOf(skip);
assert.equal(skipPll.skipped, false, 'a PLL skip with an AUF ends on a turn of its own');
assert.equal(skipPll.moves, 1, 'its AUF');
assert.ok('skip' in recordStageCases(skip).pll!, 'named a skip');
assert.deepEqual([...recordSkips(skip)], ['pll'], 'the PLL alone a skip');

// --- A skip is never marked, even as the fastest PLL.

const ordinaryPlls = cfop.map((r) => pllOf(r).ms);
assert.ok(skipPll.ms < Math.min(...ordinaryPlls), 'the skip is faster than every PLL before it');
const withSkip = [skip, ...cfop];
for (const asOf of ['then', 'now'] as const) {
  const judged = evaluateSolve(withSkip, skip, asOf);
  assert.ok(judged.stages.every((m) => m.stage !== 'pll'), `${asOf}: no mark on a PLL skip`);
}

// --- The next ordinary PLL: against the ordinary PLLs only.

// A solve whose PLL is faster than every ordinary one, slower than the skip's.
const fastPll = (id: string, after: SolveRecord) =>
  copySolve(cfop[20], id, new Date(Date.parse(after.recordedAt) + 60_000), 18_000, { recog: [1, 1, 1, 1, 1, 1, 0.25], exec: [1, 1, 1, 1, 1, 1, 0.35] });
const next = fastPll('next', skip);
const nextPll = pllOf(next);
assert.ok(nextPll.ms < Math.min(...ordinaryPlls) && nextPll.ms > skipPll.ms, `between the skip and the ordinary PLLs (${skipPll.ms} < ${nextPll.ms} < ${Math.min(...ordinaryPlls)})`);
const afterSkip = [next, skip, ...cfop];
const nextMark = evaluateSolve(afterSkip, next).stages.find((m) => m.stage === 'pll' && m.measure === 'time');
assert.ok(nextMark?.best, 'the next PLL is the stage\'s best, the skip not counted');
assert.equal(nextMark.rank, 1);
assert.equal(evaluateSolve(afterSkip, next, 'now').stages.find((m) => m.stage === 'pll' && m.measure === 'time')?.best, true, 'and still now');

// Several skips in the last 50: the PLL's placing is out of the ordinary ones.
const skips = [0, 1, 2, 3, 4].map((i) => ({ ...pllSkipSolve(cfop[30 + i], `skip-${i}`), recordedAt: minutesAfter(cfop[0], 1 + i) }));
const later = fastPll('later', skips[4]);
const manySkips = [later, ...skips.toReversed(), ...cfop];
const laterMark = evaluateSolve(manySkips, later).stages.find((m) => m.stage === 'pll' && m.measure === 'time');
assert.equal(laterMark?.of, EVALUATION.window - skips.length, 'out of the last 50 less the skips');
const crossMark = evaluateSolve(manySkips, later).stages.find((m) => m.stage !== 'pll');
if (crossMark) assert.equal(crossMark.of, EVALUATION.window, 'the other stages out of all 50');

// --- Fewer than 20 ordinary PLLs: the PLL is not judged, the other stages are.

const few = cfop.slice(0, 24);
const fewSkips = few.map((r, i) => (i < 8 ? { ...pllSkipSolve(r, `few-skip-${i}`), recordedAt: r.recordedAt } : r));
const slowPll = copySolve(cfop[20], 'slow-pll', new Date(Date.parse(cfop[0].recordedAt) + 60_000), 21_000, { recog: [1, 0.3, 0.3, 0.3, 0.3, 1, 4], exec: [0.4, 1, 1, 1, 1, 1, 4] });
const fewJudged = evaluateSolve([slowPll, ...fewSkips], slowPll);
assert.ok(fewJudged.stages.every((m) => m.stage !== 'pll'), '16 ordinary PLLs: no PLL mark');
assert.ok(fewJudged.stages.length > 0, 'the other stages judged');
const twentyOrdinary = cfop.slice(0, 28).map((r, i) => (i < 8 ? { ...pllSkipSolve(r, `t-skip-${i}`), recordedAt: r.recordedAt } : r));
assert.ok(evaluateSolve([slowPll, ...twentyOrdinary], slowPll).stages.some((m) => m.stage === 'pll'), '20 ordinary PLLs: judged');

// --- Every PLL a skip: nothing marked, nothing NaN.

const allSkips = cfop.slice(0, 30).map((r, i) => ({ ...pllSkipSolve(r, `all-${i}`), recordedAt: r.recordedAt }));
for (const record of allSkips.slice(0, 3)) {
  const judged = evaluateSolve(allSkips, record);
  assert.ok(judged.stages.every((m) => m.stage !== 'pll' && Number.isFinite(m.rank) && Number.isFinite(m.of)), 'no PLL mark, no NaN');
}

// --- The solve still counts: its time, PB, ao5, moves and recognition's share.

const fastest = { ...pllSkipSolve(cfop[10], 'pb-skip'), recordedAt: minutesAfter(cfop[0], 1) };
const pbTime = Math.min(...cfop.map((r) => r.ms)) - 400;
const pb = { ...fastest, ms: pbTime, turns: fastest.turns!.map((t) => ({ ...t, t: Math.round((t.t * pbTime) / fastest.ms) })) };
const pbHistory = [pb, ...cfop];
assert.equal(evaluateSolve(pbHistory, pb).time?.look, 'best', 'a PLL skip\'s solve is a personal best');
assert.ok(solvePersonalBest(pbHistory, pb.id).includes('single'), 'its PB single');
assert.ok(evaluateSolve(pbHistory, pb).ao5, 'its ao5');
assert.equal(modeMoveCount(skip), modeRecordStages(skip)!.reduce((n, s) => n + s.moves, 0), 'its moves, the AUF in');
const split = recogExec(modeRecordStages(skip)!)!;
assert.equal(split.recognitionMs + split.executionMs, skip.ms, 'its recognition and execution add up to its time, the skip\'s look in');

// --- The Stats page: the skip out of the means (Time too) and the best, in the share and the skip share.

const factsOf = (record: SolveRecord): Solve => ({ record, facts: { ...recordFacts(record, 'figures'), ...recordFacts(record, 'cases') } });
const solves = [...skips.toReversed(), ...cfop].map(factsOf);
const stats = stageStatsOf(solves)!;
const pll = stats.stages.find((s) => s.stage === 'pll')!;
const ordinary = cfop.map(pllOf);
assert.equal(pll.bestMs, Math.min(...ordinary.map((s) => s.ms)), 'PLL\'s best is an ordinary one\'s');
assert.equal(pll.skips, skips.length, 'the skips counted');
assert.equal(stats.pll!.means.skips, skips.length, 'the PLL card\'s skips');
const ordinaryMean = (of: (s: (typeof ordinary)[number]) => number) => ordinary.reduce((n, x) => n + of(x), 0) / ordinary.length;
const close = (a: number | null, b: number, what: string) => assert.ok(a !== null && Math.abs(a - b) < 1e-9, `${what}: ${a} vs ${b}`);
close(pll.ms, ordinaryMean((x) => x.ms), 'Time: the ordinary PLLs\'');
close(pll.moves, ordinaryMean((x) => x.moves), 'moves: the ordinary PLLs\'');
close(pll.recognitionMs, ordinaryMean((x) => x.recognitionMs), 'Recog: the ordinary PLLs\'');
close(pll.executionMs, ordinaryMean((x) => x.executionMs), 'Exec: the ordinary PLLs\'');
close(pll.ms, pll.recognitionMs! + pll.executionMs!, 'Time is Recog plus Exec');
// The share still counts the skips as they took: the stages add up to the mean solve.
const allPlls = solves.map((x) => x.facts!.stages!.find((st) => st.stage === 'pll')!.ms);
close(pll.share, allPlls.reduce((n, v) => n + v, 0) / solves.length, 'the share, skips in');
const meanSolve = solves.reduce((s, x) => s + x.record.ms, 0) / solves.length;
assert.ok(Math.abs(stats.totalMs - meanSolve) < 1e-6, `the stages add up to the mean solve, skips in (${stats.totalMs} vs ${meanSolve})`);
assert.ok(stats.pll!.cases.every((c) => c.id !== 'skip'), 'no skip among the slowest cases');

const onlySkips = stageStatsOf(allSkips.map(factsOf))!;
const allSkipPll = onlySkips.stages.find((s) => s.stage === 'pll')!;
assert.equal(allSkipPll.skips, allSkips.length);
assert.equal(allSkipPll.bestMs, null, 'no best');
assert.deepEqual([allSkipPll.ms, allSkipPll.recognitionMs, allSkipPll.executionMs, allSkipPll.moves, allSkipPll.tps], [null, null, null, null, null], 'no means, shown as -');
for (const value of [allSkipPll.share, onlySkips.totalMs, ...onlySkips.stages.filter((s) => s.stage !== 'pll').flatMap((s) => [s.ms!, s.moves!])]) {
  assert.ok(Number.isFinite(value), 'nothing NaN');
}

// --- The drills' advice: a PLL skip has no PLL recognition.

assert.equal(solveWeakFacts(skip)?.pllRecogMs, undefined, 'no PLL recognition for a skip');
assert.equal(solveWeakFacts(cfop[0])?.pllRecogMs, pllOf(cfop[0]).recognitionMs, 'an ordinary PLL\'s');

console.log('stage skips: ok');
