import { DATA_KEYS, type AccountData, parseAccountData } from '@/lib/account-data';
import { deviceCopies, isSameCopy, waits, type AccountCopy, type CopyStore } from '@/lib/account-copy';
import { differs, intoGuest, mergeAccountData, onlyChanges, writeKey } from '@/lib/account-merge';
import { readGuestValue, writeGuestValue } from '@/lib/guest-storage';
import { rememberSolveImport } from '@/lib/solve/solve-import';
import { noteChoice, openChoice } from '@/lib/account-choice';
import { getTimerFocus, subscribeTimerFocus } from '@/lib/timer-focus';

// Where the stored values live: a guest's on the device (guest-storage.ts), a
// signed-in user's in their account. The account's are in memory while the
// app is open, sent to the server in the background, and copied to this
// device under the user's id (account-copy.ts), so the app opens as theirs
// without waiting for the session or the server, and what is done without a
// connection waits there and is sent later. The rules, and how two devices'
// changes are merged, are in docs/accounts.md.
//
// `choice` is a new account that has no data on the server yet: whether to
// take this device's data in or start fresh is still to be chosen. Until then
// the app works on the device's data, as signed out.

export type PersistenceState = {
  mode: 'boot' | 'guest' | 'loading' | 'choice' | 'account';
  userId: string | null;
  email: string | null;
  online: boolean;
  saving: boolean;
  /** Something the server does not have yet. */
  dirty: boolean;
  /** The account's changes are kept on this device; without it they are in this page only. */
  kept: boolean;
  /** Not kept because storage that did work stopped answering: tried again, and until then this page holds them. */
  stuck: boolean;
  /** Reload server data was pressed and has not ended. */
  refreshing: boolean;
  /** Saves have failed several times in a row; they are still being retried. */
  stalled: boolean;
  error: 'load' | 'session' | 'local' | null;
  generation: number;
};
export interface AccountRow { data: AccountData; revision: number; savedAt?: string | null }
export interface AccountBackend {
  load: (userId: string) => Promise<AccountRow | null>;
  save: (data: AccountData, revision: number, writeId: string, expectedUserId: string) => Promise<number>;
  /** The row's revision alone, null when there is no row. */
  revision?: (userId: string) => Promise<number | null>;
  /** Whether the server says this user no longer exists. */
  gone?: (userId: string) => Promise<boolean>;
  /** Whether this device holds nothing a new account would take in: then how to start is not asked. */
  nothingHere?: () => Promise<boolean>;
  /** Called once it does, or this device no longer has the user's session. */
  ended?: (userId: string, why: 'gone' | 'signed-out') => void;
  /** Whether this device still has the user's session (another tab may have signed out). */
  signedIn?: (userId: string) => boolean;
}
const configured = !!(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
const initial: PersistenceState = {
  mode: configured || process.env.NEXT_PUBLIC_NATIVE_APP === '1' ? 'boot' : 'guest', userId: null, email: null, online: true,
  saving: false, dirty: false, kept: true, stuck: false, refreshing: false, stalled: false, error: null, generation: 0,
};
let state = initial;

/** The account's data here, the server's version it began from, and what was sent without an answer yet. */
type Versions = Pick<AccountCopy, 'data' | 'base' | 'revision' | 'sent'>;
const nothing = (): Versions => ({ data: {}, base: {}, revision: 0, sent: null });
let own = nothing();
/** What the screens show while changes from elsewhere are held back (holdAccountChanges); else `own.data`. */
let view: AccountData | null = null;
let holds = 0;
let backend: AccountBackend | null = null;
/** The user's session is good, as far as is known: something can be sent. */
let session = false;
/** The server's version was seen since the page opened. */
let seen = false;

// Saves happen in the background and say nothing. A failed one is tried
// again by itself, after a wait that grows to a minute; only after a few
// failures in a row does the page say the account is not saved yet.
const RETRY_MS = [2000, 5000, 15000, 30000, 60000];
const waitAfter = (failed: number) => RETRY_MS[Math.min(failed, RETRY_MS.length) - 1];
const STALLED_AFTER = 3;
let failures = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
function stopRetrying() {
  if (retryTimer !== null) clearTimeout(retryTimer);
  retryTimer = null;
  failures = 0;
}
/** Try to load or save again later; the wait grows with each failure. */
function retryLater() {
  failures++;
  if (retryTimer !== null) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void catchUp();
  }, waitAfter(failures));
}

// The server never waits for this device: storage may answer late or never
// (indexed-db.ts), and a lock may be held by a page that is stuck. They get a
// moment, which spares a download or a conflict when all is well; what they
// say later is merged in as another tab's would be.
const MOMENT_MS = 150;
/** Storage silent for this long is not keeping anything for now. */
const SILENT_MS = 2000;
/** Settles with `work`, however it ends, or after `ms`. */
function soon(work: Promise<unknown> | null | undefined, ms = MOMENT_MS): Promise<void> {
  if (!work) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    const over = () => { clearTimeout(timer); resolve(); };
    work.then(over, over);
  });
}

const listeners = new Set<() => void>();
const dataListeners = new Set<() => void>();
function update(patch: Partial<PersistenceState>) {
  state = { ...state, ...patch };
  if (patch.mode === 'choice') noteChoice(state.userId);
  else if (patch.mode === 'account' || patch.mode === 'guest') noteChoice(null);
  listeners.forEach((listener) => listener());
}
function invalidate() { dataListeners.forEach((listener) => listener()); }
export const getPersistenceSnapshot = () => state;
export const getPersistenceServerSnapshot = () => initial;
export function subscribePersistence(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function subscribeData(listener: () => void) {
  dataListeners.add(listener);
  return () => { dataListeners.delete(listener); };
}
/** The app works on this device's own data: signed out, or a new account's start is not chosen yet. */
const onDevice = (now: PersistenceState) => now.mode === 'guest' || now.mode === 'choice';
/** What is read is somebody's data, not a stand-in until it is there. */
export const isDataLoaded = (now: Pick<PersistenceState, 'mode'>) => now.mode === 'guest' || now.mode === 'choice' || now.mode === 'account';
/** An account's data can be changed without a connection when the changes are kept on this device. */
export const isWritable = (now: PersistenceState) => onDevice(now) || (now.mode === 'account' && !now.error && (now.online || now.kept || now.stuck));
export const canWriteData = () => isWritable(state);
export function readStoredValue(key: string): string | null {
  if (typeof window === 'undefined') return null;
  if (onDevice(state)) return readGuestValue(key);
  // While it loads there may be changes waiting, but not the data they belong to.
  if (state.mode !== 'account') return null;
  return (view ?? own.data)[key] ?? null;
}
export function writeStoredValue(key: string, value: string) {
  if (!canWriteData()) throw new Error('Storage is read-only');
  if (onDevice(state)) {
    try {
      const generation = state.generation;
      const write = writeGuestValue(key, value);
      if (write) {
        void write.then(() => {
          if (state.generation === generation && state.error === 'local') update({ error: null });
        }).catch(() => {
          if (state.generation === generation && onDevice(state)) update({ error: 'local' });
        });
      } else if (state.error === 'local') update({ error: null });
    }
    catch (error) { update({ error: 'local' }); throw error; }
  } else {
    const now = new Date().toISOString();
    if (view) {
      // What is held back is not on screen: this change goes onto it as another device's would.
      const before = view;
      view = writeKey(view, key, value, now);
      own = { ...own, data: mergeAccountData({ base: before, mine: view, theirs: own.data }) };
    } else own = { ...own, data: writeKey(own.data, key, value, now) };
    // Not when it puts back what was changed before it was sent.
    update({ dirty: isDirty() });
    // Batch all synchronous mutations (including first-visit presets).
    queueMicrotask(() => { void keep(); void flushAccount(); });
  }
}
/** The account's data changed from elsewhere: another device, or another tab. */
function take(data: AccountData) {
  if (!differs(data, own.data)) return;
  if (holds > 0 && !view && state.mode === 'account') view = own.data;
  own = { ...own, data };
  if (!view) invalidate();
}
const isDirty = () => waits(own);
/**
 * While a practice or a solve is on screen, what comes from elsewhere is sent
 * and kept as usual but not shown, so nothing under way changes: the case,
 * the cube's colours, the times it is compared with. Returns the release.
 */
export function holdAccountChanges(): () => void {
  holds++;
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    holds--;
    // After the screen that held them is gone.
    queueMicrotask(() => {
      if (holds > 0 || !view) return;
      const shown = view;
      view = null;
      if (differs(shown, own.data)) invalidate();
    });
  };
}

// --- The copy on this device

let copies: CopyStore | null = null;
/** What the device holds, as this tab last wrote or read it. */
let stored: AccountCopy | null = null;
let keeping: Promise<void> | null = null;
let keepAgain = false;
/** The copy is not written: developer mode's reset, or a later version's copy is there. */
let copyStopped = false;
/** What the device holds of this user is known. Until then there may be a copy, with changes waiting. */
let copyKnown = false;
/** Storage answered since the page opened. */
let answered = false;
/** Writes that ended without an answer: any of them may be there all the same, now or later. */
let doubtful: AccountCopy[] = [];
let keepFailures = 0;
let keepTimer: ReturnType<typeof setTimeout> | null = null;
/** Storage failed or is silent: say truly that nothing is kept for now. */
function notKept(error?: unknown) {
  const refused = error instanceof DOMException && ['QuotaExceededError', 'SecurityError'].includes(error.name);
  const stuck = answered && !refused;
  if (state.kept || state.stuck !== stuck) update({ kept: false, stuck });
}
/** Try to read or write the copy again; the wait grows with each failure. */
function keepLater() {
  if (keepTimer !== null || copyStopped || !copies) return;
  keepTimer = setTimeout(() => {
    keepTimer = null;
    if (state.mode === 'account') void keep();
    else if (!copyKnown) void readCopy();
  }, waitAfter(++keepFailures));
}
function forgetCopy() {
  if (keepTimer !== null) clearTimeout(keepTimer);
  keepTimer = null;
  keepFailures = 0;
  stored = null;
  doubtful = [];
  copyStopped = copyKnown = false;
}
/**
 * What `there` and this tab last had in common: a write of this tab, or what
 * it last saw, that `there` is or grew from. None when the copy was removed
 * and made anew, or left with the changes only: what it lacks was not taken back.
 */
const commonWith = (there: AccountCopy, tried: readonly AccountCopy[], last: AccountCopy | null) =>
  (there.left ? null : [...tried, last].find((copy) => copy && there.marks.includes(copy.marks[0])) ?? null);

/** The real one unless a check brings its own; set before anything is opened. */
export function setCopies(store: CopyStore | null) {
  copies = store;
  store?.listen((userId) => { if (userId === state.userId) void hear(); });
}
let copiesReady = false;
function startCopies() {
  if (copiesReady) return;
  copiesReady = true;
  if (!copies) setCopies(deviceCopies());
}

/**
 * The server's version when it was put back by hand to before the one known
 * here: what it lacks of that was not deleted, so both together.
 */
const putBack = (known: AccountData, theirs: AccountData) => mergeAccountData({ base: {}, mine: known, theirs });

/** Changes made on another version of the server's, on `latest` instead. */
function onto(latest: Versions, versions: Versions, left = false, before: AccountData | null = null): AccountData {
  if (versions.revision === latest.revision && !left) return versions.data;
  const theirs = versions.revision > latest.revision && !left ? putBack(versions.base, latest.base) : latest.base;
  return mergeAccountData({ base: versions.base, mine: versions.data, theirs, sent: versions.sent?.data, before });
}
/**
 * Two tabs' versions of one user's data as one, `theirs` being what the
 * device holds and `common` what it held when this tab last looked. All are
 * brought onto the later server version first: what one tab deleted of it
 * would otherwise look like something the other had made.
 */
function join(mine: Versions, theirs: AccountCopy, common: AccountCopy | null): Versions {
  // One below what both had went on from a row that was put back: that is the later one.
  const [mineBack, theirsBack] = [mine, theirs].map(({ revision }) => !!common && revision < common.revision);
  const later = mineBack === theirsBack ? theirs.revision > mine.revision : theirsBack;
  const latest = later && !theirs.left ? theirs : mine;
  const data = mergeAccountData({
    base: common ? onto(latest, common, common.left) : latest.base,
    // What the other tab sent of what both had, and this one took back, is not news from the server.
    mine: onto(latest, mine, false, common?.data),
    theirs: onto(latest, theirs, theirs.left, common?.data),
  });
  if (latest === theirs) return { data, base: theirs.base, revision: theirs.revision, sent: theirs.sent };
  // One unanswered save is remembered between the tabs: that of the one sending now, else what is kept.
  const other = theirs.revision === mine.revision && !theirs.left ? theirs.sent : null;
  return { ...mine, data, sent: state.saving ? mine.sent ?? other : other ?? mine.sent };
}

function copyOf(versions: Versions, previous: AccountCopy | null, userId: string, left = false): AccountCopy {
  return { ...versions, userId, email: state.userId === userId ? state.email : previous?.email ?? null, left,
    // By the clock too: higher than any before it, also after the copy was removed.
    seq: Math.max((previous?.seq ?? 0) + 1, Date.now()), marks: [crypto.randomUUID(), ...(previous?.marks ?? [])].slice(0, 32) };
}
/** Not while a write is in doubt: the device may have that one, with what was taken back since. */
const holdsAll = () => !!stored && !stored.left && doubtful.length === 0 && !differs(stored.data, own.data);
/** Whether the device has everything this tab knows; of two tabs' unanswered saves, one is enough. */
const isKept = () => holdsAll() && !differs(stored!.base, own.base) && stored!.revision === own.revision && !!stored!.sent === !!own.sent;

/** Bring the copy on this device up to date; one write at a time, and nothing waits for it. */
function keep(): Promise<void> {
  if (!copies || copyStopped || !state.userId || state.mode !== 'account') return Promise.resolve();
  if (keeping) { keepAgain = true; return keeping; }
  const run = async () => {
    do {
      keepAgain = false;
      await keepOnce(copies!, state.userId!);
    } while (keepAgain && state.mode === 'account' && !copyStopped);
  };
  keeping = run().finally(() => { keeping = null; });
  return keeping;
}
async function keepOnce(store: CopyStore, userId: string) {
  const generation = state.generation;
  let joined = false;
  const silent = setTimeout(() => { if (generation === state.generation) notKept(); }, SILENT_MS);
  try {
    while (!isKept()) {
      const next = copyOf(own, stored, userId);
      doubtful = [next, ...doubtful].slice(0, 8);
      const result = await store.write(next, stored);
      if (generation !== state.generation) return;
      answered = copyKnown = true;
      if (result === true) {
        stored = next;
        doubtful = [];
        store.announce(userId);
      } else if (result === 'newer') {
        copyStopped = true;
        update({ kept: false, stuck: false });
        return;
      } else if (result === null) {
        // Removed: signed out in another tab, or the browser cleared it.
        if (signedOut(userId)) return;
        stored = null;
        doubtful = [];
      } else {
        // Another tab's, a copy that could not be read before, or a write of this tab that was given up.
        if (result.left && signedOut(userId)) return;
        adopt(result);
        joined = true;
      }
    }
    keepFailures = 0;
    if (!state.kept || state.stuck) update({ kept: true, stuck: false });
  } catch (error) {
    // Until it can be written the page itself holds the changes, as before there was a copy.
    if (generation === state.generation) { notKept(error); keepLater(); void dropOld(store, userId); }
  } finally { clearTimeout(silent); }
  if (joined && generation === state.generation) void flushAccount();
}
/**
 * The copy cannot be brought up to date and the server has everything: an
 * old one would bring back what was deleted since. Only one this tab knows.
 */
async function dropOld(store: CopyStore, userId: string) {
  const known = stored;
  if (!known || isDirty() || state.mode !== 'account') return;
  try {
    await store.remove(userId, true, known);
    if (stored === known) stored = null;
  } catch { /* Tried again with the next write. */ }
}
/** Signed out in another tab, which without a connection only the copy tells: this one ends too, and writes nothing back. */
function signedOut(userId: string): boolean {
  if (backend?.signedIn?.(userId) !== false) return false;
  backend.ended?.(userId, 'signed-out');
  return true;
}
/** The device's version taken in. */
function adopt(theirs: AccountCopy) {
  // A write of this tab without an answer was made after all: nothing in it is news.
  if (!doubtful.some((copy) => isSameCopy(copy, theirs))) {
    const next = join(own, theirs, commonWith(theirs, doubtful, stored));
    take(next.data);
    own = next;
  }
  stored = theirs;
  doubtful = [];
  const dirty = isDirty();
  if (dirty !== state.dirty) update({ dirty });
}
/** Another tab wrote the copy. */
async function hear() {
  if (state.mode === 'choice') return lookForStart();
  if (!copies || copyStopped || state.mode !== 'account' || !state.userId) return;
  const { generation, userId } = state;
  try {
    await keeping;
    const seq = await copies.seq(userId);
    if (generation !== state.generation || seq === (stored?.seq ?? 0)) return;
    const there = await copies.read(userId);
    if (generation !== state.generation || keeping) return;
    answered = true;
    if ((!there || (there !== 'newer' && there.left)) && signedOut(userId)) return;
    if (there && there !== 'newer' && !there.left && there.seq > (stored?.seq ?? 0)) adopt(there);
    await keep();
    void flushAccount();
  } catch { /* The next write finds it. */ }
}
/**
 * The user is no longer signed in here: their copy goes, but for the changes
 * the server does not have. Resolves whether any wait.
 */
async function leaveCopy(userId: string, mine: Versions | null, common: AccountCopy | null, tried: readonly AccountCopy[] = [], everything = false): Promise<boolean> {
  const store = copies;
  if (!store) return false;
  for (let tries = 0; tries < 5; tries++) {
    if (everything) { await store.remove(userId, true); return false; }
    const there = await store.read(userId);
    if (there === 'newer') { await store.remove(userId); return true; }
    if (!mine && (!there || there.left)) return !!there && waits(there);
    const last = !mine ? there! : there && !(common && isSameCopy(there, common)) ? join(mine, there, commonWith(there, tried, common)) : mine;
    if (!waits(last)) {
      // Only the copy that was read: another tab may have kept something since.
      if (there) {
        await store.remove(userId, false, there);
        if (await store.read(userId)) continue;
      }
      store.announce(userId);
      return false;
    }
    const [base, data, sent] = onlyChanges(last.base, last.data, last.sent?.data ?? null);
    const next = copyOf({ base: base!, data: data!, revision: last.revision, sent: last.sent && { ...last.sent, data: sent! } }, there, userId, true);
    if (await store.write({ ...next, email: next.email ?? there?.email ?? null }, there) === true) { store.announce(userId); return true; }
  }
  return true;
}
let leaving: Promise<boolean> = Promise.resolve(false);
/** Accounts just left whose changes only this page has, until they are written. */
let unwritten = 0;
/** Forget the account in memory, and leave only what waits on the device. */
function leave(everything = false) {
  const { userId, mode } = state;
  const [mine, common, writing, tried] = [own, stored, keeping, doubtful];
  // Nothing of its own yet when the copy was not read, or only the changes were there.
  const known = mode === 'account' ? mine : null;
  const inPageOnly = known !== null && !everything && onlyHere();
  own = nothing();
  brought = null;
  view = null;
  forgetCopy();
  backend = null;
  session = false;
  seen = false;
  loadSequence++;
  // The load under way is nobody's now, and does not say when it ends.
  pulling = false;
  stopRetrying();
  if (!userId) return;
  if (inPageOnly) unwritten++;
  leaving = (async () => {
    await writing?.catch(() => {});
    for (let failed = 0; ; ) {
      try {
        const left = await leaveCopy(userId, known, common, tried, everything);
        // Signed in again before this could be written: what waits is in the copy now, to be found there.
        if (failed > 0 && state.userId === userId) { stored = null; void keep(); }
        return left;
      } catch {
        // Storage does not answer; tidyCopies does the rest when the app next opens.
        if (++failed > RETRY_MS.length) return known !== null && waits(known);
        await new Promise((resolve) => { setTimeout(resolve, waitAfter(failed)); });
      }
    }
  })().finally(() => { if (inPageOnly) unwritten--; });
}
/** Whether changes of the account just left wait on this device. */
export const changesLeft = () => leaving;
/** Copies of users who are not signed in here (a session that went without a word) keep only what waits. */
export async function tidyCopies(signedIn: string | null) {
  startCopies();
  try {
    for (const { userId, left } of await copies?.users() ?? []) if (userId !== signedIn && userId !== state.userId && !left) await leaveCopy(userId, null, null);
  } catch { /* Tried again when the app next opens. */ }
}
/** Users not signed in here whose changes wait on this device. */
export async function waitingUsers(): Promise<{ userId: string; email: string | null }[]> {
  startCopies();
  const here = state.mode === 'account' || state.mode === 'loading' || state.mode === 'choice' ? state.userId : null;
  try { return (await copies?.users() ?? []).filter(({ left, userId }) => left && userId !== here); } catch { return []; }
}
/**
 * Changes waiting for an account that is gone: into the guest's data on this
 * device, or dropped. Rejects, with them still waiting, when they could not
 * be written.
 */
export async function settleWaiting(userId: string, how: 'keep' | 'drop') {
  startCopies();
  const copy = await copies?.read(userId);
  if (how === 'keep' && copy && copy !== 'newer') {
    const guest: AccountData = {};
    for (const key of DATA_KEYS) { const value = readGuestValue(key); if (value !== null) guest[key] = value; }
    const merged = intoGuest(copy.base, copy.data, guest);
    for (const [key, value] of Object.entries(merged)) if (guest[key] !== value) await writeGuestValue(key, value);
  }
  await copies?.remove(userId, true);
  notifyGuestStorageChanged();
}

// --- Who is signed in

export function activateGuestStorage() {
  leave();
  update({ mode: 'guest', userId: null, email: null, dirty: false, saving: false, stalled: false, refreshing: false, kept: true, stuck: false, error: null,
    generation: state.generation + 1 });
  invalidate();
}
export function reportGuestStorageError() { update({ mode: 'boot', error: 'local' }); }
export function lockSession() {
  leave();
  update({ mode: 'boot', error: 'session', dirty: false, saving: false, stalled: false, refreshing: false, kept: true, stuck: false,
    generation: state.generation + 1 });
  invalidate();
}
/** The account was deleted from here: nothing of it stays, not even what waits. */
export function forgetAccount() {
  leave(true);
  update({ mode: 'loading', generation: state.generation + 1, dirty: false, saving: false, error: null });
  invalidate();
  // Storage that does not answer is tried again meanwhile.
  return soon(leaving, SILENT_MS);
}

let opening: { userId: string; done: Promise<void> } | null = null;
/**
 * The user this device has a session of, before the session is checked: their
 * copy is shown at once. Without one, the account waits for the server.
 */
export function openAccount(userId: string, email: string | null, remote: AccountBackend): Promise<void> {
  if (state.userId === userId && state.mode !== 'boot' && state.mode !== 'guest' && opening?.userId === userId) return opening.done;
  leave();
  backend = remote;
  update({ mode: 'loading', userId, email, dirty: false, saving: false, stalled: false, refreshing: false, kept: true, stuck: false, error: null,
    generation: state.generation + 1 });
  invalidate();
  const done = readCopy();
  opening = { userId, done };
  return done;
}
/** Find out what this device holds of the user. It may come after the server's answer, then it is merged with that. */
async function readCopy(): Promise<void> {
  const { generation, userId } = state;
  const still = () => generation === state.generation;
  startCopies();
  // Nothing to show and no way to get it: said, and tried again when back online.
  const without = () => { if (!state.online) notLoaded(); };
  if (!copies) { copyKnown = true; update({ kept: false }); without(); return; }
  const silent = setTimeout(() => { if (still()) { notKept(); without(); } }, SILENT_MS);
  try {
    // Theirs may still be on its way out (signed out and in again at once).
    await leaving;
    if (!still()) return;
    const copy = await copies.read(userId!);
    if (!still()) return;
    answered = copyKnown = true;
    if (copy === 'newer') { copyStopped = true; update({ kept: false, stuck: false }); }
    else {
      if (!state.kept) { keepFailures = 0; update({ kept: true, stuck: false }); }
      if (copy && state.mode === 'choice' && !state.saving) {
        // Not a new account: the answer that there is none was for another user's session.
        seen = false;
        update({ mode: 'loading' });
      }
      if (copy && state.mode === 'loading') {
        const { data, base, revision, sent } = copy;
        own = { data, base, revision, sent };
        stored = copy;
        if (!copy.left) {
          update({ mode: 'account', email: state.email ?? copy.email, dirty: isDirty(), error: null });
          invalidate();
        }
      } else if (copy && copy.seq > (stored?.seq ?? 0)) adopt(copy);
    }
    without();
    if (state.mode === 'account') void keep();
    void catchUp();
  } catch (error) {
    // Not "no copy": a write finds it too, and only what is there by then is written over.
    if (still()) { notKept(error); without(); keepLater(); }
  } finally { clearTimeout(silent); }
}
/** The user's session is good: load their data, or bring the copy shown up to date and send what waits. */
export async function activateAccountStorage(userId: string, email: string | null, remote: AccountBackend) {
  const opened = openAccount(userId, email, remote);
  session = true;
  moment = soon(opened);
  if (email && email !== state.email) update({ email });
  await catchUp();
}
/** The session could not be renewed for lack of an answer: still theirs, and nothing is sent until it is. */
export function sessionUnanswered() {
  session = false;
  const { generation } = state;
  void soon(opening?.done, SILENT_MS).then(() => {
    if (generation === state.generation && !session) notLoaded();
  });
}
/** The copy's moment to come before the server is asked, from when the session was found good. */
let moment: Promise<void> = Promise.resolve();
/** Load what is not loaded, see what changed since the copy, and send what waits. */
async function catchUp() {
  // Whoever asks: the app's native side says that there is a connection just as the session comes.
  if (session && !copyKnown) {
    const { generation } = state;
    await moment;
    if (generation !== state.generation) return;
  }
  // Not reached: what waits would not be either.
  if (!seen && !await pull()) return;
  await flushAccount();
}

/**
 * No answer from the server to what the account has. One whose start was not
 * chosen when last seen here goes on with this device's data, as it was left;
 * asked again once there is an answer. Of any other, the page says so.
 */
function notLoaded() {
  if (state.mode !== 'loading') return;
  if (openChoice() !== state.userId || own.revision > 0 || waits(own)) { update({ error: 'load' }); return; }
  update({ mode: 'choice', error: null });
  invalidate();
}

let loadSequence = 0;
let pulling = false;
/** The server's version, merged with what is here; whether it was reached. */
async function pull(anew = false): Promise<boolean> {
  // Chosen here, and on its way to the server.
  if (state.mode === 'choice' && state.dirty) return true;
  if (!backend || !state.userId || !session || !state.online || (pulling && !anew)) return false;
  const current = ++loadSequence;
  const { generation, userId } = state;
  const remote = backend;
  const still = () => generation === state.generation && current === loadSequence;
  const asked = own.revision;
  pulling = true;
  try {
    const row = own.revision > 0 && state.mode === 'account' && remote.revision && await remote.revision(userId) === own.revision
      ? 'same' as const : await remote.load(userId);
    if (!still()) return false;
    if (row === null && (own.revision > 0 || waits(own) || !copyKnown) && await remote.gone?.(userId)) {
      if (still()) remote.ended?.(userId, 'gone');
      return false;
    }
    if (!still()) return false;
    // Only before anything of this device's is shown.
    if (row === null && state.mode === 'loading' && !waits(own) && await nothingHere(remote) && still()) {
      const started = await startEmpty(remote, userId!, still);
      if (started) return started === 'elsewhere' ? await pull(true) : true;
    }
    if (!still()) return false;
    if (row && state.mode === 'choice' && getTimerFocus()) { afterTimer(); return true; }
    if (row !== 'same' && !receive(row, asked) && state.mode === 'loading') throw new Error('An older version was loaded');
    seen = true;
    failures = 0;
    // Changes that waited for a row that is gone begin a new one: nothing to choose.
    if (row === null && state.mode !== 'account' && !waits(own)) {
      if (state.mode !== 'choice') {
        update({ mode: 'choice', dirty: false, stalled: false, error: null });
        invalidate();
      }
    }
    else if (state.mode !== 'account' || state.error) {
      update({ mode: 'account', dirty: isDirty(), stalled: false, error: null });
      invalidate();
    }
    // The first copy is the whole document: written once the page has drawn.
    if (row !== 'same') setTimeout(() => { void keep(); }, stored ? 0 : 300);
    return true;
  } catch {
    if (!still()) return false;
    notLoaded();
    retryLater();
    return false;
  } finally { if (current === loadSequence) pulling = false; }
}
/**
 * The server's version is the one to go on from; what is only here stays a
 * change to it. Not one from before what a save has reached since it was
 * asked for: what was saved in between would look deleted. One below `asked`,
 * the revision known here when it was asked for, was put back by hand (or
 * the row deleted, which counts as revision 0): gone on from too, with
 * everything here. Returns whether it was taken.
 */
function receive(row: AccountRow | null, asked: number): boolean {
  const revision = row?.revision ?? 0;
  const back = revision < asked && own.revision >= asked;
  if (!back && revision < own.revision) return false;
  // No row is also the answer when the session in this browser is another user's by now.
  if (back && !row && !(state.userId && backend?.signedIn?.(state.userId))) throw new Error('No account data');
  if (row || back) {
    const base = row ? parseAccountData(row.data) : {};
    // What the copy had and is taken back here since, another tab may have sent.
    const before = stored && !stored.left && differs(stored.data, own.data) ? stored.data : null;
    const theirs = back ? putBack(own.base, base) : base;
    const data = mergeAccountData({ base: own.base, mine: own.data, theirs, sent: own.sent?.data, before, theirsAt: row?.savedAt });
    // While loading nothing is shown yet, and what is told is told once it is.
    if (state.mode === 'account') take(data);
    own = { data, base, revision, sent: null };
  } else own = { ...own, sent: null };
  const dirty = isDirty();
  if (dirty !== state.dirty) update({ dirty });
  return true;
}
/** Reload server data, and Retry after a failed load. */
export async function reloadAccount() {
  if (!backend || !state.userId || state.saving) return;
  const { generation } = state;
  if (state.mode !== 'account') update({ error: null });
  update({ refreshing: true });
  if (session && state.online) await pull(true);
  else notLoaded();
  if (generation !== state.generation) return;
  update({ refreshing: false });
  await flushAccount();
}
/** A new account may have been started in another tab or on another device since this one asked. */
export async function lookForStart() {
  if (state.mode !== 'choice' || state.dirty) return;
  seen = false;
  await catchUp();
}
let waitingForTimer = false;
/** The page is not changed under a running timer: looked at again once it stops. */
function afterTimer() {
  if (waitingForTimer) return;
  waitingForTimer = true;
  const stop = subscribeTimerFocus(() => {
    if (getTimerFocus()) return;
    stop();
    waitingForTimer = false;
    // After what was timed is recorded, so it stays with the data it was begun on.
    setTimeout(() => { void lookForStart(); }, 0);
  });
}

/** In doubt, or without an answer in time, there may be something. */
async function nothingHere(remote: AccountBackend): Promise<boolean> {
  let nothing = false;
  await soon(remote.nothingHere?.().then((answer) => { nothing = answer; }), SILENT_MS);
  return nothing;
}
/**
 * A new account on a device with nothing to bring in: started as "Start
 * fresh" would, without the question. Not saved, for whatever reason, the
 * choice is asked as ever. The solves' own choice stays open: what is timed
 * here signed out later is still offered.
 */
async function startEmpty(remote: AccountBackend, userId: string, still: () => boolean): Promise<false | 'here' | 'elsewhere'> {
  let revision: number;
  try { revision = await remote.save({}, 0, crypto.randomUUID(), userId); }
  catch (error) {
    // Begun in another tab or on another device this very moment.
    return still() && typeof error === 'object' && error !== null && 'code' in error && error.code === 'PT409' ? 'elsewhere' : false;
  }
  if (!still()) return false;
  own = { data: {}, base: {}, revision, sent: null };
  seen = true;
  failures = 0;
  update({ mode: 'account', dirty: false, stalled: false, error: null });
  invalidate();
  setTimeout(() => { void keep(); }, 0);
  return 'here';
}

/** This device's own data, as an account takes it in. */
export function guestData(): AccountData {
  const data: AccountData = {};
  for (const key of DATA_KEYS) {
    const value = readGuestValue(key);
    if (value !== null) data[key] = value;
  }
  return data;
}
/** The device's data as it was sent with a new account's start, until the server has it. */
let brought: AccountData | null = null;
/** A new account is started: what was done on the device while that was on its way comes along too. */
function begun() {
  const before = brought;
  brought = null;
  if (!before || !state.userId) return;
  rememberSolveImport(state.userId, 'wanted');
  try { own = { ...own, data: mergeAccountData({ base: before, mine: guestData(), theirs: own.data }) }; }
  catch { /* It stays on the device. */ }
}
export async function initializeAccount(importGuest: boolean) {
  if (state.mode !== 'choice' || !state.online || state.saving) return;
  let imported: AccountData = {};
  if (importGuest) {
    try { imported = guestData(); }
    catch { update({ error: 'local' }); return; }
  }
  brought = importGuest ? imported : null;
  // An answer on its way to whether it was started elsewhere: the save finds that out now.
  loadSequence++;
  pulling = false;
  // Solves live outside this document; the same choice brings them in (solve-library.ts).
  if (state.userId) rememberSolveImport(state.userId, importGuest ? 'wanted' : 'declined');
  own = { data: imported, base: {}, revision: 0, sent: null };
  update({ dirty: true, error: null });
  await flushAccount();
}

let patient = true;
/** One tab sends at a time, when the lock can be had in a moment; else the server's revision decides. */
async function alone(userId: string, work: () => Promise<void>) {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks || !copies) return work();
  let working: Promise<void> | null = null;
  const begin = () => (working ??= work());
  const given = new AbortController();
  let granted = false;
  const asked = new Promise<void>((resolve) => {
    // Held until the work is over, also when it began without waiting for it.
    const hold = (lock: unknown) => { granted = lock !== null; resolve(); return begin(); };
    const name = `cfop-account-save:${userId}`;
    (patient ? locks.request(name, { signal: given.signal }, hold) : locks.request(name, { ifAvailable: true }, hold)).catch(() => { resolve(); });
  });
  await soon(asked, LOCK_MS);
  // One that a stuck page holds is waited for once, not at every save.
  patient = granted;
  if (!working) given.abort();
  await begin();
}
/** Longer than a moment: another tab's save is likely over by then, and sending beside it would meet a conflict. */
const LOCK_MS = 500;
/** What another tab wrote last, if storage says so in a moment: sent together, and no conflict. */
async function hearNow(userId: string) {
  if (!copies || !stored || !state.kept || keeping) return;
  const { generation } = state;
  const asking = (async () => {
    if (await copies!.seq(userId) === stored?.seq) return;
    const there = await copies!.read(userId);
    if (generation === state.generation && !keeping && there && there !== 'newer' && !there.left && there.seq > (stored?.seq ?? 0)) adopt(there);
  })();
  await soon(asking);
}
export async function flushAccount() {
  const choosing = state.mode === 'choice';
  const waiting = () => isDirty() || (choosing && state.mode === 'choice' && state.dirty);
  if (!backend || !session || !state.userId || !state.online || state.saving || state.error || (state.mode !== 'account' && !choosing) || !waiting()) return;
  if (retryTimer !== null) clearTimeout(retryTimer);
  retryTimer = null;
  const { generation, userId } = state;
  const remote = backend;
  const still = () => generation === state.generation;
  update({ saving: true });
  let failed = false;
  await alone(userId, async () => {
    if (!still()) return;
    await hearNow(userId);
    for (let conflicts = 0; still() && waiting();) {
      const again = own.sent !== null;
      own = { ...own, sent: own.sent ?? { data: own.data, writeId: crypto.randomUUID() } };
      const { data, writeId } = own.sent!;
      // Which version was sent is kept with the changes, should the page close before the answer.
      void keep();
      try {
        const from = own.revision;
        const revision = await remote.save(data, from, writeId, userId);
        if (!still()) return;
        // The answer to a repeated save may be older than what was loaded since, or from before the row was put back.
        if (revision >= own.revision && own.revision >= from) own = { ...own, base: data, revision };
        own = { ...own, sent: null };
        failures = 0;
        seen = true;
        const opened = state.mode !== 'account';
        if (opened) begun();
        update({ mode: 'account', dirty: isDirty(), stalled: false, error: null });
        if (opened) invalidate();
        void keep();
      } catch (error) {
        if (!still()) return;
        const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
        try {
          if (code === 'PT409' && conflicts++ < 5) {
            // Changed on another device since: put together, and sent again.
            const asked = own.revision;
            const row = await remote.load(userId);
            if (!still()) return;
            if (row === null && await remote.gone?.(userId)) { if (still()) remote.ended?.(userId, 'gone'); return; }
            if (!still()) return;
            // Refused the first time it was sent: it never arrived, whatever the server has of the same.
            if (!again && own.sent?.writeId === writeId) own = { ...own, sent: null };
            receive(row, asked);
            if (row && state.mode === 'choice') {
              // Begun in another tab or on another device since it was asked here.
              begun();
              update({ mode: 'account', dirty: isDirty(), error: null });
              invalidate();
            }
            void keep();
            continue;
          }
          // The row's user is no longer there.
          if (code === '23503' && await remote.gone?.(userId)) { if (still()) remote.ended?.(userId, 'gone'); return; }
        } catch { /* Tried again later, as any failure. */ }
        failed = true;
        return;
      }
    }
  });
  if (!still()) return;
  // The same write id goes again, so a save whose answer was lost is not made twice.
  if (failed) retryLater();
  update({ saving: false, dirty: waiting(), stalled: failures >= STALLED_AFTER });
  if (!failed && state.dirty) void flushAccount();
}
const onlyHere = () => state.dirty && !(state.mode === 'account' && state.kept && holdsAll());
/** Whether closing the page now would lose changes: neither the server nor this device has them. */
export const wouldLose = () => unwritten > 0 || onlyHere();

/**
 * Empty the signed-in account's document (settings, algorithms and stars,
 * practice records), saved at once; developer mode's reset. Its solves are
 * a table of their own (deleteAccountSolves in solve-store.ts). Resolves
 * once saved; rejects when it was not (offline, a failed save).
 */
export async function clearAccountData() {
  const { userId, generation } = state;
  const remote = backend;
  if (state.mode !== 'account' || !userId || !remote || !session || !state.online) throw new Error('Account is not writable');
  // A save already on its way goes first; the empty document is saved after it.
  await saved();
  update({ saving: true });
  try {
    for (let tries = 0; ; tries++) {
      const revision = (await remote.load(userId))?.revision ?? 0;
      if (generation !== state.generation) throw new Error('Account changed');
      try { own = { data: {}, base: {}, revision: await remote.save({}, revision, crypto.randomUUID(), userId), sent: null }; break; }
      catch (error) { if (tries >= 3 || !(typeof error === 'object' && error && 'code' in error && error.code === 'PT409')) throw error; }
    }
    copyStopped = true;
    // The reset deletes the whole database next, so storage that does not answer does not stop it.
    await soon(keeping, SILENT_MS);
    await soon(copies?.remove(userId, true), SILENT_MS);
    stored = null;
    update({ saving: false, dirty: false });
    // No store writes back what it still had.
    invalidate();
  } catch (error) {
    if (generation === state.generation) update({ saving: false });
    throw error;
  }
}
/** Resolves when no save is on its way. */
function saved(): Promise<void> {
  if (!state.saving) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = subscribePersistence(() => {
      if (state.saving) return;
      stop();
      resolve();
    });
  });
}
export function setStorageOnline(online: boolean) {
  if (online !== state.online) update({ online });
  // Back online: load what could not be, and send at once what waits.
  if (online) void (state.mode === 'choice' ? lookForStart().then(flushAccount) : catchUp());
}
export function notifyGuestStorageChanged() {
  if (onDevice(state)) invalidate();
}
