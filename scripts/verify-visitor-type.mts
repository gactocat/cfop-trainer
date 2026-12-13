// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-visitor-type.mts
//
// PostHog's `visitor_type` (lib/visitor-type.ts): new on the first visit's
// day, returning after it or with the app's data from before, unknown when
// storage throws; what a first visit writes by itself does not count. And
// `days_since_first_visit`: the range of days since that day.
import assert from 'node:assert/strict';
import { BEFORE, FIRST_VISIT_KEY, daysSinceFirstVisit, firstVisit, visitorType, type KeyStore } from '@/lib/visitor-type';

// A zone with daylight saving time, so the counts across a change are checked.
process.env.TZ = 'America/New_York';

class Store implements KeyStore {
  items = new Map<string, string>();
  constructor(entries: Record<string, string> = {}) { for (const [k, v] of Object.entries(entries)) this.items.set(k, v); }
  get length() { return this.items.size; }
  key(i: number) { return [...this.items.keys()][i] ?? null; }
  getItem(k: string) { return this.items.get(k) ?? null; }
  setItem(k: string, v: string) { this.items.set(k, v); }
}

const now = new Date(2026, 11, 10, 9, 30);
const today = '2026-12-10';
const presets = (created: string) => JSON.stringify([
  { id: 'a', pllId: 'H', auf: 'U0', algorithm: "M2' U M2' U2 M2' U M2'", times: [], isStarred: true, createdAt: created, updatedAt: created, v: 2 },
]);
// What a fresh browser has after opening the lists and a solve page.
const firstVisitKeys = {
  'cfop:display:v1': '{"locale":"en","theme":"system"}',
  'pll-app:algorithms:v1': presets(now.toISOString()),
  'pll-app:f2l-algorithms:v1': presets(now.toISOString()),
  'cfop:solves-seen:v1': '{"device":{"cfop":false,"cross":false}}',
  'cfop:last-screen:v1': '/pll',
};

{
  const store = new Store();
  assert.equal(visitorType(store, now), 'new', 'empty device');
  assert.equal(store.getItem(FIRST_VISIT_KEY), today, 'only the day is kept');
  assert.equal(store.length, 1);
  assert.equal(visitorType(store, new Date(2026, 11, 10, 23, 59)), 'new', 'same day again');
  assert.equal(visitorType(store, new Date(2026, 11, 11, 0, 1)), 'returning', 'next day');
}
assert.equal(visitorType(new Store({ [FIRST_VISIT_KEY]: today }), now), 'new', 'today');
assert.equal(visitorType(new Store({ [FIRST_VISIT_KEY]: '2026-12-09' }), now), 'returning', 'yesterday');
assert.equal(visitorType(new Store({ [FIRST_VISIT_KEY]: BEFORE }), now), 'returning', 'before');
{
  const store = new Store(firstVisitKeys);
  assert.equal(visitorType(store, now), 'new', 'defaults written on a first visit');
  assert.equal(store.getItem(FIRST_VISIT_KEY), today);
}
for (const [name, extra] of Object.entries<Record<string, string>>({
  records: { 'pll-app:random-solves:v1': '[]' },
  settings: { 'pll-app:practice-settings:v1': '{"colorTheme":"dark"}' },
  language: { 'pll-app:locale:v1': 'ja' },
  'smart cube': { 'cfop:smart-cube:v1': '{}' },
  'sign-in': { 'sb-abc-auth-token': '{}' },
  'old algorithms': { 'pll-app:algorithms:v1': presets('2026-11-01T00:00:00.000Z') },
  'algorithms without a date': { 'pll-app:algorithms:v1': '[{"pllId":"H","algorithm":"R U","times":[]}]' },
  'a time today': { 'pll-app:algorithms:v1': presets(now.toISOString()).replace('"times":[]', '"times":[1234]') },
  solves: { 'cfop:solves-seen:v1': '{"device":{"cfop":true}}' },
})) {
  const store = new Store({ ...firstVisitKeys, ...extra });
  assert.equal(visitorType(store, now), 'returning', name);
  assert.equal(store.getItem(FIRST_VISIT_KEY), BEFORE, `${name}: kept as before`);
}
assert.equal(visitorType(new Store({ 'other-site': 'x' }), now), 'new', "another site's keys");
{
  const store = new Store({ [FIRST_VISIT_KEY]: 'garbage' });
  assert.equal(visitorType(store, now), 'new', 'unreadable value read again');
  assert.equal(store.getItem(FIRST_VISIT_KEY), today);
}

const throwing = (on: 'get' | 'set') => new (class extends Store {
  getItem(k: string) { if (on === 'get') throw new Error('blocked'); return super.getItem(k); }
  setItem(k: string, v: string) { if (on === 'set') throw new Error('quota'); super.setItem(k, v); }
})();
assert.equal(visitorType(throwing('get'), now), 'unknown', 'read throws');
assert.equal(visitorType(throwing('set'), now), 'unknown', 'write throws');

// days_since_first_visit: each range's edges, counted from 2026-12-10.
const ago = (days: number) => {
  const d = new Date(2026, 11, 10 - days, 12);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
for (const [days, range] of [
  [0, '0'], [1, '1'], [2, '2-3'], [3, '2-3'], [4, '4-7'], [7, '4-7'], [8, '8-14'], [14, '8-14'],
  [15, '15-30'], [30, '15-30'], [31, '31+'], [400, '31+'],
] as const) {
  assert.equal(daysSinceFirstVisit(ago(days), now), range, `${days} days`);
  const visit = firstVisit(new Store({ [FIRST_VISIT_KEY]: ago(days) }), now);
  assert.equal(visit.days_since_first_visit, range, `${days} days, read from storage`);
  assert.equal(visit.visitor_type, days === 0 ? 'new' : 'returning', `${days} days: visitor type agrees`);
}
assert.equal(ago(31), '2026-11-09');
assert.deepEqual(firstVisit(new Store({ [FIRST_VISIT_KEY]: BEFORE }), now), { visitor_type: 'returning', days_since_first_visit: 'before' });
assert.deepEqual(firstVisit(new Store({ ...firstVisitKeys, 'pll-app:random-solves:v1': '[]' }), now).days_since_first_visit, 'before', 'written as before');
assert.deepEqual(firstVisit(new Store(), now), { visitor_type: 'new', days_since_first_visit: '0' }, 'first visit');
for (const broken of ['garbage', '', '2026-13-01', '2026-02-30', '2026-12-1', ' 2026-12-09', '2026-12-09T00:00']) {
  const visit = firstVisit(new Store({ [FIRST_VISIT_KEY]: broken }), now);
  assert.deepEqual(visit.days_since_first_visit, 'unknown', `broken: ${JSON.stringify(broken)}`);
  assert.equal(daysSinceFirstVisit(broken, now), 'unknown');
}
// The clock moved back: a first day after today.
assert.deepEqual(firstVisit(new Store({ [FIRST_VISIT_KEY]: '2026-12-11' }), now), { visitor_type: 'new', days_since_first_visit: 'unknown' }, 'clock back');
assert.deepEqual(firstVisit(throwing('get'), now), { visitor_type: 'unknown', days_since_first_visit: 'unknown' }, 'read throws');
assert.equal(daysSinceFirstVisit(null, now), 'unknown');
// Around midnight: the day turns at local midnight, not after 24 hours.
assert.equal(daysSinceFirstVisit('2026-12-10', new Date(2026, 11, 10, 23, 59, 59)), '0', 'just before midnight');
assert.equal(daysSinceFirstVisit('2026-12-10', new Date(2026, 11, 11, 0, 0, 0)), '1', 'just after midnight');
assert.equal(daysSinceFirstVisit('2026-12-09', new Date(2026, 11, 10, 0, 0, 1)), '1');
assert.equal(daysSinceFirstVisit('2026-12-31', new Date(2027, 0, 1, 0, 30)), '1', 'across a year');
// Daylight saving time (New York: 2026-03-08 has 23 hours, 2026-11-01 has 25).
assert.equal(new Date(2026, 2, 8, 12).getTimezoneOffset() !== new Date(2026, 2, 7, 12).getTimezoneOffset(), true, 'zone has DST');
assert.equal(daysSinceFirstVisit('2026-03-07', new Date(2026, 2, 8, 0, 30)), '1', 'spring forward, just after midnight');
assert.equal(daysSinceFirstVisit('2026-03-08', new Date(2026, 2, 8, 23, 59)), '0', 'spring forward day, late');
assert.equal(daysSinceFirstVisit('2026-03-07', new Date(2026, 2, 9, 0, 0)), '2-3', 'two days over spring forward');
assert.equal(daysSinceFirstVisit('2026-03-07', new Date(2026, 2, 14, 23, 59)), '4-7', 'seven days over spring forward');
assert.equal(daysSinceFirstVisit('2026-03-07', new Date(2026, 2, 15, 0, 0)), '8-14', 'eight days over spring forward');
assert.equal(daysSinceFirstVisit('2026-10-31', new Date(2026, 10, 1, 23, 59)), '1', 'fall back day, late');
assert.equal(daysSinceFirstVisit('2026-11-01', new Date(2026, 10, 1, 23, 59)), '0', 'fall back day itself');
assert.equal(daysSinceFirstVisit('2026-10-31', new Date(2026, 10, 2, 0, 0)), '2-3', 'two days over fall back');
assert.equal(daysSinceFirstVisit('2026-10-31', new Date(2026, 10, 7, 23, 59)), '4-7', 'seven days over fall back');
assert.equal(daysSinceFirstVisit('2026-10-25', new Date(2026, 10, 1, 23, 59)), '4-7', 'seven days to fall back');
assert.equal(daysSinceFirstVisit('2026-10-24', new Date(2026, 10, 1, 0, 0)), '8-14', 'eight days to fall back');
// The day written on a first visit counts as 0 all that day, and 1 the next.
{
  const store = new Store();
  firstVisit(store, new Date(2026, 2, 7, 23, 30));
  assert.equal(firstVisit(store, new Date(2026, 2, 7, 23, 59)).days_since_first_visit, '0');
  assert.equal(firstVisit(store, new Date(2026, 2, 8, 0, 1)).days_since_first_visit, '1');
}

console.log('visitor type: ok');
