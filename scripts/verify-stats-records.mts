// Run with Node 24, against the built app:
//   npm run build && npm start -- -p 3100
//   node --import ./scripts/register-src-alias.mjs scripts/verify-stats-records.mts [base URL] [--only chromium|webkit]
//
// The Stats page's Records panel, in Chromium and WebKit, for a guest with
// 0, 4, 5, 12, 100 and 10,000 solves (put in this browser's IndexedDB; nothing
// is sent): Single and the averages there are solves enough for, no other row
// and no gap, with the figures recordRows gives; an average that is a DNF
// keeps its row; and times past ten minutes fit, at a phone's width and at a
// desktop's, with the panel beside it as tall.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { recordRows } from '@/lib/solve/solve-analysis';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import { expectWorkingBrowser } from './browser-state.mts';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const BASE = (args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--only') ?? 'http://localhost:3100').replace(/\/$/, '');
const TABLE = '[data-ui="StatsRecords"]';

/** `count` solves timed by hand, newest first, around `ms`, some +2 and DNF; the same every time. */
function solves(count: number, { ms = 20_000, dnf = (i: number) => i % 61 === 7 } = {}): SolveRecord[] {
  const from = Date.now() - 3_600_000;
  return Array.from({ length: count }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, version: 1, event: 'cfop',
    recordedAt: new Date(from - i * 600_000).toISOString(), scramble: "R U R' U'", ms: ms + ((i * 7919) % 9973), timer: 'hand',
    ...(dnf(i) ? { penalty: 'dnf' } : i % 23 === 3 ? { penalty: 'plus2' } : {}),
  }));
}

const CASES: { name: string; records: SolveRecord[]; rows: string[] }[] = [
  { name: '0 solves', records: [], rows: [] },
  { name: '4 solves', records: solves(4), rows: ['Single'] },
  { name: '5 solves', records: solves(5), rows: ['Single', 'ao5'] },
  { name: '12 solves', records: solves(12), rows: ['Single', 'ao5', 'ao12'] },
  { name: '12 solves, the averages DNF', records: solves(12, { dnf: (i) => i % 3 === 0 }), rows: ['Single', 'ao5', 'ao12'] },
  { name: '100 solves', records: solves(100), rows: ['Single', 'ao5', 'ao12', 'ao25', 'ao50', 'ao100'] },
  {
    name: '10,000 solves over ten minutes', records: solves(10_000, { ms: 754_000 }),
    rows: ['Single', 'ao5', 'ao12', 'ao25', 'ao50', 'ao100', 'ao200', 'ao500', 'ao1000', 'ao2000', 'ao5000', 'ao10000'],
  },
];

/** Fill the guest's solves as solve-store.ts keeps them, from a page of the site that runs none of the app. */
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

/** What is cut off or empty in the panel as it is laid out now. */
const faults = (page: Page) => page.evaluate((table) => {
  const out: string[] = [];
  if (document.documentElement.scrollWidth > document.documentElement.clientWidth) out.push('the page scrolls sideways');
  const panel = document.querySelector(table)!.closest('[data-ui="Panel"]')!.getBoundingClientRect();
  for (const cell of document.querySelectorAll<HTMLElement>(`${table} th, ${table} td`)) {
    const range = document.createRange();
    range.selectNodeContents(cell);
    const text = range.getBoundingClientRect();
    const box = cell.getBoundingClientRect();
    if (cell.querySelector('.sr-only')) continue;
    if (!cell.textContent?.trim()) out.push(`an empty cell in ${cell.parentElement?.textContent}`);
    if (text.left < box.left - 0.5 || text.right > box.right + 0.5 || text.right > panel.right || text.height > 30) out.push(`${cell.textContent} does not fit`);
  }
  return out;
}, TABLE);

let checks = 0;
async function verify(name: string, browser: Browser) {
  for (const { name: what, records, rows } of CASES) {
    const context = await browser.newContext({ viewport: { width: 382, height: 580 }, locale: 'en-US', serviceWorkers: 'block' });
    const page = await context.newPage();
    const errors: string[] = [];
    // WebKit reports the charts' resize observers settling a frame later as an error; nothing is wrong on the page.
    page.on('pageerror', (error) => { if (!error.message.startsWith('ResizeObserver loop')) errors.push(error.message); });
    await seed(page, records);
    await page.goto(`${BASE}/stats`);
    await page.waitForSelector(records.length ? TABLE : '[data-ui="StatsEmpty"]');
    const shown = await page.locator(`${TABLE} tbody tr`).evaluateAll((all) => all.map((row) => [...row.children].map((cell) => cell.textContent)));
    assert.deepEqual(shown.map(([label]) => label), rows, `${name}, ${what}: the rows`);
    const figure = (n: number, ms: number | null) => (ms === null ? '\u00a0' : formatSolveTime(ms, { average: n > 1 }));
    assert.deepEqual(shown.map((cells) => cells.slice(1)), recordRows(records).map((r) => [figure(r.n, r.best), figure(r.n, r.last)]), `${name}, ${what}: the figures`);
    checks += 2;
    if (records.length) {
      for (const [width, height] of [[382, 580], [1024, 768], [1280, 800]] as const) {
        await page.setViewportSize({ width, height });
        assert.deepEqual(await faults(page), [], `${name}, ${what} at ${width}`);
        checks++;
      }
    }
    assert.deepEqual(errors, [], `${name}, ${what}: no errors`);
    await context.close();
  }
}

for (const type of [chromium, webkit]) {
  if (only && type.name() !== only) continue;
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  await verify(type.name(), browser);
  await browser.close();
}
console.log(`stats records: ${checks} checks ok`);
