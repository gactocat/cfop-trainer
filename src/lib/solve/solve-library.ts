// Where solves live, and how they move. A guest keeps them on the device. A
// signed-in user keeps them in the account (one row each in the `solves`
// table, outside the account document, so older app versions never see
// them); changes are saved at once, and kept in an outbox on the device until
// the server has them, so a solve timed offline is not lost. A failed save
// is tried again by itself, after a wait that grows to a minute, and when
// back online; the screen says nothing about it. An account's list that could
// not be loaded is read again the same way, and the screen says so until it
// is. This does not wait for the account to load, nor for anything to have
// read its list: once it is known who is signed in, a solve is theirs. Before
// that it is kept on the device, and goes to the first user the page finds
// signed in, unless it finds a guest or cannot tell. When the server
// cannot keep solves yet (its migration is not applied), a signed-in user
// keeps them on the device as before.
//
// Signing in offers to bring the device's solves into the account once per
// account, as the first sign-in offers the device's other data; choosing to
// import there brings them in without asking again. The offer and the import
// take every kind of solve on the device (CFOP and its parts), whichever
// kind's page makes them. Records keep their ids, so importing twice never
// doubles them, and the device copies stay.
//
// Versions before 02ebdb7 could leave a signed-in user's solves on the
// device. Once per account and device, the library looks back for them
// (lookBack): those certain to be the user's are brought in without a word,
// or, where nothing says whose they are, the same offer is made once more.
//
// Framework-free with its storage passed in, so scripts/verify-solve.mts can
// drive it with in-memory backends; solve-store.ts wires the real ones.

import type { SolveRecord } from '@/lib/solve/solve-record';

/** What the library needs of a record: its id, its kind and when it was recorded. */
export interface LibraryRecord<E extends string = string> {
  id: string;
  event: E;
  recordedAt: string;
}

export interface DeviceSolves<R extends LibraryRecord = SolveRecord> {
  load(event: R['event']): Promise<R[]>;
  put(record: R): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface AccountSolves<R extends LibraryRecord = SolveRecord> {
  load(userId: string, event: R['event']): Promise<R[]>;
  save(userId: string, records: readonly R[]): Promise<void>;
  remove(userId: string, ids: readonly string[]): Promise<void>;
  /** What the account has of a kind, without the records: each id, and when it was last saved. */
  stamps(userId: string, event: R['event']): Promise<{ id: string; savedAt: string }[]>;
}

/** Changes the server does not have yet. */
export interface Outbox<R = SolveRecord> {
  upserts: Record<string, R>;
  deletes: string[];
}

/** Whether a user's device solves were brought into the account: chosen at first sign-in ('wanted'), or here. */
export type ImportDecision = 'wanted' | 'imported' | 'declined';

/** Small device-local notes kept per user. */
export interface SyncMemory<R = SolveRecord> {
  readOutbox(userId: string): Outbox<R>;
  /** False when it is kept in memory only (storage full or blocked). */
  writeOutbox(userId: string, outbox: Outbox<R>): boolean | void;
  importDecision(userId: string): ImportDecision | null;
  setImportDecision(userId: string, decision: ImportDecision): void;
  /** When 'wanted' was chosen; null when that was not noted (older versions). */
  importChosenAt(userId: string): string | null;
}

/**
 * How far looking back for a user's solves left on the device has come.
 * `ids`: those asked about, none once it is settled, absent until looked for.
 */
export interface LeftNote {
  ids?: string[];
  /** Answered with "add", and not in the outbox yet. */
  add?: true;
  /** Deleted from the account before it was settled: the device's copies are not left behind. */
  gone?: string[];
}

/** What older versions left on the device while someone was signed in (lookBack). */
export interface LeftBehind<R> {
  /** Brought in without a word, or offered once more. */
  how: 'bring' | 'ask';
  /** Which of the device's records may be a user's; null while that cannot be told. */
  pick(userId: string): ((record: R) => boolean) | null;
  read(userId: string): LeftNote;
  write(userId: string, note: LeftNote): void;
}

const SETTLED: LeftNote = { ids: [] };
const isSettled = (note: LeftNote) => note.ids?.length === 0;

/**
 * Whose solves these are. Waiting: the lists cannot be read yet. With a
 * user, their account has not loaded, but a solve is already theirs; null
 * when it could not be told who is signed in, absent when not known yet.
 */
export type SolveSource = { kind: 'waiting'; userId?: string | null } | { kind: 'device' } | { kind: 'account'; userId: string };

export interface SolvesSnapshot<R = SolveRecord> {
  /** error: the account's solves could not be loaded (new ones are still kept). */
  status: 'loading' | 'ready' | 'unavailable' | 'error';
  /** Newest first. */
  solves: readonly R[];
  /** device: a guest's; account: the account's; device-for-account: signed in, but the server cannot keep solves yet. */
  where: 'device' | 'account' | 'device-for-account';
  /** Account changes the server does not have yet. */
  unsaved: number;
  /** The last save failed; it is tried again by itself, and when back online. */
  failed: boolean;
  /** Device solves (of every kind) not in the account, offered for import; 0 when none or already decided. */
  offer: number;
  /**
   * Whether this device found solves of this kind the last time they were
   * loaded (for this account, or the guest's), while they are loading or
   * could not be loaded; null when it never has.
   */
  had?: boolean | null;
}

/**
 * Remembers on the device whether each kind had solves when last loaded,
 * per owner (a user's id, or `device`), so the icons that open them show at
 * once and stay when a load fails.
 */
export interface SolvesHint {
  read(owner: string, event: string): boolean | null;
  write(owner: string, event: string, has: boolean): void;
}

/**
 * Whether there are solves to list, for the icons that open them. Solves
 * at hand (loaded, kept from an earlier load, or waiting to be saved) say
 * yes. Without them, a finished load says no, and a load still on its way,
 * or one that failed, goes by what this device last found (`had`). A failed
 * load this device knows nothing about says yes: the page the icon opens
 * says what went wrong and tries again. Only a first load with nothing
 * remembered is not known (null): the icon keeps its place empty, so it
 * never shows late or comes and goes.
 */
export function hasSolves(snapshot: Pick<SolvesSnapshot<unknown>, 'status' | 'solves' | 'had'>): boolean | null {
  if (snapshot.solves.length > 0) return true;
  if (snapshot.status === 'ready') return false;
  if (snapshot.had != null) return snapshot.had;
  if (snapshot.status === 'unavailable') return false;
  return snapshot.status === 'error' ? true : null;
}

const SAVE_BATCH = 200;
/** How long loading an account's solves may take before it counts as failed (a request WebKit left without an answer). */
export const ACCOUNT_LOAD_TIMEOUT_MS = 15000;
/** Waits before saving again after a failed save; the last repeats. */
const RETRY_MS = [2000, 5000, 15000, 30000, 60000];
const LOADING: SolvesSnapshot<never> = { status: 'loading', solves: [], where: 'device', unsaved: 0, failed: false, offer: 0, had: null };
export const EMPTY_OUTBOX: Outbox<never> = { upserts: {}, deletes: [] };

/** The server has no `solves` table or functions yet (PostgREST and Postgres codes for a missing relation or function). */
export function isMissingOnServer(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, status } = error as { code?: unknown; status?: unknown };
  return code === 'PGRST205' || code === 'PGRST202' || code === '42P01' || code === '42883' || status === 404;
}

/** Settle with `promise`, or fail after `ms` (a request that never answers). */
function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error('No answer'), { name: 'TimeoutError' })), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error: unknown) => { clearTimeout(timer); reject(error); },
    );
  });
}

const newestFirst = (a: LibraryRecord, b: LibraryRecord) => b.recordedAt.localeCompare(a.recordedAt);

/** A list with the outbox's changes applied: saved records replaced or added, deleted ones gone. */
export function applyOutbox<R extends LibraryRecord>(solves: readonly R[], outbox: Outbox<R>, event: R['event']): R[] {
  const deleted = new Set(outbox.deletes);
  const changed = Object.values(outbox.upserts).filter((r) => r.event === event && !deleted.has(r.id));
  const ids = new Set(changed.map((r) => r.id));
  return [...changed, ...solves.filter((r) => !ids.has(r.id) && !deleted.has(r.id))].sort(newestFirst);
}

export function outboxSize(outbox: Outbox<unknown>): number {
  return Object.keys(outbox.upserts).length + outbox.deletes.length;
}

export function createSolveLibrary<R extends LibraryRecord = SolveRecord>(deps: {
  device: DeviceSolves<R> | null;
  account: AccountSolves<R> | null;
  memory: SyncMemory<R>;
  online: () => boolean;
  /** Every kind the library keeps: an import takes the device's solves of each. */
  events: readonly R['event'][];
  /** Whether each kind had solves when last loaded here (see hasSolves). */
  hint?: SolvesHint;
  left?: LeftBehind<R>;
  loadTimeoutMs?: number;
}) {
  const { device, account, memory, hint, left } = deps;
  const loadTimeoutMs = deps.loadTimeoutMs ?? ACCOUNT_LOAD_TIMEOUT_MS;
  let source: SolveSource = { kind: 'waiting' };
  let generation = 0;
  const snapshots = new Map<R['event'], SolvesSnapshot<R>>();
  const listeners = new Set<() => void>();
  let flushing = false;
  // Waiting for the save on its way to end (halt).
  const settled: Array<() => void> = [];
  let failures = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  const cancelRetry = () => {
    if (retryTimer !== null) clearTimeout(retryTimer);
    retryTimer = null;
  };
  // The account's lists that could not be loaded are read again by themselves
  // too; meanwhile what is shown stays (`quiet`).
  let loadFailures = 0;
  let reloadTimer: ReturnType<typeof setTimeout> | null = null;
  const cancelReload = () => {
    if (reloadTimer !== null) clearTimeout(reloadTimer);
    reloadTimer = null;
  };
  function reloadLater() {
    if (reloadTimer !== null) return;
    reloadTimer = setTimeout(() => {
      reloadTimer = null;
      // Without a connection it waits for resume().
      if (!deps.online()) return;
      for (const [event, { status }] of snapshots) if (status === 'error' && !underWay(event)) void load(event, undefined, true);
    }, RETRY_MS[Math.min(++loadFailures, RETRY_MS.length) - 1]);
  }
  // Ids the account has had while signed in here (loaded, saved or deleted):
  // the device's copies of these are never imported, so a solve deleted from
  // the account does not come back with the device's solves.
  const known = new Map<string, Set<string>>();
  const knownTo = (userId: string) => {
    if (!known.has(userId)) known.set(userId, new Set());
    return known.get(userId)!;
  };
  // The kinds whose account solves were loaded while signed in here: their
  // ids are all known.
  const loadedKinds = new Map<string, Set<R['event']>>();
  const loadedFor = (userId: string) => {
    if (!loadedKinds.has(userId)) loadedKinds.set(userId, new Set());
    return loadedKinds.get(userId)!;
  };
  // Each user's solves as last loaded here (with the changes since), shown
  // while they load again and when that fails: memory only.
  const lastLoaded = new Map<string, Map<R['event'], readonly R[]>>();
  // Kept on the device while it was not known yet who is signed in.
  const unclaimed = new Map<string, R>();
  // Lists being read, each with the changes to put over what is read: those
  // waiting to be saved as it began and every one since, saved or not.
  const reading = new Set<{ event: R['event']; token: number; changes: Outbox<R> }>();
  const underWay = (event: R['event']) => [...reading].some((list) => list.event === event && list.token === generation);
  // The device's solves missing from the account, worked out once per sign-in.
  let missingTask: { userId: string; generation: number; promise: Promise<R[]> } | null = null;
  // Whether the last outbox written is on the device, not in memory only.
  let outboxStored = true;
  // Looking back: the user it is done for now, and the solves asked about.
  let looking: string | null = null;
  let asked: { userId: string; ids: ReadonlySet<string> } | null = null;

  /** Whose solves a snapshot shows: a user's (the account's), the device's, or no one's yet. */
  const ownerOf = (where: SolvesSnapshot['where']) => source.kind === 'waiting' ? null
    : source.kind === 'account' && where === 'account' ? source.userId : 'device';
  const set = (event: R['event'], patch: Partial<SolvesSnapshot<R>>) => {
    const next = { ...(snapshots.get(event) ?? LOADING), ...patch };
    snapshots.set(event, next);
    const owner = ownerOf(next.where);
    if (next.status === 'ready' && owner !== null) {
      if (hint && hint.read(owner, event) !== next.solves.length > 0) hint.write(owner, event, next.solves.length > 0);
      if (next.where === 'account' && source.kind === 'account') {
        if (!lastLoaded.has(source.userId)) lastLoaded.set(source.userId, new Map());
        lastLoaded.get(source.userId)!.set(event, next.solves);
      }
    }
    listeners.forEach((l) => l());
  };
  const remembered = (owner: string, event: R['event']) => hint?.read(owner, event) ?? null;
  const user = () => (source.kind === 'device' ? null : source.userId ?? null);
  const inAccount = (event: R['event']) => {
    const where = snapshots.get(event)?.where;
    return user() !== null && where === 'account';
  };

  /** Change a user's outbox, and what is put over the lists being read. */
  function amend(userId: string, edit: (outbox: Outbox<R>) => Outbox<R>): Outbox<R> {
    const next = edit(memory.readOutbox(userId));
    outboxStored = memory.writeOutbox(userId, next) !== false;
    note(edit);
    return next;
  }
  function note(edit: (outbox: Outbox<R>) => Outbox<R>) {
    for (const list of reading) list.changes = edit(list.changes);
  }

  /** `kept`: solves already on the device, shown while its list is read. `quiet`: what a failed load left on show stays until it is read. */
  async function load(event: R['event'], kept: Outbox<R> = EMPTY_OUTBOX, quiet = false) {
    const list = { event, token: generation, changes: kept };
    reading.add(list);
    try { await read(event, list, quiet); }
    finally { reading.delete(list); }
  }

  async function read(event: R['event'], list: { changes: Outbox<R> }, quiet: boolean) {
    const token = generation;
    const current = source;
    const fresh = () => token === generation;
    if (current.kind === 'waiting') {
      // Only what is waiting to be saved: the account is not open yet.
      const waiting = current.userId ? memory.readOutbox(current.userId) : EMPTY_OUTBOX;
      set(event, { ...LOADING, solves: applyOutbox([], waiting, event) });
      return;
    }
    if (current.kind === 'device') {
      set(event, { ...LOADING, where: 'device', solves: applyOutbox([], list.changes, event), had: remembered('device', event) });
      if (!device) {
        set(event, { status: 'unavailable', solves: [] });
        return;
      }
      try {
        const solves = await device.load(event);
        if (fresh()) set(event, { status: 'ready', solves: applyOutbox(solves, list.changes, event) });
      } catch {
        if (fresh()) set(event, { status: 'unavailable' });
      }
      return;
    }
    const userId = current.userId;
    const outbox = memory.readOutbox(userId);
    list.changes = outbox;
    // What is known already shows while loading, and stays if it fails: the
    // solves last loaded here, and what is waiting to be saved.
    const atHand = () => applyOutbox(lastLoaded.get(userId)?.get(event) ?? [], memory.readOutbox(userId), event);
    if (!quiet) set(event, { ...LOADING, where: 'account', unsaved: outboxSize(outbox), solves: atHand(), had: remembered(userId, event) });
    let solves: R[];
    try {
      if (!account) throw Object.assign(new Error('No server'), { code: 'PGRST205' });
      solves = await within(account.load(userId, event), loadTimeoutMs);
    } catch (error) {
      if (!fresh()) return;
      if (isMissingOnServer(error)) {
        // Signed in, but the server cannot keep solves yet: the device keeps them.
        set(event, { where: 'device-for-account', unsaved: 0, had: remembered('device', event) });
        const onDevice = device ? await device.load(event).catch(() => null) : null;
        if (fresh()) set(event, onDevice ? { status: 'ready', solves: [...onDevice].sort(newestFirst) } : { status: 'unavailable' });
        return;
      }
      set(event, { status: 'error', solves: atHand() });
      reloadLater();
      return;
    }
    if (!fresh()) return;
    for (const s of solves) knownTo(userId).add(s.id);
    loadedFor(userId).add(event);
    loadFailures = 0;
    set(event, { status: 'ready', solves: applyOutbox(solves, list.changes, event), failed: false });
    await offerOrImport(userId);
    void flush();
  }

  /**
   * The device's solves of every kind that the account does not have. A
   * kind with solves on the device whose account solves are not loaded here
   * is read from the account first, so an import never writes over what the
   * account has; one that cannot be read is left out until the next time.
   */
  async function readMissing(userId: string): Promise<R[]> {
    if (!device || !account) return [];
    const missing: R[] = [];
    for (const kind of deps.events) {
      const onDevice = await device.load(kind).catch(() => [] as R[]);
      if (onDevice.length === 0) continue;
      if (!loadedFor(userId).has(kind)) {
        try {
          for (const s of await account.load(userId, kind)) knownTo(userId).add(s.id);
          loadedFor(userId).add(kind);
        } catch {
          continue;
        }
      }
      missing.push(...onDevice);
    }
    return missing;
  }

  async function missingFromAccount(userId: string): Promise<R[]> {
    if (missingTask?.userId !== userId || missingTask.generation !== generation) {
      missingTask = { userId, generation, promise: readMissing(userId) };
    }
    const missing = await missingTask.promise;
    return missing.filter((s) => !knownTo(userId).has(s.id));
  }

  const accountKinds = () => [...snapshots.keys()].filter((kind) => snapshots.get(kind)?.where === 'account');

  async function offerOrImport(userId: string) {
    if (!device) return;
    if (answered(userId)) {
      // Asked again and not answered yet: shown with the list, as the first offer is.
      if (asked?.userId !== userId && left && (left.read(userId).ids?.length ?? 0) > 0) await lookBack();
      showAsked(userId);
      return;
    }
    const missing = await missingFromAccount(userId);
    if (user() !== userId || answered(userId)) return;
    const chosenAt = memory.importDecision(userId) === 'wanted' ? memory.importChosenAt(userId) : null;
    if (chosenAt !== null) {
      // What was on the device when it was chosen: a solve made here since may be someone else's.
      await bringIn(userId, missing.filter((s) => Date.parse(s.recordedAt) <= Date.parse(chosenAt)));
      return;
    }
    // Not chosen, or chosen in an older version that did not note when: asked.
    showOffer(missing.length);
  }

  /** The import offer is answered; 'wanted' still waits to be carried out. */
  const answered = (userId: string) => {
    const decision = memory.importDecision(userId);
    return decision === 'imported' || decision === 'declined';
  };
  const showOffer = (offer: number) => {
    for (const kind of accountKinds()) set(kind, { offer });
  };

  async function bringIn(userId: string, records: readonly R[]) {
    enter(userId, records);
    memory.setImportDecision(userId, 'imported');
    showOffer(0);
    await flush();
  }

  /** Put the device's records in the account's lists and the user's outbox. */
  function enter(userId: string, records: readonly R[]) {
    const next = claim(userId, records.filter((record) => !knownTo(userId).has(record.id)));
    for (const kind of accountKinds()) {
      set(kind, { solves: applyOutbox(snapshots.get(kind)?.solves ?? [], next, kind), unsaved: outboxSize(next) });
    }
  }

  // --- Solves older versions left on the device

  const readDevice = async () => (await Promise.all(deps.events.map((kind) => device!.load(kind)))).flat();

  /** When each of the account's records of these kinds was last saved, by id. */
  async function readStamps(userId: string, kinds: Iterable<R['event']>): Promise<Map<string, number>> {
    const lists = await Promise.all([...new Set(kinds)].map((kind) => within(account!.stamps(userId, kind), loadTimeoutMs)));
    const stamps = new Map(lists.flat().map(({ id, savedAt }) => [id, Date.parse(savedAt)]));
    for (const id of stamps.keys()) knownTo(userId).add(id);
    return stamps;
  }

  /** Whether the account has, or has had, a record, as far as is known here. */
  function hadBy(userId: string): (record: R) => boolean {
    const outbox = memory.readOutbox(userId);
    const gone = new Set([...outbox.deletes, ...(left!.read(userId).gone ?? [])]);
    return ({ id }) => knownTo(userId).has(id) || id in outbox.upserts || gone.has(id);
  }

  /**
   * Look for what older versions left on the device while this user was
   * signed in, until it is settled. What fails (offline, no answer, the page
   * closed) changes nothing and is done again the next time.
   */
  async function lookBack(): Promise<void> {
    const userId = source.kind === 'account' ? source.userId : null;
    if (!userId || !left || !device || !account || looking === userId || isSettled(left.read(userId))) return;
    looking = userId;
    try {
      if (left.how === 'bring') await bringTheirs(userId);
      else await askAgain(userId);
    } catch { /* again next time */ } finally {
      if (looking === userId) looking = null;
    }
  }

  async function bringTheirs(userId: string) {
    const theirs = left!.pick(userId);
    if (!theirs) return;
    const found = (await readDevice()).filter(theirs);
    if (found.length > 0) await readStamps(userId, found.map((r) => r.event));
    // Looked up again: one may have been deleted meanwhile.
    const still = left!.pick(userId);
    if (user() !== userId || !still) return;
    await bringLeft(userId, found.filter(still));
  }

  async function askAgain(userId: string) {
    if (!answered(userId)) return; // the ordinary offer is still to come, and settles this
    const onDevice = await readDevice();
    const note = left!.read(userId);
    if (user() !== userId || isSettled(note)) return;
    if (note.add) {
      const chosen = onDevice.filter((r) => note.ids?.includes(r.id));
      await readStamps(userId, chosen.map((r) => r.event));
      if (user() === userId) await bringLeft(userId, chosen);
      return;
    }
    let ids = note.ids;
    if (!ids) {
      const may = left!.pick(userId);
      if (!may) return;
      let found = onDevice.filter(may);
      if (found.length > 0) {
        const stamps = await readStamps(userId, onDevice.map((r) => r.event));
        if (user() !== userId || isSettled(left!.read(userId))) return;
        // An import took all there was on the device: a solve from before it
        // that the account does not have was deleted there. Every copy it
        // still has was saved at the import or later.
        const imported = memory.importDecision(userId) === 'imported'
          ? Math.min(...onDevice.map((r) => stamps.get(r.id) ?? Infinity)) : Infinity;
        const had = hadBy(userId);
        found = found.filter((r) => !had(r) && (imported === Infinity || Date.parse(r.recordedAt) > imported));
      }
      ids = found.map((r) => r.id);
      left!.write(userId, { ...left!.read(userId), ids });
    }
    const here = new Set(ids);
    asked = { userId, ids: new Set(onDevice.filter((r) => here.has(r.id)).map((r) => r.id)) };
    if (asked.ids.size === 0) settle(userId);
    showAsked(userId);
  }

  function showAsked(userId: string) {
    if (asked?.userId === userId) showOffer(asked.ids.size);
  }

  function settle(userId: string) {
    left!.write(userId, SETTLED);
    if (asked?.userId === userId) asked = null;
  }

  /** Bring in solves left behind; settled once they are safe in the outbox or with the server. */
  async function bringLeft(userId: string, records: readonly R[]) {
    const had = hadBy(userId);
    const missing = records.filter((r) => !had(r));
    if (missing.length > 0) enter(userId, missing);
    if (missing.length === 0 || outboxStored) settle(userId);
    await flush();
    const waiting = memory.readOutbox(userId).upserts;
    if (!missing.some((r) => r.id in waiting)) settle(userId);
  }

  /** The offer made again, answered with "add": the solves it counted. */
  async function addAsked(userId: string, ids: ReadonlySet<string>) {
    asked = null;
    showOffer(0);
    const note = left!.read(userId);
    if (isSettled(note)) return; // answered in another tab
    left!.write(userId, { ...note, ids: [...ids], add: true });
    const chosen = (await readDevice()).filter((r) => ids.has(r.id));
    if (user() === userId) await bringLeft(userId, chosen);
  }

  /** Put solves from the device into a user's outbox. */
  function claim(userId: string, records: readonly R[]): Outbox<R> {
    const upserts = Object.fromEntries(records.map((record) => [record.id, record]));
    for (const { id } of records) knownTo(userId).add(id);
    return amend(userId, (outbox) => ({
      upserts: { ...outbox.upserts, ...upserts },
      deletes: outbox.deletes.filter((id) => !(id in upserts)),
    }));
  }

  /** Send the outbox to the server, a batch at a time; what changed meanwhile stays for the next round. */
  async function flush(): Promise<void> {
    const userId = user();
    if (!userId || !account || flushing || !deps.online()) return;
    const outbox = memory.readOutbox(userId);
    if (outboxSize(outbox) === 0) return;
    cancelRetry();
    flushing = true;
    const events = [...snapshots.keys()];
    try {
      const upserts = Object.values(outbox.upserts);
      for (let i = 0; i < upserts.length; i += SAVE_BATCH) await account.save(userId, upserts.slice(i, i + SAVE_BATCH));
      for (let i = 0; i < outbox.deletes.length; i += SAVE_BATCH) await account.remove(userId, outbox.deletes.slice(i, i + SAVE_BATCH));
      if (user() !== userId) return;
      // Out of the outbox, they stay at hand while their list is read again.
      const lists = lastLoaded.get(userId) ?? new Map<R['event'], readonly R[]>();
      for (const event of new Set([...lists.keys(), ...upserts.map((r) => r.event)])) lists.set(event, applyOutbox(lists.get(event) ?? [], outbox, event));
      lastLoaded.set(userId, lists);
      const now = memory.readOutbox(userId);
      const left: Outbox<R> = {
        // Read back from storage, so compare by content: an edit made while saving stays.
        upserts: Object.fromEntries(Object.entries(now.upserts).filter(([id, record]) => JSON.stringify(outbox.upserts[id]) !== JSON.stringify(record))),
        deletes: now.deletes.filter((id) => !outbox.deletes.includes(id)),
      };
      memory.writeOutbox(userId, left);
      failures = 0;
      for (const event of events) if (snapshots.get(event)?.where === 'account') set(event, { unsaved: outboxSize(left), failed: false });
      flushing = false;
      if (outboxSize(left) > 0) await flush();
    } catch {
      if (user() !== userId) return;
      for (const event of events) if (snapshots.get(event)?.where === 'account') set(event, { failed: true });
      failures++;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void flush();
      }, RETRY_MS[Math.min(failures, RETRY_MS.length) - 1]);
    } finally {
      flushing = false;
      settled.splice(0).forEach((resolve) => resolve());
    }
  }

  /** Change the account's copy: through the outbox, shown at once. */
  function change(event: R['event'], userId: string, id: string, edit: (outbox: Outbox<R>) => Outbox<R>) {
    knownTo(userId).add(id);
    const next = amend(userId, edit);
    // A list not read yet is read when it is asked for.
    const current = snapshots.get(event);
    if (current) set(event, { solves: applyOutbox(current.solves, next, event), unsaved: outboxSize(next) });
    void flush();
  }

  const put = (outbox: Outbox<R>, record: R): Outbox<R> => ({
    upserts: { ...outbox.upserts, [record.id]: record },
    deletes: outbox.deletes.filter((id) => id !== record.id),
  });
  const take = (outbox: Outbox<R>, id: string): Outbox<R> => {
    const upserts = { ...outbox.upserts };
    delete upserts[id];
    return { upserts, deletes: outbox.deletes.includes(id) ? outbox.deletes : [...outbox.deletes, id] };
  };
  /** Change the device's copy, shown at once in a list that was read. */
  function changeDevice(event: R['event'], edit: (outbox: Outbox<R>) => Outbox<R>) {
    note(edit);
    const current = snapshots.get(event);
    if (current) set(event, { solves: applyOutbox(current.solves, edit(EMPTY_OUTBOX), event) });
  }
  /** Whose a change is: the signed-in user's, or null when the device keeps it. */
  const ownerOfChange = (event: R['event']) => (snapshots.get(event)?.where === 'device-for-account' ? null : user());

  /** Where solves come from now: waiting while the account is decided, the device, or an account. */
  function setSource(next: SolveSource) {
    const whose = (s: SolveSource) => (s.kind === 'device' ? null : s.userId);
    if (next.kind === source.kind && whose(next) === whose(source)) return;
    source = next;
    generation++;
    cancelRetry();
    cancelReload();
    failures = loadFailures = 0;
    const kept: Outbox<R> = { upserts: Object.fromEntries(unclaimed), deletes: [] };
    const userId = user();
    if (userId && unclaimed.size > 0) {
      // Kept while it was not known who is signed in: theirs, and no longer the device's.
      claim(userId, [...unclaimed.values()]);
      for (const id of unclaimed.keys()) void device?.remove(id).catch(() => {});
    }
    if (whose(next) !== undefined) unclaimed.clear();
    for (const event of snapshots.keys()) void load(event, next.kind === 'device' ? kept : undefined);
    void flush();
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot(event: R['event']): SolvesSnapshot<R> {
      if (!snapshots.has(event)) {
        // What this device last found shows from the first render.
        const owner = source.kind === 'account' ? source.userId : source.kind === 'device' ? 'device' : null;
        snapshots.set(event, owner === null ? LOADING : { ...LOADING, had: remembered(owner, event) });
        // After this render: loading tells the listeners at once, and a
        // component must not update another while it renders.
        queueMicrotask(() => { void load(event); });
      }
      return snapshots.get(event)!;
    },
    setSource,
    /** Stop following the account (developer mode's reset); resolves once no save is on its way. */
    async halt(): Promise<void> {
      setSource({ kind: 'waiting' });
      if (flushing) await new Promise<void>((resolve) => settled.push(resolve));
    },
    /** Keep a new solve, or a changed one (a penalty set or taken off). */
    async save(record: R): Promise<void> {
      const userId = ownerOfChange(record.event);
      if (userId) {
        change(record.event, userId, record.id, (outbox) => put(outbox, record));
        return;
      }
      if (source.kind === 'waiting' && source.userId === undefined) unclaimed.set(record.id, record);
      changeDevice(record.event, (outbox) => put(outbox, record));
      await device?.put(record);
    },
    async remove(event: R['event'], id: string): Promise<void> {
      const userId = ownerOfChange(event);
      if (userId) {
        const looked = left?.read(userId);
        if (looked && !isSettled(looked)) left!.write(userId, { ...looked, gone: [...(looked.gone ?? []), id] });
        change(event, userId, id, (outbox) => take(outbox, id));
        return;
      }
      unclaimed.delete(id);
      changeDevice(event, (outbox) => take(outbox, id));
      await device?.remove(id);
    },
    /** Bring the device's solves (of every kind) into the account: the offer, from any kind's page. */
    async importDevice(event: R['event']): Promise<void> {
      const userId = user();
      if (!userId || !device || !inAccount(event)) return;
      if (asked?.userId === userId) {
        await addAsked(userId, asked.ids).catch(() => {}); // noted, and done the next time
        return;
      }
      if (answered(userId)) { // in another tab
        showOffer(0);
        return;
      }
      await bringIn(userId, await missingFromAccount(userId));
    },
    declineImport(event: R['event']) {
      const userId = user();
      if (!userId) return;
      if (asked?.userId === userId) settle(userId); // the earlier answer stands
      else if (!answered(userId)) memory.setImportDecision(userId, 'declined');
      for (const kind of new Set([event, ...accountKinds()])) set(kind, { offer: 0 });
    },
    lookBack,
    /** Try again now: a failed save, or a failed load. */
    retry(event: R['event']) {
      if (snapshots.get(event)?.status !== 'error') void flush();
      else if (underWay(event)) set(event, { status: 'loading' });
      else void load(event);
    },
    /**
     * Back online, or back in the foreground: load again what failed to
     * load (the account's, or the device's when it did not answer), and
     * send what is waiting.
     */
    resume() {
      for (const [event, snapshot] of snapshots) {
        if (snapshot.status === 'error' && deps.online() && !underWay(event)) void load(event);
        else if (snapshot.status === 'unavailable' && device && source.kind === 'device') void load(event);
      }
      void flush();
    },
    /** Changes of every kind the server does not have yet (0 for a guest, or before the account has loaded). */
    unsaved(): number {
      return source.kind === 'account' ? outboxSize(memory.readOutbox(source.userId)) : 0;
    },
  };
}

export type SolveLibrary = ReturnType<typeof createSolveLibrary>;
