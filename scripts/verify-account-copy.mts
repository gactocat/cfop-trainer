// Run with Node 24:
//   node --import ./scripts/register-src-alias.mjs scripts/verify-account-copy.mts [runs] [seed] [part]
//
// The copy of an account's data on the device (docs/accounts.md, "The copy on
// the device"): opened without a session or a server, changed and sent later;
// closed at every step of a save; two tabs, one of them an older version;
// blocked and full storage; a copy a later version wrote; someone else; signed
// out with changes waiting; an account that is gone; answers that come late,
// out of order or never, from storage and from the server; and all of that at
// random. Each tab is the app's own
// persistence.ts, over a store and a server in memory. The IndexedDB store is
// checked in a browser by verify-offline-account.mts.
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { AccountCopy, CopyStore } from '@/lib/account-copy';
import type { AccountData } from '@/lib/account-data';
import { mergeAccountData } from '@/lib/account-merge';
import { PRESET_ID_PREFIX, PRESETS_LISTED } from '@/lib/algorithm-presets';
import type { AccountBackend } from '@/lib/persistence';

const guest = new Map<string, string>();
Object.defineProperty(globalThis, 'window', { configurable: true, value: {
  localStorage: { getItem: (key: string) => guest.get(key) ?? null, setItem: (key: string, value: string) => guest.set(key, value), removeItem: (key: string) => guest.delete(key) },
} });
const TIMES = 'pll-app:random-solves:v1', ALGORITHMS = 'pll-app:algorithms:v1', LOCALE = 'pll-app:locale:v1';
const ANN = 'ann', BEN = 'ben';
type App = typeof import('@/lib/persistence');
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((resolve) => setImmediate(resolve)); };
let clock = 0;
/** The app's waits (seconds to a minute) pass this many times faster; not at all where a wait is what is checked. */
let faster = 1;
/**
 * The tab whose code runs: every tab is in this one process, and what a tab
 * began (its timers, its locks) stays its own through its awaits, as in a
 * browser. A closed tab's timers do not go off and its locks are let go of.
 */
interface Page { closed: boolean; locks: Locks }
const running = new AsyncLocalStorage<Page>();
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = ((work: () => void, ms = 0, ...rest: []) => {
  const page = running.getStore();
  return realTimeout(() => { if (!page?.closed) work(); }, ms / faster, ...rest);
}) as typeof setTimeout;
const pass = (ms: number) => new Promise((resolve) => { realTimeout(resolve, ms); });
/** One device's Web Locks: its tabs share them, another device has its own. */
class Locks {
  private held = new Map<string, Page | 'stuck'>();
  private waiting: { name: string; page: Page; give: () => void }[] = [];
  /** A page that is stuck holds it for good. */
  stick(name: string) { this.held.set(name, 'stuck'); }
  closed(page: Page) {
    this.waiting = this.waiting.filter((one) => one.page !== page);
    for (const [name, holder] of this.held) if (holder === page) this.free(name);
  }
  private free(name: string) { this.held.delete(name); this.next(name); }
  private next(name: string) {
    const first = this.held.has(name) ? undefined : this.waiting.find((one) => one.name === name);
    if (!first) return;
    this.waiting.splice(this.waiting.indexOf(first), 1);
    this.held.set(name, first.page);
    first.give();
  }
  request = async (name: string, { signal, ifAvailable }: { signal?: AbortSignal; ifAvailable?: boolean }, work: (lock: object | null) => Promise<void>) => {
    const page = running.getStore()!;
    if (ifAvailable && this.held.has(name)) return work(null);
    await new Promise<void>((give, refuse) => {
      const mine = { name, page, give };
      this.waiting.push(mine);
      signal?.addEventListener('abort', () => {
        if (this.waiting.includes(mine)) { this.waiting.splice(this.waiting.indexOf(mine), 1); refuse(new DOMException('', 'AbortError')); }
      });
      this.next(name);
    });
    try { return await work({}); } finally { if (this.held.get(name) === page) this.free(name); }
  };
}
/** Some browsers have no Web Locks. */
let withLocks = true;
Object.defineProperty(navigator, 'locks', { configurable: true, get: () => {
  const page = running.getStore();
  assert.ok(page, 'the app runs in one of the tabs');
  return withLocks ? page.locks : undefined;
} });
const time = (id: string) => ({ id, seconds: 1, recordedAt: new Date(Date.UTC(2026, 11, 1) + ++clock * 1000).toISOString() });

type Rows = Map<string, { data: AccountData; revision: number; writeId: string; savedAt: string } | null>;
/** One device and the server; a second device is a world with the first's `rows`. */
function world(server?: Rows) {
  const rows: Rows = server ?? new Map([[ANN, { data: { [TIMES]: '[]' }, revision: 1, writeId: '', savedAt: '2026-12-01T00:00:00.000Z' }], [BEN, null]]);
  const copies = new Map<string, AccountCopy | 'newer'>();
  const hears: ((userId: string) => void)[] = [];
  const w = {
    rows, copies, locks: new Locks(), answers: true, storage: 'yes' as 'yes' | 'full' | 'blocked' | 'never',
    /** What a call to the storage meets, when not all is well: given up without having happened, or having happened, or slow. */
    fault: null as null | (() => 'ok' | 'lost' | 'late' | 'slow'), gone: false,
    /** Before the storage acts: may wait. */
    busy: null as null | ((op: 'read' | 'remove') => Promise<void>),
    /** Before the server acts and before its answer arrives: may wait, or throw for one that is lost. */
    line: null as null | ((op: 'load' | 'revision' | 'save', when: 'ask' | 'answer') => Promise<void>), session: ANN as string | null, saves: [] as { user: string; expected: string }[],
    times: (user = ANN) => (JSON.parse(rows.get(user)?.data[TIMES] ?? '[]') as { id: string }[]).map((t) => t.id),
    kept: (user = ANN) => { const copy = copies.get(user); return copy && copy !== 'newer' ? copy : null; },
    /** What another device does, by the app's own merge, with an older or this version. */
    elsewhere(change: (data: AccountData) => AccountData, user = ANN) {
      const row = rows.get(user)!;
      rows.set(user, { data: change(row.data), revision: row.revision + 1, writeId: crypto.randomUUID(), savedAt: new Date(Date.UTC(2026, 11, 1) + ++clock * 1000).toISOString() });
    },
    async tab(name = 'tab') {
      /** Counts every step a page can be closed at; after `closeAt` nothing of this tab happens or is heard any more. */
      const t = { locks: w.locks, closed: false, asleep: false, steps: 0, closeAt: Infinity, ended: null as string | null };
      const close = () => { t.closed = true; w.locks.closed(t); };
      const within = <A extends unknown[], R>(work: (...args: A) => R) => (...args: A): R => {
        const result = running.run(t, () => work(...args));
        return typeof result === 'function' ? within(result as unknown as (...args: unknown[]) => unknown) as R : result;
      };
      const own = await import(`${new URL('../src/lib/persistence.ts', import.meta.url).href}?${name}-${crypto.randomUUID()}`) as App;
      const app = Object.fromEntries(Object.entries(own).map(([key, value]) => [key, typeof value === 'function' ? within(value as (...args: unknown[]) => unknown) : value])) as unknown as App;
      const step = async () => { if (++t.steps === t.closeAt) close(); if (t.closed) await new Promise(() => {}); await Promise.resolve(); };
      const stored = async <T,>(work: () => T, op?: 'read' | 'remove'): Promise<T> => {
        await step();
        if (op) await w.busy?.(op);
        if (w.storage === 'never') await new Promise(() => {});
        if (w.storage === 'blocked') throw new Error('blocked');
        const fault = w.fault?.() ?? 'ok';
        const silence = () => new DOMException('IndexedDB did not answer', 'TimeoutError');
        if (fault === 'lost') { await new Promise((resolve) => setTimeout(resolve, 20_000)); throw silence(); }
        if (fault === 'late') {
          // Given up after a while, and done all the same, before or after that.
          await new Promise((resolve) => setTimeout(resolve, 10_000));
          const act = () => { if (!t.closed) try { work(); } catch { /* nobody hears it */ } };
          if (++clock % 2) act(); else setTimeout(act, 4000);
          throw silence();
        }
        if (fault === 'slow') { await new Promise((resolve) => setTimeout(resolve, 3000)); if (t.closed) await new Promise(() => {}); }
        const result = structuredClone(work());
        await step();
        return result;
      };
      const store: CopyStore = {
        read: (user) => stored(() => copies.get(user) ?? null, 'read'),
        write: (next, previous) => stored(() => {
          if (w.storage === 'full') throw new DOMException('full', 'QuotaExceededError');
          const there = copies.get(next.userId) ?? null;
          if (there === 'newer') return there;
          if ((there?.seq ?? 0) !== (previous?.seq ?? 0) || there?.marks[0] !== previous?.marks[0]) return there;
          copies.set(next.userId, structuredClone(next));
          return true as const;
        }),
        seq: (user) => stored(() => { const c = copies.get(user); return c && c !== 'newer' ? c.seq : 0; }),
        remove: (user, all, only) => stored(() => {
          const there = copies.get(user);
          if (only && !(there && there !== 'newer' && there.marks[0] === only.marks[0])) return;
          if (all || there !== 'newer') copies.delete(user);
        }, 'remove'),
        users: () => stored(() => [...copies].flatMap(([userId, c]) => (c === 'newer' ? [] : [{ userId, email: c.email, left: c.left }]))),
        announce: (user) => { for (const hear of hears) if (hear !== mine) queueMicrotask(() => hear(user)); },
        listen: (listener) => { mine = (user) => { if (!t.closed && !t.asleep) running.run(t, () => listener(user)); }; hears.push(mine); },
      };
      let mine: ((user: string) => void) | null = null;
      const answered = async <T,>(work: () => T, op?: 'load' | 'revision' | 'save'): Promise<T> => {
        await step();
        if (!w.answers) throw new Error('no answer');
        if (op) await w.line?.(op, 'ask');
        const result = structuredClone(work());
        if (op) await w.line?.(op, 'answer');
        await step();
        return result;
      };
      const remote: AccountBackend = {
        load: (user) => answered(() => (w.session === user ? rows.get(user) ?? null : null), 'load'),
        revision: (user) => answered(() => (w.session === user ? rows.get(user)?.revision ?? null : null), 'revision'),
        save: (data, revision, writeId, expected) => answered(() => {
          w.saves.push({ user: w.session ?? 'nobody', expected });
          if (w.session !== expected) throw Object.assign(new Error('Account session changed'), { code: '28000' });
          if (w.gone) throw Object.assign(new Error('no such user'), { code: '23503' });
          const row = rows.get(expected);
          if (row?.writeId === writeId) return row.revision;
          if ((row?.revision ?? 0) !== revision) throw Object.assign(new Error('changed'), { code: 'PT409' });
          rows.set(expected, { data: structuredClone(data), revision: revision + 1, writeId, savedAt: new Date(Date.UTC(2026, 11, 1) + ++clock * 1000).toISOString() });
          return revision + 1;
        }, 'save'),
        gone: () => answered(() => w.gone),
        signedIn: (user) => w.session === user,
        ended: (user, why) => { t.ended = `${user} ${why}`; app.lockSession(); },
      };
      app.setCopies(store);
      // Defined, not assigned: `state` is read each time.
      type Opened = typeof t & { app: App; remote: AccountBackend; renewed(user?: string): Promise<void>; add(id: string): void; remove(id: string): void; shown(): string[]; readonly state: ReturnType<App['getPersistenceSnapshot']>; close(): void; open(user?: string, session?: boolean): Promise<Opened> };
      const more: Omit<Opened, keyof typeof t> = {
        app, remote,
        /** Opened as the app opens: whose device it is first, then whether the session is good. */
        async open(user = ANN, session = true) {
          const opened = app.openAccount(user, `${user}@example.test`, remote);
          if (session) void app.activateAccountStorage(user, `${user}@example.test`, remote);
          else void opened.then(() => app.sessionUnanswered());
          await settle();
          return t as Opened;
        },
        async renewed(user = ANN) { void app.activateAccountStorage(user, `${user}@example.test`, remote); await settle(); },
        add(id: string) { app.writeStoredValue(TIMES, JSON.stringify([time(id), ...JSON.parse(app.readStoredValue(TIMES) ?? '[]')])); },
        remove(id: string) { app.writeStoredValue(TIMES, JSON.stringify((JSON.parse(app.readStoredValue(TIMES) ?? '[]') as { id: string }[]).filter((t) => t.id !== id))); },
        shown: () => (JSON.parse(app.readStoredValue(TIMES) ?? '[]') as { id: string }[]).map((t) => t.id),
        get state() { return app.getPersistenceSnapshot(); },
        close,
      };
      return Object.defineProperties(t, Object.getOwnPropertyDescriptors(more)) as Opened;
    },
  };
  return w;
}
let checks = 0;
const is = (actual: unknown, expected: unknown, name: string) => { checks++; assert.deepEqual(actual, expected, name); };
/** The first copy is written a moment after the page has drawn. */
const drawn = async () => { await pass(320); await settle(); };

async function atOnce() {
  const w = world();
  const first = await w.tab().then((t) => t.open());
  first.add('t1');
  await settle();
  is([first.state.mode, w.times(), w.kept()?.left], ['account', ['t1'], false], 'online: sent, and a copy kept');
  first.add('t0'); first.remove('t0');
  await settle();
  is([first.state.dirty, w.saves.length], [false, 1], 'taken back before it was sent: nothing to send, and it says so');
  first.close();
  // No answer from anyone: the session cannot be renewed either.
  w.answers = false;
  const offline = await w.tab().then((t) => t.open(ANN, false));
  is([offline.state.mode, offline.state.error, offline.state.email, offline.shown()], ['account', null, 'ann@example.test', ['t1']], 'her own data, at once');
  is(offline.app.canWriteData(), true, 'and it can be changed');
  const { generation } = offline.state;
  offline.add('t2');
  offline.app.writeStoredValue(LOCALE, 'es');
  await settle();
  is([offline.state.dirty, offline.app.wouldLose(), w.times()], [true, false, ['t1']], 'waiting on the device, so the page may close');
  offline.close();
  const again = await w.tab().then((t) => t.open(ANN, false));
  is([again.shown(), again.app.readStoredValue(LOCALE)], [['t2', 't1'], 'es'], 'there after closing');
  w.elsewhere((data) => ({ ...data, [TIMES]: JSON.stringify([time('t3'), ...JSON.parse(data[TIMES])]) }));
  w.answers = true;
  await again.renewed();
  is([w.times(), w.rows.get(ANN)!.data[LOCALE], again.shown()], [['t3', 't2', 't1'], 'es', ['t3', 't2', 't1']], 'sent when the session is back, with the other device\'s time');
  is([again.state.generation, again.state.dirty], [generation, false], 'without a new start');
  is(w.saves.every(({ user, expected }) => user === expected), true, 'only ever with her own session');
}
async function firstRun() {
  const w = world();
  w.answers = false;
  const t = await w.tab().then((t) => t.open(ANN, false));
  is([t.state.mode, t.state.error, t.app.canWriteData(), t.app.readStoredValue(TIMES)], ['loading', 'load', false, null], 'no copy yet: said, never a guest');
  w.answers = true;
  await t.renewed();
  is([t.state.mode, t.state.error], ['account', null], 'and loaded by itself later');
  await drawn();
  is(w.kept()?.data, w.rows.get(ANN)!.data, 'the copy is made without anything being changed');
}
async function closedAtEachStep() {
  // Online, offline, with another device's change in between, and a delete after a send.
  for (const [name, run] of Object.entries<(w: ReturnType<typeof world>, t: Awaited<ReturnType<ReturnType<typeof world>['tab']>>) => Promise<void>>({
    async online(_, t) { t.add('n1'); await settle(); t.remove('n1'); t.add('n2'); await settle(); },
    async 'with a conflict'(w, t) { t.add('n0'); await settle(); w.elsewhere((d) => ({ ...d, [TIMES]: JSON.stringify([time('x1'), ...JSON.parse(d[TIMES])]) })); t.add('n1'); await settle(); t.remove('n1'); t.add('n2'); await settle(); },
  })) {
    let step = 1, last = false;
    for (; !last; step++) {
      const w = world();
      const base = await w.tab().then((t) => t.open());
      base.add('b1');
      await settle();
      base.close();
      const t = await w.tab().then((t) => t.open());
      t.closeAt = t.steps + step;
      let kept: string[] = [], sent: string[] = [];
      const running = run(w, t);
      await running;
      last = !t.closed;
      t.close();
      const ids = (data: AccountData | undefined) => (JSON.parse(data?.[TIMES] ?? '[]') as { id: string }[]).map((x) => x.id);
      kept = ids(w.kept()?.data); sent = w.times();
      // What the other device had deleted or made is as it was; what this one got to keep or send is there once.
      const after = await w.tab().then((x) => x.open());
      await settle();
      const now = w.times();
      const where = `${name}, closed at step ${step}: kept ${kept}, sent ${sent}, then ${now}`;
      assert.deepEqual(after.shown(), now, `${where}: shown as sent`);
      assert.equal(new Set(now).size, now.length, `${where}: nothing twice`);
      assert.ok(now.includes('b1'), `${where}: what was there stays`);
      if (w.times().includes('x1') || sent.includes('x1')) assert.ok(now.includes('x1'), `${where}: the other device's too`);
      if (kept.includes('n2') || sent.includes('n2')) assert.ok(now.includes('n2') && !now.includes('n1'), `${where}: the later state wins`);
      assert.equal(now.includes('n1'), kept.includes('n1') || (sent.includes('n1') && !kept.includes('n2')), where);
      assert.equal(after.state.dirty, false, `${where}: nothing left over`);
      checks += 6;
      after.close();
      assert.ok(step < 200);
    }
    console.log(`  closed at each of ${step - 1} steps, ${name}`);
  }
}
async function twoTabs() {
  const w = world();
  const [a, b] = [await w.tab('a').then((t) => t.open()), await w.tab('b').then((t) => t.open())];
  await drawn();
  a.add('a1');
  await settle();
  is(b.shown(), ['a1'], 'a time in one tab shows in the other');
  w.answers = false;
  a.add('a2'); b.add('b2');
  await settle();
  is([a.shown().sort(), b.shown().sort()], [['a1', 'a2', 'b2'], ['a1', 'a2', 'b2']], 'made at once in both without a connection: both have both');
  a.close();
  b.remove('a1');
  await settle();
  b.close();
  w.answers = true;
  const c = await w.tab('c').then((t) => t.open());
  is([c.shown().sort(), w.times().sort()], [['a2', 'b2'], ['a2', 'b2']], 'and nothing is lost with either closed');
  // An older version in the other tab: it knows nothing of the copy, and saves what it holds.
  const old = w.rows.get(ANN)!;
  const olderTab = { ...old.data, [TIMES]: JSON.stringify([time('o1'), ...JSON.parse(old.data[TIMES])]) };
  c.add('c1');
  await settle();
  is(w.times().includes('c1'), true, 'this version saves');
  is(old.revision !== w.rows.get(ANN)!.revision, true, 'so the older one is told of a conflict, as before');
  w.elsewhere((data) => mergeAccountData({ base: old.data, mine: olderTab, theirs: data }));
  c.add('c2');
  await settle();
  is([w.times().sort(), c.shown().sort()], [['a2', 'b2', 'c1', 'c2', 'o1'], ['a2', 'b2', 'c1', 'c2', 'o1']], 'and what it saved after reloading is merged');
}
async function badStorage() {
  for (const storage of ['blocked', 'full'] as const) {
    const w = world();
    w.storage = storage;
    const t = await w.tab().then((t) => t.open());
    t.add('t1');
    await settle();
    is([w.times(), t.state.kept, t.app.canWriteData(), t.app.wouldLose()], [['t1'], false, true, false], `${storage}: works as before there was a copy`);
    w.answers = false;
    t.app.setStorageOnline(false);
    is(t.app.canWriteData(), false, `${storage}: read-only without a connection`);
    w.answers = true;
    t.app.setStorageOnline(true);
    w.storage = 'yes';
    t.add('t2');
    await settle();
    is([w.times(), t.state.kept, w.kept()?.data], [['t2', 't1'], true, w.rows.get(ANN)!.data], `${storage}: kept again once there is room`);
  }
  // Filled up with an old copy there: it never takes the account back.
  const w = world();
  const t = await w.tab().then((t) => t.open());
  t.add('t1'); await settle();
  w.storage = 'full';
  t.add('t2'); t.remove('t1'); await settle();
  is(w.times(), ['t2'], 'saved to the account with the copy left behind');
  t.close();
  w.storage = 'yes';
  const next = await w.tab().then((x) => x.open());
  is([next.shown(), w.times()], [['t2'], ['t2']], 'the old copy is brought up to date, not sent');
}
async function newerCopy() {
  const w = world();
  w.copies.set(ANN, 'newer');
  const t = await w.tab().then((t) => t.open());
  t.add('t1');
  await settle();
  is([t.state.mode, w.times(), w.copies.get(ANN)], ['account', ['t1'], 'newer'], 'loaded from the server, saved there, the copy left alone');
  w.answers = false;
  const offline = await w.tab().then((x) => x.open(ANN, false));
  is([offline.state.mode, offline.state.error], ['loading', 'load'], 'and without the server it says so');
}
async function othersAndLeaving() {
  const w = world();
  guest.clear();
  guest.set(TIMES, '[{"id":"g1"}]');
  const t = await w.tab().then((t) => t.open());
  t.add('t1'); await settle();
  w.answers = false;
  t.add('t2'); await settle();
  t.app.activateGuestStorage();
  is(t.shown(), ['g1'], 'signed out: this device\'s own data at once');
  is(await t.app.changesLeft(), true, 'with changes waiting');
  is([w.kept()?.left, JSON.stringify(w.kept()).includes('t2'), JSON.stringify(w.kept()).includes('t1')], [true, true, false], 'only the changes stay, not her data');
  is(guest.get(TIMES), '[{"id":"g1"}]', 'nothing in the guest\'s data');
  // Someone else, on the same page and after opening it again.
  w.answers = true;
  w.session = BEN;
  w.rows.set(BEN, { data: { [TIMES]: '[]' }, revision: 1, writeId: '', savedAt: '' });
  await t.renewed(BEN);
  t.add('b1'); await settle();
  is([w.times(BEN), w.times(ANN), t.shown()], [['b1'], ['t1'], ['b1']], 'not shown or sent to someone else');
  t.app.activateGuestStorage();
  is(await t.app.changesLeft(), false, 'nothing of his waits');
  is(w.copies.has(BEN), false, 'so his copy is gone whole');
  t.close();
  w.answers = false;
  w.session = ANN;
  const back = await w.tab().then((x) => x.open());
  is([back.state.mode, back.state.error, back.app.readStoredValue(TIMES)], ['loading', 'load', null], 'signed in again without an answer: the changes alone are not shown as her data');
  w.answers = true;
  back.app.setStorageOnline(true);
  await settle();
  is([w.times(), back.shown(), w.kept()?.left], [['t2', 't1'], ['t2', 't1'], false], 'and go once the account is there');
  // Refused by the server, and signed out in another tab.
  back.app.lockSession();
  is([back.state.error, back.app.readStoredValue(TIMES), await back.app.changesLeft(), w.copies.has(ANN)], ['session', null, false, false], 'refused: nothing shown, nothing kept');
  const [one, two] = [await w.tab('1').then((x) => x.open()), await w.tab('2').then((x) => x.open())];
  await drawn();
  w.session = null;
  one.app.activateGuestStorage();
  await one.app.changesLeft();
  two.add('late');
  await settle();
  is([two.ended, two.state.error, await two.app.changesLeft(), w.kept()?.left], ['ann signed-out', 'session', true, true], 'a tab still open does not bring the copy back; what it had made waits');
  // A copy of someone whose session went without a word.
  w.copies.set('old', { userId: 'old', email: null, seq: 3, marks: ['m'], left: false, data: { [TIMES]: '[]' }, base: { [TIMES]: '[]' }, revision: 2, sent: null });
  await one.app.tidyCopies(null);
  is([w.copies.has('old'), w.copies.has(ANN)], [false, true], 'tidied, but for what waits');
}
async function deleted() {
  for (const how of ['keep', 'drop'] as const) {
    const w = world();
    guest.clear();
    guest.set(TIMES, JSON.stringify([time('g1')]));
    const t = await w.tab().then((t) => t.open());
    t.add('t1'); await settle();
    w.answers = false;
    t.add('t2'); await settle();
    t.close();
    w.answers = true; w.gone = true; w.rows.set(ANN, null);
    const next = await w.tab().then((x) => x.open());
    is([next.ended, next.state.error, next.app.readStoredValue(TIMES), await next.app.changesLeft()], ['ann gone', 'session', null, true], 'gone: found out, nothing shown, the changes wait');
    is(w.rows.get(ANN), null, 'and no empty account is made');
    await next.app.settleWaiting(ANN, how);
    next.app.activateGuestStorage();
    await settle();
    is([next.shown(), w.copies.has(ANN)], [how === 'keep' ? ['t2', 'g1'] : ['g1'], false], `${how}: ${how === 'keep' ? 'this device\'s now, without the rest of the account' : 'nothing is left'}`);
    next.close();
    const mine = await w.tab().then((x) => x.open(BEN));
    mine.close();
  }
}
async function held() {
  const w = world();
  const t = await w.tab().then((t) => t.open());
  t.add('t1'); await settle();
  let told = 0;
  t.app.subscribeData(() => { told++; });
  const release = t.app.holdAccountChanges();
  w.elsewhere((data) => ({ ...data, [TIMES]: JSON.stringify([time('x1'), ...JSON.parse(data[TIMES])]) }));
  await t.app.reloadAccount();
  t.add('t2'); await settle();
  is([t.shown(), told, w.times()], [['t2', 't1'], 0, ['t2', 'x1', 't1']], 'while something is timed: sent whole, and nothing on screen changes');
  t.remove('t1'); await settle();
  is(w.times(), ['t2', 'x1'], 'a delete too');
  release(); await settle();
  is([t.shown(), told, t.state.dirty], [['t2', 'x1'], 1, false], 'shown once it is over');
  // A lost answer, then the same change taken back before it is sent again.
  const save = t.remote.save;
  t.remote.save = async (...args) => { await save(...args); throw new Error('lost'); };
  t.add('t3'); await settle();
  t.remote.save = save;
  t.remove('t3');
  await t.app.flushAccount(); await settle();
  is([w.times(), t.state.dirty], [['t2', 'x1'], false], 'sent, unanswered, then deleted: it stays deleted');
}
/** Storage, or the lock, that never answers: the server does not wait for it. In real time. */
async function serverFirst() {
  for (const what of ['well', 'storage', 'lock', 'both'] as const) {
    const w = world();
    const first = await w.tab().then((t) => t.open());
    first.add('t1'); await settle(); await drawn();
    first.close();
    if (what === 'storage' || what === 'both') w.storage = 'never';
    if (what === 'lock' || what === 'both') w.locks.stick(`cfop-account-save:${ANN}`);
    const t = await w.tab();
    const within = async (ms: number, done: () => boolean, name: string) => { const from = Date.now(); while (!done()) { assert.ok(Date.now() - from < ms, `${what}: ${name} within ${ms} ms`); await pass(5); } checks++; return Date.now() - from; };
    void t.open();
    const took = [await within(300, () => t.state.mode === 'account' && t.shown().includes('t1'), 'opened')];
    t.add('t2'); took.push(await within(800, () => w.times().includes('t2'), 'the first save'));
    t.add('t3'); took.push(await within(300, () => w.times().includes('t3'), 'the next'));
    await within(300, () => !t.state.dirty, 'and it is known');
    console.log(`  ${what === 'well' ? 'all well' : `no answer from ${what === 'both' ? 'storage and lock' : what}`}: open ${took[0]} ms, first save ${took[1]} ms, next ${took[2]} ms`);
    t.close();
  }
}
/** Told that there is a connection while the copy is still read, as the iOS app is at every start: the copy has its moment all the same, and with it the revision is enough. */
async function connectionTold() {
  const w = world();
  const first = await w.tab().then((t) => t.open());
  first.add('t1'); await settle(); await drawn();
  first.close();
  const asked: string[] = [];
  let read = () => {};
  const reading = new Promise<void>((resolve) => { read = resolve; });
  w.line = async (op, when) => { if (when === 'ask') asked.push(op); };
  w.busy = async (op) => { if (op === 'read') await reading; };
  // The moment does not pass by itself here, however slow this machine is.
  faster = 0.01;
  const t = await w.tab().then((x) => x.open());
  t.app.setStorageOnline(true);
  await settle();
  is([asked, t.state.mode], [[], 'loading'], 'the server is not asked before the copy had its moment');
  read();
  await settle();
  is([asked, t.state.mode, t.shown()], [['revision'], 'account', ['t1']], 'then for its revision alone, once');
  t.close();
  faster = 1;
}
/** A copy that cannot be read is not none: what waits in it goes once it can be. */
async function unread() {
  faster = 100;
  for (const left of [false, true]) {
    const w = world();
    const t = await w.tab().then((x) => x.open());
    t.add('t1'); await settle();
    w.answers = false;
    t.add('t2'); t.remove('t1'); await settle();
    if (left) { t.app.activateGuestStorage(); await t.app.changesLeft(); }
    t.close();
    w.elsewhere((data) => ({ ...data, [TIMES]: JSON.stringify([time('x1'), ...JSON.parse(data[TIMES])]) }));
    w.answers = true;
    const kept = structuredClone(w.kept());
    w.fault = () => 'lost';
    const next = await w.tab().then((x) => x.open());
    await pass(10); await settle();
    is([next.state.mode, next.shown(), next.state.dirty], ['account', ['x1', 't1'], false], 'the server\'s, without waiting for the copy');
    await pass(60);
    is([next.state.kept, next.app.canWriteData()], [false, true], 'said not to be kept meanwhile, truly');
    next.add('t3'); await settle(); await pass(20);
    is([w.times(), w.kept()], [['t3', 'x1', 't1'], kept], 'saved, and the copy is not written over');
    w.fault = null;
    await pass(700); await settle();
    is([w.times(), next.shown(), next.state.kept, next.state.dirty, w.kept()?.data], [['t3', 'x1', 't2'], ['t3', 'x1', 't2'], true, false, w.rows.get(ANN)!.data], 'then what waited goes too, the deletion as well');
    next.close();
  }
  faster = 1;
}
/** Storage that worked and stops: said, held by the page, and kept again later. */
async function stalls() {
  faster = 100;
  const w = world();
  const t = await w.tab().then((x) => x.open());
  t.add('t1'); await settle(); await pass(10); await settle();
  is([t.state.kept, w.kept()?.data], [true, w.rows.get(ANN)!.data], 'kept');
  w.answers = false; t.app.setStorageOnline(false);
  w.fault = () => 'lost';
  t.add('t2'); await pass(40);
  is([t.state.kept, t.state.stuck, t.app.canWriteData(), t.app.wouldLose()], [false, true, true, true], 'offline and silent: not kept, still usable, and closing would lose it');
  t.add('t3');
  w.fault = null;
  await pass(500); await settle();
  is([t.state.kept, t.state.stuck, t.app.wouldLose(), (JSON.parse(w.kept()!.data[TIMES]) as { id: string }[]).map((x) => x.id)], [true, false, false, ['t3', 't2', 't1']], 'kept again by itself');
  // Given up, and written all the same after the time was deleted: nobody else's, so it does not come back.
  w.fault = () => 'late';
  t.add('t4'); await pass(20); t.remove('t4'); await pass(150);
  w.fault = null;
  await pass(700); await settle();
  is([t.shown(), (JSON.parse(w.kept()!.data[TIMES]) as { id: string }[]).map((x) => x.id)], [['t3', 't2', 't1'], ['t3', 't2', 't1']], 'a write that was given up is not taken for another tab\'s');
  w.answers = true; t.app.setStorageOnline(true);
  for (let ms = 0; t.state.dirty && ms < 1000; ms += 5) await pass(5);
  is([w.times(), t.state.dirty], [['t3', 't2', 't1'], false], 'and all is sent');
  // Signed out while it is silent: what waited is written once it answers.
  w.answers = false; t.add('t5'); await settle();
  w.fault = () => 'lost'; t.add('t6'); await pass(5);
  t.app.activateGuestStorage(); await pass(60);
  w.fault = null; await pass(900); await settle();
  is([w.kept()?.left, JSON.stringify(w.kept()).includes('t6')], [true, true], 'signed out meanwhile: the changes wait all the same');
  t.close();
  faster = 1;
}
/** Loading what an older version saved, and changing nothing, sends nothing: its settings have an order of their own. */
async function nothingChanged() {
  for (const settings of [
    '{"aufDisplay":"cube","trainerMode":"standard","randomAuf":false,"colorTheme":"light","alignAuf":true}',
    '{"alignAuf":true,"solves":{"cfop":{"inspection":true,"top":"white","front":"green"}},"colorTheme":"dark","randomAuf":false}',
    '{"aufDisplay":"cube","solves":{},"unknown":1,"trainerMode":"inverse"}', 'null', 'not json',
  ]) {
    const w = world();
    const data = { 'pll-app:practice-settings:v1': settings, [LOCALE]: 'ja', [TIMES]: '[{"id":"a","seconds":1}]' };
    w.rows.set(ANN, { data, revision: 7, writeId: '', savedAt: '2026-10-01T00:00:00.000Z' });
    const t = await w.tab().then((x) => x.open());
    await drawn();
    is([w.saves.length, t.state.dirty, w.rows.get(ANN)!.data], [0, false, data], `nothing sent: ${settings}`);
    w.elsewhere((d) => ({ ...d, [LOCALE]: 'fr' }));
    await t.app.reloadAccount(); await settle();
    is([w.saves.length, t.state.dirty, t.app.readStoredValue(LOCALE)], [0, false, 'fr'], 'nor after a change from elsewhere');
    t.close();
  }
}
type Tab = Awaited<ReturnType<ReturnType<typeof world>['tab']>>;
const idsIn = (data: AccountData | undefined) => (JSON.parse(data?.[TIMES] ?? '[]') as { id: string }[]).map((x) => x.id);
const until = () => { let go!: () => void; const wait = new Promise<void>((resolve) => { go = resolve; }); return Object.assign(wait, { go }); };
type Listed = { id: string; pllId: string; auf: string; algorithm: string; times: { id: string }[]; isStarred: boolean; createdAt: string; updatedAt: string; v: number };
const listOf = (t: Pick<Tab, 'app'>) => JSON.parse(t.app.readStoredValue(ALGORITHMS) ?? '[]') as Listed[];
const listPresets = (t: Pick<Tab, 'app'>) => {
  const list = listOf(t), createdAt = '2026-12-01T00:00:00.000Z';
  const presets = [['T', "R U R'"], ['F', "F R F'"]].map(([pllId, algorithm]) => ({ id: `${PRESET_ID_PREFIX}${pllId}`, pllId, auf: 'U0', algorithm, times: [], isStarred: true, createdAt, updatedAt: createdAt, v: PRESETS_LISTED }));
  const missing = presets.filter(({ id }) => !list.some((record) => record.id === id));
  if (missing.length) t.app.writeStoredValue(ALGORITHMS, JSON.stringify([...list, ...missing]));
};
const timeOn = (t: Pick<Tab, 'app'>, id: string, which = 0) => t.app.writeStoredValue(ALGORITHMS, JSON.stringify(listOf(t).map((record, i) => {
  if (i !== which) return record;
  const made = time(id);
  return { ...record, times: [made, ...record.times], updatedAt: made.recordedAt };
})));
const timesOn = (data: AccountData | undefined) => (JSON.parse(data?.[ALGORITHMS] ?? '[]') as Listed[]).flatMap((record) => record.times.map((x) => x.id));
/** The presets have the same ids on every device: lists begun on two, one of them practised on without a connection. */
async function refusedSave() {
  const w = world(), other = world(w.rows);
  const t = await w.tab().then((x) => x.open());
  w.answers = false; t.app.setStorageOnline(false);
  listPresets(t); timeOn(t, 't1'); timeOn(t, 't2');
  t.app.writeStoredValue(ALGORITHMS, JSON.stringify([...listOf(t), { ...listOf(t)[0], id: 'own', algorithm: "R U R' F", times: [], isStarred: false }]));
  await settle();
  const b = await other.tab().then((x) => x.open());
  listPresets(b); await settle();
  w.answers = true; t.app.setStorageOnline(true); await settle();
  is([timesOn(w.rows.get(ANN)!.data), listOf(t).map(({ id }) => id).includes('own'), t.state.dirty], [['t2', 't1'], true, false], 'a save that was refused is not taken for one that arrived');
  // One without an answer, sent again; its answer comes after a newer version was loaded.
  w.line = async (op, when) => { if (op === 'save' && when === 'answer') throw new Error('lost'); };
  t.add('a1'); await settle(); t.close();
  const [load, save] = [until(), until()];
  w.line = async (op, when) => { if (op === 'load' && when === 'ask') await load; if (op === 'save' && when === 'answer') await save; };
  const again = await w.tab().then((x) => x.open());
  again.add('a2'); await settle();
  other.elsewhere((data) => ({ ...data, [TIMES]: JSON.stringify([time('x1'), ...JSON.parse(data[TIMES])]) }));
  load.go(); await settle(); w.line = null; save.go(); await settle(); await settle();
  is([w.times(), again.shown(), again.state.dirty], [['x1', 'a2', 'a1'], ['x1', 'a2', 'a1'], false].map((x) => (Array.isArray(x) ? expectOrder(x, w.times()) : x)), 'nor does a late answer take the account back');
}
/** The same ids in the order the server has them: which of two times is first is not what is checked. */
const expectOrder = (ids: string[], there: string[]) => (ids.length === there.length && ids.every((id) => there.includes(id)) ? there : ids);
async function lateLoad() {
  for (const saves of [1, 2]) {
    const w = world();
    const first = await w.tab().then((x) => x.open()); await drawn(); first.close();
    w.elsewhere((data) => ({ ...data, [TIMES]: JSON.stringify([time('x1')]) }));
    const [load, save] = [until(), until()];
    let loads = 0, sent = 0;
    w.line = async (op, when) => {
      if (op === 'load' && when === 'answer' && ++loads === 1) await load;
      if (op === 'save' && when === 'answer' && ++sent === 2) await save;
    };
    const t = await w.tab().then((x) => x.open());
    t.add('t1'); await settle();
    if (saves === 2) { t.add('t2'); await settle(); }
    load.go(); await settle();
    const want = saves === 2 ? ['t2', 't1', 'x1'] : ['t1', 'x1'];
    is(t.shown(), want, `a load older than what was saved since is not taken (${saves})`);
    save.go(); await settle(); await settle();
    is([w.times(), t.shown(), idsIn(w.kept()?.data)], [want, want, want], 'on the server, on screen and in the copy');
    t.close();
  }
  // Signed out while it is on its way: the next to sign in is loaded.
  const w = world(), load = until();
  w.rows.set(BEN, { data: { [TIMES]: '[]' }, revision: 1, writeId: '', savedAt: '' });
  w.line = async (op, when) => { if (op === 'load' && when === 'answer') await load; };
  const t = await w.tab().then((x) => x.open());
  t.app.activateGuestStorage(); await settle();
  w.line = null; w.session = BEN;
  await t.renewed(BEN);
  is([t.state.mode, t.state.userId], ['account', BEN], 'signed out during a load: the next one is loaded');
}
async function chosenTwice() {
  for (const imported of [false, true]) for (const sameDevice of [true, false]) {
    guest.clear();
    guest.set(TIMES, JSON.stringify([time('g1')]));
    const w = world(); w.rows.set(ANN, null);
    const other = sameDevice ? w : world(w.rows);
    const [a, b] = [await w.tab().then((x) => x.open()), await other.tab().then((x) => x.open())];
    is([a.state.mode, b.state.mode], ['choice', 'choice'], 'a new account open twice: both ask');
    await a.app.initializeAccount(imported); await settle();
    await b.app.initializeAccount(imported); await settle();
    is([a.state.mode, b.state.mode, b.state.dirty, b.state.saving, w.times()], ['account', 'account', false, false, imported ? ['g1'] : []], 'and both go on once chosen, with the same account');
    a.close(); b.close();
  }
  guest.clear();
}
async function signedOutElsewhere() {
  for (const waiting of [false, true]) {
    const w = world();
    w.elsewhere((data) => ({ ...data, [TIMES]: JSON.stringify([time('t1')]) }));
    const a = await w.tab('a').then((x) => x.open()); await drawn();
    const [b, c] = [await w.tab('b').then((x) => x.open()), await w.tab('c').then((x) => x.open())];
    await drawn();
    c.asleep = true;
    w.answers = false; for (const t of [a, b, c]) t.app.setStorageOnline(false);
    if (waiting) { a.add('t2'); await settle(); }
    const old = w.kept()!;
    w.session = null; a.app.activateGuestStorage();
    is(await a.app.changesLeft(), waiting, 'signed out without a connection'); await settle();
    is([b.ended, b.app.readStoredValue(TIMES), w.kept()?.left ?? null], ['ann signed-out', null, waiting ? true : null], 'the other tab stops showing the account, and does not write it back');
    // Signed in again. A tab that slept through all of it still knows the old copy, and the new one has counted to the same.
    w.session = ANN; w.answers = true;
    a.app.setStorageOnline(true); await a.renewed(); await drawn();
    w.answers = false; a.app.setStorageOnline(false);
    a.add('n1'); await settle();
    w.copies.set(ANN, { ...w.kept()!, seq: old.seq });
    c.add('c1'); await settle();
    is(['n1', 'c1', 't1'].filter((id) => !idsIn(w.kept()?.data).includes(id)), [], 'it adds to the new copy and does not write over it');
    c.close();
    a.close(); b.close();
  }
  // Two tabs left at once: the second adds to what the first left, and takes nothing out of it.
  const w = world();
  const a = await w.tab('a').then((x) => x.open()); a.add('t1'); await settle(); await drawn();
  const b = await w.tab('b').then((x) => x.open());
  w.answers = false;
  a.add('t2'); await settle(); b.add('t3');
  a.app.activateGuestStorage(); b.app.activateGuestStorage();
  await a.app.changesLeft(); await b.app.changesLeft(); await settle();
  a.close(); b.close(); w.answers = true;
  const c = await w.tab('c').then((x) => x.open());
  is([w.times().sort(), c.shown().sort()], [['t1', 't2', 't3'], ['t1', 't2', 't3']], 'two tabs signed out at once: everything goes at the next sign-in');
}
/** No row for this user, and the account is still there: another user's session by now, never an empty account. */
async function noRow() {
  const w = world();
  const t = await w.tab().then((x) => x.open());
  t.add('t1'); await settle(); await drawn();
  w.answers = false; t.add('t2'); await settle(); t.close();
  w.answers = true;
  const a = await w.tab();
  w.session = BEN;
  await a.open();
  is([a.state.mode, a.shown(), idsIn(w.kept()?.base), w.kept()?.revision], ['account', ['t2', 't1'], ['t1'], 2], 'nothing taken for deleted, and the version it began from stays known');
  a.close();
  w.session = ANN;
  const b = await w.tab().then((x) => x.open());
  is([w.times(), b.state.dirty], [['t2', 't1'], false], 'and what waited goes with her own session');
}
/** Signing out in one tab looks at the copy, another keeps a time in it and closes unwarned, and only then is the copy removed. */
async function keptMeanwhile() {
  const w = world();
  const a = await w.tab('a').then((x) => x.open()); await drawn();
  const b = await w.tab('b').then((x) => x.open()); await drawn();
  w.answers = false; for (const t of [a, b]) t.app.setStorageOnline(false);
  const removal = until();
  w.busy = async (op) => { if (op === 'remove') await removal; };
  a.app.activateGuestStorage(); await settle();
  b.add('t1'); await settle();
  is([idsIn(w.kept()?.data), b.app.wouldLose()], [['t1'], false], 'kept by the other tab, which may close');
  b.close();
  removal.go(); w.busy = null;
  is([await a.app.changesLeft(), w.kept()?.left, idsIn(w.kept()?.data)], [true, true, ['t1']], 'signing out removes only the copy it looked at: the time waits');
  a.close(); w.answers = true;
  const c = await w.tab('c').then((x) => x.open());
  is([w.times(), c.shown()], [['t1'], ['t1']], 'and goes at the next sign-in');
}
/** Signed out from elsewhere while storage is silent: closing the page still warns, until the changes are written. */
async function onlyInThePage() {
  for (const again of [false, true]) {
    faster = 100;
    const w = world();
    const t = await w.tab().then((x) => x.open()); await pass(10); await settle();
    w.answers = false; t.app.setStorageOnline(false);
    w.fault = () => 'lost';
    t.add('t1'); await pass(40);
    is(t.app.wouldLose(), true, 'in the page only: closing warns');
    t.app.lockSession(); await settle();
    is([t.state.dirty, t.app.wouldLose()], [false, true], 'signed out: it still does');
    if (again) {
      w.answers = true; t.app.setStorageOnline(true); void t.renewed(); await pass(60); await settle();
      is([t.state.mode, t.shown(), t.app.wouldLose()], ['account', [], true], 'and after signing in again, where the time cannot be shown yet');
    }
    w.fault = null; await pass(900); await settle();
    is([t.app.wouldLose(), idsIn(w.kept()?.data), again ? w.times() : w.kept()?.left], [false, ['t1'], again ? ['t1'] : true], 'until it is written');
    // Nothing of it in the page any more: signing out with everything kept or saved does not warn.
    t.app.activateGuestStorage();
    is(t.app.wouldLose(), false, 'and not without a reason');
    t.close();
  }
  faster = 1;
}
/** The server's row put back by hand to an earlier version, or deleted with the account still there: gone on from, with everything the devices have. */
async function putBack() {
  type Case = { name: string; row: 'earlier' | 'none'; tabs: 1 | 2; waiting: boolean };
  const all: Case[] = (['earlier', 'none'] as const).flatMap((row) => ([1, 2] as const).flatMap((tabs) => [false, true].map((waiting) => ({ row, tabs, waiting, name: `${row}, ${tabs} tabs${waiting ? ', changes waiting' : ''}` }))));
  for (const { name, row, tabs, waiting } of all) {
    const w = world();
    const a = await w.tab('a').then((x) => x.open()); await drawn();
    a.add('t1'); await settle();
    const earlier = structuredClone(w.rows.get(ANN)!);
    a.add('t2'); await settle(); a.add('t3'); await settle();
    const b = tabs === 2 ? await w.tab('b').then((x) => x.open()) : null; await settle();
    if (waiting) { w.answers = false; a.add('w1'); a.remove('t2'); await settle(); w.answers = true; }
    w.rows.set(ANN, row === 'earlier' ? earlier : null);
    const have = waiting ? ['t1', 't3', 'w1'] : ['t1', 't2', 't3'];
    a.add('n1'); await a.app.flushAccount(); await settle(); await settle();
    is([w.times().sort(), a.shown().sort(), a.state.dirty, a.state.error], [[...have, 'n1'].sort(), [...have, 'n1'].sort(), false, null], `${name}: saved again, with what the row lacked`);
    const saves = w.saves.length;
    if (b) {
      b.add('n2'); await settle(); await settle();
      a.add('n3'); await settle(); await settle();
      b.remove('n1'); await settle(); await settle();
      have.push('n2', 'n3');
      is([w.times().sort(), a.shown().sort(), b.shown().sort(), b.state.dirty], [have.sort(), have, have, false], `${name}: the other tab goes on from it too`);
      is(w.saves.length - saves, 3, `${name}: a save for each change`);
    } else { have.push('n1'); have.sort(); }
    a.close(); b?.close();
    const next = await w.tab().then((x) => x.open()); await drawn();
    is([next.shown().sort(), next.state.dirty, w.kept()?.revision], [have, false, w.rows.get(ANN)!.revision], `${name}: and the next time, with the copy at the server's revision`);
    next.close();
  }
  // Found on opening: only the changes had waited, from a sign-out.
  for (const row of ['earlier', 'none'] as const) {
    const w = world();
    const t = await w.tab().then((x) => x.open()); await drawn();
    const earlier = structuredClone(w.rows.get(ANN)!);
    t.add('t1'); await settle();
    w.answers = false; t.add('t2'); await settle();
    t.app.activateGuestStorage(); await t.app.changesLeft(); t.close();
    w.answers = true; w.rows.set(ANN, row === 'earlier' ? earlier : null);
    const next = await w.tab().then((x) => x.open()); await settle();
    is([next.state.mode, next.state.dirty, w.times(), next.shown()], ['account', false, ['t2'], ['t2']], `${row}: what waited begins it`);
    next.close();
  }
  // Asked for before a save and answered after it: late, not put back (the case the revision is compared for).
  const w = world(), load = until();
  const first = await w.tab().then((x) => x.open()); await drawn(); first.close();
  w.elsewhere((data) => ({ ...data, [TIMES]: JSON.stringify([time('x1')]) }));
  const t = await w.tab().then((x) => x.open());
  w.line = async (op, when) => { if (op === 'load' && when === 'answer') await load; };
  w.elsewhere((data) => ({ ...data, [LOCALE]: 'fr' }));
  void t.app.reloadAccount(); await settle();
  w.line = null; t.add('t1'); await settle(); t.remove('x1'); await settle();
  load.go(); await settle(); await settle();
  is([w.times(), t.shown(), t.state.dirty], [['t1'], ['t1'], false], 'a late answer is not taken for a row put back: what was deleted since stays deleted');
}
/** Put back by hand as docs/accounts.md says, above the revision it had: every device takes it as it is, and sends what waits. */
async function putBackAbove() {
  const w = world(), other = world(w.rows);
  const a = await w.tab().then((x) => x.open()); a.add('t1'); await settle();
  const earlier = structuredClone(w.rows.get(ANN)!);
  a.add('t2'); await settle(); await drawn();
  const b = await other.tab().then((x) => x.open()); await drawn();
  w.answers = false; a.app.setStorageOnline(false); a.add('w1'); await settle();
  w.rows.set(ANN, { ...earlier, revision: w.rows.get(ANN)!.revision + 1 });
  b.add('n1'); await settle();
  w.answers = true; a.app.setStorageOnline(true); await a.app.reloadAccount(); await settle(); await b.app.reloadAccount(); await settle();
  is([w.times().sort(), a.shown().sort(), b.shown().sort()], [['n1', 't1', 'w1'], ['n1', 't1', 'w1'], ['n1', 't1', 'w1']], 'a row put back above the old revision is the account\'s, with what waited and what came after');
  a.close(); b.close();
}
/**
 * The same at random: the row put back or deleted, with up to four tabs of
 * one device. Not with two devices: below the old revision the server comes
 * to a number the other has different data for, and cannot tell its save from
 * a good one. So a row is put back above it (docs/accounts.md).
 */
async function putBackAtRandom(runs: number, seed: number) {
  faster = 500;
  for (let run = 0; run < runs; run++) {
    let x = (seed + run) * 2654435761 >>> 0;
    const random = (n: number) => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
    const w = world();
    const tabs: Tab[] = [];
    const made: string[] = [], gone = new Set<string>(), log: string[] = [];
    const earlier = [structuredClone(w.rows.get(ANN)!)];
    for (let n = 1 + random(4); n > 0; n--) { tabs.push(await w.tab().then((t) => t.open())); await settle(); }
    await drawn();
    const steps = async (count: number, back: boolean) => {
      for (let i = 0; i < count; i++) {
        const at = random(tabs.length), t = tabs[at], what = random(10);
        if (what < 6) { const id = `r${made.length}`; t.add(id); made.push(id); log.push(`${at} add ${id}`); }
        else if (what < 8 && t.shown().length) { const id = t.shown()[random(t.shown().length)]; t.remove(id); gone.add(id); log.push(`${at} remove ${id}`); }
        else if (back && what === 8) { w.answers = !w.answers; for (const tab of tabs) tab.app.setStorageOnline(w.answers); log.push(`${w.answers ? 'online' : 'offline'}`); }
        if (random(2)) await settle();
        if (!back) { await settle(); earlier.push(structuredClone(w.rows.get(ANN)!)); }
      }
    };
    const calm = async () => {
      w.answers = true;
      for (const t of tabs) t.app.setStorageOnline(true);
      const busy = () => tabs.some((t) => t.state.dirty || t.state.saving || !t.state.kept);
      for (let ms = 0; ms < 1000 && busy(); ms += 5) await pass(5);
      for (const t of tabs) { await t.app.reloadAccount(); await settle(); }
      for (let ms = 0; ms < 1000 && busy(); ms += 5) await pass(5);
    };
    await steps(6, false); await calm();
    const which = random(earlier.length + 1);
    w.rows.set(ANN, earlier[which] ?? null); log.push(which < earlier.length ? `back to revision ${earlier[which].revision}` : 'row deleted');
    await steps(8, true); await calm();
    const where = `run ${seed + run}: ${log.join(', ')}`;
    const saves = w.saves.length;
    await pass(10); await calm();
    is(w.saves.length, saves, `${where}: nothing goes on saving`);
    is(made.filter((id) => !gone.has(id) && !w.times().includes(id)), [], `${where}: nothing lost`);
    is(w.times().length, new Set(w.times()).size, `${where}: nothing twice`);
    for (const t of tabs) { is([t.shown().sort(), t.state.dirty, t.state.error], [w.times().sort(), false, null], `${where}: every tab shows the same`); t.close(); }
  }
  faster = 1;
}
/** A tab closed while its save waits to be tried again is gone: it does nothing later, and the next tab's save goes at once. */
async function closedWaiting() {
  faster = 100;
  const w = world();
  const a = await w.tab().then((x) => x.open());
  w.answers = false; a.add('t1'); await settle();
  is([a.state.dirty, a.state.saving], [true, false], 'the save failed and waits');
  a.close();
  const steps = a.steps;
  // Past its next try.
  await pass(60); await settle();
  is(a.steps, steps, 'a closed tab tries nothing again');
  w.answers = true;
  const b = await w.tab().then((x) => x.open());
  b.add('t2'); await settle();
  is([w.times(), b.state.dirty], [['t2', 't1'], false], 'and holds up no other tab');
  b.close();
  faster = 1;
}
/** Storage fills up between recording a time and deleting it: the old copy does not bring it back. */
async function filledUp() {
  const w = world();
  const t = await w.tab().then((x) => x.open()); await drawn();
  w.line = async (op, when) => { if (op === 'save' && when === 'answer') { await settle(); w.storage = 'full'; } };
  t.add('mistake'); await settle(); await settle();
  is([w.times(), t.state.kept, w.kept() ?? null], [['mistake'], false, null], 'saved: the copy that cannot be brought up to date, and calls it waiting, goes');
  t.remove('mistake'); await settle(); await settle();
  is([w.times(), t.app.wouldLose()], [[], false], 'deleted and saved');
  t.close(); w.storage = 'yes'; w.line = null;
  const next = await w.tab().then((x) => x.open());
  is([next.shown(), w.times()], [[], []], 'and it stays deleted');
}
/** Two devices with two tabs each: changes anywhere, connections and tabs coming and going. */
async function atRandom(runs: number, seed: number) {
  for (let run = 0; run < runs; run++) {
    let x = (seed + run) * 2654435761 >>> 0;
    const random = (n: number) => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
    const first = world();
    const devices = [first, world(first.rows)].map((w) => ({ w, tabs: [] as Awaited<ReturnType<typeof w.tab>>[] }));
    const made = new Set<string>(), gone = new Set<string>(), log: string[] = [];
    for (let i = 0, id = 0; i < 24; i++) {
      const at = random(2), { w, tabs } = devices[at];
      const t = tabs[random(tabs.length || 1)];
      const what = random(12);
      if (!t || (what === 0 && tabs.length < 2)) { log.push(`${at} open`); tabs.push(await w.tab().then((x) => x.open(ANN, w.answers))); }
      else if (what === 1) { await settle(); while (t.app.wouldLose()) await pass(5); t.close(); tabs.splice(tabs.indexOf(t), 1); log.push(`${at} close`); }
      else if (what === 2) { w.answers = !w.answers; log.push(`${at} ${w.answers ? 'online' : 'offline'}`); if (w.answers) for (const tab of tabs) await tab.renewed(); }
      else if (t.app.canWriteData()) {
        const shown = t.shown().filter((x) => !gone.has(x));
        if (what < 5 && shown.length) { const one = shown[random(shown.length)]; t.remove(one); gone.add(one); log.push(`${at} remove ${one}`); }
        else { t.add(`r${id}`); made.add(`r${id}`); log.push(`${at} add r${id++}`); }
      }
      if (random(3)) await settle();
    }
    await settle();
    for (const { w, tabs } of devices) { w.answers = true; for (const tab of tabs) tab.close(); }
    for (let round = 0; round < 2; round++) for (const { w } of devices) { const t = await w.tab().then((x) => x.open()); await pass(w.kept() ? 4 : 320); await settle(); t.close(); }
    const expected = [...made].filter((x) => !gone.has(x)).sort();
    const where = `run ${seed + run}: ${log.join(', ')}`;
    for (const { w } of devices) is([w.times().sort(), (JSON.parse(w.kept()!.data[TIMES]) as { id: string }[]).map((x) => x.id).sort()], [expected, expected], where);
  }
}
/**
 * Two devices with up to four tabs each, and all of it at once: answers from
 * the server slow, late or lost before or after it acted, no lock, storage
 * full or failing, signing out and in, a practice on screen, lists of the
 * same presets begun on both. Nothing made may be lost or doubled, all must
 * agree in the end, and nothing may go on saving. A deletion may come back
 * where nobody can know of it any more (docs/accounts.md): counted, and seldom.
 */
async function everythingAtRandom(runs: number, seed: number) {
  faster = 2000;
  let deletions = 0, returned = 0;
  for (let run = 0; run < runs; run++) {
    let x = (seed + run) * 2654435761 >>> 0;
    const random = (n: number) => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
    withLocks = random(2) === 1;
    const failing = random(2) === 0, slow = random(2) ? 30 : 8;
    const first = world();
    const devices = [first, world(first.rows)].map((w) => ({ w, tabs: [] as { t: Tab; release: (() => void) | null }[] }));
    const made = new Set<string>(), gone = new Set<string>(), log: string[] = [];
    let calm = false, id = 0;
    for (const { w } of devices) w.line = async () => {
      if (calm) return;
      for (let n = random(slow); n > 0; n--) await new Promise((resolve) => setImmediate(resolve));
      if (random(8) === 0) throw new Error('lost');
    };
    const open = async (at: number) => { log.push(`${at} open`); const { w, tabs } = devices[at]; const t = await w.tab(); void t.open(ANN, w.answers); tabs.push({ t, release: null }); };
    const saves = () => devices.reduce((n, { w }) => n + w.saves.length, 0);
    for (let i = 0; i < 40; i++) {
      const at = random(2), { w, tabs } = devices[at];
      const one = tabs[random(tabs.length || 1)];
      const what = random(20);
      if (!one || (what === 0 && tabs.length < 4)) { await open(at); continue; }
      const { t } = one, ready = t.state.mode === 'account' && t.app.canWriteData();
      if (what < 8 && ready) {
        const name = `r${id++}`;
        if (what < 5) t.add(name); else { listPresets(t); timeOn(t, name, random(listOf(t).length)); }
        made.add(name); log.push(`${at} add ${name}`);
      } else if (what < 11 && ready) {
        const shown = [...t.shown(), ...listOf(t).flatMap((record) => record.times.map((time) => time.id))].filter((name) => made.has(name));
        const name = shown[random(shown.length || 1)];
        if (!name) continue;
        if (t.shown().includes(name)) t.remove(name);
        else t.app.writeStoredValue(ALGORITHMS, JSON.stringify(listOf(t).map((record) => ({ ...record, times: record.times.filter((time) => time.id !== name) }))));
        gone.add(name); log.push(`${at} remove ${name}`);
      } else if (what === 11) { w.answers = !w.answers; log.push(`${at} ${w.answers ? 'online' : 'offline'}`); for (const { t: tab } of tabs) tab.app.setStorageOnline(w.answers); }
      // Closed, or signed out, only when nothing would be lost.
      else if (what === 12 && t.state.mode === 'account' && !t.app.wouldLose()) { t.close(); tabs.splice(tabs.indexOf(one), 1); log.push(`${at} close`); }
      else if (what === 13 && tabs.every(({ t: tab }) => tab.state.mode === 'account' && !tab.app.wouldLose())) {
        log.push(`${at} out and in`);
        for (const { t: tab } of tabs) tab.app.activateGuestStorage();
        if (random(2)) await settle();
        for (const { t: tab } of tabs) void tab.renewed();
      } else if (what === 14) void t.app.reloadAccount();
      else if (what === 15) { if (one.release) one.release(); one.release = one.release ? null : t.app.holdAccountChanges(); }
      else if (what === 16) { w.storage = w.storage === 'full' ? 'yes' : 'full'; log.push(`${at} storage ${w.storage}`); }
      else if (what === 17 && failing) { const bad = random(2) === 1; w.fault = bad ? () => (['ok', 'ok', 'lost', 'late', 'slow'] as const)[random(5)] : null; log.push(`${at} storage ${bad ? 'failing' : 'well'}`); }
      for (let n = random(12); n > 0; n--) await new Promise((resolve) => setImmediate(resolve));
      if (random(4) === 0) await pass(random(8));
    }
    // All well again: everything is sent and shown everywhere.
    calm = true;
    for (const { w, tabs } of devices) {
      w.storage = 'yes'; w.fault = null; w.answers = true;
      for (const { t, release } of tabs) { release?.(); t.app.setStorageOnline(true); void t.renewed(); }
    }
    const busy = () => devices.some(({ tabs }) => tabs.some(({ t }) => t.state.mode !== 'account' || t.state.dirty || t.state.saving || !t.state.kept));
    for (let ms = 0; ms < 600 && busy(); ms += 5) await pass(5);
    await pass(30); await settle();
    // Opened again, for what waited where no tab is open any more.
    for (let round = 0; round < 2; round++) for (const at of [0, 1]) {
      await open(at); await pass(4); await settle();
      const { t } = devices[at].tabs.pop()!;
      for (let ms = 0; ms < 200 && t.state.dirty; ms += 5) await pass(5);
      t.close();
    }
    for (const { tabs } of devices) for (const { t } of tabs) { await t.app.reloadAccount(); await settle(); }
    const where = `run ${seed + run}: ${log.join(', ')}`;
    const before = saves(); await pass(20); await settle();
    is(saves(), before, `${where}: nothing goes on saving`);
    const row = w0(first), there = [...idsIn(row), ...timesOn(row)];
    is([...made].filter((name) => !gone.has(name) && !there.includes(name)), [], `${where}: nothing lost`);
    is(there.length, new Set(there).size, `${where}: nothing twice`);
    for (const { tabs } of devices) for (const { t } of tabs) is([[...t.shown(), ...listOf(t).flatMap((record) => record.times.map((time) => time.id))].sort(), t.state.mode, t.state.dirty], [[...there].sort(), 'account', false], `${where}: every tab shows the same`);
    deletions += gone.size; returned += there.filter((name) => gone.has(name)).length;
    for (const { tabs } of devices) for (const { t } of tabs) t.close();
  }
  withLocks = true;
  faster = 1;
  console.log(`  everything at random: ${runs} runs, nothing lost; ${returned} of ${deletions} deletions came back`);
  assert.ok(returned <= Math.max(3, deletions * 0.05), 'a deletion comes back seldom');
}
const w0 = (w: ReturnType<typeof world>) => w.rows.get(ANN)!.data;
const RUNS = Number(process.argv[2] ?? 300), SEED = Number(process.argv[3] ?? 1);
const random = () => atRandom(RUNS, SEED);
const allAtRandom = () => everythingAtRandom(process.argv[4] ? RUNS : Math.ceil(RUNS / 3), SEED);
const rowsAtRandom = () => putBackAtRandom(process.argv[4] ? RUNS : Math.ceil(RUNS / 10), SEED);
const PARTS = [
  atOnce, firstRun, closedAtEachStep, twoTabs, badStorage, newerCopy, othersAndLeaving, deleted, held, refusedSave, lateLoad, chosenTwice, signedOutElsewhere, noRow, closedWaiting, filledUp,
  keptMeanwhile, onlyInThePage, putBack, putBackAbove, rowsAtRandom,
  serverFirst, connectionTold, unread, stalls, nothingChanged, random, allAtRandom,
];
// A long run of one part: [runs] [seed] [part]. Every tab is a module that stays in memory, about 1 GB for a thousand runs.
for (const run of PARTS.filter(({ name }) => !process.argv[4] || name === process.argv[4])) {
  try { await run(); } catch (error) { console.error(`In ${run.name}:`); throw error; }
}
console.log(`Verified the copy of an account's data on the device (${checks} checks).`);
process.exit(0);
