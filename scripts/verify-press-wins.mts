// Run with Node 24, against the built app with a stand-in Supabase:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake npm run build
//   npm start -- -p 3100
//   node --import ./scripts/register-src-alias.mjs scripts/verify-press-wins.mts [base URL] [words of a case's name]
// ENGINE=webkit (or chromium) for one of the two.
//
// What a person pressed wins over a move the site makes by itself once an
// answer has come (docs/links.md, The site's own moves), in Chromium and
// WebKit. The answers are held here and let go in the order that lost the
// press, so nothing is left to chance: the link is pressed, its page is still
// on its way, and only then does the site come to know what it moves for:
// - the account's data, after which the URL follows the reader's language, or
//   the account's, from the top page, a timer, a list and a page of words, the
//   link pressed with the mouse, a key or by a click alone (a screen reader's);
// - the language's copy, asked for before the link was pressed;
// - the connection, come back after a change of language without one;
// - that this is no developer, on a page only for those;
// - a session taken out of the address (Supabase), which looks like a step
//   through history;
// - that a part of the page is lost with a deploy, for which it is loaded anew.
// The link looks pressed all the while and no longer, its page opens, and the
// URL follows there. What a press began on the page itself before the
// account's data came is still there after it.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { expectWorkingBrowser } from './browser-state.mts';

const BASE = (process.argv[2] ?? 'http://localhost:3100').replace(/\/$/, '');
const ONLY = process.argv[3];
const SUPABASE = 'http://127.0.0.1:54321';
const USER_ID = '00000000-0000-4000-8000-000000000001';
const now = Math.floor(Date.now() / 1000);
const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const user = { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'someone@example.test', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const session = {
  access_token: `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: USER_ID, aud: 'authenticated', role: 'authenticated', exp: now + 86_400 })}.sig`,
  token_type: 'bearer', expires_in: 86_400, expires_at: now + 86_400, refresh_token: 'refresh', user,
};
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
/** The site's own move, where it is made at all, has begun by then: it did after 5 to 40 ms. */
const SITE_MS = 400;

/** An answer held until `open()`; `asked` once somebody waits for it. */
function gate() {
  let open = () => {}, ask = () => {};
  const opened = new Promise<void>((resolve) => { open = resolve; });
  const asked = new Promise<void>((resolve) => { ask = resolve; });
  return { open, asked, pass: () => { ask(); return opened; } };
}

/** A page with its answers held: the account's data, whether this is a developer, the copy in the language (HEAD), and every page a link leads to. */
async function visit(browser: Browser, path: string, { locale = 'ja-JP', data = {} as Record<string, string>, signedIn = true } = {}) {
  const context = await browser.newContext({ locale, viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  context.setDefaultTimeout(10_000);
  const held = { account: gate(), developer: gate(), copy: gate(), pages: gate() };
  await context.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const { pathname } = new URL(request.url());
    const json = (body: unknown) => route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => { /* Given up by the page. */ });
    if (pathname === '/auth/v1/user') return json(user);
    if (pathname.startsWith('/auth/v1/token')) return json(session);
    if (pathname.endsWith('/rpc/is_developer')) { await held.developer.pass(); return json(false); }
    if (pathname === '/rest/v1/account_data') {
      await held.account.pass();
      const row = { data, revision: 1 };
      return json((request.headers().accept ?? '').includes('vnd.pgrst.object') ? row : [row]);
    }
    return json(pathname.startsWith('/rest/v1/rpc/') ? null : []);
  });
  // Fetched ahead or for a move: as on a slow line, no page is here before it is pressed for.
  await context.route((url) => url.searchParams.has('_rsc'), async (route) => { await held.pages.pass(); await route.continue().catch(() => {}); });
  await context.route((url) => url.origin === BASE && !url.search, async (route) => {
    if (route.request().method() === 'HEAD') await held.copy.pass();
    await route.continue().catch(() => {});
  });
  await context.addInitScript((kept) => { if (kept) localStorage.setItem('sb-127-auth-token', JSON.stringify(kept)); }, signedIn ? session : null);
  // What becomes of a press, for a failure's words.
  await context.addInitScript(() => {
    const came: string[] = [];
    Object.assign(window, { __came: came });
    const note = (what: string) => { came.push(`${what} at ${Math.round(performance.now())}`); };
    for (const type of ['click', 'popstate']) window.addEventListener(type, () => note(type), true);
    (window as { navigation?: EventTarget }).navigation?.addEventListener('navigateerror', () => note('navigateerror'));
    new MutationObserver((changes) => {
      for (const { type, target, removedNodes } of changes) {
        if (type === 'attributes') note(`${(target as Element).getAttribute('href') ?? (target as Element).tagName} ${(target as Element).hasAttribute('data-pressed') ? 'pressed' : 'let go'}`);
        else if ([...removedNodes].some((node) => node instanceof Element && (node.matches('a[data-pressed]') || node.querySelector('a[data-pressed]')))) note('the link pressed taken away');
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-pressed'] });
    let last = performance.now();
    setInterval(() => { const now = performance.now(); if (now - last > 250) note(`busy for ${Math.round(now - last)} ms`); last = now; }, 50);
  });
  const page = await context.newPage();
  const been: string[] = [];
  page.on('framenavigated', (frame) => { const at = frame.url().slice(BASE.length); if (been.at(-1) !== at) been.push(at); });
  await page.goto(`${BASE}${path}`, { waitUntil: 'commit' });
  return { context, page, been, held };
}
type Visit = Awaited<ReturnType<typeof visit>>;
const at = (page: Page) => page.url().slice(BASE.length) || '/';
/** React has it: a press on it is heard by the app. */
const live = (page: Page, selector: string) => page.waitForFunction((what) => {
  const part = document.querySelector(what);
  return !!part && Object.keys(part).some((key) => key.startsWith('__reactProps'));
}, selector);
const pressedNow = (page: Page) => page.evaluate(() => [...document.querySelectorAll('[data-pressed]')].map((face) => face.closest('a')?.getAttribute('href') ?? face.tagName));
type How = 'the mouse' | 'a key' | 'a click alone';
async function press(page: Page, selector: string, how: How = 'the mouse'): Promise<string> {
  const link = page.locator(selector).first();
  if (how === 'the mouse') await link.click();
  else if (how === 'a key') { await link.focus(); await page.keyboard.press('Enter'); }
  else await link.evaluate((element) => (element as HTMLElement).click());
  return (await link.getAttribute('href'))!;
}
/** The site has come to know what it would move for: the link is still pressed, and once its page is let go it opens, at `to` in the end. */
async function arrives({ context, page, held, been }: Visit, href: string, to: string, what: string) {
  await page.waitForTimeout(SITE_MS);
  const looks = await pressedNow(page);
  const came = await page.evaluate(() => (window as unknown as { __came: string[] }).__came.slice(-10).join('; '));
  assert.deepEqual(looks, [href], `${what}: the link pressed looks pressed while its page is on its way (${looks.join(', ') || 'nothing does'}; been at ${been.join(', ')}; ${came})`);
  held.pages.open();
  held.copy.open();
  await page.waitForURL(`${BASE}${to}`, { timeout: 4000 }).catch(() => { assert.fail(`${what}: ${href} was pressed and ${to} never came; been at ${been.join(', ')}`); });
  await page.waitForTimeout(300);
  assert.ok(been.includes(href), `${what}: its page opened (been at ${been.join(', ')})`);
  assert.equal(at(page), to, `${what}: and stayed`);
  assert.deepEqual(await pressedNow(page), [], `${what}: nothing looks pressed on it`);
  await context.close();
}

const cases: Record<string, (browser: Browser) => Promise<void>> = {
  async 'the account\'s data'(browser) {
    const links: [from: string, selector: string, to: string, how?: How][] = [
      ['/', 'main a[href$="/solve/cross"]', '/ja/solve/cross'],
      ['/', 'main a[href$="/solve/cross"]', '/ja/solve/cross', 'a key'],
      ['/', 'main a[href$="/solve/cross"]', '/ja/solve/cross', 'a click alone'],
      ['/', 'main a[href="/stats"]', '/stats'],
      ['/solve/cfop', 'header a[data-nav="back"]', '/ja'],
      ['/solve/cfop', 'header a[data-nav="back"]', '/ja', 'a click alone'],
      ['/pll', 'header a[data-nav="back"]', '/ja'],
      ['/privacy', 'header a[data-nav="back"]', '/ja'],
    ];
    await Promise.all([1, 2].map(async () => {
      for (let next = links.shift(); next; next = links.shift()) {
        const [from, selector, to, how] = next;
        const one = await visit(browser, from);
        await live(one.page, selector);
        await one.held.account.asked;
        const href = await press(one.page, selector, how);
        one.held.account.open();
        await arrives(one, href, to, `${from}, ${how ?? 'the mouse'}`);
      }
    }));
  },
  /** An English browser, a French account: the page gone to is French once it is there. */
  async 'the account\'s language'(browser) {
    const one = await visit(browser, '/', { locale: 'en-US', data: { 'pll-app:locale:v1': 'fr' } });
    await live(one.page, 'main a[href="/solve/cross"]');
    await one.held.account.asked;
    const href = await press(one.page, 'main a[href="/solve/cross"]');
    one.held.account.open();
    await one.page.waitForFunction(() => document.documentElement.lang === 'fr');
    // The links lead to French pages from here on; the one pressed goes on to where it led.
    await one.page.waitForTimeout(SITE_MS);
    assert.equal((await pressedNow(one.page)).length, 1, 'the link pressed looks pressed while its page is on its way');
    one.held.pages.open();
    one.held.copy.open();
    await one.page.waitForURL(`${BASE}/fr/solve/cross`, { timeout: 4000 }).catch(() => { assert.fail(`${href} was pressed; been at ${one.been.join(', ')}`); });
    assert.ok(one.been.includes(href), `been at ${one.been.join(', ')}`);
    await one.context.close();
  },
  /** The copy in the language was asked for before the press, which no pointer or key told of; then another press beside it. */
  async 'the language\'s copy'(browser) {
    for (const [from, selector, to] of [['/', 'main a[href$="/solve/cross"]', '/ja/solve/cross'], ['/solve/cfop', 'header a[data-nav="back"]', '/ja']] as const) {
      const one = await visit(browser, from, { signedIn: false });
      await live(one.page, selector);
      await one.held.copy.asked;
      const href = await press(one.page, selector, 'a click alone');
      one.held.copy.open();
      await one.page.waitForTimeout(100);
      await one.page.mouse.click(3, 840);
      await arrives(one, href, to, from);
    }
  },
  /** The browser's word for the connection is stood in for: the pages must still be there to be asked for. */
  async 'the connection'(browser) {
    const one = await visit(browser, '/', { locale: 'en-US', signedIn: false });
    const { page } = one;
    await live(page, 'main a[href="/solve/cross"]');
    // The links keep to the language they led to, which is noted once the settings are known.
    await page.waitForTimeout(500);
    const connect = (on: boolean) => page.evaluate((on) => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => on });
      window.dispatchEvent(new Event(on ? 'online' : 'offline'));
    }, on);
    await connect(false);
    await page.locator('[data-ui="Select"] select').first().selectOption('ja');
    await page.waitForFunction(() => document.documentElement.lang === 'ja');
    const href = await press(page, 'main a[href="/solve/cross"]');
    await connect(true);
    await page.waitForTimeout(SITE_MS);
    assert.equal((await pressedNow(page)).length, 1, 'the link pressed looks pressed while its page is on its way');
    one.held.pages.open();
    one.held.copy.open();
    await page.waitForURL(`${BASE}/ja/solve/cross`, { timeout: 4000 }).catch(() => { assert.fail(`${href} was pressed; been at ${one.been.join(', ')}`); });
    assert.ok(one.been.includes(href), `been at ${one.been.join(', ')}`);
    await one.context.close();
  },
  /** Back to the console was pressed, which then leads on to the top page itself. */
  async 'a page for developers only'(browser) {
    const one = await visit(browser, '/components');
    one.held.account.open();
    await live(one.page, 'header a[data-nav="back"]');
    await one.held.developer.asked;
    const href = await press(one.page, 'header a[data-nav="back"]');
    one.held.developer.open();
    assert.equal(href, '/console');
    await arrives(one, href, '/ja', '/components');
  },
  /** What Supabase does with the session of a link in an email, once its user has come. */
  async 'a session taken out of the address'(browser) {
    const one = await visit(browser, '/#access');
    await live(one.page, 'main a[href$="/solve/cross"]');
    await one.held.account.asked;
    const href = await press(one.page, 'main a[href$="/solve/cross"]');
    await one.page.evaluate(() => { window.location.hash = ''; });
    await one.page.waitForTimeout(100);
    one.held.account.open();
    await arrives(one, href, '/ja/solve/cross', '/');
  },
  /** The page is loaded anew for it, but for the one pressed instead. */
  async 'a part of the page lost with a deploy'(browser) {
    const one = await visit(browser, '/', { locale: 'en-US', signedIn: false });
    const { page, been } = one;
    await one.context.route('**/api/build', (route) => route.fulfill({ status: 200, contentType: 'text/plain; charset=utf-8', body: 'a-newer-build\n' }));
    const loads: string[] = [];
    page.on('request', (request) => { if (request.isNavigationRequest()) loads.push(new URL(request.url()).pathname); });
    await live(page, 'main a[href="/solve/cross"]');
    // The app listens for it by the time its links are followed.
    await page.waitForFunction(() => window.fetch.toString().includes('_rsc') || !window.fetch.toString().includes('native code'));
    await press(page, 'main a[href="/solve/cross"]');
    await page.evaluate(() => { window.dispatchEvent(new ErrorEvent('error', { error: Object.assign(new Error('Failed to load chunk'), { name: 'ChunkLoadError' }) })); });
    await page.waitForURL(`${BASE}/solve/cross`, { timeout: 4000 }).catch(() => { assert.fail(`loaded ${loads.join(', ')}; been at ${been.join(', ')}`); });
    // WebKit ends the router's own request as the load begins, and the router then loads the same page.
    assert.deepEqual([...new Set(loads)], ['/solve/cross'], 'the page pressed is loaded, and this one not again');
    await one.context.close();
  },
  /** An (i) opened on a timer, whose URL then stays; a press on the top page, whose URL alone follows. */
  async 'what was begun on the page'(browser) {
    for (const [from, to] of [['/solve/cfop', '/solve/cfop'], ['/', '/ja'], ['/privacy', '/ja/privacy']] as const) {
      const one = await visit(browser, from);
      const { page, held } = one;
      held.pages.open();
      held.copy.open();
      await live(page, 'main [data-ui]');
      await held.account.asked;
      const tip = page.locator('[data-ui="InfoTip"] button').first();
      if (from === '/solve/cfop') await tip.click();
      else await page.mouse.click(3, 840);
      await page.evaluate(() => { document.querySelector('main [data-ui]')!.setAttribute('data-marked', ''); });
      held.account.open();
      // Its URL follows once the account's settings are read; then the page has the time to be put in anew.
      await page.waitForURL(`${BASE}${to}`);
      await page.waitForTimeout(1200);
      assert.equal(await page.locator('main [data-marked]').count(), 1, `${from}: the page pressed on was put in anew`);
      if (from === '/solve/cfop') assert.equal(await tip.getAttribute('aria-expanded'), 'true', 'the (i) opened is closed again');
      assert.equal(at(page), to, from);
      await one.context.close();
    }
    // Left alone, the URL follows as ever.
    const one = await visit(browser, '/solve/cfop');
    one.held.pages.open();
    one.held.copy.open();
    one.held.account.open();
    await one.page.waitForURL(`${BASE}/ja/solve/cfop`);
    await one.context.close();
  },
};

let wrong = 0, ran = 0;
await Promise.all([chromium, webkit].filter((engine) => !process.env.ENGINE || process.env.ENGINE === engine.name()).map(async (engine) => {
  const browser = await engine.launch();
  await expectWorkingBrowser(browser);
  const wanted = Object.entries(cases).filter(([name]) => !ONLY || name.includes(ONLY));
  await Promise.all([1, 2].map(async () => {
    for (let next = wanted.shift(); next; next = wanted.shift()) {
      const [name, run] = next;
      ran += 1;
      try { await run(browser); console.log(`ok   ${engine.name()}: ${name}`); }
      catch (error) { wrong += 1; console.log(`FAIL ${engine.name()}: ${name}\n     ${error instanceof Error ? error.message.split('\n').slice(0, 6).join('\n     ') : String(error)}`); }
    }
  }));
  await browser.close();
}));
if (wrong || !ran) { console.log(`${wrong} of ${ran} failed`); process.exit(1); }
console.log(`Verified that a press wins over the site's own moves (${ran} cases).`);
