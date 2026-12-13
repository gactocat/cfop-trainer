// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-review-prompt.mts
//
// When the iOS app asks for an App Store review (lib/review-prompt.ts): after
// a PB, with 10 results on 3 days, never on the first day or after a DNF,
// once per version, 120 days apart.
import assert from 'node:assert/strict';
import {
  dayOf, EMPTY_REVIEW_STATE, mayAskForReview, parseReviewState, REVIEW_GAP_DAYS, withAsked, withOpened, withResult, type ReviewState,
} from '@/lib/review-prompt';

const DAY = 86_400_000;
const start = new Date(2026, 11, 1, 12).getTime();
const at = (day: number, hour = 12) => start + day * DAY + (hour - 12) * 3_600_000;
let n = 0;
/** `count` results on each of `days` (days after the first open). */
function used(days: number[], count: number, state: ReviewState = withOpened(EMPTY_REVIEW_STATE, start)): ReviewState {
  for (const day of days) for (let i = 0; i < count; i++) state = withResult(state, `r${n++}`, false, at(day));
  return state;
}
const pbAt = (state: ReviewState, now: number, version = '1.1', extra: { pb?: boolean; dnf?: boolean } = {}) =>
  mayAskForReview(state, { now, version, pb: extra.pb ?? true, dnf: extra.dnf ?? false });

// Counting.
const ready = used([0, 1, 2], 4);
assert.equal(ready.results, 12);
assert.deepEqual(ready.days, [dayOf(at(0)), dayOf(at(1)), dayOf(at(2))]);
assert.equal(withResult(ready, ready.lastKey!, false, at(2)), ready, 'one result counts once');
assert.equal(withResult(ready, 'dnf', true, at(3)).results, 12, 'a DNF is not counted');
assert.equal(withResult(ready, 'dnf', true, at(3)).days.length, 3);
assert.equal(withOpened(ready, at(5)).firstDay, dayOf(start), 'the first day stays');

// Who may be asked.
assert.ok(pbAt(ready, at(2)), '12 results on 3 days, a PB');
assert.ok(!pbAt(ready, at(2), '1.1', { pb: false }), 'only after a PB');
assert.ok(!pbAt(ready, at(2), '1.1', { dnf: true }), 'never after a DNF');
assert.ok(!pbAt(used([0, 1, 2], 3), at(2)), '9 results are too few');
assert.ok(pbAt(used([0, 1, 2], 3, used([2], 1)), at(2)), 'the tenth counts');
assert.ok(!pbAt(used([0, 1], 10), at(1)), 'two days are too few');
assert.ok(!pbAt(ready, at(2), ''), 'unknown version');
// The first day: results on three days, the app first opened on the last of them.
const late = used([0, 1, 2], 4, { ...EMPTY_REVIEW_STATE, firstDay: dayOf(at(2)) });
assert.ok(!pbAt(late, at(2, 20)), 'never on the day the app was first opened');
assert.ok(pbAt(late, at(3)), 'the day after');
assert.ok(!pbAt({ ...ready, firstDay: null }, at(2)), 'first day unknown');

// Once per version, 120 days apart.
const asked = withAsked(ready, '1.1', at(2));
assert.ok(!pbAt(asked, at(3)), 'not again the next day');
assert.ok(!pbAt(asked, at(2 + REVIEW_GAP_DAYS + 10)), 'never again in the same version');
assert.ok(!pbAt(asked, at(2 + REVIEW_GAP_DAYS - 1), '1.2'), 'a new version, before 120 days');
assert.ok(pbAt(asked, at(2 + REVIEW_GAP_DAYS), '1.2'), 'a new version, 120 days later');

// Stored state.
assert.deepEqual(parseReviewState(JSON.parse(JSON.stringify(asked))), asked);
assert.deepEqual(parseReviewState(null), EMPTY_REVIEW_STATE);
assert.deepEqual(parseReviewState({ results: -3, days: 'x', askedAt: 'y' }), EMPTY_REVIEW_STATE);
assert.equal(used([0, 1, 2, 3, 4], 1).days.length, 3, 'only the latest days are kept');

console.log('verify-review-prompt: ok');
