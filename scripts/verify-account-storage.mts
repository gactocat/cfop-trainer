// Run with Node 24 and scripts/register-src-alias.mjs.
import assert from 'node:assert/strict';
import {
  activateAccountStorage, activateGuestStorage, canWriteData, flushAccount, getPersistenceSnapshot,
  initializeAccount, lockSession, readStoredValue, reloadAccount,
  lookForStart, setStorageOnline, subscribePersistence, type AccountBackend,
} from '@/lib/persistence';
import { createLocalStore } from '@/lib/local-store';
import { createSelectionPresetsStore } from '@/lib/selection-presets-store';
import { getSnapshot as getLocale, setLocale } from '@/lib/locale-store';
import type { AccountData } from '@/lib/account-data';
import { DATA_KEYS, parseAccountData } from '@/lib/account-data';
import { setTimerFocus } from '@/lib/timer-focus';
import { createRenewal } from '@/lib/session-renewal';

const guest = new Map<string, string>();
// Guest data is the account document's keys; device notes such as the solve
// import choice (cfop:solve-import:v1) sit beside it.
const guestData = (map: Map<string, string>) => new Map([...map].filter(([k]) => (DATA_KEYS as readonly string[]).includes(k)));
Object.defineProperty(globalThis, 'window', { configurable: true, value: {
  localStorage: { getItem: (key: string) => guest.get(key) ?? null, setItem: (key: string, value: string) => guest.set(key, value), removeItem: (key: string) => guest.delete(key) },
} });
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const key = 'pll-app:random-solves:v1';
const store = createLocalStore<number[]>(key, [], (raw) => raw as number[]);
const presets = createSelectionPresetsStore('pll-app:pll-selection-presets:v1', (id): id is string => typeof id === 'string');
let server: { data: AccountData; revision: number; writeId: string } | null = null;
let fail = false;
let loseResponse = false;
let saveCount = 0;
const expectedUsers: string[] = [];
let hold: (() => Promise<void>) | null = null;
const backend: AccountBackend = {
  load: async () => server && { data: { ...server.data }, revision: server.revision },
  save: async (data, revision, writeId, expectedUserId) => {
    saveCount++;
    expectedUsers.push(expectedUserId);
    if (hold) await hold();
    if (fail) throw new Error('Network failure');
    if (server?.writeId === writeId) return server.revision;
    if ((server?.revision ?? 0) !== revision) throw { code: 'PT409' };
    server = { data: { ...data }, revision: revision + 1, writeId };
    if (loseResponse) { loseResponse = false; throw new Error('Lost response'); }
    return server.revision;
  },
};

activateGuestStorage();
setStorageOnline(false);
store.mutate(() => [1]);
setLocale('ja');
presets.save('Guest set', ['Aa']);
assert.equal(guest.get(key), '[1]');
assert.equal(getLocale(), 'ja');
assert.equal(presets.getSnapshot().length, 1);
const originalGuest = new Map(guest);
setStorageOnline(true);
await activateAccountStorage('user-a', 'a@example.test', backend);
assert.equal(getPersistenceSnapshot().mode, 'choice');
// Until it is chosen how to start, the app works on this device's data, as signed out.
assert.deepEqual(store.getSnapshot(), [1]);
assert.equal(getLocale(), 'ja');
assert.equal(presets.getSnapshot().length, 1);
assert.equal(canWriteData(), true);
assert.equal(guest.get('cfop:account-choice:v1'), 'user-a', 'noted, so the line that says so has its place from the first paint');
await initializeAccount(true);
assert.equal(guest.has('cfop:account-choice:v1'), false);
assert.equal(getPersistenceSnapshot().mode, 'account');
assert.deepEqual(store.getSnapshot(), [1]);
assert.equal(getLocale(), 'ja');
assert.equal(presets.getSnapshot().length, 1);
store.mutate((values) => [...values, 2]);
setLocale('en');
await tick();
assert.equal(server!.data[key], '[1,2]');
assert.equal(server!.data['pll-app:locale:v1'], 'en');
assert.deepEqual(guestData(guest), guestData(originalGuest), 'account changes never touch guest data');
assert.equal(JSON.parse(guest.get('cfop:solve-import:v1') ?? '{}')['user-a'], 'wanted', 'importing device data brings the solves in too');

// Without a copy on the device (no IndexedDB here), read-only without a
// connection; with one: verify-account-copy.mts.
setStorageOnline(false);
assert.equal(canWriteData(), false);
assert.throws(() => store.mutate(() => [999]), /read-only/);
assert.deepEqual(store.getSnapshot(), [1, 2]);
setStorageOnline(true);

// A lost response retries the same write id and does not duplicate the commit.
// A failed save says nothing and keeps the data writable; it is tried again
// by itself (flushAccount here stands in for the retry's timer).
loseResponse = true;
store.mutate((values) => [...values, 3]);
await tick();
const committedRevision = server!.revision;
assert.equal(getPersistenceSnapshot().error, null);
assert.equal(getPersistenceSnapshot().stalled, false);
assert.equal(getPersistenceSnapshot().dirty, true);
assert.equal(canWriteData(), true, 'a failed save does not lock the data');
await flushAccount();
assert.equal(server!.revision, committedRevision);
assert.equal(getPersistenceSnapshot().dirty, false);

// Saves failing again and again are mentioned (stalled) until one goes through.
fail = true;
store.mutate((values) => [...values, 7]);
await tick();
await flushAccount();
assert.equal(getPersistenceSnapshot().stalled, false, 'two failures in a row are not mentioned');
await flushAccount();
assert.equal(getPersistenceSnapshot().stalled, true, 'the third is');
store.mutate((values) => [...values, 8]);
await tick();
fail = false;
await flushAccount();
await tick();
assert.equal(server!.data[key], '[1,2,3,7,8]', 'edits made while failing are saved too');
assert.equal(getPersistenceSnapshot().stalled, false);
assert.equal(getPersistenceSnapshot().dirty, false);

// Updates during an in-flight request are serialized after it.
let release!: () => void;
hold = () => new Promise<void>((resolve) => { release = resolve; });
store.mutate(() => [4]);
await tick();
store.mutate(() => [4, 5]);
hold = null;
release();
await tick();
assert.equal(server!.data[key], '[4,5]');
assert.equal(getPersistenceSnapshot().dirty, false);

// A concurrent device write is merged with this one, without a word (the
// rules: verify-account-merge.mts).
const locale = 'pll-app:locale:v1';
server = { data: { ...server!.data, [locale]: 'fr' }, revision: server!.revision + 1, writeId: crypto.randomUUID() };
store.mutate(() => [6]);
await tick();
assert.equal(getPersistenceSnapshot().error, null);
assert.deepEqual([server!.data[key], server!.data[locale]], ['[6]', 'fr'], 'both devices\' changes are saved');
assert.equal(getLocale(), 'fr');
// Reload server data takes what is new there.
server = { data: { ...server!.data, [locale]: 'en' }, revision: server!.revision + 1, writeId: crypto.randomUUID() };
await reloadAccount();
assert.equal(getLocale(), 'en');
assert.equal(getPersistenceSnapshot().dirty, false);

// A late response from a previous account cannot rehydrate its data.
hold = () => new Promise<void>((resolve) => { release = resolve; });
store.mutate(() => [11]);
await tick();
activateGuestStorage();
hold = null;
release();
await tick();
assert.equal(getPersistenceSnapshot().mode, 'guest');
assert.equal(expectedUsers.at(-1), 'user-a', 'in-flight writes stay bound to the original account');
assert.deepEqual(store.getSnapshot(), [1]);
assert.equal(getLocale(), 'ja');
assert.equal(presets.getSnapshot().length, 1);
assert.deepEqual(guestData(guest), guestData(originalGuest));

// Existing accounts always load the server copy, never import guest state.
await activateAccountStorage('user-a', 'a@example.test', backend);
assert.equal(getPersistenceSnapshot().mode, 'account');
assert.deepEqual(store.getSnapshot(), [11]);
lockSession();
assert.equal(readStoredValue(key), null);
assert.equal(canWriteData(), false);
assert.deepEqual(store.getSnapshot(), []);

// Fresh accounts begin empty. A failed initial import is retryable and atomic.
activateGuestStorage();
server = null;
await activateAccountStorage('user-b', 'b@example.test', backend);
fail = true;
await initializeAccount(false);
assert.equal(getPersistenceSnapshot().mode, 'choice');
assert.equal(getPersistenceSnapshot().dirty, true);
assert.equal(server, null);
fail = false;
await flushAccount();
assert.equal(getPersistenceSnapshot().mode, 'account');
assert.deepEqual(store.getSnapshot(), []);
assert.deepEqual(guestData(guest), guestData(originalGuest));

// Undecided, the device's data is used and kept; nothing of it reaches the
// server before the choice, and signing out goes back to it.
activateGuestStorage();
server = null;
const savesBefore = saveCount;
await activateAccountStorage('user-d', 'd@example.test', backend);
store.mutate((values) => [...values, 21]);
await tick();
assert.equal(guest.get(key), '[1,21]', 'kept on the device');
assert.deepEqual([saveCount, server], [savesBefore, null], 'and nowhere else');
setStorageOnline(false);
assert.equal(canWriteData(), true, 'also without a connection');
store.mutate((values) => [...values, 22]);
setStorageOnline(true);
await tick();
activateGuestStorage();
assert.deepEqual(store.getSnapshot(), [1, 21, 22], 'signed out while undecided');
assert.equal(guest.has('cfop:account-choice:v1'), false);

// What is done while the choice cannot be sent comes along, and the device keeps it too.
await activateAccountStorage('user-d', 'd@example.test', backend);
fail = true;
await initializeAccount(true);
assert.equal(getPersistenceSnapshot().mode, 'choice');
store.mutate((values) => [...values, 23]);
fail = false;
await flushAccount();
await tick();
assert.equal(getPersistenceSnapshot().mode, 'account');
assert.equal(server!.data[key], '[1,21,22,23]');
assert.equal(guest.get(key), '[1,21,22,23]');
store.mutate((values) => [...values, 24]);
await tick();
assert.equal(guest.get(key), '[1,21,22,23]', 'once started, the device\'s data is left as it is');

// Started on another device meanwhile: found when looked for, but not under a running timer.
activateGuestStorage();
server = null;
await activateAccountStorage('user-e', 'e@example.test', backend);
server = { data: { [key]: '[31]' }, revision: 1, writeId: crypto.randomUUID() };
setTimerFocus(true);
await lookForStart();
assert.equal(getPersistenceSnapshot().mode, 'choice');
store.mutate((values) => [...values, 25]);
setTimerFocus(false);
await new Promise((resolve) => { setTimeout(resolve, 20); });
assert.equal(getPersistenceSnapshot().mode, 'account');
assert.deepEqual(store.getSnapshot(), [31]);
assert.equal(guest.get(key), '[1,21,22,23,25]', 'what was timed stays on the device');
assert.equal(server.data[key], '[31]', 'and is not put into the account');
// Pressed before that was found: this device's data and the account's together.
activateGuestStorage();
server = null;
await activateAccountStorage('user-f', 'f@example.test', backend);
server = { data: { [locale]: 'fr' }, revision: 1, writeId: crypto.randomUUID() };
await initializeAccount(false);
assert.deepEqual([getPersistenceSnapshot().mode, server.data], ['account', { [locale]: 'fr' }]);
for (const [k, value] of originalGuest) guest.set(k, value);

// No answer from the server while the choice is open: on with this device's data, and asked again later.
activateGuestStorage();
server = null;
await activateAccountStorage('user-g', 'g@example.test', backend);
let down = true;
const away: AccountBackend = { ...backend, load: async (userId) => { if (down) throw new Error('No answer'); return backend.load(userId); } };
lockSession(); // the page opened again
await activateAccountStorage('user-g', 'g@example.test', away);
assert.deepEqual([getPersistenceSnapshot().mode, getPersistenceSnapshot().error, canWriteData()], ['choice', null, true]);
assert.deepEqual(store.getSnapshot(), [1]);
lockSession();
await activateAccountStorage('user-h', 'h@example.test', away);
assert.deepEqual([getPersistenceSnapshot().mode, getPersistenceSnapshot().error], ['loading', 'load'], 'nobody else\'s');
activateGuestStorage();
await activateAccountStorage('user-g', 'g@example.test', backend);
lockSession();
await activateAccountStorage('user-g', 'g@example.test', away);
server = { data: { [key]: '[41]' }, revision: 1, writeId: crypto.randomUUID() };
down = false;
setStorageOnline(true);
await tick(); await tick();
assert.deepEqual([getPersistenceSnapshot().mode, store.getSnapshot()], ['account', [41]], 'the account, once there is an answer');

// Nothing on the device to bring in: started without the question, and only then.
const modes: string[] = [];
const watch = subscribePersistence(() => { modes.push(getPersistenceSnapshot().mode); });
for (const [what, nothingHere, want] of [
  ['nothing here', async () => true, 'account'],
  ['something here', async () => false, 'choice'],
  ['storage that cannot tell', async () => { throw new Error('No answer'); }, 'choice'],
] as const) {
  activateGuestStorage();
  server = null;
  modes.length = 0;
  await activateAccountStorage('user-i', 'i@example.test', { ...backend, nothingHere });
  assert.equal(getPersistenceSnapshot().mode, want, what);
  if (want === 'account') assert.deepEqual([modes.includes('choice'), server!.data, server!.revision], [false, {}, 1], what);
  else assert.equal(server, null, what);
}
activateGuestStorage();
server = null;
fail = true;
await activateAccountStorage('user-i', 'i@example.test', { ...backend, nothingHere: async () => true });
assert.equal(getPersistenceSnapshot().mode, 'choice', 'not saved: asked');
fail = false;
activateGuestStorage();
server = null;
modes.length = 0;
await activateAccountStorage('user-i', 'i@example.test', { ...backend, nothingHere: async () => { server = { data: { [key]: '[51]' }, revision: 1, writeId: crypto.randomUUID() }; return true; } });
assert.deepEqual([getPersistenceSnapshot().mode, modes.includes('choice'), store.getSnapshot()], ['account', false, [51]], 'begun elsewhere that moment: that account');
watch();

// Failed reads cannot fall back to a guest document or enable writes.
activateGuestStorage();
await activateAccountStorage('user-c', 'c@example.test', {
  ...backend, load: async () => { throw new Error('Cannot load'); },
});
assert.equal(getPersistenceSnapshot().error, 'load');
assert.equal(getPersistenceSnapshot().mode, 'loading');
assert.equal(canWriteData(), false);
assert.deepEqual(store.getSnapshot(), []);
assert.deepEqual(guestData(guest), guestData(originalGuest));
assert.throws(() => parseAccountData({ 'unrelated-secret': 'no' }));
assert.throws(() => parseAccountData({ [key]: [] }));
activateGuestStorage();

// A renewal's answer. Only Auth's own word that the session is over is handed
// on as a refusal; the rest is a server's trouble (503), which keeps it.
for (const [what, status, body, handedOn] of [
  ['renewed', 200, '{"access_token":"a"}', 200],
  ['the token is gone', 400, '{"code":400,"error_code":"refresh_token_not_found","msg":"Invalid Refresh Token"}', 400],
  ['the same, as newer versions of the API name it', 400, '{"code":"refresh_token_already_used","message":"Already Used"}', 400],
  ['the session ended', 400, '{"error_code":"session_expired"}', 400],
  ['the user is gone', 403, '{"error_code":"user_not_found"}', 403],
  ['banned', 400, '{"error_code":"user_banned"}', 400],
  ['too many', 429, '{"code":429,"error_code":"over_request_rate_limit"}', 503],
  ['two at once', 409, '{"code":409,"error_code":"conflict"}', 503],
  ['a gateway', 401, '{"message":"Unauthorized"}', 503],
  ['a gateway\'s page', 403, '<html>Forbidden</html>', 503],
  ['no words', 401, '', 503],
  ['a paused project', 540, '', 503],
] as const) {
  const answer = await createRenewal()(async () => new Response(body, { status }));
  assert.equal(answer.status, handedOn, what);
  if (handedOn !== 503) assert.equal(await answer.text(), body, `${what}: as it was said`);
}
{
  // Asked again later, and seldom: not at each of the client's quick tries.
  let now = 0, asked = 0, status = 429;
  const renew = createRenewal(() => now);
  const ask = async () => { asked++; return new Response('{}', { status }); };
  // The client waits 0.2 s, then twice as long each time.
  for (const at of [0, 200, 600, 1400, 3000, 6200, 12_600, 25_400]) { now = at; assert.equal((await renew(ask)).status, 503); }
  assert.equal(asked, 3, 'eight tries, three requests');
  now = 90_000; status = 200;
  assert.equal((await renew(ask)).status, 200);
  assert.equal((await renew(ask)).status, 200, 'no rest after an answer');
  // A server's own trouble is tried again as before.
  status = 500; asked = 0;
  await renew(ask); await renew(ask);
  assert.equal(asked, 2);
  await assert.rejects(renew(async () => { throw new TypeError('Failed to fetch'); }), TypeError, 'no answer at all stays that');
}
console.log(`Verified guest/account isolation, import, locale/presets, offline guard, retries, serial writes, merged conflicts, stale responses and which refusals end a session (${saveCount} save attempts).`);
