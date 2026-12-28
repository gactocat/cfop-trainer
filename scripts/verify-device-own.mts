// Run with Node 24:
//   node --import ./scripts/register-src-alias.mjs scripts/verify-device-own.mts
//
// What counts as the person's own on this device, so that a new account asks
// how to start (lib/device-own.ts): not what the app writes by itself.
import assert from 'node:assert/strict';
import { DATA_KEYS, type AccountData } from '@/lib/account-data';
import { hasOwnData } from '@/lib/device-own';

const guest = new Map<string, string>();
Object.defineProperty(globalThis, 'window', { configurable: true, value: {
  localStorage: { getItem: (key: string) => guest.get(key) ?? null, setItem: (key: string, value: string) => guest.set(key, value), removeItem: (key: string) => guest.delete(key) },
} });
const { activateGuestStorage } = await import('@/lib/persistence');
const stores = { pll: await import('@/lib/storage'), oll: await import('@/lib/oll-storage'), f2l: await import('@/lib/f2l-storage') };
const settings = await import('@/lib/practice-settings-store');
const { setLocale } = await import('@/lib/locale-store');
const { pllSelectionPresets } = await import('@/lib/pll-selection-presets-store');
const selection = await import('@/lib/pll-random-selection-store');
const { LEARNING } = await import('@/lib/case-labels');

const own = () => hasOwnData(Object.fromEntries(DATA_KEYS.flatMap((key) => (guest.has(key) ? [[key, guest.get(key)!]] : []))) as AccountData);
/** A device where every list was opened, and nothing else done. */
function visited() {
  guest.clear();
  activateGuestStorage();
  for (const store of Object.values(stores)) store.listPresetAlgorithms();
}
let checks = 0;
const says = (want: boolean, what: string) => { assert.equal(own(), want, what); checks++; };

guest.clear();
activateGuestStorage();
says(false, 'a device never used');
visited();
assert.equal([...guest.keys()].filter((key) => key.includes('algorithms')).length, 3);
says(false, 'every list opened: the presets are the app\'s');
settings.update({ randomAuf: true });
settings.update({ randomAuf: false });
says(false, 'a setting put back');

type Edit = (records: { id: string; times: unknown[]; updatedAt: string; algorithm: string; isStarred: boolean }[]) => unknown[];
const now = new Date(Date.now() + 1000).toISOString();
const edits: Record<string, Edit> = {
  'a time': ([first, ...rest]) => [{ ...first, times: [{ id: 't', seconds: 1, recordedAt: now }], updatedAt: now }, ...rest],
  'a star': ([first, second, ...rest]) => [{ ...first, isStarred: false, updatedAt: now }, { ...second, isStarred: true, updatedAt: now }, ...rest],
  'an algorithm edited': ([first, ...rest]) => [{ ...first, algorithm: 'R U', updatedAt: now }, ...rest],
  'an algorithm added': (all) => [...all, { ...all[0], id: 'own' }],
  'an algorithm deleted': ([, ...rest]) => rest,
  'every algorithm deleted': () => [],
};
for (const [name, store] of Object.entries(stores)) for (const [what, edit] of Object.entries(edits)) {
  visited();
  (store.mutate as (update: (all: never) => unknown) => void)((all) => edit(all));
  says(true, `${name}: ${what}`);
}
const changes: Record<string, () => void> = {
  'a language chosen': () => setLocale('de'),
  'a theme chosen': () => settings.update({ colorTheme: 'dark' }),
  'inspection off': () => settings.setSolveSettings('cfop', settings.DEFAULT_SOLVE_SETTINGS, { inspection: false }),
  'a case given a label': () => pllSelectionPresets.put(LEARNING, ['Aa'], true),
  'a label made': () => { pllSelectionPresets.save('Mine', []); },
  'cases selected': () => selection.mutate(() => new Set(['Aa'])),
  'a random practice\'s time': () => guest.set('pll-app:random-solves:v1', '[{"id":"a","pllId":"T","seconds":1}]'),
  'a setting from an older version': () => guest.set('pll-app:f2l-trainer-mode:v1', 'standard'),
  'something that cannot be read': () => guest.set('pll-app:algorithms:v1', '{'),
  'a record without its fields': () => guest.set('pll-app:random-solves:v1', '{"a":1}'),
};
for (const [what, change] of Object.entries(changes)) {
  visited();
  change();
  says(true, what);
}
console.log(`Verified what counts as this device's own data (${checks} checks).`);
