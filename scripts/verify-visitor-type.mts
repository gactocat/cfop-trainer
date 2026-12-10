// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-visitor-type.mts
//
// PostHog's `visitor_type` (lib/visitor-type.ts): new on the first visit's
// day, returning after it or with the app's data from before, unknown when
// storage throws; what a first visit writes by itself does not count.
import assert from 'node:assert/strict';
import { BEFORE, FIRST_VISIT_KEY, visitorType, type KeyStore } from '@/lib/visitor-type';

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
const firstVisit = {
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
  const store = new Store(firstVisit);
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
  const store = new Store({ ...firstVisit, ...extra });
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

console.log('visitor type: ok');
