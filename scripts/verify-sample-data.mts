// Run with Node 24:
//   node --import ./scripts/register-src-alias.mjs scripts/verify-sample-data.mts
// Developer mode's sample data (docs/dev-mode.md): the same solves on every
// load, only their dates moving with the day, and each one a record the app
// could have made of a solve timed by hand.
import assert from 'node:assert/strict';
import { isSampleId } from '@/lib/dev-mode/dev-mode-settings';
import { noCubeSample } from '@/lib/dev-mode/samples/no-cube';
import { holdingFrame } from '@/lib/smart-cube/holding';
import { SOLVED, stateEquals } from '@/lib/smart-cube/cube-state';
import { SCRAMBLE_MAX_MOVES, scrambleState } from '@/lib/solve/scramble';
import { parseSolveRecord } from '@/lib/solve/solve-record';

const DAY = 86_400_000;
for (const today of [new Date(2026, 11, 21, 0, 5), new Date(2027, 2, 29, 23, 50), new Date()]) {
  const { solves, practiceTimes } = noCubeSample(today);
  assert.deepEqual(noCubeSample(today), { solves, practiceTimes }, 'the same on every load');
  assert.ok(solves.length > 600 && solves.length < 800, `${solves.length} solves`);
  assert.equal(new Set(solves.map((s) => s.id)).size, solves.length, 'ids differ');
  for (const [i, solve] of solves.entries()) {
    assert.ok(isSampleId(solve.id));
    assert.deepEqual(parseSolveRecord(solve), solve);
    assert.ok(solve.timer === 'hand' && solve.event === 'cfop' && !('turns' in solve) && !('moveCount' in solve));
    assert.ok(i === 0 || solve.recordedAt < solves[i - 1].recordedAt, 'newest first');
  }
  const newest = Date.parse(solves[0].recordedAt);
  assert.ok(newest < today.getTime() && today.getTime() - newest < 2 * DAY, 'the last session is yesterday\'s');
  assert.ok(practiceTimes.length > 500 && practiceTimes.every((at) => Date.parse(at) < today.getTime()), 'practice, none in the future');

  const mean = (part: typeof solves) => part.reduce((sum, s) => sum + s.ms, 0) / part.length / 1000;
  assert.ok(Math.abs(mean(solves.slice(-50)) - 45) < 3, 'around 45 s at first');
  assert.ok(Math.abs(mean(solves.slice(0, 50)) - 22) < 2, 'around 22 s now');
  const count = (penalty: string) => solves.filter((s) => s.penalty === penalty).length;
  assert.ok(count('dnf') >= 3 && count('dnf') <= 20 && count('plus2') >= 10 && count('plus2') <= 40, 'a few penalties');
}

const undated = (today: Date) => noCubeSample(today).solves.map((s) => ({ ...s, recordedAt: '' }));
assert.deepEqual(undated(new Date(2026, 11, 21, 9)), undated(new Date(2027, 5, 1, 9)), 'the same solves on another day');

const { solves } = noCubeSample(new Date());
assert.equal(new Set(solves.map((s) => s.scramble)).size, solves.length, 'scrambles differ');
for (const { scramble } of solves) {
  assert.ok(scramble.split(' ').length <= SCRAMBLE_MAX_MOVES);
  assert.ok(!stateEquals(scrambleState(scramble, holdingFrame('white-green')), SOLVED));
}
console.log(`sample data: ok (${solves.length} solves)`);
