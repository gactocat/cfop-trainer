// Run with Node 24:
//   node --import ./scripts/register-src-alias.mjs scripts/verify-account-merge.mts [runs] [seed]
//
// How two versions of an account's data become one (src/lib/account-merge.ts,
// the table in docs/accounts.md): each rule by itself, then two devices making
// random changes, sent in any order, with answers lost and one of them signing
// out and in again. Both must end with the same data, nothing made may be
// lost or doubled, and nothing deleted may come back.
import assert from 'node:assert/strict';
import { differs, intoGuest, mergeAccountData, onlyChanges, SETTINGS_KEY, writeKey } from '@/lib/account-merge';
import type { AccountData } from '@/lib/account-data';
import { algorithmKey, PRESETS_LISTED } from '@/lib/algorithm-presets';
import { DEFAULT_PRACTICE_SETTINGS } from '@/lib/practice-settings-store';
import { enforceStarInvariant } from '@/lib/storage';
import type { AlgorithmRecord, PllId, TimeRecord } from '@/types/pll';

const ALGS = 'pll-app:algorithms:v1', SETS = 'pll-app:pll-selection-presets:v1', PICKED = 'pll-app:pll-random-selection:v1', LOCALE = 'pll-app:locale:v1', SOLVES = 'pll-app:random-solves:v1';
const at = (n: number) => new Date(Date.UTC(2026, 11, 1) + n * 1000).toISOString();
const time = (id: string, n: number): TimeRecord => ({ id, seconds: 1 + n / 100, recordedAt: at(n), scope: 'case' });
const alg = (id: string, moves: string, patch: Partial<AlgorithmRecord> = {}): AlgorithmRecord => ({
  id, pllId: 'T', auf: 'U0', algorithm: moves, times: [], isStarred: false, createdAt: at(0), updatedAt: at(0), v: PRESETS_LISTED, ...patch,
});
const doc = (algs: AlgorithmRecord[]): AccountData => ({ [ALGS]: JSON.stringify(algs) });
const algsOf = (data: AccountData) => JSON.parse(data[ALGS] ?? '[]') as AlgorithmRecord[];
const brief = (data: AccountData) => algsOf(data).map((r) => `${r.isStarred ? '*' : ''}${r.id}:${r.algorithm}[${r.times.map((t) => t.id)}]`);
const merged = (base: AccountData, mine: AccountData, theirs: AccountData, rest: object = {}) => mergeAccountData({ base, mine, theirs, ...rest });
let checks = 0;
const is = (actual: unknown, expected: unknown, name: string) => { checks++; assert.deepEqual(actual, expected, name); };

// --- Each rule

const A = alg('a', "R U R'", { isStarred: true, times: [time('t1', 1)] }), B = alg('b', "F R F'"), C = alg('c', 'M2 U M2');
const base = doc([A, B]);
const edit = (...algs: AlgorithmRecord[]) => doc(algs);
const later = { updatedAt: at(50) }, latest = { updatedAt: at(60) };
is(brief(merged(base, edit({ ...A, ...later, times: [time('t2', 20), ...A.times] }, B), edit({ ...A, ...latest, times: [time('t3', 30), ...A.times] }, B))),
  ["*a:R U R'[t3,t2,t1]", "b:F R F'[]"], 'times made on both sides, newest first');
is(brief(merged(base, edit({ ...A, times: [] }, B), edit({ ...A, times: [time('t3', 30), ...A.times] }, B))), ["*a:R U R'[t3]", "b:F R F'[]"], 'a time deleted here stays deleted');
is(brief(merged(base, edit({ ...A, times: [time('t3', 30), ...A.times] }, B), edit({ ...A, times: [] }, B))), ["*a:R U R'[t3]", "b:F R F'[]"], 'and there');
is(brief(merged(base, edit(A), edit({ ...A, times: [] }, B))), ["*a:R U R'[]"], 'an algorithm deleted here stays deleted');
is(brief(merged(base, edit({ ...A, times: [] }, B), edit(A))), ["*a:R U R'[]"], 'and there');
is(brief(merged(base, edit({ ...B, isStarred: true }), edit({ ...A, times: [time('t2', 20), ...A.times] }, B))), ["a:R U R'[t2]", "*b:F R F'[]"],
  'deleted here, timed there since: it stays with the new time only, the star where it went');
is(brief(merged(base, edit(A, { ...B, algorithm: "F R2 F'", ...later }), edit(A))), ["*a:R U R'[t1]", "b:F R2 F'[]"], 'deleted there, edited here since: the edit stays');
is(brief(merged(base, edit(A, B, C), edit(A, B, alg('d', 'M2 U2 M2')))), ["*a:R U R'[t1]", "b:F R F'[]", 'd:M2 U2 M2[]', 'c:M2 U M2[]'], 'algorithms added on both sides');
is(brief(merged(base, edit(A, B, { ...C, times: [time('t2', 20)] }), edit(A, B, alg('d', '(M2 U M2)', { times: [time('t3', 30)] })))),
  ["*a:R U R'[t1]", "b:F R F'[]", 'd:(M2 U M2)[t3,t2]'], 'the same one added on both is one, with both times');
is(brief(merged(base, edit(A, { ...B, algorithm: "F R2 F'", times: [time('t2', 20)], ...later }), edit(A, { ...B, algorithm: "F' R F", times: [time('t3', 30)], ...latest }))).map((r) => r.replace(/b\.\w+/, 'b+')),
  ["*a:R U R'[t1]", "b:F' R F[t3]", "b+:F R2 F'[t2]"], 'edited to different moves: both stay, each with its times');
is(brief(merged(base, edit({ ...A, isStarred: false, ...later }, { ...B, isStarred: true, ...later }), edit({ ...A, times: [time('t2', 20), ...A.times], ...latest }, B))),
  ["a:R U R'[t2,t1]", "*b:F R F'[]"], 'a star moved here only');
const three = doc([A, B, C]);
const starOn = (id: string, stamp: object) => edit(...[A, B, C].map((r) => ({ ...r, isStarred: r.id === id, ...(r.id === id ? stamp : {}) })));
is(brief(merged(three, starOn('b', later), starOn('c', latest))).filter((r) => r[0] === '*'), ['*c:M2 U M2[]'], 'starred on both sides: the later star');
is(brief(merged(three, starOn('b', latest), starOn('c', later))).filter((r) => r[0] === '*'), ["*b:F R F'[]"], 'and the other way round');
is(brief(merged(three, starOn('b', later), edit({ ...A, isStarred: true }, C))), ["*a:R U R'[t1]", 'c:M2 U M2[]'], 'starred here, deleted there: the star that is left');

// The presets listed on two devices.
const preset = (id: string, moves: string, patch: Partial<AlgorithmRecord> = {}) => alg(id, moves, patch);
is(brief(merged({}, edit(preset('x1', "R U R'", { isStarred: true, times: [time('t2', 20)], ...later }), preset('x2', "F R F'")), edit(preset('y1', "R U R'"), preset('y2', "F R F'", { isStarred: true, ...later })))),
  ["y1:R U R'[t2]", "*y2:F R F'[]"], 'listed under other ids (an older version): each once, the chosen star');
is(brief(merged({}, edit(preset('preset-T-1', "R U R'", { isStarred: true }), preset('preset-T-2', "F R F'")), edit(preset('preset-T-1', "R U R'", { isStarred: true })))),
  ["*preset-T-1:R U R'[]"], 'a preset deleted there is not listed again from here');

// What was sent without an answer.
const sent = edit({ ...A, times: [time('t2', 20), ...A.times] }, B);
is(brief(merged(base, base, sent, { sent })), brief(base), 'sent, then deleted here: it stays deleted');
is(brief(merged(base, edit({ ...A, times: [time('t4', 40), ...algsOf(sent)[0].times] }, B), edit({ ...A, times: [time('t3', 30), ...algsOf(sent)[0].times] }, B), { sent })),
  ["*a:R U R'[t4,t3,t2,t1]", "b:F R F'[]"], 'sent, and more on both sides: once each');
is(brief(merged(base, edit({ ...A, times: [time('t5', 50), ...algsOf(sent)[0].times] }, B), sent, { sent: edit({ ...A, times: [time('t5', 50), ...algsOf(sent)[0].times] }, B) })),
  ["*a:R U R'[t5,t2,t1]", "b:F R F'[]"], 'sent with something another tab had sent: that being there is no proof for the rest');
is(brief(merged(base, edit({ ...A, times: [time('t2', 20), ...A.times] }, { ...B, algorithm: "F' R F", ...later }), sent, { sent: edit({ ...A, times: [time('t2', 20), ...A.times] }, { ...B, algorithm: "F' R F", ...later }) })),
  ["*a:R U R'[t2,t1]", "b:F' R F[]"], 'nor for an edit');
is(brief(merged(base, edit({ ...A, times: [time('t2', 20)] }, B), sent, { sent: edit({ ...A, times: [time('t2', 20)] }, B) })), ["*a:R U R'[t2]", "b:F R F'[]"], 'nor for a deletion');
is(brief(merged(base, base, sent, { before: sent })), brief(base), 'taken back here, sent by another tab meanwhile: it stays deleted');

// Settings.
const theme = (data: AccountData, colorTheme: string, n: number) => writeKey(data, SETTINGS_KEY, JSON.stringify({ ...DEFAULT_PRACTICE_SETTINGS, ...JSON.parse(data[SETTINGS_KEY] ?? '{}'), colorTheme }), at(n));
const setting = (data: AccountData, patch: object, n: number) => writeKey(data, SETTINGS_KEY, JSON.stringify({ ...DEFAULT_PRACTICE_SETTINGS, ...JSON.parse(data[SETTINGS_KEY] ?? '{}'), ...patch }), at(n));
const settings = (data: AccountData) => JSON.parse(data[SETTINGS_KEY] ?? '{}');
is(settings(merged({}, theme({}, 'dark', 1), setting({}, { measureRecognition: true, trainerMode: 'standard' }, 9))),
  { ...DEFAULT_PRACTICE_SETTINGS, trainerMode: 'standard', measureRecognition: true, colorTheme: 'dark', at: { colorTheme: at(1), measureRecognition: at(9), trainerMode: at(9) } },
  'different fields: both, a default nobody chose never wins');
is(settings(merged({}, theme({}, 'dark', 9), theme({}, 'light', 1))).colorTheme, 'dark', 'the same field: the later (mine)');
is(settings(merged({}, theme({}, 'dark', 1), theme({}, 'light', 9))).colorTheme, 'light', 'the same field: the later (theirs)');
const old = { [SETTINGS_KEY]: JSON.stringify({ ...DEFAULT_PRACTICE_SETTINGS, colorTheme: 'light' }) };
is(settings(merged({}, theme({}, 'dark', 5), old, { theirsAt: at(4) })).colorTheme, 'dark', 'changed there by an older version, saved before: mine');
is(settings(merged({}, theme({}, 'dark', 5), old, { theirsAt: at(6) })).colorTheme, 'light', 'saved after: theirs');
const noted = setting(setting({}, { trainerMode: 'standard' }, 1), { trainerMode: 'inverse' }, 2);
const olderSaved = { [SETTINGS_KEY]: JSON.stringify({ ...settings(noted), colorTheme: 'dark', at: undefined }) };
is([settings(merged(noted, setting(noted, { trainerMode: 'standard' }, 5), olderSaved, { theirsAt: at(9) }))].map((s) => [s.trainerMode, s.colorTheme])[0], ['standard', 'dark'], 'an older version changed another one, dropping the notes: no change to this one');
const lang = (data: AccountData, value: string, n: number) => writeKey(data, LOCALE, value, at(n));
is(merged(lang({}, 'en', 1), lang(lang({}, 'en', 1), 'ja', 3), lang(lang({}, 'en', 1), 'fr', 2), { theirsAt: at(9) })[LOCALE], 'ja', 'the language: the later, not the later save');
is(merged(lang({}, 'en', 1), lang(lang({}, 'en', 1), 'ja', 3), { ...lang({}, 'en', 1), [LOCALE]: 'fr' }, { theirsAt: at(9) })[LOCALE], 'fr', 'an older version leaves the note as it was: its save counts');
is(merged({}, writeKey({}, PICKED, '["T"]', at(5)), writeKey({}, PICKED, '["H","Z"]', at(2)))[PICKED], '["T"]', 'chosen cases are one choice: the later');
is(writeKey({ 'pll-app:f2l-trainer-mode:v1': 'standard' }, LOCALE, 'ja', at(1))[SETTINGS_KEY], undefined, 'settings kept the oldest way are not hidden');
is(settings(merged(setting({}, { measureRecognition: true }, 1), writeKey(setting({}, { measureRecognition: true }, 1), SETTINGS_KEY, JSON.stringify(DEFAULT_PRACTICE_SETTINGS), at(5)), theme(setting({}, { measureRecognition: true }, 1), 'dark', 2))).measureRecognition,
  undefined, 'a setting turned off stays off');
const off = theme(theme({}, 'dark', 3), undefined as unknown as string, 4);
is(settings(merged({}, setting({}, { measureRecognition: true }, 9), off)).at, { measureRecognition: at(9), colorTheme: at(4) }, 'one put back to its default keeps its note');
const timed = (data: AccountData) => ({ ...data, [SOLVES]: JSON.stringify([time('t9', 9)]) });
for (const theirs of [off, lang(setting({}, { trainerMode: 'standard' }, 1), 'ja', 2), olderSaved, { [SETTINGS_KEY]: '{"alignAuf":true,"solves":{"ll":{"inspection":false}},"randomAuf":false}' }]) {
  is(merged({}, {}, theirs, { theirsAt: at(9) }), theirs, 'loaded with nothing changed here: to the letter as it was');
  is(merged({}, timed({}), theirs, { theirsAt: at(9) })[SETTINGS_KEY], theirs[SETTINGS_KEY], 'nor are the settings written anew with another change');
}
is(settings(merged({}, setting({}, { solves: { cfop: { top: 'white', front: 'red' } } }, 5), setting({}, { solves: { cfop: { top: 'yellow', front: 'blue' }, ll: { inspection: false } } }, 2))).solves,
  { cfop: { top: 'white', front: 'red' }, ll: { inspection: false } }, 'a scramble\'s two colours go together');

// Labels (saved selections, as they were called before).
const set = (id: string, name: string, ids: string[]) => ({ id, name, ids, createdAt: at(0) });
const sets = (...list: object[]): AccountData => ({ [SETS]: JSON.stringify(list) });
const names = (data: AccountData) => (JSON.parse(data[SETS]) as { name: string; ids: string[] }[]).map((s) => `${s.name}:${s.ids}`);
const S = set('s', 'Corners', ['Aa', 'Ab']);
is(names(merged(sets(S), sets(S, set('m', 'Mine', ['T'])), sets(S, set('n', 'Theirs', ['H'])))), ['Corners:Aa,Ab', 'Theirs:H', 'Mine:T'], 'added on both sides');
is(names(merged(sets(), sets(set('m', 'New', ['T'])), sets(set('n', 'New', ['H'])))), ['New:H', 'New (2):T'], 'two of one name both stay');
is(names(merged(sets(), sets(set('m', 'New', ['T', 'H'])), sets(set('n', 'New', ['H', 'T'])))), ['New:H,T'], 'the same one is one');
is(names(merged(sets(S), sets(), sets(S))), [], 'deleted stays deleted');
is(names(merged(sets(S), sets(), sets({ ...S, ids: ['Aa'] }))), ['Corners:Aa'], 'unless changed since');
is(names(merged(sets(S), sets({ ...S, name: 'C' }), sets({ ...S, ids: ['Aa'] }))), ['C:Aa'], 'renamed here, changed there');
is(names(merged(sets(S), sets({ ...S, ids: ['Ab', 'T'] }), sets({ ...S, ids: ['Aa', 'Ab', 'H'] }))), ['Corners:Ab,H,T'], 'changed on both: each case on its own');
is(names(merged(sets(S), sets({ ...S, name: 'M' }), sets({ ...S, name: 'N' }))), ['N:Aa,Ab', 'M:Aa,Ab'], 'named differently: both stay');
// Learning and Learned: one of each, and labels like any other.
const builtIn = (id: 'learning' | 'learned', ...ids: string[]) => set(id, id === 'learning' ? 'Learning' : 'Learned', ids);
is(names(merged({}, sets(builtIn('learning', 'Aa', 'T')), sets(builtIn('learning', 'Aa', 'H')))), ['Learning:Aa,H,T'], 'both began Learning: one, with both sides\' cases');
is(names(merged({}, sets(builtIn('learning', 'Aa')), sets(builtIn('learned', 'Aa')))), ['Learned:Aa', 'Learning:Aa'], 'Learning here, Learned there: both');
is(names(merged(sets(builtIn('learning', 'Aa', 'T')), sets(builtIn('learning', 'T'), builtIn('learned', 'Aa')), sets(builtIn('learning', 'Aa', 'T', 'H')))), ['Learning:T,H', 'Learned:Aa'], 'taken out of Learning here: another put in there does not bring it back');
is(names(merged(sets(builtIn('learning', 'Aa')), sets(builtIn('learning')), sets(builtIn('learning', 'Aa'), builtIn('learned', 'Aa')))), ['Learning:', 'Learned:Aa'], 'nor Learned given there');
is(names(merged(sets(builtIn('learning', 'Aa', 'T')), sets(builtIn('learning', 'Aa', 'T')), sets(builtIn('learning', 'T')))), ['Learning:T'], 'taken out there, nothing done here');
is(names(merged(sets(builtIn('learning', 'Aa')), sets(builtIn('learning', 'Aa', 'T')), sets(builtIn('learning')))), ['Learning:T'], 'taken out there, another put in here');
is(names(merged({}, sets(builtIn('learning', 'Aa')), sets(set('own', 'Learning', ['H'])))), ['Learning:H', 'Learning:Aa'], 'a label of one\'s own keeps its name beside it');
is(names(merged({}, sets(builtIn('learning', 'Aa')), sets(set('own', 'Learning', ['Aa'])))), ['Learning:Aa', 'Learning:Aa'], 'also with the same cases');
is(names(merged({}, sets(set('own', 'Learning', ['Aa'])), sets(builtIn('learning', 'Aa')))), ['Learning:Aa', 'Learning:Aa'], 'on either side');
// Every way a case can have had, have here and have there each of the two, all at once: each label by itself.
{
  const ways = Array.from({ length: 64 }, (_, n) => [0, 1, 2, 3, 4, 5].map((bit) => (n >> bit & 1) === 1));
  const having = (bit: number) => ways.flatMap((way, n) => (way[bit] ? [`case-${n}`] : []));
  const side = (at: number) => sets(builtIn('learning', ...having(at)), builtIn('learned', ...having(at + 3)));
  const after = JSON.parse(merged(side(0), side(1), side(2))[SETS]) as { id: string; ids: string[] }[];
  for (const [label, first] of [['learning', 0], ['learned', 3]] as const) {
    const ids = after.find((s) => s.id === label)!.ids;
    ways.forEach((way, n) => {
      const [before, here, there] = way.slice(first, first + 3);
      is(ids.includes(`case-${n}`), here === there ? here : !before, `${label}: before ${before}, here ${here}, there ${there}`);
    });
    is(new Set(ids).size, ids.length, `${label}: no case twice`);
  }
}
// Emptied by Deselect all and undone, whatever of it had reached the server: every case is back.
const FULL = { ...S, id: 'learned', name: 'Learned', ids: ['Aa', 'Ab', 'T'] };
const EMPTY = { ...FULL, ids: [] };
const learned = (data: AccountData) => [...(JSON.parse(data[SETS]) as { id: string; ids: string[] }[]).find((s) => s.id === 'learned')!.ids].sort();
is(learned(merged(sets(EMPTY), sets(FULL), sets(EMPTY))), ['Aa', 'Ab', 'T'], 'emptied, saved, then undone');
is(learned(merged(sets(FULL), sets(FULL), sets(EMPTY), { sent: sets(EMPTY) })), ['Aa', 'Ab', 'T'], 'emptied, sent without an answer, then undone');
is(learned(merged(sets(FULL), sets(FULL), sets({ ...EMPTY, ids: ['V'] }), { sent: sets(EMPTY) })), ['Aa', 'Ab', 'T', 'V'], 'and one given it on another device since');
const PRESSED = { ...FULL, ids: [...FULL.ids, 'Z'] }, ELSEWHERE = { ...EMPTY, ids: ['V'] };
is(learned(merged(sets(FULL), sets(PRESSED), sets(ELSEWHERE), { sent: sets(EMPTY), before: sets(FULL) })), ['Aa', 'Ab', 'T', 'V', 'Z'], 'and one more pressed, not in the copy on the device yet');
is(learned(merged(sets(FULL), sets(FULL), sets(ELSEWHERE), { sent: sets(EMPTY), before: { ...sets(FULL), [LOCALE]: 'ja' } })), ['Aa', 'Ab', 'T', 'V'], 'or something else changed that is not');
is(learned(merged(sets(EMPTY), sets(EMPTY), sets(FULL), { sent: sets(FULL), before: { ...sets(EMPTY), [LOCALE]: 'ja' } })), [], 'filled, sent without an answer, then undone, and something else changed');
is(learned(merged(sets(EMPTY), sets({ ...EMPTY, ids: ['Z'] }), sets(PRESSED), { sent: sets(FULL), before: sets(EMPTY) })), ['Z'], 'or one more pressed');
is(learned(merged(sets(FULL), sets(FULL), sets({ ...FULL, ids: ['Aa'] }), { sent: sets(FULL) })), ['Aa'], 'taken off on another device: off');
// Their looks, and an older version, which drops them.
const looks = (data: AccountData) => (JSON.parse(data[SETS]) as { color?: string; icon?: string }[]).map((s) => `${s.color}/${s.icon}`);
const L = { ...S, color: 'pink', icon: 'flag' };
is(looks(merged(sets(L), sets({ ...L, color: 'cyan' }), sets({ ...L, icon: 'gem', ids: ['Aa'] }))), ['cyan/gem'], 'a colour here, an icon there');
is(looks(merged(sets(L), sets({ ...L, ids: ['Aa'] }), sets({ ...S, ids: ['Aa', 'Ab', 'T'] }))), ['pink/flag'], 'dropped there by an older version: kept from here');
is(looks(merged(sets(L), sets({ ...S, ids: ['Aa'] }), sets({ ...L, ids: ['Aa', 'Ab', 'T'] }))), ['pink/flag'], 'dropped here by one: kept from there');

// What cannot be read, and a cleared account.
is(merged(base, { [ALGS]: 'not a list' }, edit(A, B, C))[ALGS], edit(A, B, C)[ALGS], 'unreadable here: theirs');
is(algsOf(merged(base, edit({ ...A, times: [time('t2', 20), ...A.times] }, B), {})), [{ ...A, v: undefined, times: [time('t2', 20)] }].map((r) => JSON.parse(JSON.stringify(r))), 'cleared there: only what was made since, the presets to be listed anew');

// Kept as a guest's after the account is gone.
const guest = { ...doc([alg('g', "R U R'", { isStarred: true, times: [time('g1', 5)] })]), [LOCALE]: 'en' };
const waiting = onlyChanges(base, theme(edit({ ...A, times: [time('t2', 20), ...A.times] }, B), 'dark', 9));
is(brief(intoGuest(waiting[0], waiting[1], guest)), ["*g:R U R'[t2,g1]"], 'a new time goes to the guest\'s same algorithm, nothing else of the account does');
is(settings(intoGuest(waiting[0], waiting[1], guest)).at, undefined, 'without the account\'s notes');
is(settings(intoGuest(waiting[0], waiting[1], guest)).colorTheme, 'dark', 'the setting changed');
is(JSON.stringify(waiting).includes('t1'), false, 'and what was in the account already did not wait');

// --- Two devices at random

let seed = Number(process.argv[3] ?? 1);
const random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = <T,>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
const CASES: PllId[] = ['T', 'H', 'Z'];
const MOVES = ["R U R'", "F R F'", 'M2 U M2', "L' U L", "R2 F2 R2", "D R D'", 'x R U', "y' L F"];

function run() {
  let clock = 1, ids = 0;
  const newId = () => `n${++ids}`;
  let server: { data: AccountData; revision: number; writeId: string; at: string } = { data: {}, revision: 1, writeId: '', at: at(0) };
  /** What was made and deleted, as the people at the devices would say it. */
  const made = new Map<string, { sentUnsure: boolean }>(), deleted = new Set<string>();
  const algorithmsMade = new Map<string, { caseId: string; key: string }>();
  const algorithmsDeleted = new Set<string>();
  const settingsMade = new Map<string, unknown>();
  const setsMade = new Map<string, string>(), setsGone = new Set<string>(), setsUnsure = new Set<string>();
  const log: string[] = [];

  function device(name: string) {
    let base = { data: server.data, revision: server.revision }, data = server.data, sent: { data: AccountData; writeId: string } | null = null;
    const algorithms = () => algsOf(data);
    const put = (key: string, value: unknown) => { data = writeKey(data, key, typeof value === 'string' ? value : JSON.stringify(value), at(++clock)); };
    const save = (list: AlgorithmRecord[]) => put(ALGS, enforceStarInvariant(list));
    const change = () => {
      const list = algorithms();
      const target = list.length > 0 ? pick(list) : null;
      const kind = random();
      if (kind < 0.35 && target) {
        const id = newId();
        made.set(id, { sentUnsure: false });
        save(list.map((r) => (r === target ? { ...r, times: [time(id, ++clock), ...r.times], updatedAt: at(clock) } : r)));
        log.push(`${name} time ${id} on ${target.id}`);
      } else if (kind < 0.45 && target?.times.length) {
        const gone = pick(target.times);
        deleted.add(gone.id);
        save(list.map((r) => (r === target ? { ...r, times: r.times.filter((t) => t !== gone), updatedAt: at(++clock) } : r)));
        log.push(`${name} deletes time ${gone.id}`);
      } else if (kind < 0.6 || !target) {
        const caseId = pick(CASES), moves = pick(MOVES), key = `${caseId} ${algorithmKey('U0', moves)}`;
        if (list.some((r) => `${r.pllId} ${algorithmKey(r.auf, r.algorithm)}` === key)) return;
        const id = newId();
        algorithmsMade.set(id, { caseId, key });
        save([...list, alg(id, moves, { pllId: caseId, createdAt: at(++clock), updatedAt: at(clock) })]);
        log.push(`${name} adds ${id} ${key}`);
      } else if (kind < 0.67) {
        algorithmsDeleted.add(`${target.pllId} ${algorithmKey(target.auf, target.algorithm)}`);
        target.times.forEach((t) => deleted.add(t.id));
        save(list.filter((r) => r !== target));
        log.push(`${name} deletes ${target.id} [${target.times.map((t) => t.id)}]`);
      } else if (kind < 0.75) {
        save(list.map((r) => (r.pllId !== target.pllId || r.isStarred === (r === target) ? r : { ...r, isStarred: r === target, updatedAt: at(clock + 1) })));
        clock++;
        log.push(`${name} stars ${target.id}`);
      } else if (kind < 0.85) {
        const [unit, value] = pick([['colorTheme', pick(['light', 'dark', 'x'])], ['trainerMode', pick(['standard', 'inverse'])], ['autoNextSeconds', pick([1, 2, 3])]] as const);
        const now = JSON.parse(data[SETTINGS_KEY] ?? 'null') as Record<string, unknown> | null;
        if ((now?.[unit] ?? DEFAULT_PRACTICE_SETTINGS[unit]) === value) return;
        const rest: Record<string, unknown> = { ...(now ?? DEFAULT_PRACTICE_SETTINGS) };
        delete rest.at;
        put(SETTINGS_KEY, { ...rest, [unit]: value });
        settingsMade.set(unit, value);
        log.push(`${name} ${unit}=${value}`);
      } else if (kind < 0.92) {
        const [key, value] = pick([[LOCALE, pick(['en', 'ja', 'fr'])], [PICKED, JSON.stringify([pick(CASES)])]] as const);
        if (data[key] === value) return;
        put(key, value);
        settingsMade.set(key, value);
        log.push(`${name} ${key}=${value}`);
      } else {
        const list = JSON.parse(data[SETS] ?? '[]') as ReturnType<typeof set>[];
        if (list.length > 0 && random() < 0.4) {
          const gone = pick(list);
          setsGone.add(gone.id);
          put(SETS, list.filter((s) => s !== gone));
        } else {
          const id = newId(), label = pick(['One', 'Two']);
          if (list.some((s) => s.name === label)) return;
          setsMade.set(id, id);
          put(SETS, [...list, set(id, label, [id])]);
        }
      }
    };
    const dirty = () => differs(data, base.data);
    /** One attempt to send, as persistence.ts makes it. */
    const send = (answer: 'yes' | 'lost' | 'none') => {
      if (!sent && !dirty()) return;
      sent ??= { data, writeId: `${name}${++ids}` };
      if (answer === 'none') return;
      if (server.writeId !== sent.writeId) {
        if (server.revision !== base.revision) {
          data = mergeAccountData({ base: base.data, mine: data, theirs: server.data, sent: sent.data, theirsAt: server.at });
          base = { data: server.data, revision: server.revision };
          sent = null;
          return;
        }
        server = { data: sent.data, revision: server.revision + 1, writeId: sent.writeId, at: at(clock) };
        log.push(`${name} saved ${server.revision}${answer === 'lost' ? ', answer lost' : ''}`);
      }
      if (answer === 'lost') {
        for (const s of JSON.parse(sent.data[SETS] ?? '[]')) setsUnsure.add(s.id);
        for (const r of algsOf(sent.data)) for (const t of r.times) { const m = made.get(t.id); if (m) m.sentUnsure = true; }
        return;
      }
      base = { data: sent.data, revision: server.revision };
      sent = null;
    };
    const load = () => {
      if (server.revision === base.revision) return;
      data = mergeAccountData({ base: base.data, mine: data, theirs: server.data, sent: sent?.data, theirsAt: server.at });
      base = { data: server.data, revision: server.revision };
      sent = null;
      };
    /** Signs out with changes waiting, and in again: only the changes were kept. */
    const signOutAndIn = () => {
      const [b, m, s] = onlyChanges(base.data, data, sent?.data ?? null);
      const whole = mergeAccountData({ base: base.data, mine: data, theirs: server.data, sent: sent?.data, theirsAt: server.at });
      data = mergeAccountData({ base: b!, mine: m!, theirs: server.data, sent: s, theirsAt: server.at });
      const stable = (d: AccountData) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, k === LOCALE ? v : JSON.parse(v)]));
      assert.deepEqual(stable(data), stable(whole), `the changes alone merge as the whole does\n${log.join('\n')}\n${brief(data)}\n${brief(whole)}`);
      base = { data: server.data, revision: server.revision };
      sent = null;
      log.push(`${name} signs out and in`);
    };
    return { change, send, load, signOutAndIn, dirty: () => dirty() || sent !== null, get data() { return data; } };
  }

  const devices = [device('A'), device('B')];
  for (let step = 0; step < 30 + random() * 40; step++) {
    const d = pick(devices), what = random();
    if (what < 0.7) d.change();
    else if (what < 0.86) d.send('yes');
    else if (what < 0.9) d.send('lost');
    else if (what < 0.93) d.send('none');
    else if (what < 0.97) d.load();
    else d.signOutAndIn();
  }
  for (let round = 0; round < 6; round++) for (const d of random() < 0.5 ? devices : [...devices].reverse()) { d.send('yes'); d.load(); }
  const say = (message: string) => `${message}\n${log.join('\n')}\n${JSON.stringify(brief(server.data))}`;
  for (const d of devices) {
    assert.equal(d.dirty(), false, say('everything was sent'));
    assert.deepEqual(d.data, server.data, say('both end the same as the server'));
  }
  const list = algsOf(server.data);
  const times = list.flatMap((r) => r.times.map((t) => t.id));
  assert.equal(new Set(times).size, times.length, say('no time twice'));
  assert.equal(new Set(list.map((r) => r.id)).size, list.length, say('no id twice'));
  for (const [id, { sentUnsure }] of made) {
    if (!deleted.has(id)) assert.ok(times.includes(id), say(`time ${id} is lost`));
    // Sent without an answer, then deleted on the other device: it may come back (docs/accounts.md).
    else if (!sentUnsure) assert.ok(!times.includes(id), say(`time ${id} came back`));
  }
  for (const r of list) assert.deepEqual([...r.times].sort((a, b) => (a.recordedAt < b.recordedAt ? 1 : -1)).map((t) => t.id), r.times.map((t) => t.id), say('newest first'));
  const keys = list.map((r) => `${r.pllId} ${algorithmKey(r.auf, r.algorithm)}`);
  for (const [id, { key }] of algorithmsMade) if (!algorithmsDeleted.has(key)) assert.ok(keys.includes(key), say(`algorithm ${id} is lost`));
  assert.equal(new Set(keys).size, keys.length, say('no algorithm twice'));
  for (const caseId of CASES) {
    const own = list.filter((r) => r.pllId === caseId);
    if (own.length > 0) assert.equal(own.filter((r) => r.isStarred).length, 1, say(`one star on ${caseId}`));
  }
  const now = JSON.parse(server.data[SETTINGS_KEY] ?? '{}') as Record<string, unknown>;
  for (const [unit, value] of settingsMade) assert.equal(unit in server.data ? server.data[unit] : now[unit], value, say(`${unit} is the later change`));
  const kept = (JSON.parse(server.data[SETS] ?? '[]') as { id: string; name: string }[]);
  assert.equal(new Set(kept.map((s) => s.name)).size, kept.length, say('no name twice'));
  for (const id of setsMade.keys()) if (!setsGone.has(id) || !setsUnsure.has(id)) assert.equal(kept.some((s) => s.id === id), !setsGone.has(id), say(`saved selection ${id}`));
}
const runs = Number(process.argv[2] ?? 4000);
for (let i = 0; i < runs; i++) {
  const from = seed;
  try { run(); } catch (error) { console.error(`Seed ${from}`); throw error; }
}
is(merged({}, { [SOLVES]: JSON.stringify([time('s1', 1)]) }, { [SOLVES]: JSON.stringify([time('s2', 2)]) })[SOLVES], JSON.stringify([time('s2', 2), time('s1', 1)]), 'earlier versions\' random times');
console.log(`Verified ${checks} rules and ${runs} random histories of two devices.`);
