// Run with Node 24, against the built app:
//   npm run build && npm start -- -p 3100
//   node --import ./scripts/register-src-alias.mjs scripts/verify-activity-months.mts [base URL] [--only chromium|webkit] [--shots <folder>]
//
// The months' names over Stats' activity grid, in every language, at a small
// and a usual phone's width, iPhone Duo's inner display and an iPad, in
// Chromium and WebKit: wherever the grid is scrolled, from its start to its
// end, a name that is whole in its window is shown and one cut by its edge is
// not, and no square moves for it. On two days: at a month's end, and at its
// start, whose name stands over the last week. `--shots` keeps a picture of the
// grid at its start and end for each.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium, webkit, type Browser } from 'playwright';
import { LOCALES } from '@/i18n/locales';
import { expectWorkingBrowser } from './browser-state.mts';

const args = process.argv.slice(2);
const option = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const BASE = (args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'http://localhost:3100').replace(/\/$/, '');
const SHOTS = option('--shots');
const GRID = '[data-ui="ActivityGrid"]';
const SIZES = [[320, 640], [390, 844], [669, 951], [1032, 1376]] as const;
const DAYS = ['2026-12-28T12:00:00', '2026-11-03T12:00:00'];

/** One solve, so the page has its grid. */
const solve = (day: string) => ({
  id: '00000000-0000-4000-8000-000000000000', version: 1, event: 'cfop', recordedAt: new Date(Date.parse(day) - 86_400_000).toISOString(),
  scramble: "R U R' U'", ms: 12_345, timer: 'hand',
});

/** The grid scrolled a step at a time: names wrongly shown or hidden, squares that moved, and how far it scrolls. */
function walk(selector: string) {
  const grid = document.querySelector(selector)!;
  const scroller = grid.querySelector<HTMLElement>('.overflow-x-auto')!;
  const names = [...grid.querySelectorAll<HTMLElement>('span.whitespace-nowrap')].filter((name) => name.textContent)
    .map((name) => (name.firstElementChild as HTMLElement | null) ?? name);
  const squares = [...grid.querySelectorAll('button')];
  const text = (name: HTMLElement) => { const range = document.createRange(); range.selectNodeContents(name); return range.getBoundingClientRect(); };
  // Within the scroller: what is above the grid may still be drawn.
  const places = () => {
    const box = scroller.getBoundingClientRect();
    return squares.map((square) => { const r = square.getBoundingClientRect(); return `${(r.left - box.left + scroller.scrollLeft).toFixed(1)},${(r.top - box.top).toFixed(1)}`; }).join();
  };
  const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  return (async () => {
    const wrong = new Set<string>();
    // The page's width may be drawn a moment after it loads.
    for (let i = 0; i < 60; i++) {
      wrong.clear();
      look();
      if (wrong.size === 0) break;
      await frame();
    }
    function look() {
      const box = scroller.getBoundingClientRect();
      const shown = names.filter((name) => getComputedStyle(name).visibility === 'visible');
      for (const name of names) {
        const { left, right } = text(name);
        const inside = right > box.left && left < box.right;
        const whole = left >= box.left - 0.5 && right <= box.right + 0.5;
        if (inside && whole !== shown.includes(name)) wrong.add(`${name.textContent} ${whole ? 'not shown' : `cut at the ${left < box.left ? 'left' : 'right'}`} at ${Math.round(scroller.scrollLeft)}`);
      }
      return shown.length;
    }
    const far = scroller.scrollWidth - scroller.clientWidth;
    const first = scroller.scrollLeft;
    const before = places();
    let least = names.length;
    // The browser says it has scrolled as it draws, which on a busy machine is later than
    // two frames of this page's: its clock is fixed, so they are timers.
    const scrollTo = (at: number) => new Promise<void>((resolve) => {
      const from = scroller.scrollLeft;
      scroller.addEventListener('scroll', () => resolve(), { once: true });
      scroller.scrollLeft = at;
      if (scroller.scrollLeft === from) resolve();
    });
    for (let at = 0; at < far + 7; at += 7) {
      await scrollTo(at);
      least = Math.min(least, look());
    }
    return { wrong: [...wrong], moved: places() !== before, far, first, least, words: names.map((name) => name.textContent) };
  })();
}

let checks = 0;
async function verify(name: string, browser: Browser) {
  for (const day of DAYS) {
    await Promise.all([0, 1, 2, 3, 4].map(async (part) => {
      for (const id of LOCALES.filter((_, i) => i % 5 === part)) {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', serviceWorkers: 'block' });
        const page = await context.newPage();
        await page.clock.setFixedTime(new Date(day));
        await page.goto(`${BASE}/robots.txt`);
        await page.evaluate(async ({ record, id }) => {
          localStorage.setItem('pll-app:locale:v1', id);
          const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open('cfop-solves', 1);
            request.onupgradeneeded = () => request.result.createObjectStore('solves', { keyPath: 'id' }).createIndex('event', ['event', 'recordedAt']);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
          const tx = db.transaction('solves', 'readwrite');
          tx.objectStore('solves').put(record);
          await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
          db.close();
        }, { record: solve(day), id });
        for (const [width, height] of SIZES) {
          await page.setViewportSize({ width, height });
          await page.goto(`${BASE}/stats`);
          // A language's words may come after the grid: its Monday tells.
          await page.waitForFunction(([grid, id]) => document.querySelector(grid)?.textContent?.startsWith(new Intl.DateTimeFormat(id, { weekday: 'short' }).format(new Date(2023, 0, 2))), [GRID, id] as const);
          await page.evaluate(() => document.fonts.ready.then(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
          const what = `${name}, ${id}, ${width} px, ${day.slice(0, 10)}`;
          const { wrong, moved, far, first, least, words } = await page.evaluate(walk, GRID);
          assert.equal(words.includes('Oct'), id === 'en', `${what}: the names in its language (${words})`);
          assert.deepEqual(wrong, [], `${what}: the names shown`);
          assert.ok(!moved, `${what}: no square moves`);
          assert.ok(first >= far - 1, `${what}: opens at the latest weeks (${first} of ${far})`);
          assert.ok(least >= 3, `${what}: names stay (${least})`);
          checks++;
          if (SHOTS) for (const [end, at] of [['start', 0], ['end', 9999]] as const) {
            await page.locator(`${GRID} .overflow-x-auto`).evaluate((el, at) => { el.scrollLeft = at; }, at);
            await page.waitForTimeout(80);
            await page.locator(GRID).screenshot({ path: `${SHOTS}/${name}-${day.slice(5, 7)}-${id}-${width}-${end}.png` });
          }
        }
        await context.close();
      }
    }));
  }
}

if (SHOTS) mkdirSync(SHOTS, { recursive: true });
for (const type of [chromium, webkit]) {
  if (option('--only') && type.name() !== option('--only')) continue;
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  await verify(type.name(), browser);
  await browser.close();
}
console.log(`activity months: ${checks} grids ok`);
