// The copy of a signed-in user's account data kept on this device, one per
// user, so the app opens as theirs at once and practice works without a
// connection (docs/accounts.md, "The copy on the device"). In IndexedDB, as
// the data can be 8 MiB. It goes on sign-out; what the server does not have
// yet stays under the user's id (`left`), never shown, until they sign in.

import type { AccountData } from '@/lib/account-data';
import { openDatabase, within } from '@/lib/indexed-db';

export const ACCOUNT_DB_NAME = 'cfop-account';
/** Raise when a reader of an earlier format would get this one wrong: it then leaves the copy alone. */
const FORMAT = 1;

export interface AccountCopy {
  userId: string;
  email: string | null;
  /** Goes up with every write, so a tab sees that another one wrote. */
  seq: number;
  /** This write's own mark, then those of the writes it grew from, latest first. */
  marks: string[];
  /** Signed out: only the changes waiting to be sent, not the account's data. */
  left: boolean;
  data: AccountData;
  /** The server's version `data` began from. */
  base: AccountData;
  revision: number;
  /** Sent and not heard back about. */
  sent: { data: AccountData; writeId: string } | null;
}

export interface CopyStore {
  /** The user's copy; `newer` for one a later version of the app wrote, which is left alone. */
  read(userId: string): Promise<AccountCopy | 'newer' | null>;
  /**
   * Write `next` in place of `previous` (null: there is none), all of it or
   * nothing. When something else is there by now (another tab wrote, or
   * removed it), nothing is written and that is returned.
   */
  write(next: AccountCopy, previous: AccountCopy | null): Promise<true | AccountCopy | 'newer' | null>;
  /** The copy's `seq`, without reading its data; 0 for none. */
  seq(userId: string): Promise<number>;
  /**
   * Remove a user's copy; one a later version wrote stays while it has
   * changes waiting, unless `all`. With `only`, no other than that one.
   */
  remove(userId: string, all?: boolean, only?: AccountCopy): Promise<void>;
  users(): Promise<{ userId: string; email: string | null; left: boolean }[]>;
  /** Tell the other tabs, and hear from them, that a user's copy was written. */
  announce(userId: string): void;
  listen(listener: (userId: string) => void): void;
}

/** Whether a copy holds something the server does not have. */
export const waits = ({ data, base, sent }: Pick<AccountCopy, 'data' | 'base' | 'sent'>): boolean =>
  sent !== null || (data !== base && [...new Set([...Object.keys(data), ...Object.keys(base)])].some((key) => data[key] !== base[key]));

// --- As rows: each key's value by itself, so a time saved writes one list
// and not the whole document. `base` and `sent` have rows only where they
// differ from `data`; what is missing in them there is noted as absent.

type Part = 'data' | 'base' | 'sent';
const ABSENT = -1;
type Lengths = Record<string, number>;
interface Meta {
  userId: string;
  email: string | null;
  format: number;
  seq: number;
  /** Missing in a copy written before there were any. */
  marks?: string[];
  left: boolean;
  /** Read by later versions too, whatever the format: something waits to be sent. */
  waits: boolean;
  revision: number;
  writeId: string | null;
  /** The rows there must be, by length: with one missing or cut short, the copy is not used. */
  rows: Record<Part, Lengths>;
}
interface Row { id: [string, Part, string]; value: string }

function layOut(copy: AccountCopy): { rows: Record<Part, Lengths>; values: Map<string, Row> } {
  const rows: Record<Part, Lengths> = { data: {}, base: {}, sent: {} };
  const values = new Map<string, Row>();
  const put = (part: Part, key: string, value: string | undefined) => {
    rows[part][key] = value === undefined ? ABSENT : value.length;
    if (value !== undefined) values.set(`${part} ${key}`, { id: [copy.userId, part, key], value });
  };
  for (const [key, value] of Object.entries(copy.data)) put('data', key, value);
  for (const [part, version] of [['base', copy.base], ['sent', copy.sent?.data]] as const) {
    if (!version) continue;
    for (const key of new Set([...Object.keys(version), ...Object.keys(copy.data)])) if (version[key] !== copy.data[key]) put(part, key, version[key]);
  }
  return { rows, values };
}

function readBack(meta: Meta, found: readonly Row[]): AccountCopy | null {
  const values = new Map(found.map((row) => [`${row.id[1]} ${row.id[2]}`, row.value]));
  const broken = new Set<string>();
  const part = (name: Part, onto: AccountData): AccountData => {
    const version = { ...onto };
    for (const [key, length] of Object.entries(meta.rows[name])) {
      const value = values.get(`${name} ${key}`);
      if (length === ABSENT) delete version[key];
      else if (value?.length === length) version[key] = value;
      else broken.add(key);
    }
    return version;
  };
  const data = part('data', {}), base = part('base', data);
  const sent = meta.writeId === null ? null : { data: part('sent', data), writeId: meta.writeId };
  const copy = { userId: meta.userId, email: meta.email, seq: meta.seq, marks: meta.marks ?? [], left: meta.left, revision: meta.revision, data, base, sent };
  if (broken.size === 0) return copy;
  // Part of it was lost: not to be shown, and what still waits whole is kept.
  for (const version of [data, base, sent?.data]) if (version) for (const key of broken) delete version[key];
  return waits(copy) ? { ...copy, left: true } : null;
}

/** By the write's own mark: a copy removed and made anew can count to the same `seq`. One from before there were marks has its `seq` only. */
export const isSameCopy = (there: Pick<Meta, 'marks' | 'seq'>, copy: Pick<Meta, 'marks' | 'seq'>) => there.marks?.[0] === copy.marks?.[0] && there.seq === copy.seq;

const COPIES = 'copies', VALUES = 'values';

/** The device's own store, or null where there is no IndexedDB. */
export function deviceCopies(): CopyStore | null {
  if (typeof indexedDB === 'undefined') return null;
  let opening: Promise<IDBDatabase> | null = null;
  const open = () => {
    opening ??= openDatabase(ACCOUNT_DB_NAME, 1, (db) => {
      db.createObjectStore(COPIES, { keyPath: 'userId' });
      db.createObjectStore(VALUES, { keyPath: 'id' });
    }, () => { opening = null; }).catch((error: unknown) => { opening = null; throw error; });
    return opening;
  };
  const rowsOf = (userId: string) => IDBKeyRange.bound([userId], [userId, []]);

  /**
   * One transaction, begun again on a new connection if it fails: WebKit can
   * lose the connection while the page is in the background (solve-store.ts).
   */
  async function transact<T>(mode: IDBTransactionMode, work: (tx: IDBTransaction, done: (value: T) => void) => void): Promise<T> {
    const once = async () => {
      const db = await open();
      const tx = db.transaction([COPIES, VALUES], mode);
      return within(new Promise<T>((resolve, reject) => {
        let result: T;
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
        work(tx, (value) => { result = value; });
      })).catch((error: unknown) => {
        // Given up: it should not be written after all, later.
        try { tx.abort(); } catch { /* over, or it does not hear */ }
        throw error;
      });
    };
    try { return await once(); }
    catch (error) {
      // Full storage stays full.
      if (error instanceof DOMException && error.name === 'QuotaExceededError') throw error;
      const db = await opening?.catch(() => null);
      try { db?.close(); } catch { /* already closed */ }
      opening = null;
      return once();
    }
  }
  const load = (tx: IDBTransaction, userId: string, then: (copy: AccountCopy | 'newer' | null) => void) => {
    const asked = tx.objectStore(COPIES).get(userId);
    asked.onsuccess = () => {
      const meta = asked.result as Meta | undefined;
      if (!meta) { then(null); return; }
      if (meta.format > FORMAT) { then('newer'); return; }
      const rows = tx.objectStore(VALUES).getAll(rowsOf(userId));
      rows.onsuccess = () => then(readBack(meta, rows.result as Row[]));
    };
  };
  const drop = (tx: IDBTransaction, userId: string) => {
    tx.objectStore(COPIES).delete(userId);
    tx.objectStore(VALUES).delete(rowsOf(userId));
  };

  let channel: BroadcastChannel | null = null;
  try { channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(ACCOUNT_DB_NAME); } catch { /* not allowed here */ }

  return {
    read: (userId) => transact('readonly', (tx, done) => load(tx, userId, done)),
    write: (next, previous) => transact('readwrite', (tx, done) => {
      const copies = tx.objectStore(COPIES);
      const asked = copies.get(next.userId);
      asked.onsuccess = () => {
        const there = asked.result as Meta | undefined;
        const same = previous ? !!there && isSameCopy(there, previous) : !there;
        const put = (before: AccountCopy | null) => {
          const values = tx.objectStore(VALUES);
          const { rows, values: want } = layOut(next);
          // Another copy's rows may be there without one (cut short, or broken): all anew.
          const have = before ? layOut(before).values : new Map<string, Row>();
          if (!before) values.delete(rowsOf(next.userId));
          for (const [name, row] of want) if (have.get(name)?.value !== row.value) values.put(row);
          for (const [name, row] of have) if (!want.has(name)) values.delete(row.id);
          const { userId, email, seq, marks, left, revision, sent } = next;
          copies.put({ userId, email, format: FORMAT, seq, marks, left, waits: waits(next), revision, writeId: sent?.writeId ?? null, rows } satisfies Meta);
          done(true);
        };
        if (same && !(there && there.format > FORMAT)) { put(previous); return; }
        // One that cannot be read, with nothing waiting in it, is written over.
        load(tx, next.userId, (copy) => { if (copy === null && there) put(null); else done(copy); });
      };
    }),
    seq: (userId) => transact('readonly', (tx, done) => {
      const asked = tx.objectStore(COPIES).get(userId);
      asked.onsuccess = () => done((asked.result as Meta | undefined)?.seq ?? 0);
    }),
    remove: (userId, all = false, only) => transact('readwrite', (tx, done) => {
      const asked = tx.objectStore(COPIES).get(userId);
      asked.onsuccess = () => {
        const meta = asked.result as Meta | undefined;
        if (only && !(meta && isSameCopy(meta, only))) { done(undefined); return; }
        if (all || !meta || meta.format <= FORMAT || !meta.waits) drop(tx, userId);
        done(undefined);
      };
    }),
    users: () => transact('readonly', (tx, done) => {
      const asked = tx.objectStore(COPIES).getAll();
      asked.onsuccess = () => done((asked.result as Meta[]).map(({ userId, email, left }) => ({ userId, email, left })));
    }),
    announce: (userId) => { channel?.postMessage(userId); },
    listen: (listener) => { channel?.addEventListener('message', (event) => { if (typeof event.data === 'string') listener(event.data); }); },
  };
}
