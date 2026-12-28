// Run with Node 24, against the built app (npm run build && npm start):
// node scripts/verify-link-press.mts [base URL, default http://localhost:3000] [words of a case's name]
// ENGINE=webkit (or chromium) for one of the two.
//
// A link pressed while its page's data is still on its way
// (lib/move-under-way.ts), in Chromium and WebKit. The browser reaches the app
// through a server of this script's own, which holds the router's requests
// back as a slow line does and counts them:
// - pressed again and again, the page is asked for once and opens with the
//   first answer, before its route is known and after;
// - another link pressed meanwhile is gone to instead;
// - an answer that never comes is asked for again by a press later on;
// - after a deploy, when a link is a full page load, that is not begun anew
//   either;
// - on a case's page the cases before and after are fetched ahead of the
//   other links' pages.
import assert from 'node:assert/strict';
import { createServer, request as ask } from 'node:http';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { expectWorkingBrowser } from './browser-state.mts';

const APP = new URL(process.argv[2] ?? 'http://localhost:3000');
const ONLY = process.argv[3];
/** How long an answer is held, and what drawing the page may take on top on a busy machine: less than one more answer. */
const ANSWER_MS = 3000;
const DRAWN_MS = 2500;
const TARGET = '/solve/cross';
const OTHER = '/solve/f2l';

/** `part`: what of a page is fetched ahead (its route is '/_tree'); a move asks for the page itself. */
interface Asked { path: string; kind: 'move' | 'ahead' | 'page' | 'file'; part?: string }
type Hold = (asked: Asked, sameBefore: number) => number;

/** The app through a server that holds each answer for as long as `hold` says. */
async function slowSite(hold: Hold) {
  const all: Asked[] = [];
  const server = createServer(async (request, response) => {
    const part = request.headers['next-router-segment-prefetch'] as string | undefined;
    const asked: Asked = {
      path: request.url!.replace(/\?.*/, ''), part,
      kind: part ? 'ahead' : request.headers.rsc === '1' ? 'move' : request.headers.accept?.includes('text/html') ? 'page' : 'file',
    };
    const before = all.filter(({ path, kind }) => path === asked.path && kind === asked.kind).length;
    all.push(asked);
    const ms = hold(asked, before);
    if (ms) await new Promise((resolve) => setTimeout(resolve, ms));
    if (response.destroyed) return;
    const up = ask({ host: APP.hostname, port: APP.port, path: request.url, method: request.method, headers: request.headers }, (answer) => {
      response.writeHead(answer.statusCode!, answer.headers);
      answer.pipe(response);
    });
    up.on('error', () => response.destroy());
    request.pipe(up);
  });
  await new Promise<void>((resolve) => { server.listen(0, resolve); });
  const { port } = server.address() as { port: number };
  return {
    all, url: `http://localhost:${port}`,
    count: (path: string, kind: Asked['kind']) => all.filter((one) => one.path === path && one.kind === kind).length,
    close: () => { server.closeAllConnections(); server.close(); },
  };
}
type Site = Awaited<ReturnType<typeof slowSite>>;

async function visit(browser: Browser, site: Site, path: string, link: string) {
  // The service worker leaves the router's requests alone; without it every request is seen here.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', serviceWorkers: 'block' });
  await context.route((url) => url.origin !== site.url, (route) => route.abort());
  const page = await context.newPage();
  const errors: string[] = [];
  // Safari says so of a request a page being left had under way.
  page.on('pageerror', (error) => { if (!/^Transition was skipped|due to access control checks/.test(error.message)) errors.push(error.message); });
  await page.goto(`${site.url}${path}`, { waitUntil: 'commit' });
  await live(page, link);
  return { page, end: async () => { assert.deepEqual(errors, []); await context.close(); } };
}
/** React has the link: a press on it is a move of the app's. */
const live = (page: Page, link: string) => page.waitForFunction((href) => {
  const anchor = document.querySelector(`main a[href="${href}"]`);
  return !!anchor && Object.keys(anchor).some((key) => key.startsWith('__reactProps'));
}, link);

/** Presses the links in turn, `gap` ms apart, until another page is shown; how long that took from the first press, and how many were pressed. */
const press = (page: Page, links: string[], gap: number) => page.evaluate(({ links, gap }) => new Promise<{ ms: number; presses: number; to: string }>((resolve) => {
  const from = location.pathname;
  const start = performance.now();
  let presses = 0;
  const next = () => {
    if (location.pathname !== from || presses === links.length) return;
    document.querySelector<HTMLElement>(`main a[href="${links[presses]}"]`)!.click();
    presses += 1;
    setTimeout(next, gap);
  };
  next();
  const look = () => {
    if (location.pathname !== from) resolve({ ms: performance.now() - start, presses, to: location.pathname });
    else setTimeout(look, 20);
  };
  look();
}), { links, gap });

const cases: Record<string, (browser: Browser) => Promise<string>> = {
  async 'pressed again before its route is known'(browser) {
    const site = await slowSite(({ kind }) => (kind === 'move' || kind === 'ahead' ? ANSWER_MS : 0));
    const { page, end } = await visit(browser, site, '/', TARGET);
    const { ms, presses, to } = await press(page, Array<string>(13).fill(TARGET), 400);
    assert.equal(to, TARGET);
    assert.ok(presses > 3, 'pressed several times');
    assert.equal(site.count(TARGET, 'move'), 1, `the page is asked for once in ${presses} presses`);
    assert.ok(ms < ANSWER_MS + DRAWN_MS, `opened after ${Math.round(ms)} ms, with answers held ${ANSWER_MS}`);
    await end();
    site.close();
    return `${presses} presses, ${Math.round(ms)} ms`;
  },
  async 'pressed again once its route is known'(browser) {
    const site = await slowSite(({ kind, part }) => (kind === 'move' || (kind === 'ahead' && part !== '/_tree') ? ANSWER_MS : 0));
    const { page, end } = await visit(browser, site, '/', TARGET);
    for (const until = Date.now() + 10_000; !site.all.some(({ part }) => part && part !== '/_tree');) {
      assert.ok(Date.now() < until, 'the routes come');
      await page.waitForTimeout(50);
    }
    await page.waitForTimeout(300);
    const { ms, presses, to } = await press(page, Array<string>(13).fill(TARGET), 400);
    assert.equal(to, TARGET);
    assert.ok(site.count(TARGET, 'move') <= 1, `asked for ${site.count(TARGET, 'move')} times in ${presses} presses`);
    assert.ok(ms < ANSWER_MS + DRAWN_MS, `opened after ${Math.round(ms)} ms, with answers held ${ANSWER_MS}`);
    await end();
    site.close();
    return `${presses} presses, ${Math.round(ms)} ms`;
  },
  async 'another link pressed meanwhile'(browser) {
    const site = await slowSite(({ kind }) => (kind === 'move' || kind === 'ahead' ? ANSWER_MS : 0));
    const { page, end } = await visit(browser, site, '/', TARGET);
    const { ms, to } = await press(page, [TARGET, OTHER, OTHER, OTHER], 400);
    assert.equal(to, OTHER);
    assert.equal(site.count(OTHER, 'move'), 1);
    // Its answer counts from its own press.
    assert.ok(ms < 400 + ANSWER_MS + DRAWN_MS, `opened after ${Math.round(ms)} ms`);
    await page.waitForTimeout(ANSWER_MS);
    assert.equal(new URL(page.url()).pathname, OTHER, 'the page left for is not gone to later');
    await end();
    site.close();
    return `${Math.round(ms)} ms`;
  },
  async 'an answer that never comes'(browser) {
    const site = await slowSite(({ path, kind }, before) => (kind === 'ahead' || (kind === 'move' && path === TARGET && before === 0) ? 60_000 : 0));
    const { page, end } = await visit(browser, site, '/', TARGET);
    const { ms, to } = await press(page, Array<string>(40).fill(TARGET), 500);
    assert.equal(to, TARGET);
    assert.equal(site.count(TARGET, 'move'), 2, 'asked for a second time');
    assert.ok(ms < 6000 + DRAWN_MS + 500, `opened after ${Math.round(ms)} ms`);
    await end();
    site.close();
    return `${Math.round(ms)} ms`;
  },
  async 'a full page load after a deploy'(browser) {
    const site = await slowSite(({ path, kind }) => (kind === 'page' && path === TARGET ? ANSWER_MS : 0));
    const { page, end } = await visit(browser, site, '/', TARGET);
    await page.route('**/api/build', (route) => route.fulfill({ status: 200, contentType: 'text/plain; charset=utf-8', body: 'a-newer-build\n' }));
    // Come back to after a while, once the page has begun to count it: the tab learns of the deploy.
    const answer = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/build');
    await page.evaluate(() => {
      const now = performance.now.bind(performance);
      let later = 0;
      performance.now = () => now() + later;
      const asks = () => performance.getEntriesByType('resource').some(({ name }) => name.endsWith('/api/build'));
      const come = () => { if (asks()) return; later += 120_000; window.dispatchEvent(new Event('focus')); setTimeout(come, 250); };
      come();
    });
    await answer;
    await page.waitForTimeout(200);
    // All asked of the page at once: Playwright does not get a word in while a page is on its way.
    await page.evaluate((href) => { for (let i = 0; i < 4; i++) setTimeout(() => document.querySelector<HTMLElement>(`main a[href="${href}"]`)!.click(), i * 400); }, TARGET);
    await page.waitForURL(`${site.url}${TARGET}`);
    assert.equal(site.count(TARGET, 'move'), 0, 'a full page load');
    assert.equal(site.count(TARGET, 'page'), 1, 'begun once');
    await end();
    site.close();
    return '4 presses';
  },
  async 'the cases before and after are fetched first'(browser) {
    const site = await slowSite(({ kind }) => (kind === 'ahead' ? 300 : 0));
    const { page, end } = await visit(browser, site, '/f2l/F2L-20', '/f2l/F2L-19');
    for (let seen = -1; seen !== site.all.length;) { seen = site.all.length; await page.waitForTimeout(1500); }
    const ahead = site.all.filter(({ kind }) => kind === 'ahead');
    const last = new Map(ahead.map(({ path }, index) => [path, index]));
    const order = [...last].sort((a, b) => a[1] - b[1]).map(([path]) => path);
    assert.ok(order.length > 3, `other links are fetched too: ${order.join(', ')}`);
    assert.deepEqual(order.slice(0, 2).sort(), ['/f2l/F2L-19', '/f2l/F2L-21'], `whole in this order: ${order.join(', ')}`);
    await end();
    site.close();
    return `${ahead.length} requests`;
  },
};

let wrong = 0;
let ran = 0;
for (const engine of [chromium, webkit]) {
  if (process.env.ENGINE && process.env.ENGINE !== engine.name()) continue;
  const browser = await engine.launch();
  await expectWorkingBrowser(browser);
  const wanted = Object.entries(cases).filter(([name]) => !ONLY || name.includes(ONLY));
  await Promise.all([1, 2, 3].map(async () => {
    for (let next = wanted.shift(); next; next = wanted.shift()) {
      const [name, run] = next;
      ran += 1;
      try { console.log(`ok   ${engine.name()}: ${name} (${await run(browser)})`); }
      catch (error) { wrong += 1; console.log(`FAIL ${engine.name()}: ${name}\n     ${error instanceof Error ? error.message.split('\n').slice(0, 6).join('\n     ') : String(error)}`); }
    }
  }));
  await browser.close();
}
if (wrong || !ran) { console.log(`${wrong} of ${ran} failed`); process.exit(1); }
console.log(`Verified a link pressed while its page is on its way (${ran} cases).`);
