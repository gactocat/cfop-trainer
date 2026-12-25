// Developer mode's "Reset everything" (lib/dev-mode/reset-everything.ts):
// the account's document is saved empty first, then every key the app keeps
// on the device goes, developer mode, the outbox and the sign-in included.
// (The account's solves and the sign-out need Supabase; see docs/dev-mode.md.)
// Run with Node 24: node --import ./scripts/register-src-alias.mjs scripts/verify-dev-reset.mts
import assert from 'node:assert/strict';
import {
  activateAccountStorage, activateGuestStorage, flushAccount, getPersistenceSnapshot, readStoredValue,
  reloadAccount, setStorageOnline, writeStoredValue, type AccountBackend,
} from '@/lib/persistence';
import { createLocalStore } from '@/lib/local-store';
import { resetEverything } from '@/lib/dev-mode/reset-everything';
import type { AccountData } from '@/lib/account-data';

// localStorage as the browser's: its keys are the object's own keys.
class MemoryStorage {
  getItem(key: string) { return Object.hasOwn(this, key) ? (this as unknown as Record<string, string>)[key] : null; }
  setItem(key: string, value: string) { (this as unknown as Record<string, string>)[key] = String(value); }
  removeItem(key: string) { delete (this as unknown as Record<string, string>)[key]; }
  clear() { for (const key of Object.keys(this)) this.removeItem(key); }
}
const local = new MemoryStorage();
const session = new MemoryStorage();
Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: local, sessionStorage: session } });

const SETTINGS = 'pll-app:practice-settings:v1';
const ALGORITHMS = 'pll-app:algorithms:v1';
const DEVICE_ONLY = [
  'cfop:dev-mode:v1', 'cfop:solve-outbox:v1', 'cfop:solve-import:v1', 'sb-project-auth-token',
];
// Not the app's: left alone.
const OTHER = 'other-site-key';
function fillDevice() {
  local.setItem(SETTINGS, '{"theme":"dark"}');
  local.setItem(ALGORITHMS, '[{"id":"old"}]');
  local.setItem('cfop:smart-cube-settings:v1', '{}');
  for (const key of DEVICE_ONLY) local.setItem(key, 'x');
  local.setItem(OTHER, 'kept');
  session.setItem('pll-app:session', 'x');
}

let server: { data: AccountData; revision: number; writeId: string } | null = null;
let fail = false;
let hold: Promise<void> | null = null;
const saves: AccountData[] = [];
const backend: AccountBackend = {
  load: async () => server && { data: { ...server.data }, revision: server.revision },
  save: async (data, revision, writeId) => {
    saves.push(data);
    if (hold) await hold;
    if (fail) throw new Error('Network failure');
    if (server?.writeId === writeId) return server.revision;
    if ((server?.revision ?? 0) !== revision) throw { code: 'PT409' };
    server = { data: { ...data }, revision: revision + 1, writeId };
    return server.revision;
  },
};
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

// Guest: the app's keys go, developer mode and the sign-in too; nothing is saved anywhere.
activateGuestStorage();
fillDevice();
await resetEverything();
assert.deepEqual(Object.keys(local).sort(), [OTHER]);
assert.deepEqual(Object.keys(session), []);
assert.equal(saves.length, 0);

// Signed in: the account's document is saved empty, then the device is reset.
server = { data: { [SETTINGS]: '{"theme":"dark"}', [ALGORITHMS]: '[{"id":"mine"}]' }, revision: 4, writeId: 'w0' };
fillDevice();
await activateAccountStorage('user-a', null, backend);
assert.equal(getPersistenceSnapshot().mode, 'account');
const algorithms = createLocalStore<{ id: string }[]>(ALGORITHMS, [], (raw) => raw as { id: string }[]);
assert.deepEqual(algorithms.getSnapshot(), [{ id: 'mine' }]);
await resetEverything();
assert.deepEqual(server.data, {});
assert.equal(server.revision, 5);
assert.deepEqual(Object.keys(local).sort(), [OTHER]);
// The stores read the empty document; nothing old is written back.
await tick();
assert.deepEqual(algorithms.getSnapshot(), []);
assert.deepEqual(server.data, {});
// On the next load the account has its (empty) document, so it is not
// offered the guest data; no old value comes back from the device.
await reloadAccount();
assert.equal(getPersistenceSnapshot().mode, 'account');
assert.equal(readStoredValue(SETTINGS), null);
assert.equal(readStoredValue(ALGORITHMS), null);

// A save on its way when the reset starts goes first; the empty one after it.
writeStoredValue(SETTINGS, '{"theme":"light"}');
let release!: () => void;
hold = new Promise((resolve) => { release = resolve; });
await tick();
assert.equal(getPersistenceSnapshot().saving, true);
fillDevice();
const reset = resetEverything();
await tick();
release();
hold = null;
await reset;
assert.deepEqual(server.data, {});
assert.deepEqual(Object.keys(local).sort(), [OTHER]);

// A save waiting to be tried again: it is sent, then the empty one.
fail = true;
writeStoredValue(SETTINGS, '{"theme":"dark"}');
await tick();
assert.equal(getPersistenceSnapshot().dirty, true);
fail = false;
await resetEverything();
assert.deepEqual(server.data, {});

// A failed save: the reset rejects and nothing on the device is deleted.
writeStoredValue(SETTINGS, '{"theme":"dark"}');
await flushAccount();
fillDevice();
fail = true;
await assert.rejects(resetEverything());
assert.equal(local.getItem(ALGORITHMS), '[{"id":"old"}]');
assert.equal(session.getItem('pll-app:session'), 'x');
assert.equal(JSON.parse(server.data[SETTINGS]).theme, 'dark');
fail = false;

// Offline: not writable, so it rejects before anything is touched.
setStorageOnline(false);
await assert.rejects(resetEverything());
assert.equal(local.getItem(SETTINGS), '{"theme":"dark"}');
setStorageOnline(true);

console.log('dev reset: ok');
process.exit(0);
