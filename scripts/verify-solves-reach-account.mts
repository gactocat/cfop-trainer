// Run with Node 24, against the built app with a stand-in Supabase:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake npm run build
//   npm start -- -p 3100
//   npx playwright install chromium   # once
//   node scripts/verify-solves-reach-account.mts [base URL]
//
// A signed-in user's solves reach the account whenever they are finished
// (docs/solve.md, "Where they are kept"): before the account has loaded or
// its load has failed, offline, while the list is being read, with the page
// closed right after, and in case practice opened straight. So does a penalty set
// on a saved one later, without a connection. A guest's stay on
// the device, and nobody's go to someone else. What earlier versions left on
// the device is looked for: practice moves come in by their times, solves are
// offered once more. The stand-in is in the browser's requests; nothing
// reaches a real Supabase.
import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright';
import { MOUSE, scrambleComes, timeSolve } from './timer-keys.mts';

const BASE = (process.argv[2] ?? 'http://localhost:3100').replace(/\/$/, '');
const SUPABASE = 'http://127.0.0.1:54321';
const SESSION_KEY = 'sb-127-auth-token';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
type Solve = { id: string; event: string; recordedAt: string; penalty?: string; favorite?: boolean };

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
function person(name: string, digit: number) {
  const id = `00000000-0000-4000-8000-00000000000${digit}`;
  const now = Math.floor(Date.now() / 1000);
  const user = { id, aud: 'authenticated', role: 'authenticated', email: `${name}@example.test`, app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  /** A session good for `seconds` more; one that has ended has to be renewed first. */
  const session = (seconds = 86_400) => ({
    access_token: `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: id, aud: 'authenticated', role: 'authenticated', exp: now + seconds })}.sig`,
    token_type: 'bearer', expires_in: 3600, expires_at: now + seconds, refresh_token: `refresh-${id}`, user,
  });
  return { id, user, session };
}
const ANN = person('ann', 1);
const BEN = person('ben', 2);

const browser = await chromium.launch();

/** A device with a browser of its own, and the server's side of both accounts. */
async function device() {
  const context = await browser.newContext({ viewport: { width: 1100, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  context.setDefaultTimeout(10_000);
  const accounts = new Map([ANN, BEN].map(({ id }) => [id, { solves: [] as Solve[], saved: new Map<string, string>(), data: {} as Record<string, string>, revision: 1 }]));
  /** How each request is answered: at once, never, held until let go, or not at all (no connection). */
  const answers: Record<'account' | 'list' | 'save' | 'token', 'yes' | 'never' | 'no' | Promise<void>> = { account: 'yes', list: 'yes', save: 'yes', token: 'yes' };
  /** How many more times each is turned away though its token is good (PGRST303), as PostgREST does now and then after a quiet time. */
  const refusals = { account: 0, list: 0, save: 0, token: 0 };
  /** Whose account was asked only for the ids it has (looking for solves left behind). */
  const lookUps: string[] = [];
  await context.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const { pathname, searchParams } = new URL(request.url());
    const json = (value: unknown, status = 200) => route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(value) });
    const kind = pathname === '/rest/v1/account_data' ? 'account' : pathname === '/rest/v1/solves' ? 'list'
      : pathname.startsWith('/auth/v1/token') ? 'token' : pathname.includes('/rpc/') ? 'save' : null;
    const answer = kind ? answers[kind] : 'yes';
    if (answer === 'never') return;
    if (answer === 'no') return route.abort();
    if (pathname.startsWith('/auth/v1/token')) return json([ANN, BEN].find(({ id, user }) => [id, user.email].some((name) => request.postData()?.includes(name)))!.session());
    // Whose token it is decides, as the server's own checks do.
    const token = request.headers().authorization?.split('.')[1];
    const who = token ? (JSON.parse(Buffer.from(token, 'base64url').toString()) as { sub?: string }).sub : undefined;
    const account = who ? accounts.get(who) : undefined;
    if (!account) return json({ code: '42501', message: 'permission denied' }, 401);
    if (kind && refusals[kind] > 0) {
      refusals[kind]--;
      return json({ code: 'PGRST303', message: 'JWT issued at future' }, 401);
    }
    if (pathname === '/auth/v1/user') return json([ANN, BEN].find(({ id }) => id === who)!.user);
    const body = JSON.parse(request.postData() ?? '{}') as { p_solves?: Solve[]; p_ids?: string[]; p_expected_user_id?: string; p_data?: Record<string, string> };
    if (body.p_expected_user_id && body.p_expected_user_id !== who) return json({ code: '28000', message: 'Account session changed' }, 403);
    if (pathname.endsWith('/is_developer')) return json(false);
    if (pathname.endsWith('/save_account_data')) {
      account.data = body.p_data ?? account.data;
      return json(++account.revision);
    }
    if (pathname.endsWith('/save_solves')) {
      for (const solve of body.p_solves!) {
        account.solves = [...account.solves.filter((s) => s.id !== solve.id), solve];
        account.saved.set(solve.id, new Date().toISOString());
      }
      return json(body.p_solves!.length);
    }
    if (pathname.endsWith('/delete_solves')) {
      account.solves = account.solves.filter((s) => !body.p_ids!.includes(s.id));
      return json(1);
    }
    if (kind === 'account') {
      const row = { data: account.data, revision: account.revision };
      return json((request.headers().accept ?? '').includes('vnd.pgrst.object') ? row : [row]);
    }
    if (kind === 'list') {
      // As it is when asked for, however late the answer comes.
      const ids = searchParams.get('select') !== 'record';
      if (ids) lookUps.push(who!);
      const rows = account.solves.filter((s) => `eq.${s.event}` === searchParams.get('event'))
        .map((record) => (ids ? { id: record.id, updated_at: account.saved.get(record.id) ?? record.recordedAt } : { record }));
      if (typeof answer === 'object') await answer;
      return json(rows);
    }
    return json([]);
  });
  let page = await context.newPage();
  /** Another visit to a page on this device; the one open is closed as it is. */
  const visit = async (path: string) => {
    await page.close();
    page = await context.newPage();
    await page.goto(`${BASE}${path}`);
    return page;
  };
  /** Who is signed in on the device. Each has already chosen what to do with its solves, so none is brought in by choice. */
  const signIn = async (session: object | null) => {
    await visit('/icon.svg');
    await page.evaluate(({ key, session, ids }) => {
      if (session) localStorage.setItem(key, JSON.stringify(session));
      else localStorage.removeItem(key);
      for (const kind of ['solve', 'practice-solve']) localStorage.setItem(`cfop:${kind}-import:v1`, JSON.stringify(Object.fromEntries(ids.map((id) => [id, 'imported']))));
    }, { key: SESSION_KEY, session, ids: [ANN.id, BEN.id] });
  };
  const solvesOf = (who: typeof ANN, event = 'cfop') => accounts.get(who.id)!.solves.filter((s) => s.event === event);
  /** What an earlier version left: records in the device's database, the answers given, and the times the accounts have. */
  const leave = async (records: Solve[], decisions: Record<string, string> = {}, notes: Record<string, unknown> = {}) => {
    await visit('/icon.svg');
    await page.evaluate(({ records, decisions, notes }) => new Promise<void>((resolve, reject) => {
      localStorage.setItem('cfop:solve-import:v1', JSON.stringify(decisions));
      localStorage.removeItem('cfop:practice-solve-import:v1');
      for (const [key, value] of Object.entries(notes)) localStorage.setItem(key, JSON.stringify(value));
      const request = indexedDB.open('cfop-solves', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('solves', { keyPath: 'id' }).createIndex('event', ['event', 'recordedAt']);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const tx = request.result.transaction('solves', 'readwrite');
        for (const record of records) tx.objectStore('solves').put(record);
        tx.oncomplete = () => { request.result.close(); resolve(); };
      };
    }), { records, decisions, notes });
  };
  const as = async (who: typeof ANN | null) => {
    await visit('/icon.svg');
    await page.evaluate(({ key, session }) => (session ? localStorage.setItem(key, JSON.stringify(session)) : localStorage.removeItem(key)), { key: SESSION_KEY, session: who && who.session() });
  };
  const account = (who: typeof ANN) => accounts.get(who.id)!;
  return { context, answers, refusals, visit, signIn, solvesOf, leave, as, account, lookUps, get page() { return page; }, close: () => context.close() };
}
type Device = Awaited<ReturnType<typeof device>>;

/** A solve timed by hand. By pointer: Space waits for the account to be writable. */
async function solve(d: Device, mode = 'cfop', opened = async () => {}) {
  const page = await d.visit(`/solve/${mode}`);
  await scrambleComes(page);
  await opened();
  await timeSolve(page, MOUSE);
}
/** Offline with the app's own code still at hand, as the service worker or the iOS app has it; some of it loads late. */
async function goOffline(d: Device) {
  await d.context.route(`${BASE}/_next/static/**`, async (route) => {
    const response = await fetch(route.request().url());
    await route.fulfill({ status: response.status, contentType: response.headers.get('content-type') ?? undefined, body: Buffer.from(await response.arrayBuffer()) });
  });
  await d.context.setOffline(true);
}
const RESULT = '[data-ui="ResultHead"]';
const ROW = '[data-ui="SolveRow"]';
const OFFER = '[data-ui="ImportOffer"]';

async function until(name: string, test: () => boolean | Promise<boolean>, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 50))) if (await test()) return;
  assert.fail(name);
}
const onDevice = (page: Page) => page.evaluate(() => new Promise<string[]>((resolve, reject) => {
  const request = indexedDB.open('cfop-solves', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('solves', { keyPath: 'id' }).createIndex('event', ['event', 'recordedAt']);
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    const all = request.result.transaction('solves').objectStore('solves').getAll();
    all.onsuccess = () => { request.result.close(); resolve((all.result as { event: string }[]).map((s) => s.event)); };
  };
}));
/** Opened again with everything answering: in the account once, and in the records. */
async function arrives(d: Device, mode = 'cfop') {
  await d.context.setOffline(false);
  Object.assign(d.answers, { account: 'yes', list: 'yes', save: 'yes', token: 'yes' });
  const page = await d.visit(`/solve/${mode}/records`);
  await until('it is in the records after reopening', async () => await page.locator(ROW).count() === 1);
  await until('it reaches the account', () => d.solvesOf(ANN, mode).length === 1);
}

const DAY = 86_400_000;
let count = 0;
/** A solve as an earlier version kept it on the device, `days` ago. */
const left = (days: number, event = 'cfop'): Solve => ({
  id: crypto.randomUUID(), version: 1, event, recordedAt: new Date(Date.now() - days * DAY - ++count * 1000).toISOString(), scramble: "R U R' U' F2 D L2", ms: 12_340 + count * 100, timer: 'hand',
} as Solve);
/** A practice attempt's moves as an earlier version kept them. */
const moves = (days: number): Solve => ({
  id: crypto.randomUUID(), version: 1, event: 'pll-practice', recordedAt: new Date(Date.now() - days * DAY).toISOString(), caseId: 'T', algorithmId: 'alg-t',
  solution: "R U R' U'", seconds: 1.5, holding: 'yellow-blue', scramble: 'U R U\' R\'', turns: [{ face: 'R', amount: 1, t: 0 }], recognitionMs: null, executionMs: 1500,
} as Solve);
/** An account document with one algorithm for T that has these attempts' times. */
const timesOf = (...attempts: Solve[]) => ({
  'pll-app:algorithms:v1': JSON.stringify([{ id: 'alg-t', pllId: 'T', auf: 'U0', algorithm: "R U R' U'", isStarred: true, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
    times: attempts.map(({ id, recordedAt }) => ({ id, seconds: 1.5, recordedAt, scope: 'case' })) }]),
});
const offered = async (d: Device) => {
  await d.page.locator(OFFER).waitFor();
  return Number(/\d+/.exec(await d.page.locator(OFFER).innerText())?.[0]);
};
/** Long enough for an offer or an import that must not come. */
const quiet = (d: Device) => d.page.waitForTimeout(3000);
const idsOf = (list: Solve[]) => list.map((s) => s.id).sort();

const cases: Record<string, (d: Device) => Promise<void>> = {
  async 'finished before the account has loaded, page closed at once'(d) {
    await d.signIn(ANN.session());
    Object.assign(d.answers, { account: 'never', save: 'never' });
    await solve(d);
    await arrives(d);
    assert.deepEqual(await onDevice(d.page), [], 'the account has it, not the device');
  },
  async 'the same in another mode'(d) {
    await d.signIn(ANN.session());
    Object.assign(d.answers, { account: 'never', save: 'never' });
    await solve(d, 'cross');
    await arrives(d, 'cross');
  },
  async 'finished after the account failed to load'(d) {
    await d.signIn(ANN.session());
    d.answers.account = 'no';
    await solve(d);
    await until('it is sent all the same', () => d.solvesOf(ANN).length === 1);
    await arrives(d);
  },
  async 'offline'(d) {
    await d.signIn(ANN.session());
    Object.assign(d.answers, { account: 'no', list: 'no', save: 'no', token: 'no' });
    await solve(d, 'cfop', () => goOffline(d));
    await arrives(d);
  },
  async 'offline, with a session to be renewed'(d) {
    await d.signIn(ANN.session(-3600));
    Object.assign(d.answers, { account: 'no', list: 'no', save: 'no', token: 'no' });
    await solve(d, 'cfop', () => goOffline(d));
    assert.deepEqual(await onDevice(d.page), [], 'not left as a guest\'s');
    await arrives(d);
  },
  async 'the browser says offline, and is wrong'(d) {
    await d.context.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false }); });
    await d.signIn(ANN.session());
    await solve(d);
    await until('it reaches the account', () => d.solvesOf(ANN).length === 1);
    assert.equal(await d.page.locator(RESULT).count(), 1, 'the result stays');
  },
  async 'finished while the list is read; the list then has it'(d) {
    await d.signIn(ANN.session());
    let answer!: () => void;
    d.answers.list = new Promise<void>((resolve) => { answer = resolve; });
    await solve(d);
    await until('it is saved', () => d.solvesOf(ANN).length === 1);
    answer();
    await d.page.waitForTimeout(800);
    assert.equal(await d.page.locator(RESULT).count(), 1, 'the result stays');
    await d.page.locator('#header-actions a[href*="/stats"]').click();
    await d.page.locator(ROW).waitFor();
    assert.equal(await d.page.locator(ROW).count(), 1, 'and Stats has it');
  },
  async 'the list turned away twice, then loaded by itself'(d) {
    d.account(ANN).solves = [left(1)];
    await d.signIn(ANN.session());
    d.refusals.list = 2;
    await d.visit('/solve/cfop/records');
    await d.page.locator('[data-ui="LoadFailed"]').waitFor();
    await d.page.locator(ROW).waitFor();
    assert.deepEqual([d.refusals.list, await d.page.locator('[data-ui="LoadFailed"]').count()], [0, 0], 'after both, and no more is said');
  },
  async 'its penalty, star and delete, before the account has loaded'(d) {
    await d.signIn(ANN.session());
    Object.assign(d.answers, { account: 'never', save: 'never' });
    await solve(d);
    // A click right after the stop is taken for the stop's own (useHoldTimer).
    await d.page.waitForTimeout(800);
    await d.page.locator('[data-ui="PenaltySwitch.time"]').click();
    await d.page.locator('[data-ui="PenaltySwitch"] button').first().click();
    await d.page.locator('[data-ui="FavoriteButton"]').first().click();
    await arrives(d);
    const [kept] = d.solvesOf(ANN);
    assert.deepEqual([kept.penalty, kept.favorite], ['plus2', true], 'the penalty and the star are kept');
    await d.visit(`/solve/cfop/records/detail?id=${kept.id}`);
    await d.page.locator('[data-ui="RecordLine.delete"]').click();
    await d.page.locator('[data-ui="RecordLine.deleteConfirm"]').click();
    await until('it is deleted', () => d.solvesOf(ANN).length === 0);
    await d.visit('/solve/cfop/records');
    await d.page.waitForTimeout(1500);
    assert.deepEqual([await d.page.locator(ROW).count(), d.solvesOf(ANN).length], [0, 0], 'it does not come back');
  },
  async 'a saved solve\'s penalty, without a connection'(d) {
    const solves = [left(1), left(2), left(3)];
    d.account(ANN).solves = [...solves];
    await d.signIn(ANN.session());
    await d.visit('/solve/cfop/records');
    /** The list's times, newest first. */
    const times = () => d.page.locator(ROW).evaluateAll((rows) => rows.map((row) => /^(DNF|[\d.:]+\+?)/.exec(row.querySelector('.font-mono')!.textContent!)?.[0] ?? ''));
    const press = async (text: string) => {
      await d.page.locator('[data-ui="PenaltySwitch.time"]').click();
      await d.page.locator('[data-ui="PenaltySwitch"] button').filter({ hasText: text }).click();
      await d.page.locator(`[data-ui="PenaltySwitch"] button[aria-pressed="true"]`).filter({ hasText: text }).waitFor({ state: 'attached' });
    };
    await d.page.locator(ROW).nth(2).waitFor();
    const before = await times();
    await d.page.locator(`${ROW} a`).nth(1).click();
    // Its page is open as the connection goes: how one opens without it is the service worker's (verify-offline-pages.mts).
    await d.page.locator('[data-ui="PenaltySwitch.time"]').waitFor();
    await goOffline(d);
    Object.assign(d.answers, { account: 'no', list: 'no', save: 'no', token: 'no' });
    await press('+2');
    await d.page.locator('header a[data-nav="back"]:not([data-ui="AppHeader.logo"])').click();
    await d.page.locator(ROW).nth(2).waitFor();
    const second = `${(Number(before[1]) + 2).toFixed(before[1].split('.')[1].length)}+`;
    assert.deepEqual(await times(), [before[0], second, before[2]], 'the list has it at once, where it was');
    assert.deepEqual(d.solvesOf(ANN), solves, 'nothing is sent yet');
    // Opened anew, Supabase still out of reach.
    await d.context.setOffline(false);
    await d.visit(`/solve/cfop/records/detail?id=${solves[1].id}`);
    await d.page.locator('[data-ui="PenaltySwitch.set"][data-penalty="plus2"]').waitFor();
    await press('DNF');
    Object.assign(d.answers, { account: 'yes', list: 'yes', save: 'yes', token: 'yes' });
    await d.visit('/solve/cfop/records');
    await d.page.locator(ROW).nth(2).waitFor();
    await until('it reaches the account', () => d.solvesOf(ANN).some((s) => s.penalty === 'dnf'));
    assert.deepEqual(await times(), [before[0], 'DNF', before[2]], 'the list after it');
    assert.deepEqual([...d.solvesOf(ANN)].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)), [solves[0], { ...solves[1], penalty: 'dnf' }, solves[2]], 'and nothing else of the records is changed');
    assert.deepEqual(await onDevice(d.page), [], 'nor kept on the device as a guest\'s');
  },
  async 'a guest\'s stay on the device'(d) {
    await d.signIn(null);
    await solve(d);
    assert.deepEqual(await onDevice(d.page), ['cfop'], 'on the device');
    await d.visit('/solve/cfop/records');
    await d.page.locator(ROW).waitFor();
    await d.signIn(ANN.session());
    await d.visit('/solve/cfop/records');
    await d.page.waitForTimeout(1500);
    assert.deepEqual([await d.page.locator(ROW).count(), d.solvesOf(ANN).length], [0, 0], 'not taken by who signs in');
    // Offered as before to an account that has not chosen.
    await d.page.evaluate(() => localStorage.removeItem('cfop:solve-import:v1'));
    await d.visit('/solve/cfop/records');
    await d.page.locator(`${OFFER} button`).first().click();
    await until('imported when chosen', () => d.solvesOf(ANN).length === 1);
  },
  async 'someone else on the same device'(d) {
    await d.signIn(ANN.session());
    Object.assign(d.answers, { account: 'never', save: 'never' });
    await solve(d);
    Object.assign(d.answers, { account: 'yes', save: 'yes' });
    for (const next of [null, BEN]) {
      await d.signIn(next && next.session());
      await d.page.evaluate(() => localStorage.removeItem('cfop:solve-import:v1'));
      await d.visit('/solve/cfop/records');
      await d.page.waitForTimeout(1500);
      assert.equal(await d.page.locator(ROW).count(), 0, 'not shown to them');
      assert.equal(await d.page.locator(OFFER).count(), 0, 'nor offered');
    }
    assert.equal(d.solvesOf(BEN).length, 0, 'nor sent to their account');
    await d.signIn(ANN.session());
    await arrives(d);
  },
  async 'signed out and in as someone else without leaving the page'(d) {
    await d.signIn(ANN.session());
    d.answers.save = 'no';
    await solve(d);
    // Moves within the page, so what it holds in memory is still there.
    const go = async (path: string) => {
      await d.page.evaluate((path) => (window as unknown as { next: { router: { push(path: string): void } } }).next.router.push(path), path);
      await d.page.waitForURL(`${BASE}${path}`);
    };
    // The account's settings are not saved either, and signing out asks about them.
    d.page.on('dialog', (dialog) => void dialog.accept());
    const signOut = async () => {
      await go('/account');
      await d.page.waitForTimeout(1000);
      await d.page.getByRole('button', { name: 'Sign out' }).click();
      await d.page.locator('#account-email').waitFor();
    };
    const signInAs = async (who: typeof ANN) => {
      await d.page.locator('#account-email').fill(who.user.email);
      await d.page.locator('#account-password').fill('password');
      await d.page.locator('#account-signIn button').last().click();
      await d.page.waitForFunction(({ key, id }) => localStorage.getItem(key)?.includes(id), { key: SESSION_KEY, id: who.id });
      await d.page.waitForTimeout(1000);
      await go('/solve/cfop/records');
      await d.page.waitForTimeout(1500);
    };
    await signOut();
    d.answers.save = 'yes';
    await signInAs(BEN);
    assert.deepEqual([await d.page.locator(ROW).count(), await d.page.locator(OFFER).count(), d.solvesOf(BEN).length], [0, 0, 0], 'not theirs');
    await signOut();
    await signInAs(ANN);
    assert.deepEqual([await d.page.locator(ROW).count(), d.solvesOf(ANN).length, d.solvesOf(BEN).length], [1, 1, 0], 'its own user\'s again');
  },
  async 'another tab open does not write over one not sent'(d) {
    await d.signIn(ANN.session());
    const other = await d.context.newPage();
    await other.goto(`${BASE}/solve/cfop`);
    await other.waitForTimeout(1500);
    Object.assign(d.answers, { account: 'never', save: 'never' });
    await solve(d);
    await d.visit('/icon.svg');
    Object.assign(d.answers, { account: 'yes', save: 'yes' });
    await timeSolve(other, MOUSE);
    await until('both reach the account', () => d.solvesOf(ANN).length === 2);
  },
  async 'case practice with a smart cube, opened straight'(d) {
    await d.signIn(ANN.session());
    // The case's page puts the preset algorithms in the account.
    await d.visit('/pll/T');
    const practice = await d.page.locator('a[href*="/practice?alg="]').first().getAttribute('href');
    await d.page.waitForTimeout(1000);
    await d.visit(practice!);
    await d.page.waitForFunction(() => '__devCube' in window);
    await d.page.waitForTimeout(500);
    await d.page.evaluate(() => (window as unknown as { __devCube: { connect(): void } }).__devCube.connect());
    const run = (name: RegExp) => d.page.locator('[data-ui="TestCubePanel"]').getByRole('button', { name }).click({ timeout: 20_000 });
    await run(/Run the setup/);
    await run(/Run the solution/);
    await until('its moves reach the account', () => d.solvesOf(ANN, 'pll-practice').length === 1, 20_000);
    assert.deepEqual(await onDevice(d.page), [], 'and are not left on the device');
  },
  async 'left behind: practice moves go to the account that has their times'(d) {
    const [anns, bens, nobodys] = [moves(3), moves(2), moves(1)];
    d.account(ANN).data = timesOf(anns);
    d.account(BEN).data = timesOf(bens);
    // Whatever was chosen: with "add", all the device had went along before.
    await d.leave([anns, bens, nobodys], { [ANN.id]: 'imported', [BEN.id]: 'declined' });
    for (const [who, own] of [[ANN, anns], [BEN, bens]] as const) {
      await d.as(who);
      await d.visit('/pll/T/times');
      await until('its moves reach the account', () => d.solvesOf(who, 'pll-practice').length > 0);
      await quiet(d);
      assert.deepEqual(idsOf(d.solvesOf(who, 'pll-practice')), [own.id], 'only those of its own times');
      await d.visit('/solve/cfop/records');
      await quiet(d);
      assert.equal(await d.page.locator(OFFER).count(), 0, 'and nothing is said');
    }
    assert.equal((await onDevice(d.page)).length, 3, 'the device keeps its copies');
    d.lookUps.length = 0;
    await d.visit('/pll/T/times');
    await quiet(d);
    assert.equal(d.lookUps.length, 0, 'looked for once');
  },
  async 'left behind: solves are offered once more, then added'(d) {
    const wanted = [left(3), left(2), left(1, 'f2l')];
    const before = left(0); // from before accounts kept solves
    before.recordedAt = '2026-11-20T00:00:00.000Z';
    await d.leave([...wanted, before], { [ANN.id]: 'declined' });
    await d.as(ANN);
    d.answers.list = 'no';
    await d.visit('/solve/cfop/records');
    await quiet(d);
    assert.equal(await d.page.locator(OFFER).count(), 0, 'the account does not answer: nothing yet');
    d.answers.list = 'yes';
    for (const path of ['/solve/cfop/records', '/solve/f2l/records']) {
      await d.visit(path);
      assert.equal(await offered(d), 3, 'offered, and again when the page was closed without an answer');
      assert.equal(await d.page.locator(ROW).count(), 0, 'nothing is added by itself');
    }
    await d.visit('/solve/cfop');
    await d.page.locator('#header-actions a[href*="/stats"]').click();
    assert.equal(await offered(d), 3, 'reached from the solve page, though the account has no solves');
    if (process.env.OFFER_SHOTS) await offerShots(d, process.env.OFFER_SHOTS);
    d.answers.save = 'no';
    await d.page.locator(`${OFFER} button`).first().click();
    await d.page.locator(ROW).first().waitFor();
    d.answers.save = 'yes';
    // Closed before it was sent.
    await d.visit('/solve/cfop/records');
    await until('those counted reach the account', () => d.solvesOf(ANN).length + d.solvesOf(ANN, 'f2l').length === 3);
    assert.deepEqual(idsOf([...d.solvesOf(ANN), ...d.solvesOf(ANN, 'f2l')]), idsOf(wanted));
    await d.visit('/solve/cfop/records');
    await quiet(d);
    assert.deepEqual([await d.page.locator(OFFER).count(), await d.page.locator(ROW).count()], [0, 2], 'not offered again, nothing doubled');
    // One deleted in the account does not come back.
    await d.visit(`/solve/cfop/records/detail?id=${wanted[0].id}`);
    await d.page.locator('[data-ui="RecordLine.delete"]').click();
    await d.page.locator('[data-ui="RecordLine.deleteConfirm"]').click();
    await until('it is deleted', () => d.solvesOf(ANN).length === 1);
    await d.visit('/solve/cfop/records');
    await quiet(d);
    assert.deepEqual([await d.page.locator(OFFER).count(), await d.page.locator(ROW).count()], [0, 1], 'a deleted one stays deleted');
  },
  async 'left behind: two accounts and a guest on the device'(d) {
    const [first, second] = [left(3), left(2)];
    await d.leave([first, second], { [ANN.id]: 'imported', [BEN.id]: 'declined' });
    await d.as(null);
    await d.visit('/solve/cfop/records');
    await d.page.locator(ROW).first().waitFor();
    await quiet(d);
    assert.deepEqual([await d.page.locator(OFFER).count(), d.lookUps.length], [0, 0], 'a guest is asked nothing');
    await d.as(ANN);
    await d.visit('/solve/cfop/records');
    assert.equal(await offered(d), 2);
    await d.page.locator(`${OFFER} button`).last().click();
    await d.page.locator(OFFER).waitFor({ state: 'detached' });
    await d.visit('/solve/cfop/records');
    await quiet(d);
    assert.equal(await d.page.locator(OFFER).count(), 0, 'left where they are: not asked again');
    await d.as(BEN);
    await d.visit('/solve/cfop/records');
    assert.equal(await offered(d), 2, 'the other is asked for itself');
    assert.deepEqual([d.solvesOf(ANN).length, d.solvesOf(BEN).length], [0, 0], 'nothing goes to anyone by itself');
  },
  async 'left behind: nothing there, nothing asked'(d) {
    await d.leave([], { [ANN.id]: 'declined' });
    await d.as(ANN);
    await d.visit('/solve/cfop/records');
    await quiet(d);
    assert.deepEqual([await d.page.locator(OFFER).count(), d.lookUps.length], [0, 0], 'no offer, and the account is not asked');
  },
  async 'an import chosen at the first sign-in takes what was there then'(d) {
    const [own, later] = [left(3), left(1)];
    await d.leave([own, later], { [ANN.id]: 'wanted' }, { 'cfop:left-solves:v1': { chosen: { [ANN.id]: new Date(Date.now() - 2 * DAY).toISOString() }, solves: { [ANN.id]: { ids: [] } } } });
    await d.as(ANN);
    await d.visit('/solve/cfop/records');
    await until('it is brought in', () => d.solvesOf(ANN).length > 0);
    await quiet(d);
    assert.deepEqual(idsOf(d.solvesOf(ANN)), [own.id], 'not a solve made on the device since');
  },
};

/** The offer on the records page as a phone and a desktop window show it. */
async function offerShots(d: Device, folder: string) {
  for (const [name, width, height] of [['phone', 390, 844], ['desktop', 1440, 900]] as const) {
    await d.page.setViewportSize({ width, height });
    await d.page.waitForTimeout(500);
    await d.page.screenshot({ path: `${folder}/offer-${name}.png` });
  }
  await d.page.setViewportSize({ width: 1100, height: 1000 });
}

// Every case is run, four at a time, so a failure says which of them fail.
const failed: string[] = [];
const queue = Object.entries(cases).filter(([name]) => name.includes(process.env.ONLY ?? ''));
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const [name, run] = next;
    const d = await device();
    try {
      await run(d);
      console.log(`ok: ${name}`);
    } catch (error) {
      failed.push(name);
      console.log(`FAILED: ${name}: ${(error as Error).message}`);
      if (process.env.SHOTS) await d.page.screenshot({ path: `${process.env.SHOTS}/${failed.length}.png` }).catch(() => {});
    }
    await d.close();
  }
}));
await browser.close();
assert.deepEqual(failed, [], 'solves that did not reach the account');
console.log('solves reach the account: ok');
