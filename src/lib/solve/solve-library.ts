// Where solves live, and how they move. A guest keeps them on the device. A
// signed-in user keeps them in the account (one row each in the `solves`
// table, outside the account document, so older app versions never see
// them); changes are saved at once, and kept in an outbox on the device until
// the server has them, so a solve timed offline is not lost. A failed save
// is tried again by itself, after a wait that grows to a minute, and when
// back online; the screen says nothing about it. When the server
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
  writeOutbox(userId: string, outbox: Outbox<R>): void;
  importDecision(userId: string): ImportDecision | null;
  setImportDecision(userId: string, decision: ImportDecision): void;
}

export type SolveSource = { kind: 'waiting' } | { kind: 'device' } | { kind: 'account'; userId: string };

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
}

/**
 * Whether there are solves to list, for the icons that open them: null
 * while that is not known yet (still loading, or a failed load that is
 * tried again), so an icon keeps its place empty instead of showing late or
 * coming and going.
 */
export function hasSolves(snapshot: Pick<SolvesSnapshot<unknown>, 'status' | 'solves'>): boolean | null {
  if (snapshot.solves.length > 0) return true;
  return snapshot.status === 'ready' || snapshot.status === 'unavailable' ? false : null;
}

const SAVE_BATCH = 200;
/** Waits before saving again after a failed save; the last repeats. */
const RETRY_MS = [2000, 5000, 15000, 30000, 60000];
const LOADING: SolvesSnapshot<never> = { status: 'loading', solves: [], where: 'device', unsaved: 0, failed: false, offer: 0 };
export const EMPTY_OUTBOX: Outbox<never> = { upserts: {}, deletes: [] };

/** The server has no `solves` table or functions yet (PostgREST and Postgres codes for a missing relation or function). */
export function isMissingOnServer(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, status } = error as { code?: unknown; status?: unknown };
  return code === 'PGRST205' || code === 'PGRST202' || code === '42P01' || code === '42883' || status === 404;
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
}) {
  const { device, account, memory } = deps;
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
  // The device's solves missing from the account, worked out once per sign-in.
  let missingTask: { userId: string; generation: number; promise: Promise<R[]> } | null = null;

  const set = (event: R['event'], patch: Partial<SolvesSnapshot<R>>) => {
    snapshots.set(event, { ...(snapshots.get(event) ?? LOADING), ...patch });
    listeners.forEach((l) => l());
  };
  const user = () => (source.kind === 'account' ? source.userId : null);
  const inAccount = (event: R['event']) => {
    const where = snapshots.get(event)?.where;
    return user() !== null && where === 'account';
  };

  async function load(event: R['event']) {
    const token = generation;
    const current = source;
    const fresh = () => token === generation;
    if (current.kind === 'waiting') {
      set(event, LOADING);
      return;
    }
    if (current.kind === 'device') {
      set(event, { ...LOADING, where: 'device' });
      if (!device) {
        set(event, { status: 'unavailable', solves: [] });
        return;
      }
      try {
        const solves = await device.load(event);
        if (fresh()) set(event, { status: 'ready', solves: [...solves].sort(newestFirst) });
      } catch {
        if (fresh()) set(event, { status: 'unavailable' });
      }
      return;
    }
    const userId = current.userId;
    const outbox = memory.readOutbox(userId);
    // What is waiting to be saved is known already (a failed load tried again keeps showing it).
    set(event, { ...LOADING, where: 'account', unsaved: outboxSize(outbox), solves: applyOutbox([], outbox, event) });
    let solves: R[];
    try {
      if (!account) throw Object.assign(new Error('No server'), { code: 'PGRST205' });
      solves = await account.load(userId, event);
    } catch (error) {
      if (!fresh()) return;
      if (isMissingOnServer(error)) {
        // Signed in, but the server cannot keep solves yet: the device keeps them.
        set(event, { where: 'device-for-account', unsaved: 0 });
        const onDevice = device ? await device.load(event).catch(() => null) : null;
        if (fresh()) set(event, onDevice ? { status: 'ready', solves: [...onDevice].sort(newestFirst) } : { status: 'unavailable' });
        return;
      }
      set(event, { status: 'error', solves: applyOutbox([], outbox, event) });
      return;
    }
    if (!fresh()) return;
    for (const s of solves) knownTo(userId).add(s.id);
    loadedFor(userId).add(event);
    set(event, { status: 'ready', solves: applyOutbox(solves, outbox, event), failed: false });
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
    const decision = memory.importDecision(userId);
    if (!device || decision === 'imported' || decision === 'declined') return;
    const missing = await missingFromAccount(userId);
    if (user() !== userId) return;
    if (memory.importDecision(userId) === 'wanted') {
      await bringIn(userId, missing);
      return;
    }
    if (memory.importDecision(userId) !== null) return;
    for (const kind of accountKinds()) set(kind, { offer: missing.length });
  }

  async function bringIn(userId: string, records: readonly R[]) {
    const outbox = memory.readOutbox(userId);
    const upserts = { ...outbox.upserts };
    for (const record of records) {
      if (knownTo(userId).has(record.id)) continue;
      upserts[record.id] = record;
      knownTo(userId).add(record.id);
    }
    const next = { upserts, deletes: outbox.deletes.filter((id) => !(id in upserts)) };
    memory.writeOutbox(userId, next);
    memory.setImportDecision(userId, 'imported');
    for (const kind of accountKinds()) {
      const current = snapshots.get(kind)?.solves ?? [];
      set(kind, { solves: applyOutbox(current, next, kind), offer: 0, unsaved: outboxSize(next) });
    }
    await flush();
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
    const next = edit(memory.readOutbox(userId));
    memory.writeOutbox(userId, next);
    const current = snapshots.get(event)?.solves ?? [];
    set(event, { solves: applyOutbox(current, next, event), unsaved: outboxSize(next) });
    void flush();
  }

  const put = (outbox: Outbox<R>, record: R): Outbox<R> => ({
    upserts: { ...outbox.upserts, [record.id]: record },
    deletes: outbox.deletes.filter((id) => id !== record.id),
  });

  /** Where solves come from now: waiting while the account is decided, the device, or an account. */
  function setSource(next: SolveSource) {
    const same = next.kind === source.kind && (next.kind !== 'account' || (source.kind === 'account' && source.userId === next.userId));
    if (same) return;
    source = next;
    generation++;
    cancelRetry();
    failures = 0;
    for (const event of snapshots.keys()) void load(event);
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot(event: R['event']): SolvesSnapshot<R> {
      if (!snapshots.has(event)) {
        snapshots.set(event, LOADING);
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
      const userId = user();
      if (userId && (inAccount(record.event) || snapshots.get(record.event)?.status === 'error')) {
        change(record.event, userId, record.id, (outbox) => put(outbox, record));
        return;
      }
      const current = snapshots.get(record.event)?.solves ?? [];
      set(record.event, { solves: [record, ...current.filter((s) => s.id !== record.id)].sort(newestFirst) });
      await device?.put(record);
    },
    async remove(event: R['event'], id: string): Promise<void> {
      const userId = user();
      if (userId && (inAccount(event) || snapshots.get(event)?.status === 'error')) {
        change(event, userId, id, (outbox) => {
          const upserts = { ...outbox.upserts };
          delete upserts[id];
          return { upserts, deletes: outbox.deletes.includes(id) ? outbox.deletes : [...outbox.deletes, id] };
        });
        return;
      }
      const current = snapshots.get(event)?.solves ?? [];
      set(event, { solves: current.filter((s) => s.id !== id) });
      await device?.remove(id);
    },
    /** Bring the device's solves (of every kind) into the account: the offer, from any kind's page. */
    async importDevice(event: R['event']): Promise<void> {
      const userId = user();
      if (!userId || !device || !inAccount(event)) return;
      await bringIn(userId, await missingFromAccount(userId));
    },
    declineImport(event: R['event']) {
      const userId = user();
      if (!userId) return;
      memory.setImportDecision(userId, 'declined');
      for (const kind of new Set([event, ...accountKinds()])) set(kind, { offer: 0 });
    },
    /** Try again now: a failed save, or a failed load. */
    retry(event: R['event']) {
      if (snapshots.get(event)?.status === 'error') void load(event);
      else void flush();
    },
    /**
     * Back online, or back in the foreground: load again what failed to
     * load (the account's, or the device's when it did not answer), and
     * send what is waiting.
     */
    resume() {
      for (const [event, snapshot] of snapshots) {
        if (snapshot.status === 'error' && deps.online()) void load(event);
        else if (snapshot.status === 'unavailable' && device && source.kind === 'device') void load(event);
      }
      void flush();
    },
    /** Changes of every kind the server does not have yet (0 for a guest). */
    unsaved(): number {
      const userId = user();
      return userId ? outboxSize(memory.readOutbox(userId)) : 0;
    },
  };
}

export type SolveLibrary = ReturnType<typeof createSolveLibrary>;
