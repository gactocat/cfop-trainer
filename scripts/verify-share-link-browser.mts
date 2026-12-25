// Run with Node 24, against the app built with a stand-in Supabase:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake npm run build
//   npm start -- -p 3100
//   npx playwright install chromium webkit   # once
//   (where something else has port 54321, build with another and give it as --database <port>)
//   node --import ./scripts/register-src-alias.mjs scripts/verify-share-link-browser.mts [base URL] [--browser chromium|webkit] [--shots <dir>] [--database <port>]
//
// Short share links on the screens (docs/share-links.md), in Chromium and
// WebKit; the script plays the database at 127.0.0.1:54321, for the app's
// server. The Share dialog with an answer at once, a slow one, none, and
// offline: what Copy link copies before and after it, Post to X's address,
// and nothing moving. An opened short link: the same page as the long one's,
// its address kept, its card, title and header, in Japanese too, Try again,
// one that is not there (404), and the database down (to be tried again).
// Nothing is put on the computer's clipboard: what would be is held back.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit, type Page } from 'playwright';
import { encodeSolveLink } from '@/lib/solve/solve-link';
import type * as Fakes from './fakes/share-links.mts';

const { idOf, memoryRpc, samplePractice, sampleSolves, serveRpc } = await import(new URL('./fakes/share-links.mts', import.meta.url).href) as typeof Fakes;
const args = process.argv.slice(2);
const option = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const BASE = (args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'http://localhost:3100').replace(/\/$/, '');
const SHOTS = option('--shots');
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const solves = sampleSolves().filter((s) => s.event === 'cfop' && encodeSolveLink(s));
const cubes = solves.filter((s) => s.turns && !s.penalty);
const hand = solves.find((s) => !s.turns)!;
const dataOf = (solve: (typeof solves)[number]) => encodeSolveLink(solve)!;
const long = (solve: (typeof solves)[number]) => `${BASE}/s?d=${dataOf(solve)}`;
const short = (solve: (typeof solves)[number]) => `${BASE}/s/${idOf(dataOf(solve))}`;

const rows = new Map<string, string>();
const working = memoryRpc(rows);
const database = await serveRpc(Number(option('--database') ?? 54321), working);
const DOWN: Fakes.Rpc = async () => ({ status: 0, body: null });

/** Holds back what the page would copy: the browser's own write is called with a promise that fails once the text is in, so its rule (only in a tap) is still asked. */
const HOLD_CLIPBOARD = () => {
  const w = window as unknown as { copied: string[]; ClipboardItem: unknown };
  w.copied = [];
  const { clipboard } = navigator;
  const RealItem = window.ClipboardItem;
  const write = clipboard.write.bind(clipboard);
  class Item { parts: Record<string, Promise<Blob>>; constructor(parts: Record<string, Promise<Blob>>) { this.parts = parts; } }
  w.ClipboardItem = Item;
  Object.defineProperty(clipboard, 'write', { value: async (items: unknown[]) => {
    let text: string | null = null;
    const held = (items[0] as Item).parts['text/plain'].then(async (blob) => { text = await blob.text(); throw new Error('held back'); });
    try { await write([new RealItem({ 'text/plain': held })]); } catch (error) { if (text === null) throw error; }
    w.copied.push(text!);
  } });
  Object.defineProperty(clipboard, 'writeText', { value: async (text: string) => {
    if (navigator.userActivation && !navigator.userActivation.isActive) throw new DOMException('not in a tap', 'NotAllowedError');
    w.copied.push(text);
  } });
};

async function check(name: 'chromium' | 'webkit') {
  const browser = await { chromium, webkit }[name].launch();
  const say = (text: string) => console.log(`${name}: ${text}`);
  const open = async (width = 1280, more: object = {}) => {
    const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, locale: 'en-US', serviceWorkers: 'block', ...more });
    context.setDefaultTimeout(15_000);
    await context.addInitScript(HOLD_CLIPBOARD);
    await context.route('https://x.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: 'X' }));
    const page = await context.newPage();
    // The device's solves, a guest's.
    await page.goto(`${BASE}/icon.svg`);
    await page.evaluate((records) => new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('cfop-solves', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('solves', { keyPath: 'id' }).createIndex('event', ['event', 'recordedAt']);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const tx = request.result.transaction('solves', 'readwrite');
        for (const record of records) tx.objectStore('solves').put(record);
        tx.oncomplete = () => { request.result.close(); resolve(); };
      };
    }), solves);
    return { context, page };
  };
  const solvePage = async (page: Page, solve: (typeof solves)[number]) => {
    await page.goto(`${BASE}/solve/cfop/records/detail?id=${solve.id}`);
    await page.locator('[data-ui="SolveShare.button"]').waitFor();
    await page.waitForLoadState('networkidle').catch(() => {});
  };
  const share = (page: Page) => page.locator('[data-ui="SolveShare.button"]').click();
  const post = async (page: Page) => new URL((await page.locator('[data-ui="SolveShare.x"]').getAttribute('href'))!).searchParams.get('text')!.split('\n');
  const posted = (page: Page, link: string) => page.waitForFunction((link) => new URL(document.querySelector<HTMLAnchorElement>('[data-ui="SolveShare.x"]')!.href).searchParams.get('text')!.split('\n')[1] === link, link);
  const copied = async (page: Page, count = 1) => {
    await page.waitForFunction((n) => (window as unknown as { copied: string[] }).copied.length >= n, count);
    return page.evaluate(() => (window as unknown as { copied: string[] }).copied);
  };
  const copy = (page: Page) => page.locator('[data-ui="SolveShare.link"]').click();
  /** Where everything in the dialog is, and what it says; not the words for a screen reader alone (1 px). */
  const drawn = () => [...document.querySelectorAll('[role="dialog"], [data-ui="SolveShare.choice"] > *')].map((e) => {
    const { x, y, width, height } = e.getBoundingClientRect();
    return [Math.round(x), Math.round(y), Math.round(width), Math.round(height), width > 1 ? (e as HTMLElement).innerText : ''];
  });
  const look = (page: Page) => page.evaluate(drawn);

  // --- The dialog, for a solve of its own each
  await Promise.all([
    (async () => {
      const { context, page } = await open();
      const solve = cubes[0];
      await solvePage(page, solve);
      const waits: number[] = [];
      for (let i = 0; i < 5; i++) {
        // A page load each, so each is asked for.
        if (i) await solvePage(page, solve);
        waits.push(await page.evaluate((link) => new Promise<number>((resolve) => {
          const from = performance.now();
          document.querySelector<HTMLElement>('[data-ui="SolveShare.button"]')!.click();
          const tick = () => (decodeURIComponent(document.querySelector<HTMLAnchorElement>('[data-ui="SolveShare.x"]')?.href ?? '').endsWith(link) ? resolve(performance.now() - from) : requestAnimationFrame(tick));
          tick();
        }), short(solve)));
      }
      assert.equal(rows.get(idOf(dataOf(solve))), dataOf(solve));
      const [time, link] = await post(page);
      assert.match(time, /^[\d:.]+$/);
      assert.equal(link, short(solve));
      await copy(page);
      assert.deepEqual(await copied(page), [short(solve)]);
      // Post to X goes from the tap itself.
      const [popup] = await Promise.all([context.waitForEvent('page'), page.locator('[data-ui="SolveShare.x"]').click()]);
      assert.equal(new URL(popup.url()).searchParams.get('text'), `${time}\n${short(solve)}`);
      // Opened again: short from the first.
      await share(page);
      assert.equal((await post(page))[1], short(solve));
      await context.close();
      say(`dialog to short link ${waits.map((w) => Math.round(w)).sort((a, b) => a - b).join(', ')} ms (the database beside it)`);
    })(),
    (async () => {
      const { context, page } = await open();
      await solvePage(page, hand);
      let asked = 0;
      page.on('request', (r) => { if (r.url().endsWith('/api/share-link')) asked++; });
      await share(page);
      assert.equal((await post(page))[1], long(hand));
      await copy(page);
      assert.deepEqual(await copied(page), [long(hand)]);
      assert.equal(asked, 0, 'one timed by hand is not kept');
      await context.close();
    })(),
    (async () => {
      const { context, page } = await open();
      const solve = cubes[1];
      let asked = 0;
      page.on('request', (r) => { if (r.url().endsWith('/api/share-link')) asked++; });
      await solvePage(page, solve);
      await context.setOffline(true);
      await share(page);
      await copy(page);
      assert.deepEqual(await copied(page), [long(solve)], 'offline: the long link');
      assert.equal((await post(page))[1], long(solve));
      assert.equal(asked, 0);
      await context.close();
      say('offline: the long link');
    })(),
  ]);

  // Slow: an answer 0.4 s after the press, then one after 3.5 s.
  {
    const { context, page } = await open();
    const solve = cubes[2];
    // The answer is held in the page and let go there too, so a busy machine
    // cannot make it early, nor later than the second Copy link waits.
    await page.addInitScript(() => {
      const ask = window.fetch;
      const held = new Promise<void>((resolve) => { (window as unknown as { letGo: () => void }).letGo = resolve; });
      window.fetch = async (...args) => {
        const response = await ask(...args);
        if (response.url.endsWith('/api/share-link')) {
          (window as unknown as { answered: boolean }).answered = true;
          await held;
        }
        return response;
      };
    });
    await solvePage(page, solve);
    await share(page);
    await page.waitForFunction(() => (window as unknown as { answered?: boolean }).answered);
    const before = await look(page);
    assert.equal((await post(page))[1], long(solve), 'the long link until the short one is there');
    await page.evaluate(`window.drawn = ${drawn}`);
    const waiting = await page.evaluate(async () => {
      const at = window as unknown as { drawn: () => (string | number)[][]; letGo: () => void; copied: string[] };
      document.querySelector<HTMLElement>('[data-ui="SolveShare.link"]')!.click();
      await new Promise((resolve) => setTimeout(resolve, 400));
      const seen = { drawn: at.drawn(), copied: at.copied.length };
      at.letGo();
      return seen;
    });
    assert.deepEqual(waiting.drawn, before, 'nothing moves while it waits');
    assert.equal(waiting.copied, 0, 'still waiting');
    assert.deepEqual(await copied(page), [short(solve)], 'Copy link waited for it');
    await posted(page, short(solve));
    assert.deepEqual(await look(page), before, 'nothing moves when it is there');
    assert.equal(await page.locator('[data-ui="SolveShare.note"]').innerText(), '');
    await context.close();

    database.delay(3500);
    const second = await open(390, { hasTouch: true, isMobile: name === 'chromium' });
    const late = cubes[3];
    await solvePage(second.page, late);
    await share(second.page);
    const boxes = await look(second.page);
    const from = Date.now();
    await copy(second.page);
    assert.deepEqual(await copied(second.page), [long(late)], 'the long link after a second');
    const waited = Date.now() - from;
    // The app waits 1 s; a busy CI machine took up to 1 s more to press and to be seen. Well short of the answer.
    assert.ok(waited >= 950 && waited < 3000, `waited ${waited} ms`);
    await posted(second.page, short(late));
    assert.deepEqual(await look(second.page), boxes);
    await second.page.waitForTimeout(100);
    await copy(second.page);
    assert.deepEqual(await copied(second.page, 2), [long(late), short(late)]);
    // Closed while on its way, the answer is let go and the copy is made all the same.
    await second.context.close();
    database.delay(0);
    say(`slow: Copy link waited, then gave the long link after ${waited} ms`);
  }

  // None: the database down, the function missing, the limit.
  for (const [answer, why] of [[DOWN, 'down'], [async () => ({ status: 404, body: { code: 'PGRST202' } }), 'no function'], [async () => ({ status: 429, body: {} }), 'limit']] as [Fakes.Rpc, string][]) {
    database.set(answer);
    const { context, page } = await open();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await solvePage(page, cubes[1]);
    const answered = page.waitForResponse((r) => r.url().endsWith('/api/share-link'));
    await share(page);
    const before = await look(page);
    await answered;
    await page.waitForTimeout(100);
    assert.equal((await post(page))[1], long(cubes[1]), why);
    await copy(page);
    assert.deepEqual(await copied(page), [long(cubes[1])], why);
    assert.deepEqual(await look(page), before, why);
    assert.equal(await page.locator('[data-ui="SolveShare.note"]').innerText(), '', 'nothing is said');
    assert.deepEqual(errors, []);
    await context.close();
  }
  database.set(working);
  say('no answer: the long link, quietly');

  // --- Opened
  const solve = cubes[0];
  const practice = samplePractice();
  rows.set(idOf(dataOf(solve)), dataOf(solve));
  rows.set(idOf(practice), practice);
  const { context, page } = await open();
  // Left only once its scripts are in: WebKit drops one on its way as the page is left, which deploy-watch.ts takes for a missing chunk and reloads.
  const goto = async (url: string) => {
    await page.waitForLoadState('networkidle');
    return page.goto(url);
  };
  for (const data of [dataOf(solve), practice]) {
    const read = async (url: string) => {
      const response = await goto(url);
      assert.equal(response!.status(), 200);
      await page.locator('[data-ui="ResultTime"], [data-ui="PracticeResult.timeline"]').first().waitFor();
      // A short link's title comes just after its solve: the header knows it from the page.
      await page.waitForFunction(() => document.querySelector<HTMLElement>('[data-ui="HeaderTitle"]')?.innerText);
      return {
        title: await page.title(), text: await page.locator('main').innerText(), header: await page.locator('[data-ui="HeaderTitle"]').innerText(),
        head: await page.evaluate(() => Object.fromEntries(['meta[name="robots"]', 'meta[property="og:image"]', 'meta[name="twitter:image"]', 'meta[name="twitter:card"]', 'meta[property="og:title"]', 'meta[name="description"]']
          .map((q) => [q, document.querySelector(q)?.getAttribute('content')]))),
      };
    };
    const byLong = await read(`${BASE}/s?d=${data}`);
    const byShort = await read(`${BASE}/s/${idOf(data)}`);
    assert.deepEqual(byShort, byLong, 'the same page, but for its address');
    assert.ok(byShort.header.length > 1, 'the header names it');
    assert.equal(page.url(), `${BASE}/s/${idOf(data)}`, 'the address stays');
    assert.match(byShort.head['meta[name="robots"]']!, /noindex/);
    assert.equal(new URL((await page.getAttribute('meta[property="og:url"]', 'content'))!).pathname, `/s/${idOf(data)}`);
    const card = new URL(byShort.head['meta[property="og:image"]']!);
    const image = await page.request.get(`${BASE}${card.pathname}${card.search}`);
    assert.equal(image.status(), 200);
    assert.equal(image.headers()['content-type'], 'image/png');
    assert.ok(byShort.head['meta[property="og:title"]']!.includes('CFOP Trainer'));
  }
  // Try again, and back.
  await goto(short(solve));
  await page.locator('[data-ui="SharedSolvePage"], [data-ui="ResultTime"]').first().waitFor();
  await page.getByRole('link', { name: 'Try again' }).or(page.getByRole('button', { name: 'Try again' })).first().click();
  await page.waitForURL(`${BASE}/solve/cfop`);
  await page.goBack();
  await page.waitForURL(short(solve));
  await page.locator('[data-ui="HeaderTitle"]').getByText('Full Solve').or(page.locator('[data-ui="HeaderTitle"]').getByText('CFOP')).first().waitFor();

  // One that is not there, and one that is no id.
  for (const id of ['zzzzzzzz', 'ab3dE9x0', 'x']) {
    const response = await goto(`${BASE}/s/${id}`);
    assert.equal(response!.status(), 404, id);
    await page.locator('[data-ui="SharedSolvePage.broken"]').waitFor();
    assert.match((await page.getAttribute('meta[name="robots"]', 'content'))!, /noindex/);
  }
  // The database down: said, not a 404 and not kept; Try again opens it once it is back.
  // One of its own each run: the server keeps what it has read for an hour.
  const fresh = samplePractice(1 + Math.floor(Math.random() * 1e6) % 400);
  rows.set(idOf(fresh), fresh);
  database.set(DOWN);
  const response = await goto(`${BASE}/s/${idOf(fresh)}`);
  assert.equal(response!.status(), 200);
  assert.match(response!.headers()['cache-control'] ?? '', /no-store/);
  await page.locator('[data-ui="SharedSolvePage.unavailable"]').waitFor();
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}-unavailable-1280.png`) });
  database.set(working);
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.locator('[data-ui="PracticeResult.timeline"]').waitFor();
  await context.close();

  // In Japanese: the page's language follows the reader, the address does not change.
  const ja = await open(390, { locale: 'ja-JP' });
  await ja.page.goto(short(solve));
  await ja.page.locator('[data-ui="ResultTime"]').waitFor();
  assert.equal(await ja.page.getAttribute('html', 'lang'), 'ja');
  assert.equal(ja.page.url(), short(solve));
  await ja.context.close();
  say('opened: the same page as the long link, its address kept; 404, and the database down');

  if (SHOTS) {
    for (const [width, scheme] of [[390, 'light'], [1440, 'dark']] as const) {
      const { context, page } = await open(width, { colorScheme: scheme, deviceScaleFactor: 2 });
      await solvePage(page, solve);
      await share(page);
      await posted(page, short(solve));
      await page.waitForTimeout(500);
      await page.screenshot({ path: join(SHOTS, `${name}-dialog-${width}-${scheme}.png`) });
      await page.goto(short(solve));
      await page.locator('[data-ui="ResultTime"]').waitFor();
      await page.waitForTimeout(2500);
      await page.screenshot({ path: join(SHOTS, `${name}-opened-${width}-${scheme}.png`) });
      await context.close();
    }
  }
  await browser.close();
}

const only = option('--browser');
try {
  // One browser at a time.
  for (const name of ['chromium', 'webkit'] as const) if (!only || only === name) await check(name);
} finally { database.server.close(); }
console.log('short share links in the browser: ok');
process.exit(0);
