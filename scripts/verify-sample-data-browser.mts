// Run with Node 24, against the built app with a stand-in Supabase:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake npm run build
//   npm start -- -p 3100
//   npx playwright install chromium   # once
//   node --import ./scripts/register-src-alias.mjs scripts/verify-sample-data-browser.mts [base URL] [--shots <dir>]
//
// Developer mode's sample data (docs/dev-mode.md), for an account whose real
// solves (scripts/evaluation-solves.mjs) a stand-in Supabase serves; nothing
// reaches a real one. Checked: chosen in the console, Stats, Full Solve's
// records and a record's page show the sample with its mark, a record's page
// after a reload too; star and Delete do nothing on it; nothing of it is
// sent, or kept in localStorage or IndexedDB; a solve made meanwhile is saved
// as a real one, on its own page with the real records; None brings the real
// records back at once; the switch beside those screens' titles changes them in
// place, by mouse and keyboard, agrees with the console and lasts a reload; None on
// a sample record's page leads to the records in its place; developer mode off, another account and a guest see
// their own records and never load the sample's code; every language's words
// fit at 320 px, the open list too. `--shots` saves the screens at 320, 390 and
// 1440 px, with None, with the sample and with the list open.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { noCubeSample } from '@/lib/dev-mode/samples/no-cube';
import { evaluationFixtures } from './evaluation-solves.mjs';

const args = process.argv.slice(2);
const shotsAt = args.indexOf('--shots');
const SHOTS = shotsAt >= 0 ? args[shotsAt + 1] : undefined;
const BASE = (args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--shots') ?? 'http://localhost:3100').replace(/\/$/, '');
const SUPABASE = 'http://127.0.0.1:54321';
const USER_ID = '00000000-0000-4000-8000-000000000001';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

type Row = { id: string; event: string; recordedAt: string };
const fixtures = evaluationFixtures();
const real = [...fixtures.cfop, ...fixtures.cross] as Row[];
const sample = noCubeSample(new Date()).solves;
const now = Date.now();

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const user = {
  id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'developer@example.test',
  app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date(now - 100 * 86_400_000).toISOString(),
};
const accessToken = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: USER_ID, aud: 'authenticated', role: 'authenticated', exp: Math.floor(now / 1000) + 86_400 })}.sig`;
const session = { access_token: accessToken, token_type: 'bearer', expires_in: 86_400, expires_at: Math.floor(now / 1000) + 86_400, refresh_token: 'refresh', user };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };

interface Visit { context: BrowserContext; page: Page; writes: { path: string; body: string }[]; loaded: () => boolean }

const browser = await chromium.launch();

/** Independent visits side by side, four at a time. */
async function each<T>(items: readonly T[], work: (item: T) => Promise<void>) {
  const left = [...items];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let item = left.shift(); item !== undefined; item = left.shift()) await work(item);
  }));
}

async function open(options: {
  scheme?: 'light' | 'dark'; locale?: string; width?: number; developer?: boolean; signedIn?: boolean; devMode?: boolean; chosen?: boolean; noSolves?: boolean;
} = {}): Promise<Visit> {
  const { scheme = 'light', locale = 'ja-JP', width = 390, developer = true, signedIn = true, devMode = true, chosen = true, noSolves = false } = options;
  const context = await browser.newContext({
    viewport: { width, height: width >= 1000 ? 900 : 844 }, deviceScaleFactor: 2, colorScheme: scheme, locale, serviceWorkers: 'block',
  });
  const solves = noSolves ? [] : [...real];
  const writes: Visit['writes'] = [];
  let loaded = false;
  // The sample's scrambles in a script: its code has been loaded.
  context.on('response', async (response) => {
    if (!response.url().includes('/_next/') || !response.url().split('?')[0].endsWith('.js')) return;
    if ((await response.text().catch(() => '')).includes(sample.at(-1)!.scramble)) loaded = true;
  });
  await context.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(request.url());
    const path = url.pathname;
    if (request.method() !== 'GET') writes.push({ path, body: request.postData() ?? '' });
    const json = (body: unknown) => route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (path === '/auth/v1/user') return json(user);
    if (path.startsWith('/auth/v1/token')) return json(session);
    if (path === '/rest/v1/rpc/is_developer') return json(developer);
    if (path === '/rest/v1/rpc/save_account_data') return json(2);
    if (path === '/rest/v1/rpc/save_solves') {
      for (const solve of (JSON.parse(request.postData()!) as { p_solves: Row[] }).p_solves) {
        const at = solves.findIndex((s) => s.id === solve.id);
        solves.splice(at < 0 ? solves.length : at, at < 0 ? 0 : 1, solve);
      }
    }
    if (path.startsWith('/rest/v1/rpc/')) return json(null);
    if (path === '/rest/v1/account_data') {
      const row = { data: {}, revision: 1 };
      return json((request.headers().accept ?? '').includes('vnd.pgrst.object') ? row : [row]);
    }
    if (path === '/rest/v1/solves' && request.method() === 'GET') {
      const event = url.searchParams.get('event')?.replace(/^eq\./, '');
      return json(solves.filter((s) => s.event === event).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)).map((record) => ({ record })));
    }
    return json([]);
  });
  await context.addInitScript(({ session, devMode, chosen }) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    if (session) localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
    localStorage.setItem('cfop:dev-mode:v1', JSON.stringify({ enabled: devMode }));
    if (chosen) localStorage.setItem('cfop:dev-sample-data:v1', JSON.stringify('no-cube'));
  }, { session: signedIn ? session : null, devMode, chosen });
  return { context, page: await context.newPage(), writes, loaded: () => loaded };
}

const shot = async (page: Page, name: string, fullPage = true) => {
  if (!SHOTS) return;
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage });
};
/** The switch as it stands while a sample is shown: the mark. */
const MARK = '[data-ui="SampleSwitch"]:not([data-sample="none"])';
const OFF = '[data-ui="SampleSwitch"][data-sample="none"]';
const LIST = '[data-ui="SampleSwitch.list"]';
const marks = (page: Page) => page.locator(MARK).count();
const openList = async (page: Page) => {
  await page.locator('[data-ui="SampleSwitch"] button').click();
  await page.waitForSelector(LIST);
};
const choose = async (page: Page, name: string) => {
  await openList(page);
  await page.locator(LIST).getByRole('radio', { name, exact: true }).click();
  await page.waitForSelector(LIST, { state: 'detached' });
};
const recordUrl = (id: string) => `${BASE}/solve/cfop/records/detail?id=${id}`;
/** Everything kept in localStorage and IndexedDB, as text. */
const kept = (page: Page) => page.evaluate(async () => {
  const out = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })];
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name!);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    for (const store of db.objectStoreNames) {
      out.push(await new Promise<string>((resolve) => {
        const request = db.transaction(store).objectStore(store).getAll();
        request.onsuccess = () => resolve(JSON.stringify(request.result));
      }));
    }
    db.close();
  }
  return out.join('\n');
});
const nothingKept = async ({ page, writes }: Visit) => {
  assert.ok(!(await kept(page)).includes('sample-no-cube-'), 'nothing of the sample is kept');
  assert.deepEqual(writes.filter((w) => w.body.includes('sample-no-cube-')), [], 'nothing of the sample is sent');
};
/** How many solves Stats counts. */
const counted = async (page: Page) => {
  await page.waitForSelector('[data-ui="StatsPage.grid"]');
  const text = await page.locator('[data-ui="StatsSummary"]').innerText();
  return [...text.matchAll(/\d+/g)].map((m) => Number(m[0]));
};
const realCfop = real.filter((s) => s.event === 'cfop').length;

// The first three side by side, each a visit of its own.
await Promise.all([

// --- On and off, a record's page, a solve made meanwhile

async () => {
  const visit = await open({ chosen: false });
  const { page, writes } = visit;
  await page.goto(`${BASE}/stats`);
  assert.ok((await counted(page)).includes(realCfop), 'the real solves at first');
  assert.equal(await marks(page), 0);
  assert.ok(!visit.loaded(), 'its code is not loaded until chosen');

  await page.goto(`${BASE}/console`);
  const select = page.locator('[data-ui="DevModeSettings.sampleData"] select');
  assert.equal(await select.inputValue(), 'none');
  assert.deepEqual(await select.locator('option').allInnerTexts(), ['なし', 'スマートキューブなし']);
  await select.selectOption('no-cube');

  await page.goto(`${BASE}/stats`);
  assert.ok((await counted(page)).includes(sample.length), 'the sample on Stats');
  assert.equal(await marks(page), 1);
  assert.ok(visit.loaded());

  // Stats' first solve opens its page; so does the list's first.
  await page.locator('[data-ui="StatsSolves"] a').first().click();
  await page.waitForSelector('[data-ui="ResultTime"]');
  assert.match(page.url(), /id=sample-/);
  await page.goto(`${BASE}/solve/cfop/records`);
  await page.waitForSelector('[data-ui="SolveRow"]');
  assert.equal(await marks(page), 1);
  await page.locator('[data-ui="SolveRow"] a').first().click();
  await page.waitForSelector('[data-ui="ResultTime"]');
  assert.ok(page.url().endsWith(`id=${sample[0].id}`));
  assert.deepEqual([sample[0].timer, await page.locator('[data-ui^="PenaltySwitch"]').count()], ['hand', 0], 'no penalty is set on a sample');
  await page.reload();
  await page.waitForSelector('[data-ui="ResultTime"]');
  assert.equal(await marks(page), 1, 'its page after a reload');

  // Star and Delete, pressed anyway.
  const before = writes.length;
  for (const button of ['FavoriteButton', 'RecordLine.delete']) {
    const control = page.locator(`[data-ui="${button}"]`);
    assert.ok(await control.isDisabled(), `${button} is off`);
    await control.click({ force: true });
    await control.evaluate((e) => (e as HTMLElement).click());
  }
  await page.waitForTimeout(1500);
  assert.equal(await page.locator('[data-ui="AppModal"], dialog[open]').count(), 0);
  assert.deepEqual(writes.slice(before).filter((w) => /solves|save_account/.test(w.path)), [], 'no write');
  await nothingKept(visit);

  // A real solve's page keeps the real records, with no mark.
  await page.goto(recordUrl(fixtures.ids.stages));
  await page.waitForSelector('[data-ui="SolveStages"]');
  assert.equal(await marks(page), 0);
  assert.ok(await page.locator('[data-ui="FavoriteButton"]').isEnabled());

  // The other kinds of solve keep theirs.
  await page.goto(`${BASE}/solve/cross/records`);
  await page.waitForSelector('[data-ui="SolveRow"]');
  assert.equal(await marks(page), 0);

  // A solve made meanwhile: a tap of Space starts the inspection, then hold, let go, stop.
  await page.goto(`${BASE}/solve/cfop`);
  await page.waitForFunction(() => /[RUFLDB][2']? [RUFLDB]/.test(document.querySelector('main')?.innerText.replace(/\n/g, ' ') ?? ''));
  await page.keyboard.press('Space');
  await page.waitForTimeout(600);
  await page.keyboard.down('Space');
  await page.waitForTimeout(900);
  await page.keyboard.up('Space');
  await page.waitForTimeout(1300);
  await page.keyboard.press('Space');
  await page.waitForSelector('[data-ui="ResultTime"]');
  assert.equal(await marks(page), 0, 'the result is the real one');
  await page.waitForTimeout(1500);
  const saved = writes.filter((w) => w.path.endsWith('/save_solves')).flatMap((w) => (JSON.parse(w.body) as { p_solves: (Row & { ms: number; timer: string })[] }).p_solves);
  assert.equal(new Set(saved.map((s) => s.id)).size, 1, 'the solve made meanwhile is saved');
  assert.ok(saved[0].timer === 'hand' && saved[0].ms < 3000);
  // Its star works.
  await page.locator('[data-ui="FavoriteButton"]').click();
  await page.waitForTimeout(1200);
  assert.ok(writes.some((w) => w.path.endsWith('/save_solves') && w.body.includes('"favorite":true')));
  await nothingKept(visit);

  // Off, by moves within the app: the real records at once, the new solve among them.
  await page.goto(`${BASE}/console`);
  await select.selectOption('none');
  await page.goto(`${BASE}/solve/cfop/records`);
  await page.waitForSelector('[data-ui="SolveRow"]');
  assert.equal(await marks(page), 0);
  assert.equal(await page.locator(`a[href*="${saved[0].id}"]`).count(), 1, 'the solve made meanwhile is listed');
  // A sample's URL then leads to the records.
  await page.goto(recordUrl(sample[0].id));
  await page.waitForURL(/records\/?$/);
  await page.waitForSelector('[data-ui="SolveRow"]');
  assert.equal(await page.locator('[data-ui="ResultTime"]').count(), 0);
  assert.equal(writes.filter((w) => w.path.endsWith('/delete_solves')).length, 0);

  // Changed in another tab: this one follows without a reload.
  await page.goto(`${BASE}/stats`);
  await page.waitForSelector('[data-ui="StatsPage.grid"]');
  const other = await visit.context.newPage();
  await other.addInitScript(() => sessionStorage.setItem('seeded', '1'));
  await other.goto(`${BASE}/console`);
  const there = other.locator('[data-ui="DevModeSettings.sampleData"] select');
  await there.selectOption('no-cube');
  await page.waitForSelector(MARK);
  await there.selectOption('none');
  await page.waitForSelector(MARK, { state: 'detached' });
  assert.ok((await counted(page)).includes(realCfop + 1), 'the real records back at once');
  await visit.context.close();
},

// --- The switch on the screens themselves

async () => {
  const visit = await open({ chosen: false });
  const { page } = visit;
  const loads: string[] = [];
  page.on('request', (request) => { if (request.isNavigationRequest()) loads.push(request.url()); });
  const rows = page.locator('a[href*="sample-"]');

  // Stats: None, the sample, None, with no move and no load.
  await page.goto(`${BASE}/stats`);
  await page.waitForSelector(OFF);
  assert.ok((await counted(page)).includes(realCfop));
  await openList(page);
  assert.deepEqual(await page.locator(LIST).getByRole('radio').allInnerTexts(), ['なし', 'スマートキューブなし']);
  assert.ok(!visit.loaded(), 'its code is not loaded by opening the list');
  await page.keyboard.press('Escape');
  await page.waitForSelector(LIST, { state: 'detached' });
  await choose(page, 'スマートキューブなし');
  await page.waitForSelector(MARK);
  await page.waitForFunction((n) => document.querySelector('[data-ui="StatsSummary"]')?.textContent?.includes(String(n)), sample.length);
  await choose(page, 'なし');
  await page.waitForSelector(OFF);
  assert.ok((await counted(page)).includes(realCfop), 'the real solves back');
  assert.equal(new URL(page.url()).pathname, '/stats');
  assert.equal(loads.length, 1, 'changed in place');

  // The list, by keyboard: Enter opens, the arrows move, Enter chooses, focus back on the button.
  await page.goto(`${BASE}/solve/cfop/records`);
  await page.waitForSelector('[data-ui="SolveRow"]');
  assert.equal(await rows.count(), 0);
  // Reached with Tab, as by hand: the page may be moving to its URL in Japanese just then, and stays for a key pressed.
  const reached = () => page.evaluate(() => !!document.activeElement?.closest('[data-ui="SampleSwitch"]'));
  for (let i = 0; i < 6 && !await reached(); i++) await page.keyboard.press('Tab');
  assert.ok(await reached(), 'Tab leads to the switch');
  const focused = () => page.evaluate(() => document.activeElement?.textContent ?? '');
  await page.keyboard.press('Enter');
  await page.waitForSelector(LIST);
  assert.equal(await focused(), 'なし', 'focus on the chosen one');
  await page.keyboard.press('ArrowDown');
  assert.equal(await focused(), 'スマートキューブなし');
  await page.keyboard.press('Enter');
  await page.waitForSelector(MARK);
  await rows.first().waitFor();
  assert.ok(await page.evaluate(() => !!document.activeElement?.closest('[data-ui="SampleSwitch"]')), 'focus back on the button');
  assert.equal(await page.getByRole('button', { name: '見本のデータ, スマートキューブなし' }).count(), 1, 'its name says what is chosen');
  await page.keyboard.press('Enter');
  await page.waitForSelector(LIST);
  await page.keyboard.press('Tab');
  await page.waitForSelector(LIST, { state: 'detached' });
  assert.equal(await marks(page), 1, 'Tab leaves the choice');

  // Kept over a reload; a press outside only closes the list.
  await page.reload();
  await page.waitForSelector(MARK);
  await rows.first().waitFor();
  await openList(page);
  await rows.first().click();
  await page.waitForSelector(LIST, { state: 'detached' });
  assert.ok(/records\/?$/.test(page.url()), 'the press did only that');

  // With the console, both ways.
  await page.goto(`${BASE}/console`);
  const select = page.locator('[data-ui="DevModeSettings.sampleData"] select');
  await page.waitForFunction(() => document.querySelector<HTMLSelectElement>('[data-ui="DevModeSettings.sampleData"] select')?.value === 'no-cube');
  await select.selectOption('none');
  await page.goto(`${BASE}/stats`);
  await page.waitForSelector(OFF);
  await choose(page, 'スマートキューブなし');
  await page.goto(`${BASE}/console`);
  await page.waitForFunction(() => document.querySelector<HTMLSelectElement>('[data-ui="DevModeSettings.sampleData"] select')?.value === 'no-cube');

  // A sample record's page, one reached by its neighbour: None leads to the
  // real records in its place, and going back never ends on an empty page.
  await page.goto(`${BASE}/stats`);
  await page.waitForSelector('[data-ui="StatsPage.grid"]');
  await page.goto(`${BASE}/solve/cfop/records`);
  await rows.nth(2).click();
  await page.waitForSelector('[data-ui="ResultTime"]');
  const first = page.url();
  await page.locator('[data-ui="RecordNeighbours"] a').first().click();
  await page.waitForURL((url) => url.href !== first);
  await page.waitForSelector('[data-ui="ResultTime"]');
  assert.equal(await marks(page), 1);
  const entries = await page.evaluate(() => history.length);
  // Watched frame by frame: "not found" never shows.
  await page.evaluate(() => {
    const seen = window as unknown as { missing: number };
    seen.missing = 0;
    const look = () => {
      if (/detail/.test(location.pathname) && !document.querySelector('[data-ui="ResultTime"]')) seen.missing += 1;
      requestAnimationFrame(look);
    };
    look();
  });
  await choose(page, 'なし');
  await page.waitForURL(/records\/?$/);
  await page.waitForSelector('[data-ui="SolveRow"]');
  assert.equal(await page.evaluate(() => (window as unknown as { missing: number }).missing), 0, 'the solve stays until the records show');
  assert.equal(await rows.count(), 0, 'the real records');
  assert.equal(await page.evaluate(() => history.length), entries, 'in place of the page');
  for (let i = 0; i < 2; i++) {
    await page.goBack();
    await page.waitForURL(/records\/?$/);
    await page.waitForSelector('[data-ui="SolveRow"]');
    await page.waitForTimeout(400);
    assert.equal(await rows.count(), 0, 'back shows real records');
  }
  await page.goBack();
  await page.waitForURL(/stats/);
  // A real solve's page has none.
  await page.goto(recordUrl(fixtures.ids.stages));
  await page.waitForSelector('[data-ui="SolveStages"]');
  assert.equal(await page.locator('[data-ui="SampleSwitch"]').count(), 0);
  // Nor have the other kinds of solve.
  await page.goto(`${BASE}/solve/cross/records`);
  await page.waitForSelector('[data-ui="SolveRow"]');
  assert.equal(await page.locator('[data-ui="SampleSwitch"]').count(), 0);
  await nothingKept(visit);
  await visit.context.close();
},

// --- A developer with no solves of their own: Stats opens from Full Solve

async () => {
  const { context, page } = await open({ noSolves: true });
  await page.goto(`${BASE}/solve/cfop`);
  await page.locator('header a[href*="/stats"]').click();
  await page.waitForSelector('[data-ui="SolveRow"]');
  assert.equal(await marks(page), 1);
  await context.close();
},

].map((part) => part()));

// --- Left chosen, ignored: developer mode off, not a developer, a guest

await each([
  ['developer mode off', { devMode: false }], ['not a developer', { developer: false }], ['a guest', { signedIn: false }],
] as const, async ([name, options]) => {
  const { context, page, loaded } = await open(options);
  const guest = name === 'a guest';
  for (const path of ['/stats', '/solve/cfop/records']) {
    await page.goto(`${BASE}${path}`);
    await page.waitForSelector(guest ? path === '/stats' ? '[data-ui="StatsEmpty"]' : '[data-ui="SolveRecords"] p' : '[data-ui="SolveRow"]');
    await page.waitForTimeout(400);
    assert.equal(await page.locator('[data-ui="SampleSwitch"]').count(), 0, name);
    assert.equal(await page.locator('a[href*="sample-"]').count(), 0, name);
  }
  await page.goto(recordUrl(sample[0].id));
  await page.waitForSelector('main p');
  assert.equal(await page.locator('[data-ui="ResultTime"]').count(), 0, name);
  await page.goto(`${BASE}/console`);
  await page.waitForTimeout(800);
  assert.equal(await page.locator('[data-ui="DevModeSettings.sampleData"]').count(), 0, name);
  assert.ok(!loaded(), `${name}: the sample's code is not loaded`);
  await context.close();
});

// --- The words fit, in every language, and the screens for the owner

await each(['ja-JP', 'en-US', 'de-DE', 'es-ES', 'zh-CN', 'zh-TW', 'vi-VN', 'fr-FR', 'th-TH'], async (locale) => {
  const { context, page } = await open({ locale, width: 320 });
  for (const path of ['/console', '/stats', '/solve/cfop/records', `/solve/cfop/records/detail?id=${sample[0].id}`]) {
    await page.goto(`${BASE}${path}`);
    await page.waitForSelector(path === '/console' ? '[data-ui="DevModeSettings.sampleData"]' : MARK);
    await page.waitForTimeout(300);
    const problems = await page.evaluate(() => {
      const out: string[] = [];
      if (document.documentElement.scrollWidth > document.documentElement.clientWidth) out.push('the page scrolls sideways');
      const mark = document.querySelector('[data-ui="SampleSwitch"]')?.getBoundingClientRect();
      for (const other of mark ? document.querySelectorAll('header a, header button, [data-ui="HeaderTitle"] > span') : []) {
        if (other.closest('[data-ui="SampleSwitch"]')) continue;
        const o = other.getBoundingClientRect();
        if (o.width > 0 && Math.min(o.right, mark!.right) - Math.max(o.left, mark!.left) > 0.5) out.push(`the mark over ${other.getAttribute('aria-label') ?? other.textContent}`);
      }
      const title = document.querySelector<HTMLElement>('[data-ui="HeaderTitle"] > span');
      if (mark && title && title.scrollWidth > title.clientWidth) out.push('the title is cut short');
      const select = document.querySelector<HTMLSelectElement>('[data-ui="DevModeSettings.sampleData"] select');
      if (select) {
        const pen = document.createElement('canvas').getContext('2d')!;
        const style = getComputedStyle(select);
        pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const room = select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        for (const option of select.options) if (pen.measureText(option.text).width > room) out.push(`${option.text} is cut short`);
      }
      return out;
    });
    assert.deepEqual(problems, [], `${locale} ${path}`);
    if (path === '/console') continue;
    // One line, None too, and the open list inside the window and over nothing of the pen.
    const height = await page.locator('header').evaluate((e) => e.getBoundingClientRect().height);
    assert.ok(height < 64, `${locale} ${path}: the header is one line (${height})`);
    await openList(page);
    const box = (await page.locator(LIST).boundingBox())!;
    assert.ok(box.x >= 0 && box.x + box.width <= 320 && box.y >= 0 && box.y + box.height <= 844, `${locale} ${path}: the list is inside the window`);
    assert.equal(await page.locator(`${LIST} button`).evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth).length), 0, `${locale}: its words fit`);
    await page.keyboard.press('Escape');
  }
  await context.close();
});

if (SHOTS) {
  const looks = [
    ['ja-JP', 'light', 320], ['ja-JP', 'light', 390], ['ja-JP', 'light', 1440], ['ja-JP', 'dark', 390], ['es-ES', 'light', 390], ['fr-FR', 'light', 320],
  ] as const;
  await each(looks, async ([locale, scheme, width]) => {
    const { context, page } = await open({ locale, scheme, width, chosen: false });
    const tag = `${width}-${scheme}-${locale.slice(0, 2)}`;
    for (const [name, path, ready] of [['stats', '/stats', '[data-ui="StatsPage.grid"]'], ['records', '/solve/cfop/records', '[data-ui="SolveRow"]']] as const) {
      await page.goto(`${BASE}${path}`);
      await page.waitForSelector(ready);
      await page.waitForSelector(OFF);
      await shot(page, `${name}-none-${tag}`, false);
      await openList(page);
      await shot(page, `${name}-none-open-${tag}`, false);
      await page.locator(`${LIST} [role="radio"]`).nth(1).click();
      await page.waitForSelector(MARK);
      await page.waitForSelector(ready);
      await shot(page, `${name}-sample-${tag}`, false);
      await openList(page);
      await shot(page, `${name}-sample-open-${tag}`, false);
      await page.locator(`${LIST} [role="radio"]`).first().click();
    }
    await openList(page);
    await page.locator(`${LIST} [role="radio"]`).nth(1).click();
    await page.goto(recordUrl(sample[3].id));
    await page.waitForSelector('[data-ui="ResultTime"]');
    await page.waitForTimeout(1500);
    await shot(page, `record-${tag}`, false);
    await openList(page);
    await shot(page, `record-open-${tag}`, false);
    await context.close();
  });
}

await browser.close();
console.log('sample data in the browser: ok');
