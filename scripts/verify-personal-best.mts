// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-personal-best.mts
//
// A result's PB (lib/personal-best.ts): a solve's single, ao5 and ao12
// against the earlier solves of its kind only, never the first of each and
// never a DNF, a +2 counted with its two seconds, worked out again as a
// penalty changes; a practice attempt against its algorithm's earlier times
// (lib/practice-times.ts); the words, the share payload's check and the
// post's text.
import assert from 'node:assert/strict';
import { pbLabel, practicePersonalBest, solvePersonalBest, type PbKind } from '@/lib/personal-best';
import { practiceTimes } from '@/lib/practice-times';
import { parseAnySharePayload, parseSharePayload } from '@/lib/share-image/payload';
import type { Penalty, SolveEvent } from '@/lib/solve/solve-record';
import type { Auf, TimeRecord } from '@/types/pll';

interface Solve { id: string; event: SolveEvent; ms: number; penalty?: Penalty }

/** Solves of `event` from seconds given oldest first (a string with + or DNF for a penalty); newest first, as the store keeps them. */
function solves(times: readonly (number | string)[], event: SolveEvent = 'cfop', prefix = event): Solve[] {
  return times.map((t, i) => {
    const id = `${prefix}-${i}`;
    if (typeof t === 'number') return { id, event, ms: t * 1000 };
    if (t === 'DNF') return { id, event, ms: 10_000, penalty: 'dnf' as const };
    return { id, event, ms: Number(t.replace('+', '')) * 1000, penalty: 'plus2' as const };
  }).reverse();
}
const newest = (list: readonly Solve[]) => solvePersonalBest(list, list[0].id);
const check = (times: readonly (number | string)[], want: PbKind[], why: string) => assert.deepEqual(newest(solves(times)), want, why);

// --- Single

check([12], [], 'the first solve of a kind is no PB');
check([12, 11], ['single'], 'faster than the one before');
check([12, 12], [], 'a tie is no PB');
check([12, 13], [], 'slower is no PB');
check([12, 'DNF'], [], 'a DNF is never a PB');
check(['DNF', 11], [], 'with only a DNF before, there is nothing to beat');
check(['DNF', 13, 12], ['single'], 'a DNF before is not the best');
check([12, '9.5+'], ['single'], 'a +2 counts with its two seconds: 11.5 beats 12');
check([11, '9.5+'], [], 'a +2 counts with its two seconds: 11.5 does not beat 11');
check([10, '7.5+', 9.8], [], 'a +2 before counts with its two seconds: 9.8 does not beat 7.5+ (9.5)');
check([10, 9, 9.5, 8.9].slice(0, 3), [], 'only against the best before, not the latest');

// --- ao5 and ao12 (WCA: the best and the worst dropped)

check([10, 10, 10, 10], [], 'four solves have no ao5');
check([10, 10, 10, 10, 10], [], 'the first ao5 is no PB');
check([10, 10, 10, 10, 10, 10.5], [], 'a worse ao5 is no PB');
check([10, 10, 10, 10, 10, 9.9], ['single'], 'a single PB; 9.9 drops as the ao5\'s best, so its ao5 is 10 again');
check([10, 10, 10, 10, 10, 9.5, 9.6], ['ao5'], 'ao5 of 10,10,10,9.5,9.6: 9.867 beats 10 (single 9.6 not under 9.5)');
check([10, 10, 10, 10, 10, 9.5, 9.4], ['single', 'ao5'], 'single and ao5 together');
check([10, 10, 10, 10, 10, 'DNF', 9], ['single'], 'a DNF in the window is dropped as the worst: 10,10,10,DNF,9 is 10, no better');
check([10, 10, 10, 10, 10, 9, 9, 'DNF', 'DNF'], [], 'a DNF result is no PB, even when its ao5 would be one');
check([10, 10, 10, 10, 10, 'DNF', 'DNF', 9, 9, 9], [], 'two DNFs in the ao5 make it a DNF');
check([10, 10, 10, 10, 10, 'DNF', 9, 9, 9], ['ao5'], 'one DNF dropped: 9,9,10 is 9.333; the single 9 only ties');
check(['DNF', 'DNF', 10, 10, 10, 9], ['single'], 'the only ao5 before was a DNF: nothing to beat');
check([12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12], [], 'eleven: no ao12');
check([12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12], [], 'the first ao12 is no PB');
const twelve = [12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12];
check([...twelve, 12.2], [], 'a slower ao12, no PB');
check([...twelve, 11.9], ['single'], '11.9 drops as the best of its ao5 and ao12: a single PB only');
check([...twelve, 11, 11, 11.5], ['ao5', 'ao12'], 'ao5 11.5 under 12, ao12 11.95 under 12; 11.5 is no single PB');

// --- Kinds count apart

{
  const cfop = solves([20, 21, 22], 'cfop');
  const cross = solves([3, 2.5], 'cross');
  // A Cross solve of 2.5 beats the Cross before it, whatever the Full solves are.
  const mixed = [...cross.slice(0, 1), ...cfop, ...cross.slice(1)];
  assert.deepEqual(solvePersonalBest(mixed, cross[0].id), ['single'], 'a kind is counted on its own');
  // A Full solve of 19 after Cross solves of 2.5: a PB of Full only against Full.
  const full = { id: 'cfop-new', event: 'cfop' as const, ms: 19_000 };
  assert.deepEqual(solvePersonalBest([full, ...mixed], full.id), ['single'], 'Full against Full');
  const slowFull = { id: 'cfop-slow', event: 'cfop' as const, ms: 20_500 };
  assert.deepEqual(solvePersonalBest([slowFull, ...mixed], slowFull.id), [], 'a Cross solve is never what a Full solve is against');
  const firstLl = { id: 'll-0', event: 'll' as const, ms: 1000 };
  assert.deepEqual(solvePersonalBest([firstLl, ...mixed], firstLl.id), [], 'the first LL solve is no PB, however fast');
}

// --- A penalty set or taken away on the result: worked out again from the solves as they are

{
  const list = solves([10, 10, 10, 10, 10, 9]);
  assert.deepEqual(newest(list), ['single'], 'a 9 after 10s: single');
  const plus2 = [{ ...list[0], penalty: 'plus2' as const }, ...list.slice(1)];
  assert.deepEqual(newest(plus2), [], '+2 makes it 11: no PB');
  const dnf = [{ ...list[0], penalty: 'dnf' as const }, ...list.slice(1)];
  assert.deepEqual(newest(dnf), [], 'DNF: no PB');
  const back = [{ ...list[0], penalty: undefined }, ...list.slice(1)];
  assert.deepEqual(newest(back), ['single'], 'the penalty taken away: PB again');
  // A +2 on an earlier solve changes what is to beat.
  const earlier = solves([9.5, 10]);
  assert.deepEqual(newest(earlier), [], '10 after 9.5');
  assert.deepEqual(newest([earlier[0], { ...earlier[1], penalty: 'plus2' }]), ['single'], '10 after 9.5+ (11.5)');
}

// The solve not the newest (one recorded on another device since): only the solves before it count.
{
  const list = solves([12, 11, 10.5]);
  assert.deepEqual(solvePersonalBest(list, list[1].id), ['single'], '11 after 12, whatever came after');
  assert.deepEqual(solvePersonalBest(list, 'missing'), [], 'a solve not there is no PB');
}

// --- Words

assert.equal(pbLabel([]), null);
assert.equal(pbLabel(['single']), 'PB');
assert.equal(pbLabel(['ao5']), 'PB ao5');
assert.equal(pbLabel(['ao12']), 'PB ao12');
assert.equal(pbLabel(['ao12', 'ao5']), 'PB ao5 · ao12');
assert.equal(pbLabel(['single', 'ao5', 'ao12']), 'PB single · ao5 · ao12');

// --- Algorithm practice: against the algorithm's earlier times, either practice

assert.equal(practicePersonalBest(5, []), false, 'the first time of an algorithm is no PB');
assert.equal(practicePersonalBest(5, [{ seconds: 6 }]), true);
assert.equal(practicePersonalBest(6, [{ seconds: 6 }]), false, 'a tie is no PB');
assert.equal(practicePersonalBest(5.5, [{ seconds: 6 }, { seconds: 5 }]), false);
{
  interface Rec { id: string; caseId: string; auf: Auf; algorithm: string; times: TimeRecord[]; isStarred: boolean; createdAt: string; updatedAt: string }
  const now = new Date(0).toISOString();
  const time = (seconds: number, scope: 'random' | 'case'): TimeRecord => ({ id: `t${seconds}`, seconds, recordedAt: now, scope });
  const records: Rec[] = [
    { id: 'a', caseId: 'T', auf: 'U0', algorithm: "R U R' U'", times: [time(3, 'random'), time(2.5, 'case')], isStarred: true, createdAt: now, updatedAt: now },
    { id: 'b', caseId: 'T', auf: 'U0', algorithm: "R U2 R'", times: [time(1.5, 'case')], isStarred: false, createdAt: now, updatedAt: now },
  ];
  const added: { algorithmId: string; seconds: number }[] = [];
  const times = practiceTimes({
    scope: 'random', records, caseOf: (r) => r.caseId,
    register: (caseId, used) => {
      const r: Rec = { id: 'new', caseId, auf: used.auf, algorithm: used.algorithm, times: [], isStarred: false, createdAt: now, updatedAt: now };
      records.push(r);
      return r;
    },
    addTime: (algorithmId, seconds) => { added.push({ algorithmId, seconds }); return `saved-${added.length}`; },
    removeTime: () => {},
  });
  // 2.4 beats this algorithm's 2.5 (from case practice), not the other algorithm's 1.5.
  assert.equal(times.add('T', { id: 'a', auf: 'U0', algorithm: "R U R' U'" }, 2.4)?.pb, true, 'its algorithm, both practices');
  assert.equal(times.add('T', { id: 'a', auf: 'U0', algorithm: "R U R' U'" }, 2.6)?.pb, false, 'slower than its best');
  assert.equal(times.add('T', { id: 'b', auf: 'U0', algorithm: "R U2 R'" }, 2.4)?.pb, false, 'another algorithm\'s own best');
  assert.equal(times.add('T', { auf: 'U', algorithm: "F R U R' U' F'" }, 1)?.pb, false, 'an algorithm registered now has nothing to beat');
  assert.equal(times.add('T', { id: 'a', auf: 'U0', algorithm: "R U R' U'" }, 0), null, 'no time, nothing saved');
}

// --- The share image's payload carries the words, and nothing else in their place

{
  const base = {
    v: 1, locale: 'en', theme: 'light', ms: 9000, penalty: null, at: [2026, 12, 11, 10, 0], timer: 'hand',
    moves: null, tps: null, inspectionMs: null, cross: null, scramble: "R U R' U'", cube: null, stages: [],
  };
  assert.equal(parseSharePayload(base)?.pb, null, 'no PB sent');
  for (const label of ['PB', 'PB ao5', 'PB ao12', 'PB ao5 · ao12', 'PB single · ao5', 'PB single · ao5 · ao12']) {
    assert.equal(parseSharePayload({ ...base, pb: label })?.pb, label, label);
  }
  for (const bad of ['WR', 'PB!', '<b>PB</b>', 'PB ao100', 7]) assert.equal(parseSharePayload({ ...base, pb: bad }), null, `refused: ${bad}`);
  const practice = {
    v: 1, kind: 'practice', locale: 'ja', theme: 'dark', practice: 'pll', name: 'T Perm', algorithm: "R U R' U'", ms: 1500,
    recognitionMs: null, moves: 4, tps: 2.67, figure: 'y'.repeat(21), sequence: [],
  };
  assert.equal(parseAnySharePayload({ ...practice, pb: 'PB' })?.pb, 'PB', 'a practice attempt\'s PB');
  assert.equal(parseAnySharePayload({ ...practice, pb: 'nope' }), null);
}

console.log('personal best: ok');
