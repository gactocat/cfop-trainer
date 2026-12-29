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
// - pressed in the very moment its page comes, when React hears no press, it
//   is not followed by the browser, which would load the page whole;
// - another link pressed meanwhile is gone to instead;
// - an answer that never comes is asked for again by a press later on;
// - after a deploy, when a link is a full page load, that is not begun anew
//   either;
// - on a case's page the cases before and after are fetched ahead of the
//   other links' pages.
// And what was pressed looks pressed until its page opens (`data-pressed`):
// - in every frame from the press on, with the mouse and a finger, moving
//   nothing around it, and nothing after the page has opened;
// - not where the page is here already: that move looks as any press does;
// - the tiles, a list's cases, a case's neighbours, the header's links and
//   the links in words alike, and a full page load after a deploy;
// - it goes over to another link pressed meanwhile, stays through presses on
//   the same one, and is gone once the move is called off, by a step back, a
//   load that is stopped or fails, or the page being left and come back to.
import assert from 'node:assert/strict';
import { createServer, request as ask } from 'node:http';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { expectWorkingBrowser, learnsBuild, noteBuildRead } from './browser-state.mts';

const APP = new URL(process.argv[2] ?? 'http://localhost:3000');
const ONLY = process.argv[3];
/** How long an answer is held, and what drawing the page may take on top on a busy machine: less than one more answer. */
const ANSWER_MS = 3000;
const DRAWN_MS = 2500;
const TARGET = '/solve/cross';
const OTHER = '/solve/f2l';

/** `part`: what of a page is fetched ahead (its route is '/_tree'); a move asks for the page itself. */
interface Asked { path: string; kind: 'move' | 'ahead' | 'page' | 'file'; part?: string }
type Hold = (asked: Asked, sameBefore: number) => number | Promise<void>;

/** Answers that wait for the check: what must not have come yet is looked at first, then `tell()`, however long the look takes. */
function untilTold() {
  let tell = () => {};
  const told = new Promise<void>((resolve) => { tell = resolve; });
  return { told, tell };
}
/** The app through a server that holds each answer for as long as `hold` says: so many ms, or until it is told. */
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
    const held = hold(asked, before);
    if (held) await (typeof held === 'number' ? new Promise((resolve) => setTimeout(resolve, held)) : held);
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

async function visit(browser: Browser, site: Site, path: string, link: string, finger = false) {
  // The service worker leaves the router's requests alone; without it every request is seen here.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', serviceWorkers: 'block', hasTouch: finger });
  await context.route((url) => url.origin !== site.url, (route) => route.abort());
  await context.addInitScript(noteBuildRead);
  const page = await context.newPage();
  const errors: string[] = [];
  // Safari says so of a request a page being left had under way.
  page.on('pageerror', (error) => { if (!/^Transition was skipped|due to access control checks/.test(error.message)) errors.push(error.message); });
  await page.goto(`${site.url}${path}`, { waitUntil: 'commit' });
  await live(page, link);
  return { page, end: async () => { assert.deepEqual(errors, []); await context.close(); } };
}
/** React has the link (its page, or a selector): a press on it is a move of the app's. */
const live = (page: Page, link: string) => page.waitForFunction((selector) => {
  const anchor = document.querySelector(selector);
  return !!anchor && Object.keys(anchor).some((key) => key.startsWith('__reactProps'));
}, link.startsWith('/') ? `main a[href="${link}"]` : link);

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

/**
 * Notes in every frame what looks pressed (a link by where it leads), kept
 * across a full page load. WebKit tells a page of no frame once it is being
 * left, though it draws them: `leaving` looks every 20 ms instead.
 */
const follow = (page: Page, leaving = false) => page.evaluate((leaving) => {
  const frames: [ms: number, looks: string][] = [];
  const tick = () => {
    const looks = [...document.querySelectorAll('[data-pressed]')].map((face) => face.closest('a')?.getAttribute('href') ?? face.tagName).join(' ');
    if (frames.at(-1)?.[1] !== looks) frames.push([Math.round(performance.now()), looks]);
    sessionStorage.setItem('looks', JSON.stringify(frames));
    if (leaving) setTimeout(tick, 20);
    else requestAnimationFrame(tick);
  };
  tick();
}, leaving);
/** What looked pressed, one after another ('' for nothing). */
const looks = async (page: Page): Promise<string[]> => (JSON.parse(await page.evaluate(() => sessionStorage.getItem('looks')!)) as [number, string][]).map(([, look]) => look);
const pressedNow = (page: Page) => page.evaluate(() => [...document.querySelectorAll('[data-pressed]')].map((face) => face.closest('a')?.getAttribute('href') ?? face.tagName));
/** A press as a hand makes it, on what `selector` finds. */
async function pressOn(page: Page, selector: string, finger = false) {
  const link = page.locator(selector).first();
  await link.scrollIntoViewIfNeeded();
  const box = (await link.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + Math.min(box.height / 2, 40)];
  if (finger) { await page.touchscreen.tap(x, y); return; }
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(80);
  await page.mouse.up();
}
/** The tab comes to know of a deploy: every link is a full page load from then on. */
async function deploy(page: Page) {
  await page.route('**/api/build', (route) => route.fulfill({ status: 200, contentType: 'text/plain; charset=utf-8', body: 'a-newer-build\n' }));
  await page.evaluate(() => {
    const now = performance.now.bind(performance);
    let later = 0;
    performance.now = () => now() + later;
    Object.assign(window, { __comeBack: () => { later += 120_000; window.dispatchEvent(new Event('focus')); } });
  });
  // Come back to after a while.
  await learnsBuild(page, 'a-newer-build', () => page.evaluate(() => { (window as unknown as { __comeBack: () => void }).__comeBack(); }));
}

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
  async 'pressed again as its page comes'(browser) {
    const site = await slowSite(({ kind }) => (kind === 'ahead' ? 60_000 : kind === 'move' ? 500 : 0));
    const { page, end } = await visit(browser, site, '/', TARGET);
    // The app follows its transitions by now (lib/page-motion.ts), so the press comes after it, as a hand's does.
    await page.waitForFunction(() => !String(document.startViewTransition).includes('[native code]'));
    await page.evaluate((href) => {
      const start = document.startViewTransition;
      document.startViewTransition = function (...args) {
        const transition = start.apply(this, args);
        sessionStorage.setItem('pressed again', '1');
        document.querySelector<HTMLElement>(`main a[href="${href}"]`)!.click();
        return transition;
      };
    }, TARGET);
    await pressOn(page, `main a[href="${TARGET}"]`);
    await page.waitForURL(`${site.url}${TARGET}`);
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('pressed again')), '1', 'pressed in that moment');
    assert.equal(site.count(TARGET, 'page'), 0, 'not loaded whole');
    assert.equal(site.count(TARGET, 'move'), 1);
    await end();
    site.close();
    return 'no page load';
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
    await deploy(page);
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
  async 'pressed until its page opens'(browser) {
    for (const finger of [false, true]) {
      const { told, tell } = untilTold();
      const site = await slowSite(({ kind }) => (kind === 'ahead' ? 60_000 : kind === 'move' ? told : 0));
      const { page, end } = await visit(browser, site, '/', TARGET, finger);
      await page.locator(`main a[href="${TARGET}"]`).first().scrollIntoViewIfNeeded();
      const around = () => page.evaluate((href) => [...document.querySelectorAll('main *')].filter((part) => !part.closest(`a[href="${href}"]`))
        .map((part) => { const { x, y, width, height } = part.getBoundingClientRect(); return [x, y, width, height].join(' '); }), TARGET);
      const before = await around();
      await follow(page);
      await pressOn(page, `main a[href="${TARGET}"]`, finger);
      await page.waitForTimeout(700);
      assert.deepEqual(await pressedNow(page), [TARGET], 'still on while its page is waited for');
      assert.deepEqual(await around(), before, 'nothing around it moves');
      tell();
      await page.waitForURL(`${site.url}${TARGET}`);
      await page.waitForTimeout(500);
      assert.deepEqual(await looks(page), ['', TARGET, ''], `on once, from the press to the page (${finger ? 'a finger' : 'the mouse'})`);
      await end();
      site.close();
    }
    return 'the mouse and a finger';
  },
  async 'not where its page is here already'(browser) {
    const site = await slowSite(() => 0);
    const { page, end } = await visit(browser, site, '/', TARGET);
    for (let seen = -1; seen !== site.all.length;) { seen = site.all.length; await page.waitForTimeout(1000); }
    await page.evaluate(() => {
      const start = document.startViewTransition;
      document.startViewTransition = function (...args) { sessionStorage.setItem('pictured', String(document.querySelectorAll('[data-pressed]').length)); return start.apply(this, args); };
      addEventListener('click', () => { sessionStorage.setItem('clicked', '1'); setTimeout(() => sessionStorage.setItem('after', String(document.querySelectorAll('[data-pressed]').length))); }, true);
    });
    await pressOn(page, `main a[href="${TARGET}"]`);
    await page.waitForURL(`${site.url}${TARGET}`);
    const [after, pictured] = await page.evaluate(() => [sessionStorage.getItem('after'), sessionStorage.getItem('pictured')]);
    assert.equal(site.count(TARGET, 'move'), 0, 'nothing is asked for');
    assert.equal(after, '0', 'the look is gone as the mouse lifts');
    assert.equal(pictured, '0', 'and is not in the picture the move is drawn from');
    await end();
    site.close();
    return 'gone with the mouse';
  },
  async 'pressed wherever a link leads to a page'(browser) {
    const links: [from: string, selector: string, name: string][] = [
      ['/', 'main a[href="/stats"]', 'an icon'],
      ['/', 'a[href="/privacy"]', 'a link in words'],
      ['/pll', 'main a[href="/pll/Ub"]', 'a case in its list'],
      ['/pll', 'header a[href="/pll/random"]', 'Random'],
      ['/pll/Ub', 'main [data-ui="CaseNeighbours"] a[aria-label^="Next"]', 'a case after'],
      ['/pll/Ub', 'header a[href^="/pll/Ub/practice"]', 'the case\'s practice'],
      ['/pll/Ub', 'header a[href="/pll"]', 'back'],
      ['/pll', 'header a[aria-label="Go to the top page"]', 'the logo'],
    ];
    const one = async ([from, selector, name]: (typeof links)[number]) => {
      const { told, tell } = untilTold();
      const site = await slowSite(({ kind }) => (kind === 'ahead' ? 60_000 : kind === 'move' ? told : 0));
      const { page, end } = await visit(browser, site, from, selector);
      const href = await page.locator(selector).first().getAttribute('href');
      await page.waitForTimeout(300);
      await pressOn(page, selector);
      await page.waitForTimeout(500);
      assert.deepEqual(await pressedNow(page), [href], `${name}, ${selector}`);
      tell();
      await page.waitForURL((url) => url.pathname !== from);
      await page.waitForTimeout(300);
      assert.deepEqual(await pressedNow(page), [], `${name}: nothing on the page it opens`);
      await end();
      site.close();
    };
    const left = [...links];
    await Promise.all([1, 2].map(async () => { for (let next = left.shift(); next; next = left.shift()) await one(next); }));
    return links.map(([, , name]) => name).join(', ');
  },
  async 'pressed again, and another one'(browser) {
    const site = await slowSite(({ kind }) => (kind === 'ahead' || kind === 'move' ? 60_000 : 0));
    const { page, end } = await visit(browser, site, '/', TARGET);
    await follow(page);
    for (const wait of [500, 500, 5500, 500]) { await pressOn(page, `main a[href="${TARGET}"]`); await page.waitForTimeout(wait); }
    assert.equal(site.count(TARGET, 'move'), 2, 'asked for again after 6 s');
    assert.deepEqual(await looks(page), ['', TARGET], 'on all the while');
    await pressOn(page, `main a[href="${OTHER}"]`);
    await page.waitForTimeout(500);
    assert.deepEqual(await pressedNow(page), [OTHER]);
    await end();
    site.close();
    return '4 presses, then another link';
  },
  async 'pressed through a full page load'(browser) {
    const site = await slowSite(({ path, kind }) => (kind === 'page' && path === TARGET ? ANSWER_MS : 0));
    const { page, end } = await visit(browser, site, '/', TARGET);
    await deploy(page);
    await follow(page, true);
    await page.evaluate((href) => { document.querySelector<HTMLElement>(`main a[href="${href}"]`)!.click(); }, TARGET);
    await page.waitForURL(`${site.url}${TARGET}`);
    assert.deepEqual(await looks(page), ['', TARGET]);
    assert.deepEqual(await pressedNow(page), []);
    await end();
    site.close();
    return 'after a deploy';
  },
  async 'let go when the move is called off'(browser) {
    const site = await slowSite(({ path, kind }) => (kind === 'ahead' || kind === 'move' || (kind === 'page' && path === TARGET) ? 60_000 : 0));
    const { page, end } = await visit(browser, site, '/', TARGET);
    const hold = async (what: string) => {
      await pressOn(page, `main a[href="${TARGET}"]`);
      await page.waitForTimeout(500);
      assert.deepEqual(await pressedNow(page), [TARGET], `pressed, before ${what}`);
    };
    // A step in history: here to the same page's own earlier entry. Next.js puts its state there a moment
    // after React has the link; a step back to an entry without it, it takes no notice of (the case below).
    await page.waitForFunction(() => history.state?.__NA === true);
    await page.evaluate(() => { history.pushState(history.state, '', '#here'); });
    await hold('a step back');
    await page.evaluate(() => { history.back(); });
    await page.waitForTimeout(300);
    assert.deepEqual(await pressedNow(page), [], 'after a step back');
    // Left, and come back to as the browser kept it.
    await hold('the page is left');
    await page.evaluate(() => { for (const type of ['pagehide', 'pageshow']) window.dispatchEvent(new PageTransitionEvent(type, { persisted: true })); });
    assert.deepEqual(await pressedNow(page), [], 'come back to');
    // Safari does not say when its Stop is pressed.
    if (browser.browserType() === chromium) {
      await deploy(page);
      // Asked of the page at once: Playwright does not get a word in while a page is on its way.
      const [during, after] = await page.evaluate((href) => new Promise<number[]>((resolve) => {
        const count = () => document.querySelectorAll('[data-pressed]').length;
        document.querySelector<HTMLElement>(`main a[href="${href}"]`)!.click();
        setTimeout(() => { const during = count(); window.stop(); setTimeout(() => resolve([during, count()]), 200); }, 600);
      }), TARGET);
      assert.deepEqual([during, after], [1, 0], 'a load that is stopped');
    }
    await end();
    site.close();
    return 'a step back, the page left, a load stopped';
  },
  async 'kept as only the hash is stepped back'(browser) {
    // Entries of others than Next.js, which goes on with its move then: the link stays pressed until its page opens.
    const { told, tell } = untilTold();
    const site = await slowSite(({ path, kind }) => (kind === 'ahead' ? 60_000 : kind === 'move' || (kind === 'page' && path === TARGET) ? told : 0));
    const { page, end } = await visit(browser, site, '/', TARGET);
    await page.waitForFunction(() => history.state?.__NA === true);
    await page.evaluate(() => {
      History.prototype.replaceState.call(history, null, '');
      History.prototype.pushState.call(history, null, '', '#here');
    });
    await pressOn(page, `main a[href="${TARGET}"]`);
    await page.waitForTimeout(500);
    await page.evaluate(() => { history.back(); });
    await page.waitForTimeout(300);
    assert.deepEqual(await pressedNow(page), [TARGET], 'after the step back');
    tell();
    await page.waitForURL(`${site.url}${TARGET}`);
    await page.waitForFunction(() => document.querySelectorAll('[data-pressed]').length === 0);
    await end();
    site.close();
    return 'an entry without a state';
  },
  async 'let go when there is no network'(browser) {
    const site = await slowSite(({ kind }) => (kind === 'ahead' ? 60_000 : 0));
    const { page, end } = await visit(browser, site, '/', TARGET);
    await page.context().setOffline(true);
    await pressOn(page, `main a[href="${TARGET}"]`);
    // The router's request fails, then the page load it falls back to: the browser's own error page.
    await page.waitForTimeout(1500);
    await page.context().setOffline(false);
    await page.goto(`${site.url}/`, { waitUntil: 'commit' });
    await live(page, TARGET);
    assert.deepEqual(await pressedNow(page), []);
    await end();
    site.close();
    return 'offline';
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
