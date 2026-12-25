// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-solve-evaluation.mts
//
// A result judged against the solver's recent solves (lib/solve/solve-evaluation.ts),
// on the fixtures of scripts/evaluation-solves.mjs: the time's three
// looks and none for a slow one, nothing with fewer than 20 to compare with,
// the stages' marks (at most two good and two bad, the most extreme first,
// a stage's best so far tagged and first),
// recognition's share, the averages as of the solve, DNFs and ties, the
// best moves and TPS, and the preview's forced looks (a personal best's
// with every Best).
import assert from 'node:assert/strict';
import { evaluationFixtures } from './evaluation-solves.mjs';
import { EVALUATION, evaluateSolve, placingPercent, previewEvaluation } from '@/lib/solve/solve-evaluation';
import { modeHandSolve, modeMoveCount } from '@/lib/solve/mode-record';
import { isLayerStage, solveTps } from '@/lib/solve/cfop-split';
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
  assert.ok(marks.every((m) => !isLayerStage(m.stage)), 'CFOP stages only');
}

// A stage's best so far (Best rather than Fast): a good time faster, or a
// good TPS higher, than every earlier cube solve with that stage (DNFs left
// out, all of them, not the last 50 only); first among the good marks.
const { modeRecordStages } = await import('@/lib/solve/mode-record');
let stageBests = 0;
cfop.forEach((record, i) => {
  const marks = evaluateSolve(cfop, record).stages;
  const earlier = cfop.slice(i + 1).filter((s) => s.penalty !== 'dnf' && s.timer === 'cube').map((s) => modeRecordStages(s) ?? []);
  for (const mark of marks) {
    if (mark.tone === 'bad') { assert.ok(!mark.best, `${record.id}: a bad mark is no best`); continue; }
    const own = modeRecordStages(record)!.find((s) => s.stage === mark.stage)!;
    const value = mark.measure === 'tps' ? own.tps! : own.ms;
    const others = earlier.map((stages) => stages.find((s) => s.stage === mark.stage && !s.skipped)).filter((s) => !!s)
      .map((s) => (mark.measure === 'tps' ? s.tps : s.ms)).filter((v): v is number => v !== null);
    const best = mark.measure === 'tps' ? value > Math.max(...others) : value < Math.min(...others);
    assert.equal(!!mark.best, best, `${record.id}: ${mark.stage} ${mark.measure} best`);
    if (best) stageBests++;
  }
  const good = marks.filter((m) => m.tone === 'good');
  assert.ok(good.findIndex((m) => !m.best) === -1 || good.findIndex((m) => !m.best) >= good.filter((m) => m.best).length, `${record.id}: bests first`);
});
assert.ok(stageBests > 0, 'some stage bests among the fixtures');
assert.ok(judge(ids.stages).stages.some((m) => m.best), 'the stages fixture has a Best');
// Never before the marks apply: 19 solves with stages before it, no marks and so no Best.
assert.deepEqual(evaluateSolve(few, { ...byId(ids.stages), id: few[0].id }).stages, [], 'no stage marks under 20');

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

// Moves and TPS: a best beats every earlier solve with them, strictly; never the first; DNFs left out.
let movesBests = 0;
let tpsBests = 0;
cfop.forEach((record, i) => {
  const earlier = cfop.slice(i + 1).filter((s) => s.penalty !== 'dnf');
  const moves = modeMoveCount(record)!;
  const counts = earlier.map((s) => modeMoveCount(s)!);
  const tpses = earlier.map((s) => solveTps(modeMoveCount(s)!, s.ms)!);
  const judged = evaluateSolve(cfop, record);
  const movesBest = counts.length > 0 && moves < Math.min(...counts);
  const tpsBest = tpses.length > 0 && solveTps(moves, record.ms)! > Math.max(...tpses);
  assert.equal(!!judged.moves, movesBest, `${record.id}: moves best`);
  assert.equal(!!judged.tps, tpsBest, `${record.id}: TPS best`);
  if (judged.moves) assert.equal(judged.moves.previous, Math.min(...counts));
  if (movesBest) movesBests++;
  if (tpsBest) tpsBests++;
});
assert.ok(movesBests > 0 && tpsBests > 0, 'some bests among the fixtures');
assert.equal(evaluateSolve(cfop, cfop[cfop.length - 1]).moves, null, 'the first solve is no best');
// A tie is no best: the fewest moves again, newest.
const fewest = [...cfop].sort((a, b) => modeMoveCount(a)! - modeMoveCount(b)!)[0];
assert.equal(evaluateSolve(cfop, { ...fewest, id: 'again', ms: 60_000 }).moves, null, 'a tie on moves');
// A DNF is never a best, and an earlier DNF does not count.
assert.equal(evaluateSolve(cfop, { ...fewest, id: 'dnf', penalty: 'dnf' }).moves, null, 'a DNF');
const fastest = cfop.indexOf(fewest);
const withDnf = cfop.map((s, i) => (i === fastest ? { ...s, penalty: 'dnf' as const } : s));
const next = [...withDnf.filter((s) => s.penalty !== 'dnf')].sort((a, b) => modeMoveCount(a)! - modeMoveCount(b)!)[0];
if (modeMoveCount(next)! > modeMoveCount(fewest)!) {
  assert.ok(evaluateSolve(withDnf, { ...fewest, id: 'after-dnf' }).moves, 'an earlier DNF is left out');
}
// Hand-timed solves have no moves: no best.
assert.equal(evaluateSolve(cross, cross[0]).moves, null);
assert.equal(evaluateSolve(cross, cross[0]).tps, null);

// As of now (a record opened later): Best only while it is still the best
// of all its kind's, later solves too; Fast and the time's placing stay.
const nowOf = (record: SolveRecord, solves: readonly SolveRecord[] = cfop) => evaluateSolve(solves, record, 'now');
const pb = byId(ids.best);
const allBest = Math.min(...cfop.filter((s) => s.penalty !== 'dnf').map((s) => s.ms));
// A faster solve after the personal best: it is no longer the best.
const beaten = [{ ...pb, id: 'faster', ms: allBest - 500, turns: undefined, timer: 'hand' as const }, ...cfop];
assert.equal(evaluateSolve(beaten, pb).time?.look, 'best', 'then: a personal best');
assert.equal(nowOf(pb, beaten).time, null, 'now: beaten since, no Best and no look');
// A placing that was never a personal best keeps its look now.
assert.equal(nowOf(byId(ids.great), beaten).time?.look, 'great', 'now: the best tenth as then');
assert.equal(nowOf(byId(ids.good), beaten).time?.look, 'good', 'now: the best quarter as then');
// Still the best: tagged now as then; a tie with a later solve tags both.
if (pb.ms === allBest) {
  assert.equal(nowOf(pb).time?.look, 'best', 'now: still the best');
  const tie = [{ ...pb, id: 'tie', turns: undefined, timer: 'hand' as const }, ...cfop];
  assert.equal(nowOf(pb, tie).time?.look, 'best', 'now: a tie, the earlier');
  assert.equal(nowOf(tie[0], tie).time?.look, 'best', 'now: a tie, the later');
  assert.notEqual(evaluateSolve(tie, tie[0]).time?.look, 'best', 'then: a tie is no best');
  // Deleting the faster one makes it the best again.
  assert.equal(nowOf(pb, beaten.filter((s) => s.id !== 'faster')).time?.look, 'best', 'now: the faster one deleted');
}
// The newest solve: now and then agree, but on a tie (now tags it too).
const newest = cfop[0];
assert.deepEqual(nowOf(newest).ao5, evaluateSolve(cfop, newest).ao5, 'newest: ao5 alike');
assert.equal(!!nowOf(newest).moves, !!evaluateSolve(cfop, newest).moves, 'newest: moves alike');
// Moves, TPS, ao5 and ao12 now: as good as every other solve's.
const others = (record: SolveRecord) => cfop.filter((s) => s !== record && s.penalty !== 'dnf');
const allTimes = cfop.map((s) => s.ms);
for (const record of cfop) {
  const judged = nowOf(record);
  const moves = modeMoveCount(record)!;
  const tps = solveTps(moves, record.ms)!;
  assert.equal(!!judged.moves, others(record).every((s) => moves <= modeMoveCount(s)!), `${record.id}: moves best now`);
  assert.equal(!!judged.tps, others(record).every((s) => tps >= solveTps(modeMoveCount(s)!, s.ms)!), `${record.id}: TPS best now`);
  const i = cfop.indexOf(record);
  const ao5 = judged.ao5;
  if (ao5) {
    const every = allTimes.map((_, j) => (j + 5 <= allTimes.length ? allTimes.slice(j, j + 5).sort((a, b) => a - b).slice(1, 4).reduce((a, b) => a + b, 0) / 3 : Infinity));
    assert.equal(ao5.best, every.every((v, j) => j === i || ao5.ms <= v), `${record.id}: ao5 best now`);
  }
  // Fast and Slow stay as then; a stage's Best now only where it was a good mark then.
  const then = evaluateSolve(cfop, record);
  assert.deepEqual(judged.stages.filter((m) => m.tone === 'bad'), then.stages.filter((m) => m.tone === 'bad'), `${record.id}: Slow as then`);
  for (const mark of judged.stages.filter((m) => m.tone === 'good')) {
    assert.ok(then.stages.some((m) => m.tone === 'good' && m.stage === mark.stage && m.measure === mark.measure), `${record.id}: a good mark then`);
  }
}
// Some marks were Best then and have been beaten since.
assert.ok(cfop.some((r) => evaluateSolve(cfop, r).ao5?.best && !nowOf(r).ao5?.best), 'an ao5 best beaten since');
const stageBeaten = cfop.find((r) => evaluateSolve(cfop, r).stages.some((m) => m.best) && !nowOf(r).stages.some((m) => m.best));
if (stageBeaten) {
  const mark = evaluateSolve(cfop, stageBeaten).stages.find((m) => m.best)!;
  assert.ok(nowOf(stageBeaten).stages.every((m) => !(m.stage === mark.stage && m.measure === mark.measure) || !m.best), 'a stage best beaten since');
}
// The same solve again later: a tie keeps a stage's Best on both now.
const staged = byId(ids.stages);
const stageBest = nowOf(staged).stages.find((m) => m.best);
if (stageBest) {
  const withTie = [{ ...staged, id: 'again' }, ...cfop];
  const same = (m: { stage: string; measure: string; best?: boolean }) => m.stage === stageBest.stage && m.measure === stageBest.measure && m.best;
  assert.ok(nowOf(staged, withTie).stages.some(same), 'a stage tie, the earlier');
  assert.ok(nowOf(withTie[0], withTie).stages.some(same), 'a stage tie, the later');
}

// The preview forces each look.
const none = judge(ids.slow);
const forcedBest = previewEvaluation(none, byId(ids.slow), 'best');
assert.equal(forcedBest.time?.look, 'best');
assert.ok(forcedBest.ao5?.best && forcedBest.ao12?.best && forcedBest.moves && forcedBest.tps, 'every Best at once');
assert.equal(previewEvaluation(none, byId(ids.slow), 'great').moves, none.moves, 'other looks leave the bests');
assert.equal(previewEvaluation(none, byId(ids.slow), 'great').time?.look, 'great');
assert.equal(previewEvaluation(none, byId(ids.slow), 'good').time?.look, 'good');
const forced = previewEvaluation(none, byId(ids.slow), 'stages');
assert.equal(forced.stages.length, 4);
assert.deepEqual(forced.stages.map((m) => [m.tone, !!m.best]), [['good', true], ['good', false], ['bad', false], ['bad', false]], 'a Best, a Fast and two Slow');
assert.ok(forced.recogShare);
assert.equal(previewEvaluation(none, byId(ids.slow), 'none'), none);

console.log('solve evaluation: ok');
