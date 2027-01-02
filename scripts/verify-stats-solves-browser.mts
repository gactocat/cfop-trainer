// Run with Node 24, against the built app:
//   npm run build && npm start -- -p 3100
//   node --import ./scripts/register-src-alias.mjs scripts/verify-stats-solves-browser.mts [base URL] [--only chromium|webkit]
//
// Stats' card of solves and Full Solve's list behind it, in Chromium and
// WebKit, for a guest whose solves are put in this browser's IndexedDB.
// Checked:
// - the panels are in the page in the order they are seen, at every width: the
//   solves second in one column, beside Progress in two, whose chart then
//   reaches the panel's foot; also as the window's width changes;
// - the card opens with the five newest, and Time, Moves and TPS give the five
//   best; its button is there with more than five, says how many there are, and
//   opens all of them in that order, the favourites' filter off;
// - the list has no figures and no link to Stats, and back leads to Stats, also
//   opened by its address; Cross keeps both its figures and its way back;
// - a solve opened from the card leads back to Stats (after a reload too), its
//   neighbours in the card's order; one from the list back to the list; each
//   page as it was left (order, rows, place);
// - timed by hand alone: Date and Time; up to five solves: no button, a DNF among
//   the newest and not among the best;
// - from a Full Solve's result to Stats, the list and a solve, and back a step at
//   a time, by the header and by the browser: the result as it was; the same by a
//   solve beside the one opened; from the top page the same way ends there.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { modeHandSolve, modeMoveCount } from '@/lib/solve/mode-record';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { countedMs } from '@/lib/solve/solve-stats';
import { expectWorkingBrowser } from './browser-state.mts';
import { evaluationFixtures } from './evaluation-solves.mjs';
import { timeSolve } from './timer-keys.mts';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const BASE = (args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--only') ?? 'http://localhost:3100').replace(/\/$/, '');

const hour = (i: number) => new Date(Date.now() - (i + 1) * 3_600_000).toISOString();
const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const cube = (evaluationFixtures().cfop as SolveRecord[]).filter((s) => s.timer === 'cube');
/** Newest first: a smart cube's, a DNF and a favourite among them. */
const many: SolveRecord[] = [0, 1].flatMap((n) => cube.map((s, i) => ({ ...s, i: n * cube.length + i }))).map(({ i, ...s }) => ({
  ...s, id: id(i), recordedAt: hour(i), ...(i === 1 ? { penalty: 'dnf' as const } : {}), ...(i === 2 ? { favorite: true } : {}),
}));
const byHand = (count: number): SolveRecord[] => Array.from({ length: count }, (_, i) => ({
  ...modeHandSolve('cfop', "R U R' U' F2 L D", 20_000 - i * 1000, i === count - 1 ? { penalty: 'dnf' } : {}), id: id(i), recordedAt: hour(i),
}));
const crosses: SolveRecord[] = [{ ...modeHandSolve('cross', "R U R' U' F2 L D", 3000), id: id(900), recordedAt: hour(0) }];

async function seed(page: Page, records: readonly SolveRecord[]) {
  await page.goto(`${BASE}/robots.txt`);
  await page.evaluate(async (records) => {
    localStorage.clear();
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cfop-solves', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('solves', { keyPath: 'id' }).createIndex('event', ['event', 'recordedAt']);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction('solves', 'readwrite');
    tx.objectStore('solves').clear();
    for (const record of records) tx.objectStore('solves').put(record);
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
    db.close();
  }, records as SolveRecord[]);
}

type Order = 'date' | 'time' | 'moves' | 'tps';
const LABEL: Record<Order, string> = { date: 'Date', time: 'Time', moves: 'Moves', tps: 'TPS' };
const value = (s: SolveRecord, order: Order) => (order === 'time' ? countedMs(s)! : order === 'moves' ? modeMoveCount(s)! : -modeMoveCount(s)! / s.ms);
/** The ids `order` puts first, a DNF in none but the newest. */
const first = (records: readonly SolveRecord[], order: Order, count: number) => (order === 'date' ? [...records]
  : records.filter((s) => s.penalty !== 'dnf').sort((a, b) => value(a, order) - value(b, order))).slice(0, count).map((s) => s.id);

const CARD = '[data-ui="StatsSolves"]';
const ALL = '[data-ui="StatsSolves.all"]';
const LIST = '[data-ui="SolveRecords"]';
const rowsIn = (page: Page, within: string) => page.locator(`${within} [data-ui="SolveRow"] a`).evaluateAll((all) => all.map((a) => new URL((a as HTMLAnchorElement).href).searchParams.get('id')!));
const at = (page: Page) => { const url = new URL(page.url()); return `${url.pathname.replace(/\/$/, '')}${url.search}`; };
/** The move to this page is drawn (verify-stats-cases-browser.mts). */
const arrived = (page: Page) => page.waitForTimeout(500);
const scrolled = (page: Page) => page.evaluate(() => Math.round(window.scrollY));
const back = (page: Page) => page.locator('[data-ui="AppHeader"] a[data-nav="back"]').first().click();
const order = (page: Page, which: Order) => page.locator('[data-ui="Panel"]', { has: page.locator(CARD) }).getByRole('radio', { name: LABEL[which], exact: true }).click();
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) <= 2, `${what}: ${a}, not ${b}`);
async function stats(page: Page, path = '/stats') {
  await page.goto(BASE + path);
  await page.waitForSelector(CARD);
}

const NARROW = ['Summary', 'Solves', 'Activity', 'Records', 'Progress', 'Stages'];
const WIDE = ['Summary', 'Records', 'Activity', 'Progress', 'Solves', 'Stages'];

/** The panels in the page and as seen, row by row, and how far Progress's key is from its panel's foot. */
const panels = (page: Page) => page.evaluate(() => {
  const all = [...document.querySelector('[data-ui="StatsPage.grid"]')!.children].map((el) => ({ el, name: el.querySelector('h2')!.innerText.trim(), box: el.getBoundingClientRect() }));
  const seen = [...all].sort((a, b) => (Math.abs(a.box.top - b.box.top) > 2 ? a.box.top - b.box.top : a.box.left - b.box.left));
  const progress = all.find((p) => p.name === 'Progress')!;
  return {
    page: all.map((p) => p.name), seen: seen.map((p) => p.name),
    over: progress.box.bottom - progress.el.querySelector('[data-ui="ProgressChart"]')!.lastElementChild!.getBoundingClientRect().bottom,
    fits: document.documentElement.scrollWidth <= innerWidth,
  };
});

async function checkOrder(page: Page, name: string) {
  for (const [width, height] of [[1440, 900], [320, 640], [390, 844], [1024, 768], [768, 1024], [951, 669], [844, 390], [1440, 900]]) {
    // As the window's width changes, not loaded anew.
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    const now = await panels(page);
    const where = `${name} ${width} x ${height}`;
    assert.deepEqual(now.page, width >= 1024 ? WIDE : NARROW, `${where}: the panels' order`);
    assert.deepEqual(now.seen, now.page, `${where}: in the page as they are seen`);
    assert.ok(now.over < 16, `${where}: ${Math.round(now.over)} px left empty under Progress`);
    assert.ok(now.fits, `${where}: scrolls sideways`);
  }
}

const RESULT = 'main [data-ui="ResultTime"]';
/** The header's back or the browser's, until `there` is the page's address (without its language: the browser reads English). */
async function step(page: Page, there: string, by: 'header' | 'browser') {
  await (by === 'header' ? back(page) : page.goBack());
  await page.waitForFunction((to) => location.pathname + location.search === to, there);
  await arrived(page);
}
const open = async (page: Page, link: string, comes: string) => { await page.locator(link).first().click(); await page.waitForSelector(comes); await arrived(page); };

/** A result, Stats, every solve, one of them, and back a step at a time: the result as it was. Also by a solve beside it, from the card, and after a case's pages. */
async function fromFullSolve(page: Page, name: string) {
  const button = '#header-actions [data-ui="HeaderPageLink"][href]';
  const row = '[data-ui="SolveRow"] a';
  for (const by of ['header', 'browser'] as const) {
    await page.goto(`${BASE}/solve/cfop`);
    await timeSolve(page);
    const result = await page.locator('main').innerText();
    const there = async (what: string) => {
      await page.locator(RESULT).waitFor({ timeout: 5000 }).catch(() => { throw new Error(`${name}, ${by}: no result after ${what}`); });
      assert.equal(await page.locator('main').innerText(), result, `${name}, ${by}: the result after ${what}`);
    };
    assert.equal(await page.locator(button).getAttribute('aria-label'), 'Stats');
    await open(page, button, CARD);
    assert.equal(at(page), '/solve/cfop/stats');
    assert.equal(await page.locator(RESULT).filter({ visible: true }).count(), 0, 'the solve is out of sight');
    await order(page, 'time');
    assert.equal(at(page), '/solve/cfop/stats?order=time');
    await open(page, ALL, LIST);
    await open(page, `${LIST} ${row}`, '[data-ui="RecordNeighbours"]');
    await step(page, '/solve/cfop/records', by);
    await step(page, '/solve/cfop/stats?order=time', by);
    await step(page, '/solve/cfop', by);
    await there('Stats, the list and a solve');

    if (by === 'browser') continue;
    // Beside the solve opened is another: back by the one opened first.
    const beside = async () => {
      const opened = at(page);
      await page.locator('[data-ui="RecordNeighbours"] a').first().click();
      await page.waitForFunction((was) => location.pathname + location.search !== was, opened);
      await arrived(page);
      await step(page, opened, by);
    };
    await open(page, button, CARD);
    await open(page, ALL, LIST);
    await open(page, `${LIST} ${row}`, '[data-ui="RecordNeighbours"]');
    await beside();
    await step(page, '/solve/cfop/records', by);
    await step(page, '/solve/cfop/stats', by);
    await step(page, '/solve/cfop', by);
    await there('a solve beside the one opened');
    await open(page, button, CARD);
    await order(page, 'moves');
    await open(page, `${CARD} ${row}`, '[data-ui="RecordNeighbours"]');
    await beside();
    await step(page, '/solve/cfop/stats?order=moves', by);
    await step(page, '/solve/cfop', by);
    await there("a solve of the card's and the one beside it");
    // A case's pages are Stats' own: back to the Stats they were opened from.
    await open(page, button, CARD);
    await page.locator('[data-ui="StatsStages"] a[href="/stats/oll"]').click();
    await page.waitForSelector('[data-ui="StatsCases"]');
    await arrived(page);
    await step(page, '/solve/cfop/stats', by);
    await step(page, '/solve/cfop', by);
  }
}

/** Stats from the top page leads back there, by the list and a solve too. */
async function fromTheTop(page: Page, name: string) {
  await page.goto(BASE);
  await open(page, 'main a[href="/stats"]', CARD);
  assert.equal(at(page), '/stats');
  await open(page, ALL, LIST);
  await open(page, `${LIST} [data-ui="SolveRow"] a`, '[data-ui="RecordNeighbours"]');
  await step(page, '/solve/cfop/records', 'header');
  await step(page, '/stats', 'header');
  await step(page, '/', 'header');
  assert.ok(await page.locator('[data-ui="LandingPage.stats"]').isVisible(), `${name}: the top page`);
}

async function verify(name: string, browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => { if (!/[?&]_rsc=\S+ due to access control checks/.test(error.message)) errors.push(error.message); });
  await seed(page, [...many, ...crosses]);
  // The favourites' filter left on, and another order, from the visit before.
  await page.evaluate(() => localStorage.setItem('cfop:solve-records-view:v1', '{"order":"tps","favoritesOnly":true}'));

  await stats(page);
  await checkOrder(page, name);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const which of ['date', 'time', 'moves', 'tps'] as const) {
    if (which !== 'date') await order(page, which);
    assert.deepEqual(await rowsIn(page, CARD), first(many, which, 5), `${name}: the card's five by ${which}`);
    assert.equal(at(page), which === 'date' ? '/stats' : `/stats?order=${which}`);
  }

  // To the list in the card's order, and back.
  await order(page, 'moves');
  assert.equal(await page.locator(ALL).innerText(), `Show all ${many.length}`);
  // At the right of the card's name, so in sight without a scroll: brought up under the header.
  await page.locator(ALL).evaluate((button) => window.scrollBy(0, button.getBoundingClientRect().top - 120));
  await page.waitForTimeout(200);
  const y = await scrolled(page);
  assert.ok(y > 100, 'down the page');
  await page.locator(ALL).click();
  await page.waitForSelector(LIST);
  await arrived(page);
  assert.equal(at(page), '/solve/cfop/records');
  assert.deepEqual((await rowsIn(page, LIST)).slice(0, 20), first(many, 'moves', 20), `${name}: the list in the card's order, every solve in it`);
  assert.equal(await page.locator(`${LIST} [data-ui="Figure"]`).count(), 0, 'no figures over the list');
  assert.equal(await page.locator('#header-actions [data-ui="HeaderPageLink"]').count(), 0, 'no other way to Stats than back');

  // More rows, a solve far down, and back to it.
  await page.getByRole('button', { name: /^Show \d+ more$/ }).click();
  const far = page.locator(`${LIST} [data-ui="SolveRow"] a`).nth(80);
  await far.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  const down = await scrolled(page);
  await far.click();
  await page.waitForSelector('[data-ui="ResultTime"]');
  await arrived(page);
  await back(page);
  await page.waitForSelector(LIST);
  await arrived(page);
  assert.equal(await page.locator(`${LIST} [data-ui="SolveRow"]`).count(), 100, `${name}: the rows shown before`);
  near(await scrolled(page), down, `${name}: the list where it was left`);
  await back(page);
  await page.waitForSelector(CARD);
  await arrived(page);
  assert.equal(at(page), '/stats?order=moves', `${name}: Stats in the order chosen`);
  assert.deepEqual(await rowsIn(page, CARD), first(many, 'moves', 5));
  near(await scrolled(page), y, `${name}: Stats where it was left`);

  // A solve from the card: its neighbours in the card's order, and back to Stats, after a reload too.
  const second = page.locator(`${CARD} [data-ui="SolveRow"] a`).nth(1);
  const best = first(many, 'moves', 3);
  for (const reload of [false, true]) {
    await second.click();
    await page.waitForSelector('[data-ui="RecordNeighbours"]');
    await arrived(page);
    if (reload) {
      await page.reload();
      await page.waitForSelector('[data-ui="RecordNeighbours"]');
    }
    const beside = await page.locator('[data-ui="RecordNeighbours"] a').evaluateAll((all) => all.map((a) => new URL((a as HTMLAnchorElement).href).searchParams.get('id')));
    assert.deepEqual(beside, [best[2], best[0]], `${name}: the solves beside it in the card's order`);
    await back(page);
    await page.waitForSelector(CARD);
    await arrived(page);
    assert.equal(at(page), '/stats?order=moves', `${name}: from a solve back to Stats${reload ? ', loaded again' : ''}`);
    if (!reload) near(await scrolled(page), y, `${name}: where it was left`);
  }

  // The list by its address; Cross's as ever.
  await page.goto(`${BASE}/solve/cfop/records`);
  await page.waitForSelector(`${LIST} [data-ui="SolveRow"]`);
  await back(page);
  await page.waitForURL(`${BASE}/stats`);
  await page.goto(`${BASE}/solve/cross/records`);
  await page.waitForSelector(`${LIST} [data-ui="SolveRow"]`);
  assert.equal(await page.locator(`${LIST} [data-ui="Figure"]`).count(), 3, "Cross's figures");
  await back(page);
  await page.waitForURL(`${BASE}/solve/cross`);

  await fromFullSolve(page, name);
  await fromTheTop(page, name);
  await seed(page, [...many, ...crosses]);

  // By hand alone: no moves to order by; five solves are all in the card.
  for (const count of [1, 5, 6]) {
    await seed(page, byHand(count));
    await stats(page, '/stats?order=moves');
    const radios = page.locator('[data-ui="Panel"]', { has: page.locator(CARD) }).getByRole('radio');
    assert.deepEqual(await radios.allInnerTexts(), ['Date', 'Time'], `${name}: ${count} by hand`);
    assert.deepEqual(await rowsIn(page, CARD), first(byHand(count), 'date', 5));
    assert.equal(await page.locator(ALL).count(), count > 5 ? 1 : 0, `${name}: the way to all of ${count}`);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(150);
    const titles = await page.locator('[data-ui="StatsPage.grid"] h2').evaluateAll((all) => all.filter((h) => /Progress|Solves/.test((h as HTMLElement).innerText)).map((h) => { const { top, height } = h.getBoundingClientRect(); return Math.round(top + height / 2); }));
    assert.ok(titles.length === 2 && titles[0] === titles[1], `${name}: ${count} by hand, the two titles in line: ${titles}`);
    await page.setViewportSize({ width: 390, height: 844 });
    await order(page, 'time');
    assert.deepEqual(await rowsIn(page, CARD), first(byHand(count), 'time', 5), `${name}: ${count} by hand, the best`);
  }
  assert.deepEqual(errors, [], `${name}: errors of the page`);
  await context.close();
}

for (const type of [chromium, webkit]) {
  if (only && type.name() !== only) continue;
  const browser = await type.launch();
  try {
    if (type === webkit) await expectWorkingBrowser(browser);
    await verify(type.name(), browser);
    console.log(`${type.name()}: Stats' solves, their list and the ways between them`);
  } finally {
    await browser.close();
  }
}
