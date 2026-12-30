// Run with Node 24, against the built app:
//   npm run build && npm start -- -p 3100
//   node --import ./scripts/register-src-alias.mjs scripts/verify-activity-months.mts [base URL] [--only chromium|webkit] [--shots <folder>]
//
// The months' names over Stats' activity grid, in every language, at a small
// and a usual phone's width, iPhone Duo's inner display and an iPad, in
// Chromium and WebKit: wherever the grid is scrolled, from its start to its
// end, a name that is whole in its window is shown and one cut by its edge is
// not, and no square moves for it. On two days: at a month's end, and at its
// start, whose name stands over the last week. And as the window's width changes
// with the page open, as when an iPhone Duo is folded and opened: the grid
// stays at the latest weeks, or at the week scrolled back to, also after a
// width that shows more weeks than are left after it. A day pressed says its
// counts under the grid and pressed again nothing, and neither moves the
// shades' key or changes the grid's height. `--shots` keeps a picture of the
// grid at its start and end for each.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium, webkit, type Browser, type Page } from 'playwright';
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

/**
 * In the page: scrolls and waits until the browser says it has, as it draws.
 * On a busy machine that is later than two frames of this page's: its clock is
 * fixed, so they are timers. Never told, it goes on, and the names are wrong.
 */
const SCROLL = `window.scrollGrid = (scroller, left) => new Promise((resolve) => {
  const before = scroller.scrollLeft;
  const done = () => { clearTimeout(late); scroller.removeEventListener('scroll', done); requestAnimationFrame(() => resolve()); };
  const late = setTimeout(done, 3000);
  scroller.addEventListener('scroll', done);
  scroller.scrollLeft = left;
  if (scroller.scrollLeft === before) done();
});`;
type Scrolling = typeof globalThis & { scrollGrid: (scroller: Element, left: number) => Promise<void> };

/** The grid scrolled a step at a time: names wrongly shown or hidden, squares that moved, and how far it scrolls. */
function walk(selector: string) {
  const grid = document.querySelector(selector)!;
  const scroller = grid.querySelector<HTMLElement>('.overflow-x-auto')!;
  const names = [...scroller.querySelectorAll<HTMLElement>('span.whitespace-nowrap')].filter((name) => name.textContent)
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
    for (let at = 0; at < far + 7; at += 7) {
      await (window as unknown as Scrolling).scrollGrid(scroller, at);
      least = Math.min(least, look());
    }
    return { wrong: [...wrong], moved: places() !== before, far, first, least, words: names.map((name) => name.textContent) };
  })();
}

/** What the grid shows once drawn for its window: whether it is at its end, the week at its left edge, and the names. */
async function look(page: Page) {
  await page.evaluate(() => new Promise<void>((resolve) => {
    let frames = 0;
    const next = () => (++frames < 8 ? requestAnimationFrame(next) : resolve());
    next();
  }));
  return page.evaluate((selector) => {
    const scroller = document.querySelector(`${selector} .overflow-x-auto`)!;
    const box = scroller.getBoundingClientRect();
    const squares = [...scroller.querySelectorAll('button')].map((square) => square.getBoundingClientRect());
    const pitch = squares[7].left - squares[0].left;
    const cut = [...scroller.querySelectorAll<HTMLElement>('[data-month]')].filter((name) => {
      const { left, right } = name.getBoundingClientRect();
      const whole = left >= box.left - 0.5 && right <= box.right + 0.5;
      return right > box.left && left < box.right && whole !== (getComputedStyle(name).visibility === 'visible');
    }).map((name) => name.textContent);
    return {
      end: scroller.scrollLeft >= scroller.scrollWidth - scroller.clientWidth - 1, week: (box.left - squares[0].left) / pitch,
      far: scroller.scrollWidth - scroller.clientWidth, left: scroller.scrollLeft, cut,
    };
  }, GRID);
}

/** The same once it is as it should be, or as it still is after a while. */
async function view(page: Page, right: (now: Awaited<ReturnType<typeof look>>) => boolean = () => true) {
  for (const end = Date.now() + 3000; ;) {
    const now = await look(page);
    if ((now.cut.length === 0 && right(now)) || Date.now() > end) return now;
  }
}

/** Folded and opened with the page there: from each width to the others, at the end and scrolled back. */
async function fold(page: Page, what: string) {
  const to = (width: number) => page.setViewportSize({ width, height: 900 });
  const scroll = (left: number) => page.locator(`${GRID} .overflow-x-auto`).evaluate((el, left) => (window as unknown as Scrolling).scrollGrid(el, left), left);
  for (const [from, back] of [[669, null], [669, 90], [390, null], [390, 90], [390, 320]] as const) {
    await to(from);
    // Drawn at that width first: nobody folds and scrolls in one moment.
    await look(page);
    await scroll(back ?? 9999);
    const before = await look(page);
    assert.ok(back === null ? before.end : Math.abs(before.left - back) < 2, `${what}: ${from} px scrolled to ${back ?? 'the end'} (${before.left} of ${before.far})`);
    const other = from === 669 ? 390 : 669;
    // The last by a width where the whole year is shown, and nothing is left to scroll.
    for (const width of [other, from, other, 1032, from]) {
      await to(width);
      const stays = ({ end, week }: { end: boolean; week: number }) => (back === null ? end
        // At its end where fewer weeks are left than fit.
        : Math.abs(week - before.week) < 0.2 || (width > from && end && week < before.week));
      const now = await view(page, stays);
      const step = `${what}: ${from} px ${back === null ? 'at the end' : `at ${back}`}, then ${width} px`;
      assert.deepEqual(now.cut, [], `${step}: the names shown`);
      assert.ok(stays(now), `${step}: ${back === null ? `the latest weeks (${now.left} of ${now.far})` : `the week it stood at (${before.week.toFixed(1)}, now ${now.week.toFixed(1)})`}`);
      checks++;
    }
  }
}

/** Days pressed, then let go: what is said of each, and every place the shades' key and the grid's foot were at. */
async function pressDays(selector: string) {
  const grid = document.querySelector(selector)!;
  const said = grid.querySelector('[aria-live]')!;
  const key = said.parentElement!.nextElementSibling!;
  const top = () => grid.getBoundingClientRect().top;
  const at = () => { const k = key.getBoundingClientRect(); return [k.left, k.top - top(), grid.getBoundingClientRect().height].map((n) => n.toFixed(1)).join(); };
  const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  const places = new Set([at()]);
  const before = said.textContent;
  const wrong: string[] = [];
  const days = [...grid.querySelectorAll('button')].slice(-9);
  for (const day of days) {
    day.click();
    await frame();
    places.add(at());
    if (said.textContent!.replace(/\s*·\s*/g, ' ') !== day.title.replace(': ', ' ').replace(/\s*·\s*/g, ' ')) wrong.push(`${day.title} / ${said.textContent}`);
    if (said.scrollWidth > said.clientWidth) wrong.push(`${day.title}: does not fit`);
  }
  days.at(-1)!.click();
  await frame();
  places.add(at());
  return { before, after: said.textContent, wrong, places: [...places] };
}

let checks = 0;
async function verify(name: string, browser: Browser) {
  for (const day of DAYS) {
    await Promise.all([0, 1, 2, 3, 4].map(async (part) => {
      for (const id of LOCALES.filter((_, i) => i % 5 === part)) {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', serviceWorkers: 'block' });
        await context.addInitScript(SCROLL);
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
          assert.deepEqual(await page.evaluate(pressDays, GRID).then(({ places, ...said }) => ({ ...said, places: places.length })),
            { before: '', after: '', wrong: [], places: 1 }, `${what}: a day pressed`);
          checks++;
          if (SHOTS) for (const [end, at] of [['start', 0], ['end', 9999]] as const) {
            await page.locator(`${GRID} .overflow-x-auto`).evaluate((el, at) => (window as unknown as Scrolling).scrollGrid(el, at), at);
            await page.locator(GRID).screenshot({ path: `${SHOTS}/${name}-${day.slice(5, 7)}-${id}-${width}-${end}.png` });
          }
        }
        if (day === DAYS[0]) await fold(page, `${name}, ${id}`);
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
console.log(`activity months: ${checks} checks ok`);
