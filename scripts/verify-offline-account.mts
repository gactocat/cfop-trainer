// Run with Node 24, against the built app with a stand-in Supabase:
//   export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake
//   npx playwright install chromium webkit   # once; ENGINE=webkit (or chromium) for one of the two
//   npm run build && npm start -- -p 3100
//   node scripts/verify-offline-account.mts http://localhost:3100 [case...]
//   npm run build:ios:web
//   node scripts/verify-offline-account.mts out [case...]     # the iOS app's web files
//
// Practising while signed in, without a connection or with Supabase not
// answering (docs/accounts.md, "The copy on the device"), in Chromium and
// WebKit: the account shows at once, practice works and reaches it later,
// nothing goes to or comes from anybody else, and a running timer is left
// alone. The rules themselves are
// checked without a browser by verify-account-merge.mts and
// verify-account-copy.mts. The stand-in is in the browser's requests (for the
// app's files also a stand-in for its native side); nothing reaches a real
// Supabase.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { chromium, webkit, type Browser, type Locator, type Page } from 'playwright';

const target = (process.argv[2] ?? 'http://localhost:3100').replace(/\/$/, '');
const APP = !/^https?:/.test(target);
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain' };
const files = APP ? createServer((request, response) => {
  let file = join(target, decodeURIComponent(request.url!.split('?')[0]));
  try {
    if (statSync(file).isDirectory()) file = join(file, 'index.html');
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  } catch { response.writeHead(404).end(); }
}) : null;
if (files) await new Promise<void>((resolve) => { files.listen(0, '127.0.0.1', resolve); });
const BASE = files ? `http://127.0.0.1:${(files.address() as AddressInfo).port}` : target;
const SUPABASE = 'http://127.0.0.1:54321';
const SESSION_KEY = 'sb-127-auth-token';
const SHOTS = process.env.SHOTS;
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const ALGORITHMS = 'pll-app:algorithms:v1', SETTINGS = 'pll-app:practice-settings:v1', LOCALE = 'pll-app:locale:v1';
type Data = Record<string, string>;
type Row = { data: Data; revision: number; writeId: string; updated_at: string };
type Algorithm = { id: string; pllId: string; isStarred: boolean; times: { id: string; seconds: number; recordedAt: string; scope?: string }[] };

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
function person(name: string, digit: number) {
  const id = `00000000-0000-4000-8000-00000000000${digit}`;
  const user = { id, aud: 'authenticated', role: 'authenticated', email: `${name}@example.test`, app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  /** A session good for `seconds` more; one that has ended has to be renewed first. */
  const session = (seconds = 86_400) => {
    const now = Math.floor(Date.now() / 1000);
    return {
      access_token: `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: id, aud: 'authenticated', role: 'authenticated', exp: now + seconds })}.sig`,
      token_type: 'bearer', expires_in: 3600, expires_at: now + seconds, refresh_token: `refresh-${id}`, user,
    };
  };
  return { id, user, session };
}
const ANN = person('ann', 1), BEN = person('ben', 2);
const HOUR_OLD = -3600;
const recordsOf = (data: Data | undefined) => JSON.parse(data?.[ALGORITHMS] ?? '[]') as Algorithm[];
const secondsOf = (data: Data | undefined) => recordsOf(data).flatMap((r) => r.times.map((t) => t.seconds));
/** Whether a copy's text has her time of 1.22 s. The bare digits are also in a clock's 09:00:31.225. */
const hasHers = (text = '') => /seconds\\*":1\.22[,}]/.test(text);
/** Someone else's time, made on the device without an account. */
const GUESTS = 9.99;

/** The app's native side as its web files need it: stored values, the network's state. */
function native() {
  const w = window as unknown as Record<string, unknown>;
  const prefix = 'native:';
  type Ask = { key: string; value: string; eventName?: string };
  const answers: Record<string, (o: Ask) => unknown> = {
    'NativeBridge.get': ({ key }) => ({ value: localStorage.getItem(key) }), 'NativeBridge.set': ({ key, value }) => { localStorage.setItem(key, value); }, 'NativeBridge.remove': ({ key }) => { localStorage.removeItem(key); }, 'NativeBridge.sideStrip': () => ({ strip: null }),
    'Preferences.get': ({ key }) => ({ value: localStorage.getItem(prefix + key) }), 'Preferences.set': ({ key, value }) => { localStorage.setItem(prefix + key, value); }, 'Preferences.remove': ({ key }) => { localStorage.removeItem(prefix + key); },
    'Preferences.keys': () => ({ keys: Object.keys(localStorage).filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length)) }),
    'Network.getStatus': () => ({ connected: navigator.onLine, connectionType: 'wifi' }), 'App.getState': () => ({ isActive: true }),
  };
  const plugin = (name: string, methods: string[]) => ({ name, methods: [...methods.map((m) => ({ name: m, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'callback' }] });
  w.webkit = { messageHandlers: { bridge: { postMessage() {} } } };
  w.Capacitor = {
    PluginHeaders: [plugin('NativeBridge', ['get', 'set', 'remove', 'keepAwake', 'setAppearance', 'ready', 'sideStrip', 'debugLog', 'appInfo']), plugin('Preferences', ['get', 'set', 'remove', 'keys', 'clear']), plugin('Network', ['getStatus']), plugin('App', ['getLaunchUrl', 'getState', 'getInfo'])],
    nativePromise: async (name: string, method: string, options: Ask) => { await new Promise((r) => setTimeout(r, 20)); return answers[`${name}.${method}`]?.(options) ?? (name === 'App' ? undefined : {}); },
    nativeCallback: (name: string, _: string, options: Ask, call: (v: object) => void) => {
      if (name === 'Network' && options?.eventName === 'networkStatusChange') { addEventListener('online', () => call({ connected: true })); addEventListener('offline', () => call({ connected: false })); }
      return '0';
    },
  };
}

/** The one the cases run in now, first one browser and then the other. */
let browser: Browser;
let WEBKIT = false;
/** Ann's data as the app itself makes it, and a guest's with one time on T. */
let seed: { account: Data; guest: Data } | null = null;

/** A device with a browser of its own, and the server's side of both accounts. */
async function device() {
  const context = await browser.newContext({ viewport: { width: 420, height: 900 }, locale: 'en-US', serviceWorkers: 'block' });
  context.setDefaultTimeout(15_000);
  const at = () => new Date().toISOString();
  const rows = new Map<string, Row | null>([[ANN.id, { data: { ...seed?.account }, revision: 1, writeId: '', updated_at: at() }], [BEN.id, null]]);
  const saves: { by: string; data: string }[] = [];
  const errors: string[] = [];
  const server = {
    answers: true, /** What is saved is kept, but its answer gets lost. */ losesAnswers: false, refuses: false, refusesAfter: 0, gone: false, developer: false,
    /** Said to a renewal in place of Auth's own answer, and how often it was. */
    notAuth: null as { status: number; body: object } | null, notRenewed: 0,
    /** What the account has is not told before this. */ holds: null as Promise<void> | null,
  };
  /** How many more times a request is turned away though its token is good, by its name (is_developer, ...), as PostgREST does now and then after a quiet time. */
  const refusals: Record<string, number> = {};
  /** Documents loaded in the page open now. */
  let loads = 0;
  let page = await context.newPage();
  await context.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (!server.answers) return route.abort();
    const { pathname } = new URL(request.url());
    const json = (value: unknown, status = 200) => route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(value) });
    if (pathname.startsWith('/auth/v1/token')) {
      if (server.refuses && server.refusesAfter) await new Promise((resolve) => { setTimeout(resolve, server.refusesAfter); });
      if (server.notAuth && request.url().includes('grant_type=refresh_token')) { server.notRenewed++; return json(server.notAuth.body, server.notAuth.status); }
      if (server.refuses) return json({ code: 'refresh_token_not_found', error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }, 400);
      return json([ANN, BEN].find(({ id, user }) => [id, user.email].some((name) => request.postData()?.includes(name)))!.session());
    }
    if (pathname.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers: CORS });
    // Whose token it is decides, as the server's own checks do.
    const token = request.headers().authorization?.split('.')[1];
    const who = token ? (JSON.parse(Buffer.from(token, 'base64url').toString()) as { sub?: string }).sub : undefined;
    if (!who) return json({ code: '42501', message: 'permission denied' }, 401);
    if (pathname === '/auth/v1/user') return server.gone ? json({ code: 'user_not_found', error_code: 'user_not_found', msg: 'User not found' }, 403) : json([ANN, BEN].find(({ id }) => id === who)!.user);
    const body = JSON.parse(request.postData() ?? '{}') as { p_data: Data; p_revision: number; p_write_id: string; p_expected_user_id?: string };
    if (body.p_expected_user_id && body.p_expected_user_id !== who) return json({ code: '28000', message: 'Account session changed' }, 403);
    const name = pathname.split('/').at(-1)!;
    if (refusals[name]) {
      refusals[name]--;
      return json({ code: 'PGRST303', message: 'JWT issued at future' }, 401);
    }
    if (name === 'is_developer') return json(server.developer);
    if (pathname.endsWith('/save_account_data')) {
      const row = rows.get(who);
      if (server.gone) return json({ code: '23503', message: 'no such user' }, 409);
      if (row && row.writeId === body.p_write_id) return json(row.revision);
      if ((row?.revision ?? 0) !== body.p_revision) return json({ code: 'PT409', message: 'conflict' }, 409);
      saves.push({ by: who, data: JSON.stringify(body.p_data) });
      rows.set(who, { data: body.p_data, revision: body.p_revision + 1, writeId: body.p_write_id, updated_at: at() });
      if (server.losesAnswers) { server.answers = false; return route.abort(); }
      return json(body.p_revision + 1);
    }
    if (pathname === '/rest/v1/account_data') {
      await server.holds;
      const row = rows.get(who);
      return json(row && (request.headers().accept ?? '').includes('vnd.pgrst.object') ? row : row ? [row] : []);
    }
    return json([]);
  });
  if (APP) await context.addInitScript(native);
  /** From the next visit on, and until the page's `giveCopy()`, the device does not answer when the copy is opened, as WebKit does now and then for a while. */
  const holdCopy = () => context.addInitScript(() => {
    const { open } = IDBFactory.prototype;
    let give = () => {};
    const given = new Promise<void>((resolve) => { give = resolve; });
    Object.assign(window, { giveCopy: give });
    IDBFactory.prototype.open = function (name, version) {
      const request = version === undefined ? open.call(this, name) : open.call(this, name, version);
      let held = name === 'cfop-account';
      request.addEventListener('success', (event) => {
        if (!held) return;
        held = false;
        event.stopImmediatePropagation();
        void given.then(() => { request.dispatchEvent(new Event('success')); });
      });
      return request;
    };
  });
  /** Another visit to a page on this device; the one open is closed as it is. */
  const visit = async (path: string) => {
    await page.close();
    page = await open(path);
    return page;
  };
  const open = async (path: string) => {
    const next = await context.newPage();
    loads = 0;
    next.on('request', (request) => { if (request.isNavigationRequest() && request.frame() === next.mainFrame()) loads++; });
    // WebKit reports as errors of the page a request to cfop.app that CORS stops here.
    next.on('pageerror', (error) => { if (!/due to access control checks/.test(error.message)) errors.push(error.message); });
    await next.goto(`${BASE}${path}`);
    return next;
  };
  /** Values put in the device's storage before the app opens. */
  const put = async (session: object | null, guest?: Data) => {
    await visit('/icon.svg');
    await page.evaluate(({ key, session, guest, app }) => {
      if (session) localStorage.setItem(key, JSON.stringify(session)); else localStorage.removeItem(key);
      if (guest && app) localStorage.setItem('native:cfop:guest:v1', JSON.stringify(guest));
      else if (guest) for (const [k, v] of Object.entries(guest)) localStorage.setItem(k, v);
    }, { key: SESSION_KEY, session, guest, app: APP });
  };
  /** The connection goes or comes back. The page's own files are still answered, as the service worker or the app would. */
  const network = async (on: boolean) => {
    server.answers = on;
    await context.unroute(`${BASE}/**`);
    if (!on) await context.route(`${BASE}/**`, async (route) => {
      // public/sw.js leaves these two to the network: anything but GET, and the
      // router's requests. This stand-in used to answer the first, so a HEAD
      // was answered here without a connection, as it never is on a device.
      if (!APP && (route.request().method() !== 'GET' || route.request().url().includes('_rsc='))) return route.abort();
      const answer = await fetch(route.request().url());
      await route.fulfill({ status: answer.status, contentType: answer.headers.get('content-type') ?? undefined, body: Buffer.from(await answer.arrayBuffer()) });
    });
    await context.setOffline(!on);
  };
  const guest = () => page.evaluate((app) => (app ? JSON.parse(localStorage.getItem('native:cfop:guest:v1') ?? '{}')
    : Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith('pll-app:')))) as Record<string, string>, APP);
  /** The copy as stored: its note, and all its text. */
  const copy = (who = ANN) => page.evaluate((id) => new Promise<{ left: boolean; waits: boolean; revision: number; format: number; marks?: string[]; text: string } | null>((resolve, reject) => {
    const request = indexedDB.open('cfop-account');
    request.onupgradeneeded = () => { request.transaction!.abort(); };
    request.onerror = () => resolve(null);
    request.onsuccess = () => {
      const db = request.result, tx = db.transaction(['copies', 'values']);
      const meta = tx.objectStore('copies').get(id), values = tx.objectStore('values').getAll(IDBKeyRange.bound([id], [id, []]));
      tx.onerror = () => reject(tx.error);
      tx.oncomplete = () => { db.close(); resolve(meta.result ? { ...meta.result, text: JSON.stringify(values.result) } : null); };
    };
  }), who.id);
  /** Ann, signed in and at home on the device, and gone again; her session is as old as asked. */
  const home = async (seconds = HOUR_OLD) => {
    await put(ANN.session(), seed!.guest);
    await visit('/pll');
    await looks(page, 'hers');
    // As the server has it now: a copy from an earlier visit is there at once, and older.
    await until('a copy of her data', async () => { const now = await copy(); return now?.left === false && now.revision === rows.get(ANN.id)?.revision; });
    await put(ANN.session(seconds));
  };
  const shot = async (name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${APP ? 'app' : 'web'}-${name}.png` }); };
  const data = (who = ANN) => rows.get(who.id)?.data;
  return { context, rows, saves, errors, server, refusals, holdCopy, visit, open, put, network, guest, copy, home, shot, data, get page() { return page; }, get loads() { return loads; }, close: () => context.close() };
}
type Device = Awaited<ReturnType<typeof device>>;

async function until(what: string, done: () => unknown, ms = 10_000) {
  const end = Date.now() + ms;
  for (;;) {
    if (await done()) return;
    if (Date.now() > end) throw new Error(`Not within ${ms / 1000} s: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
}
/** Whose data a page shows. Hers: dark, in Spanish, with her times. Theirs: neither. Returns how long it took. */
async function looks(page: Page, whose: 'hers' | 'theirs', ms = 10_000) {
  const from = Date.now();
  await page.waitForFunction((hers) => {
    const html = document.documentElement, main = document.querySelector('main') as HTMLElement | null;
    return (html.dataset.theme === 'dark') === hers && (html.lang === 'es') === hers && !!main && main.innerText.trim().length > 20 && !document.querySelector('fieldset:disabled');
  }, whose === 'hers', { timeout: ms, polling: 50 });
  return Date.now() - from;
}
const said = (page: Page) => page.locator('[data-ui="StorageStatus"]').count();
const RESULT = '[data-ui="PracticeResult"], [data-ui="ResultHead"]';
/** Playwright's WebKit can put the mouse elsewhere than asked (seen on macOS 26): there the keyboard and the element's own click. */
const press = (at: Locator) => (WEBKIT ? at.evaluate((element: HTMLElement) => { element.click(); }) : at.click());
const begin = async (page: Page) => {
  await page.waitForTimeout(400);
  if (WEBKIT) { await page.keyboard.down('Space'); await page.waitForTimeout(800); await page.keyboard.up('Space'); }
  else { await page.mouse.move(210, 520); await page.mouse.down(); await page.waitForTimeout(800); await page.mouse.up(); }
  await page.waitForTimeout(600);
};
const end = async (page: Page) => { if (WEBKIT) await page.keyboard.press('Space'); else await page.mouse.click(210, 520); await page.locator(RESULT).first().waitFor({ timeout: 2500 }); };
/** One time in random practice, made with the finger. */
async function practise(page: Page) {
  for (let tries = 0; ; tries++) {
    await begin(page);
    try { await end(page); return; } catch (error) { if (tries === 3) throw error; }
  }
}
/** With a connection the website moves her page to its URL in Spanish and mounts it again: a press as that happens finds a row that is gone. Pressed once it is there. */
const moved = async (page: Page) => { if (!APP) await page.waitForURL((url) => url.pathname.startsWith('/es/')); };
/** Star the first algorithm that is not. */
const star = (page: Page) => press(page.locator('[data-ui="AlgorithmRow"]').filter({ hasNot: page.locator('[data-ui="AlgorithmRow"] [role="img"]') }).nth(1).getByRole('button').first());
const starredOn = (data: Data | undefined) => recordsOf(data).filter((r) => r.pllId === 'T' && r.isStarred).map((r) => r.id).join();

const PAGES = { list: '/pll', case: '/pll/T', practice: '/pll/random' };
/** Opened with an hour old session, then practised, closed, opened again, and sent when the answer is back. */
async function practises(d: Device, down: 'connection' | 'server') {
  await d.home();
  const before = await d.guest();
  const cut = async (on: boolean) => { if (down === 'connection') await d.network(on); else d.server.answers = on; };
  await cut(false);
  const took: number[] = [];
  for (const path of [PAGES.list, PAGES.case]) {
    await d.visit(path);
    took.push(await looks(d.page, 'hers', 8000));
    assert.equal(await said(d.page), 0, `${path}: nothing is said`);
  }
  await d.shot(`${down}-case`);
  const starred = starredOn(d.data());
  if (down === 'server') await moved(d.page);
  await star(d.page);
  await until('the star is kept on the device', async () => (await d.copy())?.waits);
  await d.visit(PAGES.practice);
  took.push(await looks(d.page, 'hers', 8000));
  await practise(d.page);
  await d.shot(`${down}-result`);
  assert.equal(secondsOf(d.data()).length, 3, 'nothing could be sent yet');
  await until('kept on the device', async () => (await d.copy())?.waits);
  // Another device of hers in the meantime.
  const row = d.rows.get(ANN.id)!;
  const elsewhere = recordsOf(row.data).map((r) => (r.pllId === 'Ua' && r.isStarred ? { ...r, times: [{ id: crypto.randomUUID(), seconds: 7.77, recordedAt: new Date().toISOString(), scope: 'case' }] } : r));
  d.rows.set(ANN.id, { ...row, data: { ...row.data, [ALGORITHMS]: JSON.stringify(elsewhere) }, revision: row.revision + 1, writeId: crypto.randomUUID() });
  await d.visit(PAGES.list);
  took.push(await looks(d.page, 'hers', 8000));
  await d.page.evaluate(() => { (document.querySelector('main fieldset') as unknown as { mark: boolean }).mark = true; });
  // Back, on the page as it is: no press.
  await cut(true);
  await until('sent by itself', () => secondsOf(d.data()).length === 5, 70_000);
  assert.ok(secondsOf(d.data()).includes(7.77), 'with the other device\'s time');
  assert.notEqual(starredOn(d.data()), starred, 'and the star');
  assert.equal(await d.page.evaluate(() => (document.querySelector('main fieldset') as unknown as { mark?: boolean }).mark), true, 'the page was not drawn anew');
  assert.equal(d.loads, 1, 'nor loaded again');
  assert.deepEqual(await d.guest(), before, 'nothing of hers in the device\'s own data');
  assert.ok(d.saves.every(({ by }) => by === ANN.id));
  return `shown in ${took.map((ms) => (ms / 1000).toFixed(1)).join(', ')} s`;
}

/** The server refuses the session: nothing of hers is shown, her language neither, and what waits is asked about, once. */
async function refused(d: Device, after = 0) {
  await d.home();
  await d.network(false);
  await d.visit(PAGES.practice);
  await looks(d.page, 'hers', 8000);
  await practise(d.page);
  await until('kept', async () => (await d.copy())?.waits);
  // The practice page is closed first: open, it could be the one that is refused, and the notice shows only there.
  await d.visit('/icon.svg');
  d.server.refuses = true;
  d.server.refusesAfter = after;
  await d.network(true);
  await d.visit(PAGES.list);
  if (after) await moved(d.page);
  const notice = d.page.locator('[data-ui="AccountWaiting"]');
  await notice.waitFor();
  await d.shot('refused');
  const left = (await d.copy())!;
  assert.deepEqual([left.left, left.waits, hasHers(left.text)], [true, true, false], 'only the changes stay on the device');
  assert.ok(!(await d.page.evaluate(() => document.querySelector('main')!.textContent))!.includes('1.11'), 'and nothing of hers is on the page');
  await press(d.page.locator('[data-ui="AccountWaiting.deleted"]'));
  await d.page.locator('[data-ui="AccountWaiting.keep"]').waitFor();
  await d.shot('deleted');
  await press(d.page.locator('[data-ui="AccountWaiting.keep"]'));
  await notice.waitFor({ state: 'detached' });
  await looks(d.page, 'theirs');
  const kept = secondsOf(await d.guest());
  assert.ok(kept.includes(GUESTS) && kept.length === 2 && !kept.includes(1.11), `the change is the device's now, and only it (${kept})`);
  assert.equal(await d.copy(), null);
  assert.equal(d.saves.filter(({ data }) => data.includes(String(kept.find((s) => s !== GUESTS)))).length, 0);
}

/** A renewal refused by something other than Auth's word that the session is over: she stays signed in, and what she changes is sent once it is renewed, by itself. */
async function notRenewed(d: Device, status: number, body: object) {
  await d.home();
  d.server.notAuth = { status, body };
  await d.visit(PAGES.case);
  await looks(d.page, 'hers', 8000);
  await until('the renewal is refused', () => d.server.notRenewed > 0);
  await moved(d.page);
  const starred = starredOn(d.data());
  await star(d.page);
  await until('the star is kept on the device', async () => (await d.copy())?.waits);
  const asked = d.server.notRenewed;
  d.server.notAuth = null;
  await until('renewed, and the star sent', () => starredOn(d.data()) !== starred, 70_000);
  await looks(d.page, 'hers');
  assert.equal(await said(d.page), 0, 'nothing is said');
  return `refused ${asked} times`;
}

const cases: Record<string, (d: Device) => Promise<string | void>> = {
  offline: (d) => practises(d, 'connection'),
  unanswered: (d) => practises(d, 'server'),
  /** A session that is still good, and a page opened before there is any copy. */
  async stillGood(d) {
    await d.put(ANN.session(1800), seed!.guest);
    await d.network(false);
    await d.visit(PAGES.list);
    await d.page.locator('[data-ui="StorageStatus"]').waitFor();
    await d.shot('no-copy');
    await d.network(true);
    await looks(d.page, 'hers', 15_000);
    assert.equal(await said(d.page), 0, 'loaded by itself');
    await until('a copy', async () => (await d.copy())?.left === false);
    await d.network(false);
    await d.visit(PAGES.case);
    await looks(d.page, 'hers', 8000);
    // The account dialog says what happens to changes; the page does not.
    assert.equal(await said(d.page), 0);
    await d.visit('/account');
    await d.page.locator('[data-ui="AccountPanel"] [data-ui="StorageStatus"]').waitFor();
    await d.shot('dialog-offline');
  },
  /** The session comes back and the account changed elsewhere, while a time is running. */
  async running(d) {
    await d.home();
    await d.network(false);
    await d.visit(PAGES.practice);
    await looks(d.page, 'hers', 8000);
    await begin(d.page);
    const seen = () => d.page.evaluate(() => document.querySelector('[data-ui="TimerDigits"], main')!.textContent);
    await d.page.evaluate(() => { (document.querySelector('main fieldset') as unknown as { mark: boolean }).mark = true; });
    const row = d.rows.get(ANN.id)!;
    d.rows.set(ANN.id, { ...row, data: { ...row.data, [LOCALE]: 'fr', 'pll-app:pll-random-selection:v1': '["Z"]' }, revision: row.revision + 1, writeId: crypto.randomUUID() });
    const from = Date.now(), first = await seen();
    await d.network(true);
    // Until the account was asked for again, and a moment more.
    let asked = false;
    d.page.on('request', (request) => { if (request.url().includes('/rest/v1/account_data')) asked = true; });
    await until('the account is asked for', () => asked, 70_000);
    await d.page.waitForTimeout(1500);
    assert.notEqual(await seen(), first, 'the time still runs');
    assert.equal(await d.page.evaluate(() => document.documentElement.lang), 'es', 'and nothing else changed');
    assert.equal(await d.page.evaluate(() => (document.querySelector('main fieldset') as unknown as { mark?: boolean }).mark), true);
    await end(d.page);
    await until('sent', () => secondsOf(d.data()).length === 4);
    const mine = secondsOf(d.data()).filter((s) => ![1.11, 1.22, 1.33].includes(s))[0];
    assert.ok(Math.abs(mine - (Date.now() - from) / 1000) < 4, `the whole time is kept (${mine} s)`);
    assert.equal(d.data()![LOCALE], 'fr', 'the other device\'s language is kept');
    // Shown once the practice is left.
    await d.page.evaluate(() => (window as unknown as { next: { router: { push(path: string): void } } }).next.router.push('/pll'));
    await d.page.waitForFunction(() => document.documentElement.lang === 'fr');
    return `ran ${mine.toFixed(0)} s`;
  },
  refused: (d) => refused(d),
  /** Refused after her page has shown and moved to its URL in her language. */
  refusedLate: (d) => refused(d, 1500),
  /** Too many requests, and a gateway's 401 on the way to Auth. */
  tooMany: (d) => notRenewed(d, 429, { code: 429, error_code: 'over_request_rate_limit', msg: 'Request rate limit reached' }),
  gateway: (d) => notRenewed(d, 401, { message: 'Unauthorized' }),
  /** The account was deleted on another device: found out with a session that has not ended. */
  async deleted(d) {
    await d.home(1800);
    await d.network(false);
    await d.visit(PAGES.practice);
    await looks(d.page, 'hers', 8000);
    await practise(d.page);
    await until('kept', async () => (await d.copy())?.waits);
    d.server.gone = true;
    d.rows.set(ANN.id, null);
    await d.network(true);
    await press(d.page.locator('[data-ui="AccountWaiting.drop"]'));
    await d.page.locator('[data-ui="AccountWaiting"]').waitFor({ state: 'detached' });
    await d.visit(PAGES.list);
    await looks(d.page, 'theirs');
    assert.deepEqual(secondsOf(await d.guest()), [GUESTS], 'dropped');
    assert.deepEqual([await d.copy(), d.rows.get(ANN.id), await said(d.page)], [null, null, 0], 'gone, and not made again');
  },
  /** Signed out with changes waiting; someone else on the device; and Ann again. */
  async leaving(d) {
    await d.home();
    await d.network(false);
    await d.visit(PAGES.case);
    await looks(d.page, 'hers', 8000);
    await star(d.page);
    await until('kept', async () => (await d.copy())?.waits);
    await d.visit('/account');
    await d.page.locator('[data-ui="AccountPanel"] [data-ui="StorageStatus"]').waitFor();
    await press(d.page.getByRole('button', { name: 'Cerrar sesión' }));
    await until('signed out', async () => (await d.copy())?.left);
    await d.visit(PAGES.case);
    await looks(d.page, 'theirs');
    assert.deepEqual([secondsOf(await d.guest()), hasHers((await d.copy())!.text)], [[GUESTS], false], 'the guest\'s own data, and none of hers left');
    await d.network(true);
    await d.put(BEN.session());
    await d.visit('/account');
    // Ben is new: he brings in what the device has, which is the guest's.
    await press(d.page.getByRole('button', { name: 'Import device data' }));
    await until('Ben has an account', () => d.data(BEN));
    assert.deepEqual(secondsOf(d.data(BEN)), [GUESTS]);
    assert.equal(starredOn(d.data()), starredOn(seed!.account), 'nothing was sent for Ann');
    await d.put(null);
    await d.put(ANN.session());
    await d.visit(PAGES.case);
    await until('the star is sent when she is back', () => starredOn(d.data()) !== starredOn(seed!.account));
    assert.equal(secondsOf(d.data()).length, 3);
    assert.equal(await d.copy(BEN), null);
  },
  /** A label emptied by one press, which the server keeps without its answer getting here, the press undone, and another device's case in the label: every case is in the account in the end. */
  async labelUndone(d) {
    const LABELS = 'pll-app:pll-selection-presets:v1', mine = ['Aa', 'Ab', 'T'];
    const learned = (ids: string[]) => JSON.stringify([{ id: 'learned', name: 'Learned', ids, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' }]);
    const put = (ids: string[]) => { const row = d.rows.get(ANN.id)!; d.rows.set(ANN.id, { ...row, data: { ...row.data, [LABELS]: learned(ids) }, revision: row.revision + 1, writeId: crypto.randomUUID() }); };
    const inAccount = () => (JSON.parse(d.data()?.[LABELS] ?? '[]') as { id: string; ids: string[] }[]).find(({ id }) => id === 'learned')?.ids.toSorted();
    put(mine);
    await d.home(86_400);
    await d.visit(PAGES.list);
    await looks(d.page, 'hers');
    await moved(d.page);
    const at = (name: string) => d.page.locator(`[data-ui="${name}"]`);
    const ticked = () => at('PllGrid.case').getByRole('checkbox', { checked: true }).count();
    await press(at('ShowLabelMenu.button'));
    await press(d.page.locator('[data-ui="ShowLabelMenu"] [data-label="learned"]'));
    await press(at('ListTools.choose'));
    await until('her cases are ticked', async () => await ticked() === mine.length);
    d.server.losesAnswers = true;
    await press(at('LabelPickingBar.none'));
    await until('none is ticked', async () => await ticked() === 0);
    await until('the account has it emptied', () => inAccount()?.length === 0);
    await press(at('LabelPickingBar.undo'));
    await until('they are ticked again', async () => await ticked() === mine.length);
    put(['V']);
    d.server.losesAnswers = false;
    d.server.answers = true;
    const revision = d.rows.get(ANN.id)!.revision;
    await press(d.page.locator('[data-ui="PllGrid.case"][data-case="Z"]').getByRole('checkbox'));
    await until('sent', () => d.rows.get(ANN.id)!.revision > revision, 70_000);
    await until('with every case', () => inAccount()?.join() === [...mine, 'V', 'Z'].toSorted().join());
    await until('and on the page', async () => await ticked() === mine.length + 2);
  },
  /** The question whether the account is a developer's is turned away twice: asked again by itself, on a page left as it is. */
  async developer(d) {
    d.server.developer = true;
    d.refusals.is_developer = 2;
    await d.put(ANN.session());
    await d.visit('/console');
    await d.page.locator('[data-ui="DevModeSettings.notes"]').waitFor();
    assert.equal(d.refusals.is_developer, 0, 'after both');
  },
  /** The connection is back and the page did not hear: it finds out when it is shown again, and when it is used. */
  async missedOnline(d) {
    // Ahead of the app's own listeners.
    await d.context.addInitScript(() => { window.addEventListener('online', (event) => event.stopImmediatePropagation(), true); });
    await d.home(86_400);
    await d.visit(PAGES.case);
    await looks(d.page, 'hers');
    await moved(d.page);
    const starred = starredOn(d.data());
    await d.network(false);
    await star(d.page);
    await until('the star is kept on the device', async () => (await d.copy())?.waits);
    await d.network(true);
    await d.page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); });
    await until('shown again: the star is sent', () => starredOn(d.data()) !== starred);
    const next = starredOn(d.data());
    await d.network(false);
    await d.network(true);
    await star(d.page);
    await until('used: the next one is sent', () => starredOn(d.data()) !== next);
    assert.equal(d.loads, 1, 'on the same page');
  },
  /** Her language changed without a connection: the links lead to the pages the device has, in its words, and it reaches the account. The app has no URLs by language. */
  async language(d) {
    await d.home(86_400);
    await d.visit('/');
    await looks(d.page, 'hers');
    if (!APP) await d.page.waitForURL(`${BASE}/es`);
    const list = d.page.locator('main a[href*="/pll"]').first();
    await d.page.waitForLoadState('networkidle');
    const led = await list.getAttribute('href');
    assert.equal(led, APP ? '/pll/' : '/es/pll');
    await d.network(false);
    await d.page.locator('[data-ui="Select"] select').first().selectOption('ja');
    await d.page.waitForFunction(() => document.documentElement.lang === 'ja');
    assert.equal(await list.getAttribute('href'), led, 'the links lead where they did');
    await press(list);
    await d.page.waitForURL(`${BASE}${led}`);
    await d.page.waitForFunction(() => /[\u3040-\u30ff]/.test(document.querySelector('main h1')?.textContent ?? ''));
    assert.ok(await d.page.locator('main a[href*="/pll/T"]').count() > 0, 'the list pressed');
    await d.network(true);
    if (!APP) await d.page.waitForURL(`${BASE}/ja/pll`);
    await until('the language reaches the account', () => d.data()?.[LOCALE] === 'ja', 70_000);
    assert.equal(d.page.url(), `${BASE}${APP ? '/pll/' : '/ja/pll'}`);
    assert.equal(d.loads, 1, 'on the same page');
  },
  /** The browser says offline: signing in is tried all the same. Without an answer the form says so, and with one she is in. */
  async saysOffline(d) {
    await d.put(null, seed!.guest);
    await d.context.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false }); });
    d.server.answers = false;
    await d.visit('/account');
    await d.page.locator('#account-email').fill(ANN.user.email);
    await d.page.locator('#account-password').fill('password');
    const signIn = d.page.locator('#account-signIn button').last();
    await press(signIn);
    await d.page.getByText('The account server could not complete the request. Check your connection').waitFor();
    await d.shot('sign-in-no-answer');
    d.server.answers = true;
    await press(signIn);
    await looks(d.page, 'hers');
    await until('a copy of her data', async () => (await d.copy())?.left === false);
  },
  /** Two tabs at once, without a connection. */
  async tabs(d) {
    await d.home();
    await d.network(false);
    await d.visit(PAGES.practice);
    await looks(d.page, 'hers', 8000);
    const other = await d.open(PAGES.case);
    await looks(other, 'hers', 8000);
    await star(other);
    await practise(d.page);
    await other.waitForTimeout(500);
    await d.network(true);
    await until('both are sent', () => secondsOf(d.data()).length === 4 && starredOn(d.data()) !== starredOn(seed!.account), 70_000);
    await other.close();
  },
  /** No room, no database, and a copy a later version of the app wrote. */
  async storage(d) {
    await d.home(86_400);
    await d.page.evaluate((id) => new Promise<void>((resolve) => {
      const request = indexedDB.open('cfop-account');
      request.onsuccess = () => {
        const db = request.result, store = db.transaction('copies', 'readwrite').objectStore('copies'), asked = store.get(id);
        asked.onsuccess = () => { store.put({ ...asked.result, format: 99 }).onsuccess = () => { db.close(); resolve(); }; };
      };
    }), ANN.id);
    await d.visit(PAGES.practice);
    await looks(d.page, 'hers');
    await practise(d.page);
    await until('saved with a later version\'s copy there', () => secondsOf(d.data()).length === 4);
    assert.equal((await d.copy())!.format, 99, 'which is left alone');
    await d.context.addInitScript(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.transaction.db.name === 'cfop-account') throw new DOMException('full', 'QuotaExceededError');
        return put.apply(this, args);
      };
    });
    await d.visit(PAGES.practice);
    await looks(d.page, 'hers');
    await practise(d.page);
    await until('saved with no room', () => secondsOf(d.data()).length === 5);
    await d.context.addInitScript(() => {
      const open = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (name, ...rest) { if (name === 'cfop-account') throw new DOMException('blocked', 'SecurityError'); return open.call(this, name, ...rest); };
    });
    await d.visit(PAGES.practice);
    await looks(d.page, 'hers');
    await practise(d.page);
    await until('saved with no database', () => secondsOf(d.data()).length === 6);
    await d.network(false);
    await d.page.locator('[data-ui="StorageStatus"]').waitFor();
    await d.shot('view-only');
  },
  /** The device's database hangs at every point, or a stuck page holds the lock: the server does not wait, and what the copy held goes later. */
  async hangs(d) {
    const notes: string[] = [];
    await d.home(86_400);
    // By the app's own database only, and undone as storage that answers again.
    await d.context.addInitScript(() => {
      const open = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (name, ...rest) {
        if (name !== 'cfop-account' || localStorage.getItem('test:open') === null) return open.call(this, name, ...rest);
        return new EventTarget() as IDBOpenDBRequest;
      };
    });
    const set = (value: string | null) => d.page.evaluate((v) => { if (v) localStorage.setItem('test:open', v); else localStorage.removeItem('test:open'); }, value);
    /** Another page of this browser that keeps the copy's stores, or the lock, and never lets go. */
    const stuck = async (what: 'stores' | 'lock') => {
      const page = await d.open('/icon.svg');
      await page.evaluate(({ what, id }) => new Promise<void>((resolve) => {
        if (what === 'lock') { void navigator.locks.request(`cfop-account-save:${id}`, () => { resolve(); return new Promise(() => {}); }); return; }
        const request = indexedDB.open('cfop-account');
        request.onsuccess = () => {
          const store = request.result.transaction(['copies', 'values'], 'readwrite').objectStore('copies');
          const again = () => { store.get('nobody').onsuccess = again; };
          again(); resolve();
        };
      }), { what, id: ANN.id });
      return page;
    };
    const opened = async (what: string, whole = 1200) => {
      const made = secondsOf(d.data()).length;
      await d.visit(PAGES.practice);
      const shown = await looks(d.page, 'hers', 8000);
      await practise(d.page);
      const from = Date.now();
      await until(`${what}: the time is saved`, () => secondsOf(d.data()).length === made + 1, 5000);
      const saved = Date.now() - from;
      notes.push(`${what}: open ${shown} ms, save ${saved} ms`);
      assert.ok(shown < 4000 && saved < whole, notes.at(-1));
    };
    await opened('all well');
    // Something waits in the copy when it stops answering.
    await d.network(false);
    await d.visit(PAGES.case);
    await looks(d.page, 'hers', 8000);
    const starred = starredOn(d.data());
    await star(d.page);
    await until('the star waits', async () => (await d.copy())?.waits);
    await set('never');
    await d.network(true);
    await opened('no answer to open');
    assert.equal(starredOn(d.data()), starred, 'what waits in the copy cannot be known yet');
    await set(null);
    await until('and goes once the copy can be read, on the same page', () => starredOn(d.data()) !== starred, 40_000);
    await until('the copy is up to date again', async () => (await d.copy())?.waits === false, 20_000);
    const stores = await stuck('stores');
    await opened('transactions blocked');
    await stores.close();
    await until('kept again', async () => (await d.copy())?.text.includes(String(secondsOf(d.data()).at(-1))), 40_000);
    const lock = await stuck('lock');
    await opened('lock held');
    await lock.close();
    return notes.join('; ');
  },
  /** Signed out in one tab without a connection, where Supabase tells no other: the second stops showing the account too. */
  async signedOutTab(d) {
    await d.home();
    await d.network(false);
    await d.visit(PAGES.case);
    await looks(d.page, 'hers', 8000);
    const other = await d.open('/account');
    await other.locator('[data-ui="AccountPanel"] [data-ui="StorageStatus"]').waitFor();
    await press(other.getByRole('button', { name: 'Cerrar sesión' }));
    await until('the copy is removed', async () => await d.copy() === null);
    await d.page.waitForFunction(() => !document.querySelector('main')!.textContent!.includes('1.11'), undefined, { timeout: 5000 });
    await d.shot('signed-out-elsewhere');
    await d.page.waitForTimeout(500);
    assert.equal(await d.copy(), null, 'and does not write the copy back');
    await other.close();
  },
  /** The browser refuses localStorage: that is not "nobody is signed in", whether Supabase has the session in the page or stored it before. */
  async refusedStorage(d) {
    await d.context.addInitScript(() => {
      const { getItem, setItem, removeItem } = Storage.prototype;
      // Supabase's keys, and the one it tries storage with; the rest of the app keeps its own.
      const refuse = (key: string) => { if ((window as unknown as { refused?: boolean }).refused && /^(sb|lswt)-/.test(key)) throw new DOMException('refused', 'SecurityError'); };
      Storage.prototype.getItem = function (key) { refuse(key); return getItem.call(this, key); };
      Storage.prototype.setItem = function (key, value) { refuse(key); setItem.call(this, key, value); };
      Storage.prototype.removeItem = function (key) { refuse(key); removeItem.call(this, key); };
    });
    /** Put aside and shown again, as going to another tab and back. */
    const back = async (what: string) => {
      await d.page.evaluate(() => { for (const [at, name] of [[document, 'visibilitychange'], [window, 'pageshow'], [window, 'storage']] as const) at.dispatchEvent(new Event(name)); });
      await d.page.waitForTimeout(1500);
      assert.ok((await d.page.evaluate(() => document.querySelector('main')!.textContent))!.includes('1.11'), `${what}: signed out on coming back to the page`);
    };
    await d.put(ANN.session(), seed!.guest);
    await d.visit(PAGES.case);
    await looks(d.page, 'hers', 8000);
    await d.page.evaluate(() => { (window as unknown as { refused: boolean }).refused = true; });
    await back('stored before');
    // From the start: signed in, the session is in the page only.
    await d.put(null);
    await d.context.addInitScript(() => { (window as unknown as { refused: boolean }).refused = true; });
    await d.visit('/account');
    await d.page.locator('input[autocomplete="username"]').first().fill(ANN.user.email);
    await d.page.locator('input[autocomplete="current-password"]').first().fill('password');
    await d.page.locator('input[autocomplete="current-password"]').first().press('Enter');
    await d.page.waitForFunction(() => document.documentElement.lang === 'es');
    const go = (path: string) => d.page.evaluate((to) => (window as unknown as { next: { router: { push(path: string): void } } }).next.router.push(to), path);
    await go(PAGES.case);
    await d.page.waitForFunction(() => document.querySelector('main')?.textContent?.includes('1.11'));
    await back('in the page');
    await go('/account');
    await press(d.page.getByRole('button', { name: 'Cerrar sesión' }));
    await d.page.waitForFunction(() => document.documentElement.lang !== 'es');
  },
  /** What an older version saved, with its settings in its own order, and a copy with a part lost: loaded, and nothing sent. */
  async nothingChanged(d) {
    const row = d.rows.get(ANN.id)!;
    d.rows.set(ANN.id, { ...row, data: { ...row.data, [SETTINGS]: '{"aufDisplay":"cube","trainerMode":"standard","randomAuf":false,"colorTheme":"dark","alignAuf":true}' } });
    await d.home(86_400);
    await d.page.evaluate((id) => new Promise<void>((resolve) => {
      const request = indexedDB.open('cfop-account');
      request.onsuccess = () => {
        const tx = request.result.transaction('values', 'readwrite');
        tx.objectStore('values').delete([id, 'data', 'pll-app:algorithms:v1']);
        tx.oncomplete = () => { request.result.close(); resolve(); };
      };
    }), ANN.id);
    for (const path of [PAGES.case, PAGES.list]) { await d.visit(path); await looks(d.page, 'hers', 8000); await d.page.waitForTimeout(1200); }
    assert.deepEqual([d.saves.length, secondsOf(d.data()).length], [0, 3], 'nothing is sent');
    await until('and the copy is whole again', async () => hasHers((await d.copy())?.text));
    // A copy from before its writes had marks is brought up to date like any other.
    await d.page.evaluate((id) => new Promise<void>((resolve) => {
      const request = indexedDB.open('cfop-account');
      request.onsuccess = () => {
        const tx = request.result.transaction('copies', 'readwrite'), copies = tx.objectStore('copies'), asked = copies.get(id);
        asked.onsuccess = () => { delete asked.result.marks; copies.put(asked.result); };
        tx.oncomplete = () => { request.result.close(); resolve(); };
      };
    }), ANN.id);
    await d.visit(PAGES.case);
    await looks(d.page, 'hers', 8000);
    await moved(d.page);
    await star(d.page);
    await until('a copy without marks is written again', async () => { const now = await d.copy(); return now && now.marks?.length && !now.waits; });
    assert.equal(starredOn(d.data()) !== starredOn(seed!.account), true, 'and the star is sent');
  },
  /** A label chosen on this device, its cases in the account: kept when they come from the server after the list is opened. One empty in the device's copy gives way to every case, and stays so when the server has a case for it; where the copy comes after the server, the label has its case and is kept, and the copy takes nothing back. */
  async labelArrives(d) {
    const LABELS = 'pll-app:pll-selection-presets:v1', VIEW = 'cfop:case-view:v1';
    const put = (ids: string[]) => { const row = d.rows.get(ANN.id)!; d.rows.set(ANN.id, { ...row, data: { ...row.data, [LABELS]: JSON.stringify([{ id: 'learned', name: 'Learned', ids, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' }]), 'pll-app:pll-random-selection:v1': '[]' }, revision: row.revision + 1, writeId: crypto.randomUUID() }); };
    const view = () => d.page.evaluate((key) => (JSON.parse(localStorage.getItem(key) ?? '{}') as { pll?: string }).pll, VIEW);
    const shown = async () => { await looks(d.page, 'hers'); await moved(d.page); return d.page.locator('[data-case] a').count(); };
    put(['T', 'Ua']);
    await d.put(ANN.session(), seed!.guest);
    await d.page.evaluate((key) => localStorage.setItem(key, '{"pll":"learned"}'), VIEW);
    await d.visit(PAGES.list);
    assert.deepEqual([await shown(), await view()], [2, 'learned'], 'no copy here yet: the label is kept');
    /** Learned is chosen, empty in the copy, and has a case on the server by now. */
    const emptyHere = async () => {
      put([]);
      await d.home(86_400);
      await d.page.evaluate((key) => localStorage.setItem(key, '{"pll":"learned"}'), VIEW);
      put(['T']);
    };
    const marked = () => d.page.locator('[data-case="T"] [data-ui="CaseLabelMarks"]').count();
    // Which comes first, the copy or the server, is decided here: a slow machine must not.
    await emptyHere();
    let tell = () => {};
    d.server.holds = new Promise((resolve) => { tell = resolve; });
    await d.visit(PAGES.list);
    assert.deepEqual([await shown(), await view(), await marked()], [21, 'all', 0], 'empty in the copy: every case');
    tell();
    await until('the case from the server', async () => await marked() === 1);
    assert.deepEqual([await shown(), await view()], [21, 'all'], 'also once the server has one');
    d.server.holds = null;
    await emptyHere();
    await d.holdCopy();
    await d.visit(PAGES.list);
    assert.deepEqual([await shown(), await view()], [1, 'learned'], 'the server first: the label has its case, and is kept');
    await d.page.evaluate(() => { (window as unknown as { giveCopy: () => void }).giveCopy(); });
    await until('the copy is brought up to date', async () => { const now = await d.copy(); return now?.waits === false && now.revision === d.rows.get(ANN.id)!.revision; });
    assert.deepEqual([await shown(), await view(), JSON.parse(d.data()![LABELS])[0].ids], [1, 'learned', ['T']], 'and stays so once the copy is read');
    assert.equal(d.saves.length, 0, 'and nothing is sent');
  },
  /** An account with no case selected (an old Deselect all) has every case, in the list and at random, and nothing is sent for it; some selected on another device are the ones shown. */
  async noneSelected(d) {
    const PICKED = 'pll-app:pll-random-selection:v1';
    const select = (value: string) => { const row = d.rows.get(ANN.id)!; d.rows.set(ANN.id, { ...row, data: { ...row.data, [PICKED]: value }, revision: row.revision + 1, writeId: crypto.randomUUID() }); };
    const lists = async (cases: number, rows: number) => {
      await until(`${cases} cases in the list`, async () => await d.page.locator('[data-case] a').count() === cases);
      await d.page.locator('[data-ui="ShowLabelMenu.button"]').evaluate((button: HTMLElement) => { button.click(); });
      await d.page.locator('[data-ui="ShowLabelMenu"]').waitFor();
      assert.equal(await d.page.locator('[data-ui="ShowLabelMenu"] [data-label="selected"]').count(), rows, `${rows} rows for the selected cases`);
    };
    select('[]');
    await d.home(86_400);
    await d.visit(PAGES.list);
    await looks(d.page, 'hers');
    await moved(d.page);
    await lists(21, 0);
    await d.visit(PAGES.practice);
    await looks(d.page, 'hers');
    await d.page.waitForTimeout(1200);
    assert.deepEqual([d.saves.length, d.data()![PICKED]], [0, '[]'], 'nothing is sent');
    await practise(d.page);
    select('["T","Ua"]');
    await d.visit(PAGES.list);
    await looks(d.page, 'hers');
    await moved(d.page);
    await lists(2, 1);
  },
};

/** The app makes both people's data itself once; every case begins from it. */
async function makeSeed() {
  const d = await device();
  await d.put(ANN.session());
  await d.visit('/pll');
  await until('her first algorithms', () => recordsOf(d.data()).length > 20);
  const records = recordsOf(d.data());
  const mine = records.filter((r) => r.pllId === 'T' && r.isStarred)[0] ?? records.filter((r) => r.pllId === 'T')[0];
  const time = (seconds: number, i: number) => ({ id: `10000000-0000-4000-8000-00000000000${i}`, seconds, recordedAt: `2026-12-0${i + 1}T00:00:00.000Z`, scope: 'case' });
  const having = (times: Algorithm['times']) => JSON.stringify(records.map((r) => (r === mine ? { ...r, times } : r)));
  seed = {
    account: { ...d.data(), [ALGORITHMS]: having([1.11, 1.22, 1.33].map(time)), 'pll-app:pll-random-selection:v1': '["T","Ua"]', [SETTINGS]: '{"colorTheme":"dark"}', [LOCALE]: 'es' },
    guest: { [ALGORITHMS]: having([{ ...time(GUESTS, 9), recordedAt: '2026-12-01T00:00:00.000Z' }]) },
  };
  await d.close();
}

const wanted = process.argv.slice(3);
// The app has one web view, so no other tab signs out, and its session is in the Keychain.
if (APP) { delete cases.signedOutTab; delete cases.refusedStorage; }
const names = wanted.length ? wanted : Object.keys(cases);
const failed: string[] = [];
const engines = [chromium, webkit].filter((engine) => !process.env.ENGINE || process.env.ENGINE === engine.name());
const began = Date.now();
for (const engine of engines) {
  browser = await engine.launch();
  WEBKIT = engine === webkit;
  seed = null;
  await makeSeed();
  // Each on a device of its own, a few at a time: most of it is waiting for the session to be tried again.
  const queue = [...names];
  await Promise.all(Array.from({ length: Number(process.env.AT_ONCE ?? 4) }, async () => { for (let name = queue.shift(); name; name = queue.shift()) await run(name); }));
  await browser.close();
}
async function run(name: string) {
  const from = Date.now(), d = await device();
  const seconds = () => `${((Date.now() - from) / 1000).toFixed(0)} s`, engine = browser.browserType().name();
  try {
    const note = await Promise.race([cases[name](d), new Promise<never>((_, reject) => { setTimeout(() => reject(new Error('Not over within 100 s')), 100_000).unref(); })]);
    assert.deepEqual(d.errors, [], 'no errors on the page');
    console.log(`ok   ${engine}: ${name} (${seconds()})${note ? `: ${note}` : ''}`);
  } catch (error) {
    failed.push(`${engine}: ${name}`);
    await d.shot(`failed-${engine}-${name}`).catch(() => {});
    console.log(`FAIL ${engine}: ${name} (${seconds()}): ${(error as Error).message.split('\n').slice(0, 6).join(' ')}\n     ${(error as Error).stack?.split('\n').find((line) => line.includes('verify-offline-account') && !line.includes('until') && !line.includes('looks'))?.trim() ?? ''} ${d.errors.join(' | ')}`);
  }
  await d.close();
}
files?.close();
if (failed.length || !engines.length) { console.error(`Failed: ${failed.join(', ')}`); process.exit(1); }
console.log(`Verified practising while signed in without a connection, ${APP ? 'the app\'s web files' : 'the website'}: ${names.length} cases in ${engines.map((engine) => engine.name()).join(' and ')}, ${((Date.now() - began) / 1000).toFixed(0)} s.`);
