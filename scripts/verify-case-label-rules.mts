// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-case-label-rules.mts
//
// Labels on cases without a browser (docs/case-labels.md): what the store
// writes as they are given and taken off, what a set saved before labels, or
// by an older version, becomes, and the look a new one starts with. Merging
// two devices' is in verify-account-merge.mts, using them in
// verify-case-labels.mts.
import assert from 'node:assert/strict';
import { OLL_IDS } from '@/types/oll';
import { PLL_IDS } from '@/types/pll';

const kept = new Map<string, string>();
const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); }, removeItem: (key: string) => { kept.delete(key); }, key: () => null, length: 0 };
Object.assign(globalThis, { localStorage: storage, window: Object.assign(new EventTarget(), { localStorage: storage }) });

const { createSelectionPresetsStore } = await import('@/lib/selection-presets-store');
const { caseLabels, labelsOf, LABEL_COLORS, LABEL_ICONS, LEARNED, LEARNING, randomLook, TWO_LOOK } = await import('@/lib/case-labels');
const { activateGuestStorage } = await import('@/lib/persistence');
type Record_ = { id: string; name: string; ids: string[]; createdAt: string; color?: string; icon?: string };

const KEY = 'pll-app:oll-selection-presets:v1';
const isOll = (value: unknown): value is string => OLL_IDS.includes(value as never);
/** As a tab opened now reads and writes it. */
const tab = () => createSelectionPresetsStore<string>(KEY, isOll);
const stored = () => JSON.parse(kept.get(KEY) ?? '[]') as Record_[];
const casesOf = (id: string) => stored().find((record) => record.id === id)?.ids;
const put = (...records: object[]) => kept.set(KEY, JSON.stringify(records));
activateGuestStorage();

// Learning and Learned are labels like any other: a case can have both.
let store = tab();
store.put(LEARNING, ['OLL-1', 'OLL-2'], true);
store.put(LEARNED, ['OLL-2', 'OLL-3', 'OLL-4'], true);
assert.deepEqual([casesOf(LEARNING), casesOf(LEARNED)], [['OLL-1', 'OLL-2'], ['OLL-2', 'OLL-3', 'OLL-4']], 'Learned takes nothing out of Learning, many at once');
store.put(LEARNING, ['OLL-3'], true);
assert.deepEqual([casesOf(LEARNING), casesOf(LEARNED)], [['OLL-1', 'OLL-2', 'OLL-3'], ['OLL-2', 'OLL-3', 'OLL-4']], 'nor Learning out of Learned');
store.put(LEARNED, ['OLL-2', 'OLL-9'], false);
assert.deepEqual([casesOf(LEARNING), casesOf(LEARNED)], [['OLL-1', 'OLL-2', 'OLL-3'], ['OLL-3', 'OLL-4']], 'taken off one, the other stays');
assert.deepEqual(tab().getSnapshot().map((label) => label.ids), [['OLL-1', 'OLL-2', 'OLL-3'], ['OLL-3', 'OLL-4']], 'and both are read again as they are');
const before = kept.get(KEY);
store.put(LEARNING, ['OLL-1'], true);
store.put('gone', ['OLL-1'], true);
store.remove(LEARNING);
store.edit(LEARNED, 'Mine', { color: 'pink', icon: 'flag' });
assert.equal(kept.get(KEY), before, 'nothing to change, a deleted label, a built-in one deleted or edited: nothing is written');

// Sets saved before labels: each is one, nothing lost, and one look for good.
const OLD = [{ id: 'old-1', name: 'ラベル前', ids: ['OLL-5', 'OLL-6'], createdAt: '2026-11-01T00:00:00.000Z' }, { id: 'old-2', name: 'Learning', ids: ['OLL-7'], createdAt: '2026-11-02T00:00:00.000Z' }];
put(...OLD);
store = tab();
const read = caseLabels('oll', store.getSnapshot());
assert.deepEqual(read.map((label) => [label.id, label.name, label.ids.length]), [[LEARNING, 'Learning', 0], [LEARNED, 'Learned', 0], ['2look-oll', '2-Look OLL', 7], ['old-1', 'ラベル前', 2], ['old-2', 'Learning', 1]], 'old sets are labels, by the names they had');
assert.deepEqual(caseLabels('oll', tab().getSnapshot()), read, 'their look is the same each time');
assert.deepEqual(read.filter((label) => label.kind === 'own').map((label) => [label.color, label.icon]), [['gray', 'target'], ['pink', 'flag']], 'and as it was first worked out');
// Written down from the version before a sixth colour and four more icons (cc4167f): a longer list changes none of them.
const WORKED_OUT = {
  'own-1': 'pink flag', 'own-2': 'gray eye', 'own-3': 'brown flame', 'own-5': 'violet bolt', 'own-7': 'cyan bookmark', 'own-10': 'pink target', 'own-13': 'violet gem', 'own-16': 'brown heart',
  '1f0c2c1e-6d5b-4c4b-9a51-0f6b7f1f7a10': 'gray bolt', '9b2d7c44-0e3a-4f0e-8a67-5d1c3e9b2f01': 'gray bookmark', 'c7a9e3f2-58d4-4b7e-b1c6-2a4f6e8d0b35': 'brown flame', '4e6f1a2b-93c8-4d5e-a7f0-b8c9d0e1f2a3': 'pink heart', 'k3j9x0a1mbq2z7lp': 'violet flame',
};
const workedOut = (id: string) => { const label = caseLabels('oll', [{ id, name: 'Old', ids: [], createdAt: '' }]).at(-1)!; return `${label.color} ${label.icon}`; };
assert.deepEqual(Object.fromEntries(Object.keys(WORKED_OUT).map((id) => [id, workedOut(id)])), WORKED_OUT, 'whatever colours and icons came since');
store.put(LEARNING, ['OLL-5'], true);
assert.deepEqual(stored().slice(0, 2), OLD, 'and stay as they are stored');
// A field a newer version keeps, and a look this one does not know.
put({ ...OLD[0], color: 'gold', icon: 'comet', order: 3 });
store = tab();
assert.ok(LABEL_COLORS.includes(caseLabels('oll', store.getSnapshot())[3].color!), 'an unknown look is shown as one of these');
store.put('old-1', ['OLL-8'], true);
assert.deepEqual(stored()[0], { ...OLD[0], ids: ['OLL-5', 'OLL-6', 'OLL-8'], color: 'gold', icon: 'comet', order: 3 }, 'and kept, as is what it does not know');
store.save('ラベル前', ['OLL-9'], { color: 'pink', icon: 'flag' });
assert.deepEqual(stored()[0], { ...OLD[0], ids: ['OLL-9'], color: 'pink', icon: 'flag', order: 3 }, 'also as it is saved again under its name');

// The 2-look ones hold cases there are.
assert.ok(TWO_LOOK.oll!.ids.every((id) => OLL_IDS.includes(id as never)) && TWO_LOOK.pll!.ids.every((id) => PLL_IDS.includes(id as never)));
assert.deepEqual(labelsOf(caseLabels('oll', [{ id: LEARNING, name: 'Learning', ids: ['OLL-21'], createdAt: '' }]), 'OLL-21').map((label) => label.id), [LEARNING], 'and are never among the labels of a case');

// A new label's look: none other's colour or icon while there are any left, and never the pair of another's.
const own = (count: number, look: (n: number) => { color: string; icon: string }) => caseLabels('oll', Array.from({ length: count }, (_, n) => ({ id: `own-${n}`, name: `Own ${n}`, ids: [], createdAt: '', ...look(n) })));
const draws = (labels: ReturnType<typeof own>) => Array.from({ length: 400 }, (_, n) => randomLook(labels, () => (n + 0.5) / 400));
const seen = (looks: { color: string; icon: string }[], part: 'color' | 'icon') => [...new Set(looks.map((look) => look[part]))].sort();
assert.deepEqual([seen(draws(own(0, () => ({ color: '', icon: '' }))), 'color'), seen(draws(own(0, () => ({ color: '', icon: '' }))), 'icon')], [[...LABEL_COLORS].sort(), [...LABEL_ICONS].sort()], 'the first: any of them');
const three = own(3, (n) => ({ color: LABEL_COLORS[n], icon: LABEL_ICONS[n] }));
assert.deepEqual([seen(draws(three), 'color'), seen(draws(three), 'icon')], [LABEL_COLORS.slice(3).sort(), LABEL_ICONS.slice(3).sort()], 'the fourth: what the three do not have');
const known = own(5, (n) => ({ color: ['violet', 'pink', 'cyan', 'brown', 'gray'][n], icon: ['bookmark', 'flag', 'heart', 'bolt', 'eye'][n] }));
assert.deepEqual([seen(draws(known), 'color'), seen(draws(known), 'icon')], [['olive'], ['alert', 'bulb', 'crown', 'flame', 'gem', 'moon', 'target']], 'the sixth: the newest colour, the newest icons among the rest');
const seven = own(7, (n) => ({ color: LABEL_COLORS[n % 6], icon: LABEL_ICONS[n] }));
assert.deepEqual([seen(draws(seven), 'color'), seen(draws(seven), 'icon')], [[...LABEL_COLORS].sort(), LABEL_ICONS.slice(7).sort()], 'the eighth: any colour, an icon nobody has');
const all = own(71, (n) => ({ color: LABEL_COLORS[n % 6], icon: LABEL_ICONS[Math.floor(n / 6)] }));
assert.deepEqual([...new Set(draws(all).map((look) => `${look.color} ${look.icon}`))], ['olive moon'], 'the seventy-second: the one pair left');
assert.equal(new Set(draws(own(72, (n) => ({ color: LABEL_COLORS[n % 6], icon: LABEL_ICONS[Math.floor(n / 6)] }))).map((look) => `${look.color} ${look.icon}`)).size, 72, 'after that any');
assert.ok(new Set(Array.from({ length: 60 }, () => JSON.stringify(randomLook(own(0, () => ({ color: '', icon: '' })))))).size > 10, 'drawn anew each time');

console.log('case label rules: ok');
