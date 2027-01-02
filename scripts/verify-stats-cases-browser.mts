// Run with Node 24, against the built app:
//   npm run build && npm start -- -p 3100
//   node --import ./scripts/register-src-alias.mjs scripts/verify-stats-cases-browser.mts [base URL] [--only chromium|webkit]
//
// Stats' F2L, OLL and PLL cases, in Chromium and WebKit, for a guest whose
// cube solves (scripts/evaluation-solves.mjs) are put in this browser's
// IndexedDB; nothing is sent. Checked: five rows at most, with the way to
// every case only where there are more; each row's picture (flat, no canvas),
// count and bar, on one scale with every case's page; Time as Recog plus
// Exec; the latest 100 and 12 carried on; a row opens as many solves as its
// count, and one of them its solve; the Cross, OLL and PLL cards' figures those
// of the table's rows in each range, F2L's its four rows added up, and the last
// three's in line side by side; the Cross card's chart: its means the card's
// Moves and Time in each range, all of it in the card, nothing in it to press,
// and a line in its place under five crosses; back, by the header and by the browser,
// to each page as it was left (range and place), after a reload too; no
// solve timed by a cube, and no page for an unknown case.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { expectWorkingBrowser } from './browser-state.mts';
import { evaluationFixtures } from './evaluation-solves.mjs';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const BASE = (args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--only') ?? 'http://localhost:3100').replace(/\/$/, '');

const base = (evaluationFixtures().cfop as SolveRecord[]).filter((s) => s.timer === 'cube');
/** The same solves again, older, so there are more than 100. */
const many: SolveRecord[] = [0, 1].flatMap((n) => base.map((s, i) => ({
  ...s, id: `00000000-0000-4000-800${n}-${String(i).padStart(12, '0')}`, recordedAt: new Date(Date.now() - (n * base.length + i + 1) * 3_600_000).toISOString(),
})));
const byHand: SolveRecord[] = [{ id: '00000000-0000-4000-8009-000000000000', version: 1, event: 'cfop', recordedAt: new Date().toISOString(), scramble: "R U R' U'", ms: 20_000, timer: 'hand' }];

async function seed(page: Page, records: readonly SolveRecord[]) {
  await page.goto(`${BASE}/robots.txt`);
  await page.evaluate(async (records) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cfop-solves', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('solves', { keyPath: 'id' }).createIndex('event', ['event', 'recordedAt']);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction('solves', 'readwrite');
    for (const record of records) tx.objectStore('solves').put(record);
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
    db.close();
  }, records as SolveRecord[]);
}

interface Row { id: string; count: number; time: number; recognition: number; execution: number; bar: number; pictures: number; canvases: number }
/** The rows as drawn: figures in ms as written, the bar's share of its place. */
const rowsIn = (page: Page, within: string): Promise<Row[]> => page.evaluate((within) => [...document.querySelectorAll<HTMLElement>(`${within} [data-ui="CaseRows.case"]`)].map((row) => {
  const seconds = [...row.innerText.matchAll(/(\d+)\.(\d{3})s/g)].map((m) => Number(m[1]) * 1000 + Number(m[2]));
  const bar = row.querySelector('[data-ui="SplitBar"]')!;
  return {
    id: row.dataset.case!, count: Number(/Count\s*(\d+)/.exec(row.innerText.replace(/\n/g, ' '))?.[1]), time: seconds[0], recognition: seconds[1], execution: seconds[2],
    bar: bar.getBoundingClientRect().width / bar.parentElement!.getBoundingClientRect().width,
    pictures: row.querySelectorAll('[data-ui="CasePicture"] svg').length, canvases: row.querySelectorAll('canvas').length,
  };
}), within);

const READY = '[data-ui="StatsStages.cases"]';
const at = (page: Page) => { const url = new URL(page.url()); return `${url.pathname.replace(/\/$/, '')}${url.search}`; };
/**
 * The move to this page is drawn. A step through history as a link's move
 * starts (within some 20 ms, sooner than anybody steps) drops that move,
 * which React reports as an error on any page (lib/page-motion.ts).
 */
const arrived = (page: Page) => page.waitForTimeout(500);
const scrolled = (page: Page) => page.evaluate(() => Math.round(window.scrollY));
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) <= 2, `${what}: ${a}, not ${b}`);
const range = (page: Page) => page.locator('[data-ui="Panel"]', { has: page.locator('[data-ui="StatsStages"]') }).last().getByRole('radiogroup').first();
const fits = async (page: Page, where: string) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where} scrolls sideways`);

function checkRows(rows: Row[], where: string) {
  assert.ok(rows.length > 0, where);
  for (const [i, row] of rows.entries()) {
    assert.equal(row.pictures, 1, `${where} ${row.id}: a picture`);
    assert.equal(row.canvases, 0, `${where} ${row.id}: drawn flat`);
    assert.equal(row.recognition + row.execution, row.time, `${where} ${row.id}: Recog and Exec make Time`);
    assert.ok(row.count > 0, `${where} ${row.id}: its count`);
    assert.ok(i === 0 || rows[i - 1].time >= row.time, `${where}: slowest first`);
    assert.ok(Math.abs(row.bar - row.time / rows[0].time) < 0.02, `${where} ${row.id}: its bar ${row.bar.toFixed(3)} on the slowest's scale`);
  }
}

/**
 * A card's figures: the table's in its order, then the cross's own, the times to the
 * thousandth and adding up. The Cross, OLL and PLL cards' are their rows; the
 * F2L card's the four pairs' rows added up, in a range with no pair skipped.
 */
async function checkCard(page: Page, kind: 'cross' | 'f2l' | 'oll' | 'pll', where: string): Promise<boolean> {
  where = `${where} ${kind}`;
  const table = await page.locator('[data-ui="StatsStages.table"] [role="rowgroup"] [role="row"]').evaluateAll((all) => all.map((row) => ({
    name: row.querySelector('[role="rowheader"] span')!.textContent!, cells: [...row.querySelectorAll<HTMLElement>('[role="cell"]')].map((cell) => cell.innerText),
  })));
  const rows = table.filter(({ name }) => (kind === 'f2l' ? /^F2L ?\d$/ : new RegExp(`^${kind}$`, 'i')).test(name.trim()));
  assert.equal(rows.length, kind === 'f2l' ? 4 : 1, `${where}: its rows among ${table.map((row) => row.name)}`);
  const figures = await page.locator(`[data-ui="StatsStages.${kind}"] [data-ui="Figure"]`).evaluateAll((all) => all.map((f) => [f.querySelector('dt')!.innerText, f.querySelector('dd')!.innerText]));
  const own = kind === 'cross' ? ['vs Fewest', '≤ 8 Moves'] : [];
  assert.deepEqual(figures.map(([label]) => label), ['Time', 'Moves', 'TPS', 'Recog', 'Exec', ...own], `${where}: the table's figures, in its order, then the cross's own`);
  const [time, moves, tps, recognition, execution] = figures.map(([, value]) => value);
  const ms = (value: string) => { assert.match(value, /^\d+\.\d{3}$/, where); return Math.round(Number(value) * 1000); };
  assert.equal(ms(recognition) + ms(execution), ms(time), `${where}: Recog and Exec make Time`);
  if (rows.some(({ cells }) => kind === 'f2l' && /Skip/.test(cells.at(-1)!))) return false;
  const sum = (column: number) => rows.reduce((total, { cells }) => total + Number(cells[column].replace('s', '')), 0);
  if (kind === 'f2l') near(Number(moves) * 10, sum(1) * 10, `${where}: Moves the four rows'`);
  else assert.deepEqual([moves, tps], [rows[0].cells[1], rows[0].cells[2]], `${where}: Moves and TPS as the table's`);
  // The table's are cut to the tenth, these rounded to the thousandth.
  for (const [value, column] of [[time, 0], [recognition, 3], [execution, 4]] as const) {
    const over = ms(value) - Math.round(sum(column) * 1000);
    assert.ok(over > -1.5 && over < 100 * rows.length + 1.5, `${where}: ${value} is the table's ${sum(column).toFixed(1)}`);
  }
  return true;
}

/** The Cross card's chart: the means it is drawn and read out with are the card's own; whole, within the card, its words apart, nothing to press. */
async function checkCrossChart(page: Page, where: string): Promise<string> {
  // Drawn anew for a new width by a ResizeObserver, after the resize itself: read before that, it is still the earlier window's.
  await page.waitForFunction(() => {
    const svg = document.querySelector('[data-ui="StatsStages.cross"] [data-ui="CrossChart"] svg');
    return svg && svg.getBoundingClientRect().width === Math.floor(svg.parentElement!.getBoundingClientRect().width);
  }, undefined, { timeout: 10_000 }).catch(() => assert.fail(`${where}: the chart never took the width of its place`));
  const chart = await page.locator('[data-ui="StatsStages.cross"]').evaluate((card) => {
    const svg = card.querySelector('[data-ui="CrossChart"] svg')!;
    const [box, inside] = [svg.getBoundingClientRect(), card.getBoundingClientRect()];
    const paths = [...svg.querySelectorAll('path')];
    const words = [...svg.querySelectorAll('text')].map((el) => el.getBoundingClientRect());
    return {
      label: svg.getAttribute('aria-label')!, role: svg.getAttribute('role'),
      figures: [...card.querySelectorAll<HTMLElement>('[data-ui="Figure"] dd')].slice(0, 2).map((el) => el.innerText),
      key: card.querySelector<HTMLElement>('[data-ui="CrossChart"] > div:last-child')!.innerText,
      paths: paths.length, dots: paths.reduce((sum, path) => sum + path.getAttribute('d')!.split('M').length - 1, 0),
      out: [...svg.querySelectorAll('text, path, line')].filter((el) => {
        const at = el.getBoundingClientRect();
        return at.width + at.height > 0 && (at.left < box.left - 1 || at.right > box.right + 1 || at.top < box.top - 1 || at.bottom > box.bottom + 1);
      }).map((el) => el.outerHTML.slice(0, 120)),
      within: box.left >= inside.left && box.right <= inside.right && box.bottom <= inside.bottom,
      overlaps: words.filter((a, i) => words.some((b, k) => k > i && a.left < b.right && b.left < a.right && a.top + 2 < b.bottom && b.top + 2 < a.bottom)).length,
      pressed: svg.querySelectorAll('a, button, [tabindex]').length,
    };
  });
  const said = /^The cross of (\d+) solves, .* Mean: ([\d.]+) moves, ([\d.]+) s\.$/.exec(chart.label);
  assert.ok(said && chart.role === 'img', `${where}: what the chart says it is: ${chart.label}`);
  assert.deepEqual([said[3], said[2]], chart.figures, `${where}: the chart's means are the card's Time and Moves`);
  assert.equal(chart.paths, 2, `${where}: its dots are two paths, however many`);
  if (/^Solve$/m.test(chart.key)) assert.equal(chart.dots, Number(said[1]), `${where}: a dot for each cross`);
  else {
    assert.match(chart.key, /One dot, up to \d+ solves/, `${where}: its key`);
    assert.ok(chart.dots < Number(said[1]), `${where}: fewer dots than crosses`);
  }
  assert.deepEqual({ out: chart.out, within: chart.within, overlaps: chart.overlaps, pressed: chart.pressed }, { out: [], within: true, overlaps: 0, pressed: 0 }, `${where}: the chart whole in its card`);
  return chart.label;
}

/** The three kinds' cards side by side: of one height to their cases, each row of figures at one place, and no figure cut. */
async function checkRowOfCards(page: Page, where: string) {
  const cards = await page.evaluate(() => ['f2l', 'oll', 'pll'].map((kind) => {
    const card = document.querySelector<HTMLElement>(`[data-ui="StatsStages.${kind}"]`)!;
    const y = (el: Element) => Math.round(el.getBoundingClientRect().top);
    return {
      at: [card, ...card.querySelectorAll('[data-ui="Figure"], [data-ui="StatsStages.cases"]')].map(y),
      cut: [...card.querySelectorAll<HTMLElement>('[data-ui="Figure"] dt, [data-ui="Figure"] dd')].filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.innerText),
    };
  }));
  for (const { at, cut } of cards) {
    assert.deepEqual(at, cards[0].at, `${where}: the cards' rows in line`);
    assert.deepEqual(cut, [], `${where}: every figure whole`);
  }
}

async function verify(name: string, browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors: string[] = [];
  // WebKit reports a page fetched ahead that a load cut short as an error.
  page.on('pageerror', (error) => { if (!/[?&]_rsc=\S+ due to access control checks/.test(error.message)) errors.push(error.message); });
  await seed(page, many);
  await page.goto(`${BASE}/stats`);
  await page.waitForSelector(READY);

  // Each kind's rows here and on its page, in each range.
  let added = 0;
  const charts = new Set<string>();
  for (const asked of ['all', '12', '100'] as const) {
    if (asked !== 'all') await range(page).getByText(`Latest ${asked}`, { exact: true }).click();
    const query = asked === 'all' ? '' : `?range=${asked}`;
    await page.waitForFunction((search) => location.search === search, query);
    for (const kind of ['cross', 'oll', 'pll'] as const) await checkCard(page, kind, `${name} ${asked}`);
    charts.add(await checkCrossChart(page, `${name} ${asked}`));
    if (await checkCard(page, 'f2l', `${name} ${asked}`)) added++;
    for (const kind of ['f2l', 'oll', 'pll']) {
      const card = `[data-ui="StatsStages.${kind}"]`;
      const rows = await rowsIn(page, card);
      checkRows(rows, `${name} ${kind} ${asked}`);
      assert.ok(rows.length <= 5);
      const all = page.locator(`${card} [data-ui="StatsStages.allCases"]`);
      if (await all.count() === 0) continue;
      assert.equal(rows.length, 5, 'the way to every case only with more than five');
      if (asked === '12') continue;
      const total = Number(/\d+/.exec(await all.innerText())![0]);
      assert.ok(total > 5);
      await all.click();
      await page.waitForURL((url) => url.pathname.startsWith(`/stats/${kind}`));
      const every = await page.waitForSelector('[data-ui="StatsCases"] [data-ui="CaseRows.case"]').then(() => rowsIn(page, '[data-ui="StatsCases"]'));
      assert.equal(at(page), `/stats/${kind}${query}`);
      assert.equal(every.length, total, `${kind}: every case`);
      checkRows(every, `${name} every ${kind} ${asked}`);
      assert.deepEqual(every.slice(0, 5).map((row) => ({ ...row, bar: 0 })), rows.map((row) => ({ ...row, bar: 0 })), `${kind}: the same figures`);
      await fits(page, `/stats/${kind}`);
      await arrived(page);
      await page.goBack();
      await page.waitForSelector(READY);
      assert.equal(at(page), `/stats${query}`);
    }
  }

  assert.equal(charts.size, 3, `${name}: a chart of its own in each range`);
  assert.ok(added > 0, `${name}: F2L was held against its rows in some range`);
  // On a wide screen the three cards stand side by side.
  for (const width of [1024, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await checkRowOfCards(page, `${name} ${width}`);
    await checkCrossChart(page, `${name} ${width}`);
  }
  await page.setViewportSize({ width: 320, height: 640 });
  await checkCrossChart(page, `${name} 320`);
  await fits(page, '/stats at 320 px');
  await page.setViewportSize({ width: 390, height: 844 });

  // A case twice in one solve, or the most met: as many rows as its count.
  await page.goto(`${BASE}/stats/f2l?range=100`);
  await page.waitForSelector('[data-ui="CaseRows.case"]');
  await page.reload();
  await page.waitForSelector('[data-ui="CaseRows.case"]');
  for (const { id, count } of (await rowsIn(page, '[data-ui="StatsCases"]')).sort((a, b) => b.count - a.count).slice(0, 2)) {
    await page.goto(`${BASE}/stats/f2l/solves?case=${id}&range=100`);
    await page.waitForSelector('[data-ui="SolveRow"]');
    assert.match(await page.locator('[data-ui="StatsCases.range"]').innerText(), /Latest 100/);
    const more = page.locator('[data-ui="StatsCaseSolves"] button', { hasText: /more/i });
    while (await more.count()) await more.click();
    assert.equal(await page.locator('[data-ui="SolveRow"]').count(), count, `${id}: a row for each time it came`);
    assert.equal(await page.locator('[data-ui="StatsCaseSolves.part"]').count(), count);
  }

  // Stats, a case's solves, a solve, and back twice: by the header, then by the browser.
  for (const by of ['header', 'browser'] as const) {
    const back = () => (by === 'header' ? page.locator('[data-ui="AppHeader"] a[data-nav="back"]').first().click() : page.goBack());
    await page.goto(`${BASE}/stats`);
    await page.waitForSelector(READY);
    await range(page).getByText('Latest 100', { exact: true }).click();
    const row = page.locator('[data-ui="StatsStages.pll"] [data-ui="CaseRows.case"] a').nth(2);
    await row.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const stats = { at: at(page), y: await scrolled(page) };
    assert.ok(stats.y > 200, 'down the page');
    await row.click();
    await page.waitForSelector('[data-ui="StatsCaseSolves"] [data-ui="SolveRow"]');
    const list = { at: at(page), y: 0 };
    assert.match(list.at, /^\/stats\/pll\/solves\?case=\w+&range=100$/);
    const solve = page.locator('[data-ui="SolveRow"] a').nth(3);
    await solve.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    list.y = await scrolled(page);
    await solve.click();
    await page.waitForSelector('[data-ui="ResultTime"]');
    assert.match(at(page), /^\/solve\/cfop\/records\/detail\?id=/);
    await arrived(page);
    await back();
    await page.waitForSelector('[data-ui="StatsCaseSolves"] [data-ui="SolveRow"]');
    await arrived(page);
    assert.equal(at(page), list.at, `${name} ${by}: back to the case's solves`);
    near(await scrolled(page), list.y, `${name} ${by}: the list where it was left`);
    await back();
    await page.waitForSelector(READY);
    await arrived(page);
    assert.equal(at(page), stats.at, `${name} ${by}: back to Stats, its range kept`);
    near(await scrolled(page), stats.y, `${name} ${by}: Stats where it was left`);
  }

  // From every case's page, the header's back one page at a time; and after loads, by the paths alone.
  await page.locator('[data-ui="StatsStages.oll"] [data-ui="StatsStages.allCases"]').click();
  await page.waitForSelector('[data-ui="StatsCases"] [data-ui="CaseRows.case"]');
  await page.locator('[data-ui="CaseRows.case"] a').last().click();
  await page.waitForSelector('[data-ui="StatsCaseSolves"] [data-ui="SolveRow"]');
  await page.locator('[data-ui="SolveRow"] a').first().click();
  await page.waitForSelector('[data-ui="ResultTime"]');
  const headerBack = page.locator('[data-ui="AppHeader"] a[data-nav="back"]').first();
  for (const reload of [false, true]) {
    if (reload) {
      for (const next of ['StatsCases', 'StatsCaseSolves', 'ResultTime']) {
        await arrived(page);
        await page.goForward();
        await page.waitForSelector(`[data-ui="${next}"]`);
      }
    }
    for (const [selector, path] of [['[data-ui="StatsCaseSolves"] [data-ui="SolveRow"]', /^\/stats\/oll\/solves\?case=OLL-\d+&range=100&from=cases$/], ['[data-ui="StatsCases"] [data-ui="CaseRows.case"]', /^\/stats\/oll\?range=100$/], [READY, /^\/stats\?range=100$/]] as const) {
      if (reload) {
        await page.reload();
        // Where back leads to is in the page's query, which its HTML does not know: React puts it there.
        await page.locator('[data-ui="AppHeader"] a[data-nav="back"][href*="range=100"]').first().waitFor();
      }
      await arrived(page);
      await headerBack.click();
      await page.waitForSelector(selector);
      assert.match(at(page), path);
    }
  }

  // The pictures only read the lists' algorithms: listing a new visitor's presets, which an account would save, is the lists' own.
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('algorithms'))), [], `${name}: nothing is written by looking`);

  // No such case; none timed by a cube.
  await page.goto(`${BASE}/stats/oll/solves?case=OLL-99`);
  await page.getByText('No solves to show.').waitFor();
  assert.equal((await page.goto(`${BASE}/stats/cmll`))?.status(), 404);
  assert.deepEqual(errors, [], `${name}: errors`);
  await context.close();

  for (const records of [[], byHand]) {
    const other = await browser.newContext({ viewport: { width: 320, height: 640 }, locale: 'en-US', serviceWorkers: 'block' });
    const empty = await other.newPage();
    await seed(empty, records);
    await empty.goto(`${BASE}/stats/pll`);
    await empty.getByText('No solves to show.').waitFor();
    await fits(empty, 'an empty list');
    await empty.goto(`${BASE}/stats`);
    await empty.locator(records.length ? '[data-ui="StatsSummary"]' : '[data-ui="StatsEmpty"]').waitFor();
    assert.equal(await empty.locator('[data-ui="StatsStages.cross"], [data-ui^="CrossChart"]').count(), 0, 'no cross, no chart');
    await other.close();
  }
  // Four crosses have a line that says when the chart comes; the fifth brings it.
  const few = await browser.newContext({ viewport: { width: 320, height: 640 }, locale: 'en-US', serviceWorkers: 'block' });
  const counted = await few.newPage();
  await seed(counted, base.slice(0, 4));
  await counted.goto(`${BASE}/stats`);
  assert.equal(await counted.locator('[data-ui="CrossChart.few"]').innerText(), 'The chart of moves and times comes with 5 crosses (4 so far).');
  assert.equal(await counted.locator('[data-ui="CrossChart"]').count(), 0);
  await seed(counted, base.slice(4, 5));
  await counted.goto(`${BASE}/stats`);
  await counted.locator('[data-ui="CrossChart"] svg').waitFor();
  assert.match(await checkCrossChart(counted, `${name}, five`), /of 5 solves/);
  await few.close();
  console.log(`${name}: Stats' cases, their solves and the way back`);
}

for (const [name, type] of [['chromium', chromium], ['webkit', webkit]] as const) {
  if (only && only !== name) continue;
  const browser = await type.launch();
  try {
    await expectWorkingBrowser(browser);
    await verify(name, browser);
  } finally { await browser.close(); }
}
