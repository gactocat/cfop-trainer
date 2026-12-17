// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-solve-evaluation.mts
//
// A result judged against the solver's recent solves (lib/solve/solve-evaluation.ts),
// on the fixtures of scripts/evaluation-solves.mjs: the time's three
// looks and none for a slow one, nothing with fewer than 20 to compare with,
// the stages' marks (at most two good and two bad, the most extreme first),
// recognition's share, the averages as of the solve, DNFs and ties, and the
// preview's forced looks.
import assert from 'node:assert/strict';
import { evaluationFixtures } from './evaluation-solves.mjs';
import { EVALUATION, evaluateSolve, placingPercent, previewEvaluation } from '@/lib/solve/solve-evaluation';
import { modeHandSolve } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';

const { cfop, cross, ids } = evaluationFixtures();
const byId = (id: string) => cfop.find((s) => s.id === id)!;
const judge = (id: string, solves: readonly SolveRecord[] = cfop) => evaluateSolve(solves, byId(id));

// The time's looks.
assert.equal(judge(ids.best).time?.look, 'best', 'a personal best');
assert.equal(judge(ids.great).time?.look, 'great', 'the best tenth');
assert.equal(judge(ids.good).time?.look, 'good', 'the best quarter');
assert.equal(judge(ids.slow).time, null, 'a slow solve has nothing');
const great = judge(ids.great).time!;
assert.equal(great.of, EVALUATION.window, 'against the last 50');
assert.ok(placingPercent(great) <= 10, 'its percent');

// A solve just recorded, not kept yet, is judged against them all.
const fresh = { ...byId(ids.great), id: 'fresh' };
assert.equal(evaluateSolve(cfop, fresh).time?.look, 'great', 'one not in the list');

// Fewer than 20 before it: nothing; from 20, against what there is.
const last = cfop.length - 1;
const few = cfop.slice(last - 19);
assert.equal(evaluateSolve(few, { ...byId(ids.great), id: few[0].id }).time, null, '19 before');
const twenty = cfop.slice(last - 20);
const fast = { ...twenty[0], ms: 10_000, turns: undefined, timer: 'hand' as const };
const judged20 = evaluateSolve([fast, ...twenty.slice(1)], fast);
assert.equal(judged20.time?.of, 20, '20 before');

// Ten cross solves timed by hand: no look, ao5 only.
const crossJudged = evaluateSolve(cross, cross[0]);
assert.equal(crossJudged.time, null);
assert.ok(crossJudged.ao5 && !crossJudged.ao12, 'ao5 without ao12');
assert.deepEqual(crossJudged.stages, []);

// The stages: two good and two bad, recognition's share low.
const stages = judge(ids.stages);
assert.equal(stages.stages.filter((m) => m.tone === 'good').length, EVALUATION.stageGoodMax);
assert.equal(stages.stages.filter((m) => m.tone === 'bad').length, EVALUATION.stageBadMax);
assert.ok(stages.stages.some((m) => m.stage === 'f2l4' && m.measure === 'recog' && m.tone === 'bad'), "F2L 4's recognition");
assert.ok(stages.stages.some((m) => m.stage === 'pll' && m.measure === 'time' && m.tone === 'bad'), "PLL's time");
assert.ok(stages.recogShare, 'a low recognition share');
for (const id of Object.values(ids)) {
  const marks = judge(id).stages;
  assert.ok(marks.filter((m) => m.tone === 'good').length <= 2 && marks.filter((m) => m.tone === 'bad').length <= 2, `${id}: at most 2 and 2`);
  assert.ok(marks.every((m) => !m.stage.startsWith('layer')), 'CFOP stages only');
}

// The averages as of the solve: the 5 and 12 ending with it, a best one marked.
const at = cfop.indexOf(byId(ids.great));
const counted = cfop.slice(at, at + 5).map((s) => s.ms).sort((a, b) => a - b).slice(1, 4);
assert.equal(judge(ids.great).ao5?.ms, counted.reduce((a, b) => a + b, 0) / 3, 'ao5 as of the solve');
assert.equal(judge(ids.great).ao5?.best, true, 'a best ao5');

// DNFs: a DNF is never judged; two DNFs in five make the ao5 a DNF; DNFs are left out of the 50.
const dnfs = cfop.map((s, i) => (i >= 1 && i <= 2 ? { ...s, penalty: 'dnf' as const } : s));
assert.equal(evaluateSolve(dnfs, dnfs[0]).ao5?.ms, Infinity, 'ao5 DNF');
assert.equal(evaluateSolve(dnfs, dnfs[1]).time, null, 'a DNF has no look');
assert.equal(evaluateSolve(dnfs, dnfs[0]).time?.of ?? EVALUATION.window - 2, EVALUATION.window - 2, 'DNFs left out');

// +2 counts with its two seconds.
const plus2 = { ...byId(ids.great), penalty: 'plus2' as const };
assert.notEqual(evaluateSolve(cfop, plus2).time?.look, 'great', '+2 is slower');

// Ties never stand out: 30 solves all the same time.
const same = Array.from({ length: 30 }, (_, i) => ({ ...modeHandSolve('cfop', "R U R' U'", 20_000), id: `same-${i}` }));
assert.equal(evaluateSolve(same, same[0]).time, null, 'a tie is no top quarter');

// The preview forces each look.
const none = judge(ids.slow);
assert.equal(previewEvaluation(none, byId(ids.slow), 'best').time?.look, 'best');
assert.equal(previewEvaluation(none, byId(ids.slow), 'great').time?.look, 'great');
assert.equal(previewEvaluation(none, byId(ids.slow), 'good').time?.look, 'good');
const forced = previewEvaluation(none, byId(ids.slow), 'stages');
assert.equal(forced.stages.length, 4);
assert.ok(forced.recogShare);
assert.equal(previewEvaluation(none, byId(ids.slow), 'none'), none);

console.log('solve evaluation: ok');
