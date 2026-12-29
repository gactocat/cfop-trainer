// Run with Node 24, against the built app with a stand-in Supabase:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake npm run build
//   npm start -- -p 3100
//   npx playwright install chromium   # once
//   node scripts/verify-account-start-browser.mts [base URL] [words of a case's name]
//
// A new account whose dialog is closed without choosing how to start
// (docs/accounts.md, "A new account"): every page works on this device's
// data and says that the choice is open; what is done meanwhile comes along
// when imported, and stays on the device whatever is chosen. The stand-in is
// in the browser's requests; nothing reaches a real Supabase.
import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright';
import { live } from './browser-state.mts';

const BASE = (process.argv[2] ?? 'http://localhost:3100').replace(/\/$/, '');
const ONLY = process.argv[3];
const SUPABASE = 'http://127.0.0.1:54321';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
type Row = { data: Record<string, string>; revision: number };
const PLL = 'pll-app:algorithms:v1';
/** An algorithm of this device's own, which tells its data from the presets and from an account's. */
const HERE = "R U R' U' R' F R2 U' R' U' R U R' F' U2";
const THERE = "R U R' U' R' F R2 U' R' U' R U R' F' U'";
const list = (algorithm: string, id = 'own') => JSON.stringify([{ id, pllId: 'T', auf: 'U0', algorithm, isStarred: true, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z', v: 2,
  times: [{ id: '10000000-0000-4000-8000-000000000001', seconds: 1.5, recordedAt: '2026-12-02T00:00:00Z', scope: 'case' }] }]);

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
function person(name: string, digit: number) {
  const id = `00000000-0000-4000-8000-00000000000${digit}`;
  const now = Math.floor(Date.now() / 1000);
  const user = { id, aud: 'authenticated', role: 'authenticated', email: `${name}@example.test`, app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, created_at: '2026-12-28T00:00:00Z' };
  return { id, user, session: { access_token: `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: id, exp: now + 86_400 })}.sig`, token_type: 'bearer', expires_in: 3600, expires_at: now + 86_400, refresh_token: `refresh-${id}`, user } };
}
const NEW = person('new', 1);
const OLD = person('old', 2);

const LINE = '[data-ui="AccountChoice"]';
const DIALOG = '[data-ui="AccountPanel"]';
const IMPORT = 'Import device data';
const FRESH = 'Start fresh';

const browser = await chromium.launch();

/** A device with data of its own unless `empty`, and the server: NEW has no row, OLD has one. */
async function device({ empty = false, width = 1100, locale = 'en-US' } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 1000 }, locale, serviceWorkers: 'block' });
  context.setDefaultTimeout(10_000);
  const rows = new Map<string, Row | null>([[NEW.id, null], [OLD.id, { data: { [PLL]: list(THERE) }, revision: 3 }]]);
  const solves = new Map<string, { id: string; event: string }[]>([[NEW.id, []], [OLD.id, []]]);
  const server = { rows, solves, saving: true, refuse: false, down: false };
  await context.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request();
    if (server.down) return route.abort();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const { pathname, searchParams } = new URL(request.url());
    const json = (value: unknown, status = 200) => route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(value) });
    if (pathname.startsWith('/auth/v1/token')) {
      if (server.refuse) return json({ error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }, 400);
      return json([NEW, OLD].find(({ id, user }) => [id, user.email].some((name) => request.postData()?.includes(name)))!.session);
    }
    const token = request.headers().authorization?.split('.')[1];
    const who = token ? (JSON.parse(Buffer.from(token, 'base64url').toString()) as { sub?: string }).sub : undefined;
    if (pathname.startsWith('/auth/')) return json(pathname.endsWith('/user') ? [NEW, OLD].find(({ id }) => id === who)?.user : {});
    if (!who || !rows.has(who)) return json({ code: '42501', message: 'permission denied' }, 401);
    const body = JSON.parse(request.postData() ?? '{}') as { p_solves?: { id: string; event: string }[]; p_data?: Record<string, string>; p_revision?: number };
    if (pathname.endsWith('/is_developer')) return json(false);
    if (pathname.endsWith('/save_account_data')) {
      if (!server.saving) return json({ message: 'unavailable' }, 503);
      const row = rows.get(who);
      if ((row?.revision ?? 0) !== body.p_revision) return json({ code: 'PT409', message: 'conflict' }, 409);
      rows.set(who, { data: body.p_data!, revision: (row?.revision ?? 0) + 1 });
      return json(rows.get(who)!.revision);
    }
    if (pathname.endsWith('/save_solves')) {
      solves.set(who, [...solves.get(who)!.filter((s) => !body.p_solves!.some(({ id }) => id === s.id)), ...body.p_solves!]);
      return json(body.p_solves!.length);
    }
    if (pathname === '/rest/v1/account_data') {
      const row = rows.get(who);
      if ((request.headers().accept ?? '').includes('vnd.pgrst.object')) return row ? json(row) : json({ code: 'PGRST116', details: 'The result contains 0 rows', message: '' }, 406);
      return json(row ? [row] : []);
    }
    if (pathname === '/rest/v1/solves') {
      return json(solves.get(who)!.filter((s) => `eq.${s.event}` === searchParams.get('event')).map((record) => (searchParams.get('select') === 'record' ? { record } : { id: record.id, updated_at: new Date().toISOString() })));
    }
    return json([]);
  });
  const errors: string[] = [];
  /** Whether anything of `words` was ever drawn, in any page of this device. */
  const seen = new Set<string>();
  await context.exposeFunction('sawWords', (words: string) => { seen.add(words); });
  await context.addInitScript(({ key, own, words }) => {
    if (own && localStorage.getItem('seeded') === null) { localStorage.setItem(key, own); localStorage.setItem('seeded', '1'); }
    new MutationObserver(() => {
      const text = document.body?.innerText ?? '';
      for (const word of words) if (text.includes(word)) void (window as unknown as { sawWords: (word: string) => void }).sawWords(word);
    }).observe(document, { childList: true, subtree: true, characterData: true });
  }, { key: PLL, own: empty ? null : list(HERE), words: [HERE, IMPORT, 'Choose how to start'] });
  const open = async (path: string, page?: Page) => {
    const tab = page ?? await context.newPage();
    if (!page) tab.on('pageerror', (error) => errors.push(`${path}: ${error.message}`));
    await tab.goto(`${BASE}${path}`);
    return tab;
  };
  const stored = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);
  return { context, server, seen, errors, open, stored, close: () => context.close() };
}
type Device = Awaited<ReturnType<typeof device>>;

async function until(name: string, test: () => boolean | Promise<boolean>, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 40))) if (await test()) return;
  assert.fail(name);
}
/** Signs in with the form of the account dialog, on the top page. */
async function signIn(page: Page, who = NEW) {
  await live(page, '[data-ui="DialogRow"]');
  await page.locator('[data-ui="DialogRow"]').last().click();
  await page.locator('#account-email').fill(who.user.email);
  await page.locator('#account-password').fill('password-1');
  await page.locator('#account-signIn button').click();
}
const closeDialog = async (page: Page) => {
  await page.keyboard.press('Escape');
  await page.locator(DIALOG).waitFor({ state: 'detached' });
};
/** Signed in with a new account, and the dialog closed without an answer. */
async function undecided(d: Device) {
  const page = await d.open('/');
  await signIn(page);
  await page.getByRole('button', { name: IMPORT }).waitFor();
  await closeDialog(page);
  return page;
}
const choose = async (page: Page, answer: string) => {
  await page.locator(LINE).click();
  await page.getByRole('button', { name: answer }).click();
  await page.locator(DIALOG).waitFor({ state: 'detached' });
  await page.locator(LINE).waitFor({ state: 'hidden' });
};
/** Space held and let go starts the timer, a press stops it; the first press may start an inspection. */
async function time(page: Page, done: () => Promise<boolean>, during = async () => {}) {
  for (let tries = 0; tries < 4; tries++) {
    await page.keyboard.down('Space');
    await page.waitForTimeout(700);
    await page.keyboard.up('Space');
    await page.waitForTimeout(300);
    if (await page.locator('html[data-timer-focus]').count()) await during();
    await page.keyboard.press('Space');
    for (let i = 0; i < 10; i++) { if (await done()) return; await page.waitForTimeout(50); }
  }
  assert.fail('nothing was timed');
}
const solve = async (d: Device, page: Page, during?: () => Promise<void>) => {
  await d.open('/solve/cfop', page);
  await page.locator('[data-ui="ScrambleMoves"]').waitFor();
  await page.waitForFunction(() => /[RUFLDB]['2]? [RUFLDB]['2]? [RUFLDB]/.test(document.querySelector('main')?.textContent ?? ''));
  await time(page, async () => await page.locator('[data-ui="ResultHead"]').count() > 0, during);
};
const timesOf = (text: string | null | undefined) => (JSON.parse(text ?? '[]') as { times: unknown[] }[]).reduce((sum, { times }) => sum + times.length, 0);
const practise = async (d: Device, page: Page) => {
  await d.open('/pll/T/practice?alg=own', page);
  await page.locator('[data-ui="PracticeToolbar"]').first().waitFor();
  const before = timesOf(await d.stored(page, PLL));
  await time(page, async () => timesOf(await d.stored(page, PLL)) > before);
};
const records = async (d: Device, page: Page) => {
  await d.open('/solve/cfop/records', page);
  await page.locator('[data-ui="SolveRow"]').first().waitFor();
  return page.locator('[data-ui="SolveRow"]').count();
};

/** What each page is known by once it shows what it is for. */
const PAGES: Record<string, string> = {
  '/f2l': '[data-case]', '/oll': '[data-case]', '/pll': '[data-case]', '/pll/T': '[data-ui="AlgorithmRow"]', '/f2l/F2L-1': '[data-ui="AlgorithmRow"]',
  '/pll/random': '[data-ui="PracticeToolbar"]', '/pll/T/practice?alg=own': '[data-ui="PracticeToolbar"]', '/solve/cfop': '[data-ui="ScrambleMoves"]',
  '/solve/cfop/records': '[data-ui="SolveRow"], [data-ui="StatsEmpty"], main p', '/stats': '[data-ui="StatsPage"]', '/': '[data-ui="LandingPage.entry"]',
};

const cases: Record<string, () => Promise<void>> = {
  async 'every page works and says the choice is open'() {
    const d = await device();
    const page = await undecided(d);
    for (const [path, shown] of Object.entries(PAGES)) {
      await d.open(path, page);
      await page.locator(`${shown}`).filter({ visible: true }).first().waitFor().catch(() => assert.fail(`${path} shows nothing of its own`));
      await page.locator(LINE).waitFor();
      // The top page has no header.
      const header = await page.locator('[data-ui="AppHeader"]').count() ? (await page.locator('[data-ui="AppHeader"]').boundingBox())!.height : 0;
      const line = (await page.locator(LINE).boundingBox())!;
      assert.ok(line.y >= header && line.y < header + 40, `${path}: the line is right under the header (${line.y}, ${header})`);
      assert.equal(await page.locator('[data-ui="StorageStatus"]').count(), 0, `${path}: said once`);
    }
    // By links too, from the top page.
    for (const path of ['/f2l', '/oll', '/pll', '/stats']) {
      await d.open('/', page);
      await page.locator(`main a[href="${path}"]`).first().click();
      await page.waitForURL(`**${path}`);
      await page.locator(PAGES[path]).first().waitFor();
      await page.locator(LINE).waitFor();
    }
    await d.open('/pll/T', page);
    await page.getByText(HERE.split(' ').slice(0, 6).join(' ')).first().waitFor();
    assert.equal(d.server.rows.get(NEW.id), null, 'nothing was sent before the choice');
    await page.locator(LINE).click();
    await page.getByRole('button', { name: IMPORT }).waitFor();
    assert.deepEqual(d.errors, []);
    await d.close();
  },
  async 'the line keeps its place from the first paint and steps aside while timing'() {
    const d = await device();
    const page = await undecided(d);
    await page.addInitScript(() => {
      const tops: number[] = [];
      (window as unknown as { tops: number[] }).tops = tops;
      const look = () => { const box = document.querySelector('[data-ui="LandingPage"]')?.getBoundingClientRect(); if (box && tops.at(-1) !== box.top) tops.push(box.top); requestAnimationFrame(look); };
      requestAnimationFrame(look);
    });
    await d.open('/', page);
    await page.locator(LINE).waitFor();
    await page.waitForTimeout(300);
    assert.equal((await page.evaluate(() => (window as unknown as { tops: number[] }).tops)).length, 1, 'the page did not move when the account was known');
    let hidden = false;
    await solve(d, page, async () => { hidden = await page.locator(LINE).isHidden(); });
    assert.ok(hidden, 'not beside a running timer');
    await page.locator(LINE).waitFor();
    await d.close();
  },
  async 'done meanwhile, then imported'() {
    const d = await device();
    const page = await undecided(d);
    await practise(d, page);
    await solve(d, page);
    assert.equal(await records(d, page), 1, 'the solve is in the records at once');
    await choose(page, IMPORT);
    await until('both times are in the account', () => timesOf(d.server.rows.get(NEW.id)?.data[PLL]) === 2);
    await until('and the solve', () => d.server.solves.get(NEW.id)!.length === 1);
    assert.equal(await records(d, page), 1);
    // The device keeps its own.
    assert.equal(timesOf(await d.stored(page, PLL)), 2);
    await signOut(d, page);
    assert.equal(await records(d, page), 1, 'signed out, the solve is still on the device');
    await d.close();
  },
  async 'done meanwhile, then a fresh start'() {
    const d = await device();
    const page = await undecided(d);
    await practise(d, page);
    await solve(d, page);
    await choose(page, FRESH);
    await d.open('/pll/T', page);
    await page.locator('[data-ui="AlgorithmRow"]').first().waitFor();
    assert.equal(await page.getByText(HERE).count(), 0, 'the account does not have the device\'s algorithm');
    await page.waitForTimeout(600);
    assert.deepEqual([timesOf(d.server.rows.get(NEW.id)!.data[PLL]), d.server.solves.get(NEW.id)!.length], [0, 0], 'nor its times and solves');
    await signOut(d, page);
    assert.deepEqual([timesOf(await d.stored(page, PLL)), await records(d, page)], [2, 1], 'they are on the device');
    await d.close();
  },
  async 'done while the choice could not be sent'() {
    const d = await device();
    const page = await undecided(d);
    d.server.saving = false;
    await page.locator(LINE).click();
    await page.getByRole('button', { name: IMPORT }).click();
    await until('it was tried', async () => await page.getByRole('button', { name: IMPORT }).isDisabled());
    await closeDialog(page);
    // By links: the page that sends the choice stays open.
    await page.locator('main a[href="/pll"]').first().click();
    await page.locator('main a[href="/pll/T"]').first().click();
    await page.locator('[data-ui="AlgorithmRow"]').first().waitFor();
    await page.locator('a[data-ui="CaseDetail.practice"]').filter({ visible: true }).first().click();
    await page.waitForURL('**/practice?alg=own');
    await time(page, async () => timesOf(await d.stored(page, PLL)) === 2);
    d.server.saving = true;
    await until('the time made meanwhile is in the account too', () => timesOf(d.server.rows.get(NEW.id)?.data[PLL]) === 2, 20_000);
    await d.close();
  },
  async 'signed out while undecided'() {
    const d = await device();
    const page = await undecided(d);
    await practise(d, page);
    await d.open('/', page);
    await signOut(d, page);
    await page.locator(LINE).waitFor({ state: 'hidden' });
    await d.open('/pll/T', page);
    await page.getByText(HERE).first().waitFor();
    assert.deepEqual([timesOf(await d.stored(page, PLL)), d.server.rows.get(NEW.id), await d.stored(page, 'cfop:account-choice:v1')], [2, null, null]);
    // The next one to sign in has an account with data.
    await d.open('/', page);
    await signIn(page, OLD);
    await page.locator(DIALOG).waitFor({ state: 'detached' });
    await d.open('/pll/T', page);
    await page.getByText(THERE).first().waitFor();
    assert.equal(await page.locator(LINE).isVisible(), false);
    assert.equal(timesOf(d.server.rows.get(OLD.id)!.data[PLL]), 1, 'and gets nothing of it');
    await d.close();
  },
  async 'chosen in another tab'() {
    const d = await device();
    const first = await undecided(d);
    await d.open('/pll/T', first);
    await first.getByText(HERE).first().waitFor();
    const second = await d.open('/');
    await second.locator(LINE).waitFor();
    await choose(second, FRESH);
    await first.locator(LINE).waitFor({ state: 'hidden' });
    await until('the first tab shows the account\'s', async () => await first.getByText(HERE).count() === 0 && await first.locator('[data-ui="AlgorithmRow"]').count() > 0);
    await d.close();
  },
  async 'an account with data never sees the question, nor this device\'s data'() {
    const d = await device();
    const page = await d.open('/');
    await signIn(page, OLD);
    await page.locator(DIALOG).waitFor({ state: 'detached' });
    for (const path of ['/pll/T', '/pll', '/']) {
      await d.open(path, page);
      await page.locator(PAGES[path]).filter({ visible: true }).first().waitFor();
    }
    await d.open('/pll/T', page);
    await page.getByText(THERE).first().waitFor();
    assert.deepEqual([...d.seen], []);
    await d.close();
  },
  async 'opened again without an answer from the server'() {
    const d = await device();
    const page = await undecided(d);
    d.server.down = true;
    await d.open('/pll/T', page);
    await page.getByText(HERE).first().waitFor();
    await page.locator(LINE).waitFor();
    await practise(d, page);
    d.server.down = false;
    await d.open('/', page);
    await choose(page, IMPORT);
    await until('both times are in the account', () => timesOf(d.server.rows.get(NEW.id)?.data[PLL]) === 2);
    await d.close();
  },
  async 'nothing on the device: not asked'() {
    const d = await device({ empty: true });
    const page = await d.open('/');
    // Looked round first: the presets are listed, and nothing is the person's own.
    for (const path of ['/pll', '/f2l', '/oll', '/solve/cfop', '/']) {
      await d.open(path, page);
      await page.locator(PAGES[path]).filter({ visible: true }).first().waitFor();
    }
    await signIn(page);
    await page.locator(DIALOG).waitFor({ state: 'detached' });
    assert.deepEqual(d.server.rows.get(NEW.id), { data: {}, revision: 1 });
    await d.open('/pll', page);
    await page.locator('[data-case]').first().waitFor();
    assert.deepEqual([...d.seen], []);
    await d.close();
  },
  async 'only a solve on the device: asked'() {
    const d = await device({ empty: true });
    const page = await d.open('/');
    await solve(d, page);
    await d.open('/', page);
    await signIn(page);
    await page.getByRole('button', { name: IMPORT }).click();
    await page.locator(DIALOG).waitFor({ state: 'detached' });
    // Solves are brought in as a list of them is read (solve-library.ts).
    assert.equal(await records(d, page), 1);
    await until('the solve is in the account', () => d.server.solves.get(NEW.id)!.length === 1);
    await d.close();
  },
  async 'the session refused while undecided'() {
    const d = await device();
    const page = await undecided(d);
    d.server.refuse = true;
    await page.evaluate(() => { const key = 'sb-127-auth-token'; localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), expires_at: 1000 })); });
    await d.open('/pll/T', page);
    await page.getByText(HERE).first().waitFor();
    await page.locator(LINE).waitFor({ state: 'hidden' });
    await d.close();
  },
};
async function signOut(d: Device, page: Page) {
  await d.open('/', page);
  await page.locator('[data-ui="DialogRow"]').last().click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.locator('#account-email').waitFor();
  await closeDialog(page);
}

let failed = 0;
const waiting = Object.entries(cases).filter(([name]) => !ONLY || name.includes(ONLY));
const total = waiting.length;
await Promise.all(Array.from({ length: 3 }, async () => {
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    const [name, run] = next;
    try { await run(); console.log(`ok   ${name}`); }
    catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split('\n').slice(0, 6).join('\n     ') : String(error)}`); }
  }
}));
await browser.close();
if (failed) { console.log(`${failed} of ${total} failed`); process.exit(1); }
console.log(`Verified a new account whose start is not chosen (${total} cases).`);
