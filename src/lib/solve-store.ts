// Timed solves from a scramble: a guest's in IndexedDB on this device, a
// signed-in user's in the account (see solve/solve-library.ts for how they
// move between the two). Same store contract as the app's other stores: the
// solves of each event, newest first, read through useSyncExternalStore.
// Case practice's cube-timed attempts (practice-solve.ts) are kept the same
// way, by a second library over the same database and table, their own kinds
// (pll-practice, ...) beside the solves'; so are solves read from a video
// (solve/video-solve.ts), by a third.

import { isSampleId } from '@/lib/dev-mode/dev-mode-settings';
import { getPersistenceSnapshot, readStoredValue, subscribePersistence } from '@/lib/persistence';
import {
  createSolveLibrary,
  EMPTY_OUTBOX,
  type AccountSolves,
  type DeviceSolves,
  type ImportDecision,
  type LeftBehind,
  type LibraryRecord,
  type Outbox,
  type SolvesHint,
  type SolveSource,
  type SolvesSnapshot,
  type SyncMemory,
} from '@/lib/solve/solve-library';
import { parsePracticeSolve, PRACTICE_EVENTS, type PracticeEvent, type PracticeSolveRecord } from '@/lib/practice-solve';
import { isVideoSolve, keptVideoSolve, parseVideoSolve, shownVideoSolve, VIDEO_EVENT, type VideoSolveRecord } from '@/lib/solve/video-solve';
import { parseSolveRecord, SOLVE_EVENTS, type SolveEvent, type SolveRecord } from '@/lib/solve/solve-record';
import { noteFirstRun, readLeftNotes, rememberSolveImport, SOLVE_IMPORT_KEY, writeLeftNote } from '@/lib/solve/solve-import';
import { openDatabase, within } from '@/lib/indexed-db';
import { addLeaveGuard, writeCounter } from '@/lib/leave-guard';
import { getTimerFocus, subscribeTimerFocus } from '@/lib/timer-focus';
import { getSupabase, isAuthConfigured, storedUserId } from '@/lib/supabase';

export type { SolvesSnapshot };

export const SOLVES_DB_NAME = 'cfop-solves';
const SOLVES = 'solves';
export const OUTBOX_KEY = 'cfop:solve-outbox:v1';
const PRACTICE_OUTBOX_KEY = 'cfop:practice-solve-outbox:v1';
const VIDEO_OUTBOX_KEY = 'cfop:video-solve-outbox:v1';
/** Whether each kind had solves when last loaded here, per owner (a user's id, or `device`). */
const SEEN_KEY = 'cfop:solves-seen:v1';
/** Rows per request when loading an account's solves (the API returns at most 1000). */
const PAGE = 1000;

// --- This device: IndexedDB

/** Writes to IndexedDB on their way; the page is not reloaded by itself meanwhile. */
const deviceWrites = writeCounter();

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  dbPromise ??= openDatabase(SOLVES_DB_NAME, 1, (db) => {
    const store = db.createObjectStore(SOLVES, { keyPath: 'id' });
    store.createIndex('event', ['event', 'recordedAt']);
  }, () => { dbPromise = null; }).catch((error: unknown) => {
    dbPromise = null;
    throw error;
  });
  return dbPromise;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * Run `work` on the database, opening it again once if that fails: WebKit
 * (Safari, the iOS app) can lose the connection while the page is in the
 * background, and every transaction on it fails (or never answers) from
 * then on.
 */
async function withDb<T>(work: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await open();
  try {
    return await work(db);
  } catch {
    if (dbPromise) {
      try { db.close(); } catch { /* already closed */ }
      dbPromise = null;
    }
    return work(await open());
  }
}

function deviceSolves<R extends LibraryRecord>(parse: (raw: unknown) => R | null): DeviceSolves<R> | null {
  return typeof indexedDB === 'undefined' ? null : {
  async load(event) {
    const records = await withDb((db) => within(new Promise<unknown[]>((resolve, reject) => {
      const range = IDBKeyRange.bound([event, ''], [event, '￿']);
      const request = db.transaction(SOLVES, 'readonly').objectStore(SOLVES).index('event').getAll(range);
      request.onsuccess = () => resolve(request.result as unknown[]);
      request.onerror = () => reject(request.error);
    })));
    return records.map(parse).filter((r): r is R => r !== null);
  },
  async put(record) {
    await deviceWrites.run(() => withDb((db) => {
      const tx = db.transaction(SOLVES, 'readwrite');
      tx.objectStore(SOLVES).put(record);
      return done(tx);
    }));
  },
  async remove(id) {
    await deviceWrites.run(() => withDb((db) => {
      const tx = db.transaction(SOLVES, 'readwrite');
      tx.objectStore(SOLVES).delete(id);
      return done(tx);
    }));
  },
  };
}

// --- The account: the `solves` table, written through its functions

function accountSolves<R extends LibraryRecord>(parse: (raw: unknown) => R | null): AccountSolves<R> | null {
  return !isAuthConfigured ? null : {
  async load(userId, event) {
    const client = getSupabase()!;
    const out: R[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error, status } = await client.from('solves').select('record')
        .eq('user_id', userId).eq('event', event)
        .order('recorded_at', { ascending: false }).order('id')
        .range(from, from + PAGE - 1);
      if (error) throw Object.assign(error, { status });
      for (const row of data ?? []) {
        const record = parse((row as { record: unknown }).record);
        if (record) out.push(record);
      }
      if ((data?.length ?? 0) < PAGE) return out;
    }
  },
  async save(userId, records) {
    const { error, status } = await getSupabase()!.rpc('save_solves', { p_solves: records, p_expected_user_id: userId });
    if (error) throw Object.assign(error, { status });
  },
  async remove(userId, ids) {
    const { error, status } = await getSupabase()!.rpc('delete_solves', { p_ids: ids, p_expected_user_id: userId });
    if (error) throw Object.assign(error, { status });
  },
  async stamps(userId, event) {
    const client = getSupabase()!;
    const out: { id: string; savedAt: string }[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error, status } = await client.from('solves').select('id, updated_at')
        .eq('user_id', userId).eq('event', event).order('id').range(from, from + PAGE - 1);
      if (error) throw Object.assign(error, { status });
      const rows = (data ?? []) as { id: string; updated_at: string }[];
      for (const row of rows) out.push({ id: row.id, savedAt: row.updated_at });
      if (rows.length < PAGE) return out;
    }
  },
  };
}

const device = deviceSolves<SolveRecord>(parseSolveRecord);
const account = accountSolves<SolveRecord>(parseSolveRecord);

// --- Notes on this device: the outbox and the import choice, per user

function readJSON<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(window.localStorage.getItem(key) ?? 'null') as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

/** Whether it was written: storage can be full or blocked. */
function writeJSON(key: string, value: unknown): boolean {
  try { window.localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

/**
 * Each user's changes the server does not have yet, kept under `key`. Read
 * from storage every time, so a tab never writes over what another added; in
 * memory only while they cannot be written there.
 */
function outboxMemory<R>(key: string, parse: (raw: unknown) => R | null): Pick<SyncMemory<R>, 'readOutbox' | 'writeOutbox'> {
  const outboxes = new Map<string, Outbox<R>>();
  return {
    readOutbox(userId) {
      const unwritten = outboxes.get(userId);
      if (unwritten) return unwritten;
      const stored = readJSON<Record<string, Outbox<unknown>>>(key, {})[userId];
      if (!stored) return EMPTY_OUTBOX;
      const upserts = Object.fromEntries(Object.entries(stored.upserts ?? {})
        .map(([id, raw]) => [id, parse(raw)] as const)
        .filter((entry): entry is readonly [string, R] => entry[1] !== null));
      return { upserts, deletes: Array.isArray(stored.deletes) ? stored.deletes.filter((id) => typeof id === 'string') : [] };
    },
    writeOutbox(userId, outbox) {
      const all = readJSON<Record<string, Outbox<R>>>(key, {});
      if (Object.keys(outbox.upserts).length === 0 && outbox.deletes.length === 0) delete all[userId];
      else all[userId] = outbox;
      const written = writeJSON(key, all);
      if (written) outboxes.delete(userId);
      else outboxes.set(userId, outbox);
      return written;
    },
  };
}

const solveDecision = (userId: string) => readJSON<Record<string, ImportDecision>>(SOLVE_IMPORT_KEY, {})[userId] ?? null;

const memory: SyncMemory = {
  ...outboxMemory(OUTBOX_KEY, parseSolveRecord),
  importDecision: solveDecision,
  setImportDecision(userId, decision) {
    rememberSolveImport(userId, decision);
  },
  importChosenAt: (userId) => readLeftNotes().chosen?.[userId] ?? null,
};

// A practice attempt belongs with its time: the device's are brought into
// the account that has the time (practiceLeft), whatever was chosen for the
// solves, and never offered.
const practiceMemory: SyncMemory<PracticeSolveRecord> = {
  ...outboxMemory(PRACTICE_OUTBOX_KEY, parsePracticeSolve),
  importDecision: () => 'declined',
  setImportDecision: () => {},
  importChosenAt: () => null,
};

/** The account keeps a record by its id, a UUID; one with another id (a browser without randomUUID) stays on the device. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// What versions before 02ebdb7 left on the device while someone was signed in.

/** From when a solve can be one: 26 November 2026 in Japan, just before accounts began to keep solves. */
const LEFT_FROM = Date.parse('2026-11-26T00:00:00+09:00');

/** Full Solve and its parts say nothing of who made them: offered once more. */
const solvesLeft: LeftBehind<SolveRecord> = {
  how: 'ask',
  pick() {
    const until = Date.parse(readLeftNotes().until ?? '');
    return Number.isNaN(until) ? null : ({ id, recordedAt }) => UUID.test(id) && Date.parse(recordedAt) >= LEFT_FROM && Date.parse(recordedAt) < until;
  },
  read: (userId) => readLeftNotes().solves?.[userId] ?? {},
  write: (userId, note) => writeLeftNote('solves', userId, note),
};

/** A practice attempt has its time's id: it is whose account has the time. */
const practiceLeft: LeftBehind<PracticeSolveRecord> = {
  how: 'bring',
  pick(userId) {
    const state = getPersistenceSnapshot();
    if (state.mode !== 'account' || state.userId !== userId) return null;
    const times = new Set<unknown>();
    for (const key of ['pll-app:algorithms:v1', 'pll-app:f2l-algorithms:v1', 'pll-app:oll-algorithms:v1']) {
      const algorithms = JSON.parse(readStoredValue(key) ?? '[]') as { times?: { id?: unknown }[] }[];
      for (const { times: list } of algorithms) if (Array.isArray(list)) for (const time of list) times.add(time?.id);
    }
    return ({ id }) => UUID.test(id) && times.has(id);
  },
  read: (userId) => readLeftNotes().practice?.[userId] ?? {},
  write: (userId, note) => writeLeftNote('practice', userId, note),
};

// Solves from a video on the device are always brought in, without asking:
// only a developer makes them, on their own device.
const videoMemory: SyncMemory<VideoSolveRecord> = {
  ...outboxMemory(VIDEO_OUTBOX_KEY, parseVideoSolve),
  importDecision: () => 'wanted',
  setImportDecision() {},
  importChosenAt: () => '9999-12-31',
};

// So the records icon shows at once, and stays when a load fails (hasSolves).
const hint: SolvesHint = {
  read(owner, event) {
    const seen = readJSON<Record<string, Record<string, unknown>>>(SEEN_KEY, {})[owner]?.[event];
    return typeof seen === 'boolean' ? seen : null;
  },
  write(owner, event, has) {
    const all = readJSON<Record<string, Record<string, boolean>>>(SEEN_KEY, {});
    all[owner] = { ...all[owner], [event]: has };
    writeJSON(SEEN_KEY, all);
  },
};

// --- The library, following sign-in and the connection

const online = () => typeof navigator === 'undefined' || navigator.onLine;
const library = createSolveLibrary({ device, account, memory, online, events: SOLVE_EVENTS, hint, left: solvesLeft });

const practiceAccount = accountSolves<PracticeSolveRecord>(parsePracticeSolve);
const practiceLibrary = createSolveLibrary<PracticeSolveRecord>({
  device: deviceSolves(parsePracticeSolve),
  account: practiceAccount && {
    ...practiceAccount,
    save: (userId, records) => {
      const kept = records.filter((r) => UUID.test(r.id));
      return kept.length > 0 ? practiceAccount.save(userId, kept) : Promise.resolve();
    },
  },
  memory: practiceMemory,
  online,
  events: PRACTICE_EVENTS,
  left: practiceLeft,
});

// Once the account has a solve from a video the device lets go of its copy:
// as they are always brought in, one deleted later would come back.
const videoDevice = deviceSolves(parseVideoSolve);
const videoAccount = accountSolves<VideoSolveRecord>(parseVideoSolve);
const videoLibrary = createSolveLibrary<VideoSolveRecord>({
  device: videoDevice,
  account: videoAccount && {
    ...videoAccount,
    async save(userId, records) {
      await videoAccount.save(userId, records);
      for (const { id } of records) void videoDevice?.remove(id).catch(() => {});
    },
  },
  memory: videoMemory,
  online,
  events: [VIDEO_EVENT],
});
const libraries = [library, practiceLibrary, videoLibrary];

const LOADING_SNAPSHOT: SolvesSnapshot = { status: 'loading', solves: [], where: 'device', unsaved: 0, failed: false, offer: 0, had: null };
const PRACTICE_LOADING: SolvesSnapshot<PracticeSolveRecord> = { ...LOADING_SNAPSHOT, solves: [] };
let started = false;
// Set by developer mode's reset: the solves no longer follow sign-in.
let halted = false;

/**
 * Whose solves are kept now. A solve page is open before the account has
 * loaded, so until then the session on this device says who is signed in.
 * Only that user's own session can send them.
 */
function solveSource(): SolveSource {
  const { mode, userId, error } = getPersistenceSnapshot();
  if (userId) return { kind: mode === 'account' ? 'account' : 'waiting', userId };
  const stored = storedUserId();
  if (stored) return { kind: 'waiting', userId: stored };
  if (mode === 'guest') return { kind: 'device' };
  return { kind: 'waiting', userId: error ? null : undefined };
}

function follow() {
  if (halted) return;
  const source = solveSource();
  library.setSource(source);
  videoLibrary.setSource(source);
  practiceLibrary.setSource(source);
  lookBackOnce();
}

/** Whose solves left behind were looked for since the page opened (or came back). */
let lookedFor: string | null = null;

/** Once the account has loaded, and the page is idle: nothing waits for it. */
function lookBackOnce() {
  const { mode, userId } = getPersistenceSnapshot();
  const next = mode === 'account' ? userId : null;
  if (next === lookedFor) return;
  lookedFor = next;
  if (next) whenIdle(() => { void library.lookBack(); void practiceLibrary.lookBack(); });
}

/** Run when the page is idle and nothing is being timed. */
function whenIdle(run: () => void) {
  const now = () => {
    if (!getTimerFocus()) { run(); return; }
    const stop = subscribeTimerFocus(() => { stop(); whenIdle(run); });
  };
  // Safari and the iOS app have no requestIdleCallback.
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(now, { timeout: 10_000 });
  else window.setTimeout(now, 2000);
}

function start() {
  if (started || typeof window === 'undefined') return;
  started = true;
  noteFirstRun();
  follow();
  subscribePersistence(follow);
  const resume = () => {
    library.resume();
    practiceLibrary.resume();
    videoLibrary.resume();
    // Looking back that failed is tried again too.
    lookedFor = null;
    if (!halted) lookBackOnce();
  };
  window.addEventListener('online', resume);
  // Back in the foreground (the iOS app reopened): a load that failed while away is tried again.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resume(); });
  // Changes the server does not have yet stay on this device; still, say so before leaving.
  const unsaved = () => libraries.some((each) => each.unsaved() > 0);
  window.addEventListener('beforeunload', (event) => {
    if (unsaved()) event.preventDefault();
  });
  addLeaveGuard(() => unsaved() || deviceWrites.held());
}

/** A library about to be changed: following, as nothing may have read a list yet, and up to date on who is signed in. */
function ready<L>(changed: L): L {
  start();
  follow();
  return changed;
}

export function getSolvesSnapshot(event: SolveEvent): SolvesSnapshot {
  start();
  return library.getSnapshot(event);
}

export const getSolvesServerSnapshot = () => LOADING_SNAPSHOT;
export const subscribeSolves = (listener: () => void) => library.subscribe(listener);

/** A practice's cube-timed attempts, newest first. */
export function getPracticeSolvesSnapshot(event: PracticeEvent): SolvesSnapshot<PracticeSolveRecord> {
  start();
  return practiceLibrary.getSnapshot(event);
}
export const getPracticeSolvesServerSnapshot = (): SolvesSnapshot<PracticeSolveRecord> => PRACTICE_LOADING;
export const subscribePracticeSolves = (listener: () => void) => practiceLibrary.subscribe(listener);
export const savePracticeSolve = (record: PracticeSolveRecord) => ready(practiceLibrary).save(record);
export const deletePracticeSolve = (event: PracticeEvent, id: string) => ready(practiceLibrary).remove(event, id);

/** The solves read from a video, newest first, as the screens read them. */
export function getVideoSolvesSnapshot(): readonly SolveRecord[] {
  start();
  const { solves } = videoLibrary.getSnapshot(VIDEO_EVENT);
  if (shownVideos.of !== solves) shownVideos = { of: solves, shown: solves.map(shownVideoSolve) };
  return shownVideos.shown;
}
let shownVideos: { of: readonly VideoSolveRecord[]; shown: readonly SolveRecord[] } = { of: [], shown: [] };
export const subscribeVideoSolves = (listener: () => void) => videoLibrary.subscribe(listener);

/** Resolves once this device has it: in the account's outbox, or in the database when signed out or the outbox has no room. */
async function saveVideoSolve(record: VideoSolveRecord): Promise<void> {
  await within(ready(videoLibrary).save(record));
  if (solveSource().kind === 'device') return;
  const waiting = Object.values(readJSON<Record<string, Outbox<unknown>>>(VIDEO_OUTBOX_KEY, {}));
  if (!waiting.some(({ upserts }) => record.id in upserts)) await within(videoDevice!.put(record));
}
async function deleteVideoSolve(id: string): Promise<void> {
  await ready(videoLibrary).remove(VIDEO_EVENT, id);
  await videoDevice?.remove(id);
}

/**
 * Keep a solve, or keep a change to one (a penalty); one read from a video
 * goes to its own kind. It shows at once. One of developer mode's sample
 * solves is turned away (its star and Delete are off on its page besides).
 */
export const saveSolve = (record: SolveRecord): Promise<void> => (
  isSampleId(record.id) ? Promise.resolve() : isVideoSolve(record) ? saveVideoSolve(keptVideoSolve(record)) : ready(library).save(record)
);
export const deleteSolve = (event: SolveEvent, record: Pick<SolveRecord, 'id' | 'videoFit'>): Promise<void> => (
  isSampleId(record.id) ? Promise.resolve() : isVideoSolve(record) ? deleteVideoSolve(record.id) : ready(library).remove(event, record.id)
);
export const importDeviceSolves = (event: SolveEvent) => library.importDevice(event);
export const declineSolveImport = (event: SolveEvent) => library.declineImport(event);
export const retrySolveSync = (event: SolveEvent) => library.retry(event);

/** What waits for an account that is gone: onto this device as a guest's, or dropped. */
export async function settleWaitingSolves(userId: string, how: 'keep' | 'drop'): Promise<void> {
  const settle = async <R extends LibraryRecord>(waiting: Pick<SyncMemory<R>, 'readOutbox' | 'writeOutbox'>, to: DeviceSolves<R> | null) => {
    if (how === 'keep' && to) for (const record of Object.values(waiting.readOutbox(userId).upserts)) await to.put(record);
    waiting.writeOutbox(userId, EMPTY_OUTBOX);
  };
  await settle(memory, device);
  await settle(practiceMemory, deviceSolves(parsePracticeSolve));
  await settle(videoMemory, videoDevice);
}

/** After a failed reset: the solves follow sign-in again. */
export function resumeSolveSync() {
  halted = false;
  follow();
}

/**
 * Developer mode's reset: stop sending solves to the account, delete every
 * solve it has (through delete_solves, a batch at a time) and forget its
 * outbox here. On failure the solves follow sign-in again; on success they
 * stay stopped (resumeSolveSync), as the page loads again next.
 */
export async function deleteAccountSolves(userId: string): Promise<void> {
  if (!account) return;
  halted = true;
  try {
    await Promise.all(libraries.map((each) => each.halt()));
    const client = getSupabase()!;
    for (;;) {
      const { data, error, status } = await client.from('solves').select('id').eq('user_id', userId).limit(500);
      if (error) throw Object.assign(error, { status });
      const ids = (data ?? []).map((row) => (row as { id: string }).id);
      if (ids.length === 0) break;
      await account.remove(userId, ids);
    }
    memory.writeOutbox(userId, EMPTY_OUTBOX);
    practiceMemory.writeOutbox(userId, EMPTY_OUTBOX);
    videoMemory.writeOutbox(userId, EMPTY_OUTBOX);
  } catch (error) {
    resumeSolveSync();
    throw error;
  }
}
