// Run with Node 24, against a running app (npm run build && npm start):
// node --import ./scripts/register-src-alias.mjs scripts/verify-language-change.mts [base URL, default http://localhost:3000] [case...]
//
// What follows a change of language (docs/i18n.md, The URL follows the
// language shown), in Chromium and WebKit, from the settings' Language and
// from "View in English":
// - Without a connection, a link and a load give the page asked for, in the
//   language chosen, when the device has it in any language; else the top
//   page. Never one page under another's URL, and nothing more is kept.
// - Once the connection is back, the URL is the language's, the page left as it was.
// - A press before the new URL has answered (a scroll by finger, a link)
//   does not leave the old one, nor take anybody back or move the page. Nor
//   does one after it, up to the new page coming in: the page pressed stays,
//   and hears the press.
// - With a query in the URL, the page stays where it was scrolled.
// - A language, or a theme, chosen before the scripts are here is carried out
//   once they are, the menu showing it all the while (lib/early-input.ts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, webkit, type Browser, type BrowserContext, type Page } from 'playwright';
import { LOCALES, type Locale } from '@/i18n/locales';
import { MESSAGES } from '@/i18n/messages';
import { PATH_SEGMENTS } from '@/i18n/path-locales';
import { expectWorkingBrowser } from './browser-state.mts';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const only = process.argv.slice(3);
const PHONE = { width: 390, height: 844 };

const at = (page: Page) => page.url().slice(BASE.length) || '/';
/** Waits for the page in this language; when it does not come, tells whether the choice was heard and the words' files came. */
const words = (page: Page, locale: Locale) => page.waitForFunction((value) => document.documentElement.lang === value, locale).catch(async (error: Error) => {
  const [shown, chosen, files] = await page.evaluate(() => [
    document.documentElement.lang, document.querySelector('select')?.value,
    performance.getEntriesByType('resource').filter(({ name }) => name.includes('/media/words.')).map(({ name, startTime, duration }) => `${name.split('/').pop()} at ${Math.round(startTime)} for ${Math.round(duration)} ms`),
  ] as const);
  assert.fail(`${error.message.split('\n')[0]} In ${shown}, not ${locale}; the setting says ${chosen}; words that came: ${files.join(', ') || 'none'}`);
});
const scrolled = (page: Page) => page.evaluate(() => Math.round(window.scrollY));
/** Marks this document and the page drawn in it, to tell a load or a mount of either. */
const mark = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __document: boolean };
  w.__document = true;
  document.querySelector('main [data-ui]')!.setAttribute('data-marked', '');
});
const sameDocument = (page: Page) => page.evaluate(() => (window as unknown as { __document?: boolean }).__document === true);
const samePage = (page: Page) => page.locator('main [data-marked]').count().then((count) => count === 1);
const choose = (page: Page, locale: Locale) => page.locator('[data-ui="Select"] select').first().selectOption(locale);
/** The page has what only it has: the settings, the list's or the case's name, Stats, the scramble. */
async function shows(page: Page, what: 'top' | 'pll' | 'T' | 'stats' | 'cfop', locale: Locale) {
  await words(page, locale);
  const its = {
    top: page.locator('[data-ui="Select"] select'),
    pll: page.locator('main h1', { hasText: MESSAGES[locale]['pll.grid.title'] }),
    T: page.locator('main h1', { hasText: /^T/ }),
    stats: page.locator('[data-ui="StatsPage"]'),
    cfop: page.locator('[data-ui="ScrambleMoves"]'),
  }[what];
  await its.first().waitFor().catch(async () => { assert.fail(`not ${what} at ${at(page)}: ${(await page.locator('body').innerText()).slice(0, 80)}`); });
}

/** The other languages' words come once the page has been quiet, after the pages kept ahead (docs/offline.md). */
async function allWordsKept(page: Page) {
  const missing = () => page.evaluate(async (languages) => {
    const names: string[] = [];
    for (const name of await caches.keys()) for (const { url } of await (await caches.open(name)).keys()) names.push(url);
    return languages.filter((language) => !names.some((name) => name.includes(`/media/words.${language}.`)));
  }, LOCALES);
  for (const end = performance.now() + 60_000; (await missing()).length > 0; await page.waitForTimeout(250)) assert.ok(performance.now() < end, `not kept after a minute: ${await missing()}`);
}

/** A phone with these pages opened on it, the last one shown, and the service worker in charge. `rested`: left alone until every language's words are on it. */
async function device(browser: Browser, opened: string[], { locale = 'en-US', rested = false } = {}): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ locale, viewport: PHONE });
  context.setDefaultTimeout(10_000);
  const page = await context.newPage();
  await page.goto(`${BASE}${opened[0]}`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  for (const path of opened) await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
  if (rested) await allWordsKept(page);
  return { context, page };
}
const keptPages = (page: Page) => page.evaluate(async () => {
  const urls: string[] = [];
  for (const name of await caches.keys()) for (const { url } of await (await caches.open(name)).keys()) if (!/\/_next\/|\.\w+$/.test(url)) urls.push(new URL(url).pathname);
  return urls.sort();
});
const press = async (page: Page, href: string) => {
  await page.locator(`a[href="${href}"]`).filter({ visible: true }).first().click();
  await page.waitForTimeout(1200);
};

const cases: Record<string, (browser: Browser) => Promise<void>> = {
  /** The top page's Language, offline: its links lead where they did, in the words chosen, without loading a page. */
  async 'offline, links'(browser) {
    const { context, page } = await device(browser, ['/'], { rested: true });
    const before = await keptPages(page);
    await context.setOffline(true);
    await choose(page, 'ja');
    await shows(page, 'top', 'ja');
    await mark(page);
    await press(page, '/pll');
    await shows(page, 'pll', 'ja');
    assert.equal(at(page), '/pll');
    assert.ok(await sameDocument(page), 'a link after the change loaded its page whole');
    assert.deepEqual(await keptPages(page), before, 'the change kept more pages');
    await page.goBack();
    await page.waitForTimeout(800);
    await shows(page, 'top', 'ja');
    await context.close();
  },
  /** A page of someone's own data has the one URL; from it back to a public page. */
  async 'offline, Stats and back'(browser) {
    const { context, page } = await device(browser, ['/'], { rested: true });
    await context.setOffline(true);
    await choose(page, 'fr');
    await words(page, 'fr');
    await mark(page);
    await press(page, '/stats');
    await shows(page, 'stats', 'fr');
    assert.equal(at(page), '/stats');
    await press(page, '/');
    await shows(page, 'top', 'fr');
    assert.equal(at(page), '/');
    assert.ok(await sameDocument(page), 'Stats and back loaded a page whole');
    await context.close();
  },
  /** The solve screen opened after the change; the connection comes back during a solve, which goes on. */
  async 'offline, the solve screen'(browser) {
    const { context, page } = await device(browser, ['/solve/cfop', '/'], { rested: true });
    await context.setOffline(true);
    await choose(page, 'es');
    await words(page, 'es');
    await mark(page);
    await press(page, '/solve/cfop');
    await shows(page, 'cfop', 'es');
    assert.equal(at(page), '/solve/cfop');
    // The time runs: not the inspection, which the first press may only start.
    const timing = () => page.evaluate(() => document.documentElement.hasAttribute('data-timer-focus') && document.querySelector('main [data-ui="SolveFrame"][data-stage="timing"]') !== null);
    for (let attempt = 0; attempt < 3 && !await timing(); attempt++) {
      await page.keyboard.down('Space');
      await page.waitForTimeout(900);
      await page.keyboard.up('Space');
      await page.waitForTimeout(300);
    }
    assert.ok(await timing(), 'the solve did not begin');
    await context.setOffline(false);
    await page.waitForTimeout(1500);
    assert.ok(await timing(), 'the solve ended as the connection came back');
    assert.equal(at(page), '/solve/cfop', 'the URL changed during a solve');
    await page.keyboard.press('Space');
    // Stats is linked once there is a result.
    const records = page.locator('#header-actions a[href$="/solve/cfop/stats"]');
    await records.waitFor();
    await page.waitForTimeout(800);
    assert.ok(await records.isVisible(), 'the result did not stay');
    assert.ok(await sameDocument(page), 'the solve screen was loaded whole');
    await context.close();
  },
  /** Pages loaded, not moved to: the English copies are here, the chosen language's are not. */
  async 'offline, loads'(browser) {
    const { context, page } = await device(browser, ['/pll/T', '/pll', '/']);
    // Chosen with a connection, so the links and the URL are the language's.
    await choose(page, 'ja');
    await page.waitForURL(`${BASE}/ja`);
    await context.setOffline(true);
    const before = await keptPages(page);
    for (const [asked, given, what] of [['/ja/pll/T', '/pll/T', 'T'], ['/ja/pll', '/pll', 'pll'], ['/ja', '/', 'top'], ['/vi/pll/T', '/pll/T', 'T']] as const) {
      await page.goto(`${BASE}${asked}`);
      await shows(page, what, 'ja');
      assert.equal(at(page), given, `${asked} offline`);
      await page.reload();
      await shows(page, what, 'ja');
      assert.equal(at(page), given, `${asked} loaded again offline`);
    }
    // A link on a page loaded without a connection has no page fetched ahead.
    await page.goto(`${BASE}/ja/pll`);
    await words(page, 'ja');
    await page.locator('a[href$="/pll/T"]').first().click();
    await page.waitForURL(`${BASE}/pll/T`);
    await shows(page, 'T', 'ja');
    assert.deepEqual(await keptPages(page), before, 'the loads kept more pages');
    await context.close();
  },
  /** Before the page has been quiet the device has the words of its own language only: it stays in it, and changes once online. */
  async 'offline at once, then online'(browser) {
    const { context, page } = await device(browser, ['/']);
    await context.setOffline(true);
    await choose(page, 'ja');
    // The choice stays while its words are asked for, and goes back once they are known not to come.
    await page.waitForFunction(() => document.querySelector<HTMLSelectElement>('[data-ui="Select"] select')?.value === 'en').catch(() => assert.fail('the choice shows a language the page is not in'));
    await shows(page, 'top', 'en');
    await mark(page);
    await context.setOffline(false);
    await page.waitForURL(`${BASE}/ja`, { timeout: 5000 });
    await shows(page, 'top', 'ja');
    assert.ok(await sameDocument(page), 'the page was loaded whole');
    await context.close();
  },
  /** The other way: only a copy in the language left is here. */
  async 'offline, back to English'(browser) {
    const { context, page } = await device(browser, ['/ja/pll/T', '/ja/pll'], { rested: true });
    await context.setOffline(true);
    const offer = page.locator('[data-ui="LocaleOffer"] button').first();
    assert.equal(await offer.textContent(), 'View in English');
    await offer.click();
    await shows(page, 'pll', 'en');
    await page.locator('a[href$="/pll/T"]').first().click();
    await page.waitForTimeout(1500);
    await shows(page, 'T', 'en');
    assert.equal(at(page), '/ja/pll/T');
    await page.goto(`${BASE}/pll/T`);
    await shows(page, 'T', 'en');
    assert.equal(at(page), '/ja/pll/T', '/pll/T offline');
    await context.close();
  },
  /** On the device in no language: the top page, at its own URL. */
  async 'offline, not on the device'(browser) {
    const { context, page } = await device(browser, ['/pll/T', '/pll']);
    await context.setOffline(true);
    for (const asked of ['/ja/oll/OLL-10', '/oll/OLL-10', '/stats', '/pll?x=1']) {
      await page.goto(`${BASE}${asked}`);
      await shows(page, 'top', 'en');
      assert.equal(at(page), '/', `the top page under ${asked}`);
    }
    // The top page with a query is the top page.
    await page.goto(`${BASE}/?x=1`);
    await shows(page, 'top', 'en');
    assert.equal(at(page), '/?x=1');
    await context.close();
  },
  /** The connection back, the URL follows and the page is not mounted again; the next link leads to the copy. */
  async 'offline, then online'(browser) {
    const { context, page } = await device(browser, ['/'], { rested: true });
    await context.setOffline(true);
    await choose(page, 'ja');
    await words(page, 'ja');
    await page.waitForTimeout(500);
    assert.equal(at(page), '/', 'moved without a connection');
    await page.evaluate(() => window.scrollTo(0, 200));
    await mark(page);
    await context.setOffline(false);
    await page.waitForURL(`${BASE}/ja`, { timeout: 5000 });
    await page.waitForTimeout(500);
    assert.ok(await samePage(page), 'the page was mounted again as the connection came back');
    assert.equal(await scrolled(page), 200);
    await press(page, '/ja/pll');
    await page.waitForURL(`${BASE}/ja/pll`);
    await shows(page, 'pll', 'ja');
    assert.ok(await sameDocument(page));
    assert.match(await page.title(), /[\u3040-\u30ff]|公式|一覧|手順/);
    await page.goBack();
    await page.waitForURL(`${BASE}/ja`);
    await shows(page, 'top', 'ja');
    await context.close();
  },
  /** Scrolled by finger before the new URL has answered, at either of its two requests. */
  async 'a scroll before the answer'(browser) {
    for (const held of ['the copy asked for', 'the move'] as const) {
      const { context, page, release } = await slow(browser, held, '/ja', '/');
      await choose(page, 'ja');
      await words(page, 'ja');
      await release.asked;
      await mark(page);
      const y = await swipe(page);
      await page.waitForURL(`${BASE}/ja`, { timeout: 3000 });
      release.go();
      await page.waitForTimeout(1200);
      assert.equal(at(page), '/ja', held);
      await shows(page, 'top', 'ja');
      assert.equal(await scrolled(page), y, `${held}: the page moved under the finger`);
      assert.ok(await samePage(page), `${held}: the page was mounted again after the press`);
      assert.ok(await sameDocument(page), `${held}: the page was loaded again`);
      // Changed again, and moved on from, as ever.
      await choose(page, 'en');
      await page.waitForURL(`${BASE}/`);
      await words(page, 'en');
      await context.close();
    }
  },
  /** "View in English", then a scroll. */
  async 'a scroll after View in English'(browser) {
    const { context, page, release } = await slow(browser, 'the copy asked for', '/pll', '/ja/pll');
    await page.locator('[data-ui="LocaleOffer"] button').first().click();
    await words(page, 'en');
    await release.asked;
    const y = await swipe(page);
    await page.waitForURL(`${BASE}/pll`, { timeout: 3000 });
    release.go();
    await page.waitForTimeout(800);
    await shows(page, 'pll', 'en');
    assert.equal(await scrolled(page), y);
    await context.close();
  },
  /** A link pressed before the answer: that page stays, and back leads to the language's URL. */
  async 'a link before the answer'(browser) {
    for (const held of ['the copy asked for', 'the move'] as const) {
      const { context, page, release } = await slow(browser, held, '/ja', '/');
      await choose(page, 'ja');
      await words(page, 'ja');
      await release.asked;
      await mark(page);
      await page.locator('a[href="/ja/pll"]').filter({ visible: true }).first().click();
      await page.waitForURL(`${BASE}/ja/pll`);
      release.go();
      await page.waitForTimeout(1200);
      assert.equal(at(page), '/ja/pll', `${held}: taken away from the page gone to`);
      await shows(page, 'pll', 'ja');
      await page.goBack();
      await page.waitForTimeout(1000);
      assert.equal(at(page), '/ja', `${held}: back`);
      await shows(page, 'top', 'ja');
      assert.ok(await sameDocument(page), `${held}: a page was loaded whole`);
      await context.close();
    }
  },
  /**
   * A press at any time once the copy has answered, up to the new page coming
   * in: the page pressed stays. Made after each wait, or before it is over as
   * a view transition starts, whose new page can no longer be called off (the
   * lists have cases' pictures, which React starts one for in its own way).
   */
  async 'a press as the page is to change'(browser) {
    for (const [path, pressed] of [['/pll', '/ja/pll'], ['/solve/cfop', '/solve/cfop']] as const) {
      for (const wait of [0, 5, 10, 15, 20, 30, 60, 120]) {
        const context = await browser.newContext({ locale: 'ja-JP', viewport: PHONE, serviceWorkers: 'block' });
        context.setDefaultTimeout(10_000);
        const page = await context.newPage();
        await page.addInitScript((wait) => {
          const w = window as unknown as { __pressed?: string };
          let answered = false;
          const press = () => {
            if (!answered || w.__pressed) return;
            const part = document.querySelector('main [data-ui]')!;
            part.setAttribute('data-marked', '');
            w.__pressed = location.pathname;
            part.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, pointerType: 'touch' }));
          };
          const ask = window.fetch;
          window.fetch = async (...args) => {
            const answer = await ask(...args);
            if (args[1]?.method === 'HEAD') {
              answered = true;
              setTimeout(press, wait);
            }
            return answer;
          };
          const start = document.startViewTransition;
          document.startViewTransition = function (this: Document, ...args: Parameters<typeof start>) {
            const transition = start.apply(this, args);
            queueMicrotask(press);
            return transition;
          } as typeof start;
        }, wait);
        await page.goto(`${BASE}${path}`);
        await page.waitForFunction(() => (window as unknown as { __pressed?: string }).__pressed !== undefined);
        await page.waitForTimeout(800);
        const from = await page.evaluate(() => (window as unknown as { __pressed: string }).__pressed);
        assert.ok(await samePage(page), `${path}, pressed after ${wait} ms at ${from}: the page pressed was mounted again`);
        assert.equal(at(page), from === path ? pressed : from, `${path}, pressed after ${wait} ms`);
        await context.close();
      }
    }
  },
  /**
   * React hears no press from when it asks for a view transition until the
   * page is captured: a page that only comes to its language's URL, with no
   * link pressed, starts none, so an (i) pressed just then opens.
   */
  async 'a press as the page comes in'(browser) {
    const context = await browser.newContext({ locale: 'ja-JP', viewport: PHONE, serviceWorkers: 'block' });
    context.setDefaultTimeout(10_000);
    const page = await context.newPage();
    await page.addInitScript(() => {
      const w = window as unknown as { __tried?: boolean };
      const start = document.startViewTransition;
      document.startViewTransition = function (this: Document, ...args: Parameters<typeof start>) {
        const transition = start.apply(this, args);
        queueMicrotask(() => {
          const button = document.querySelector<HTMLElement>('[data-ui="InfoTip"] button');
          if (!button || w.__tried) return;
          w.__tried = true;
          button.click();
        });
        return transition;
      } as typeof start;
    });
    await page.goto(`${BASE}/solve/cfop`);
    await page.waitForURL(`${BASE}/ja/solve/cfop`);
    await page.waitForTimeout(800);
    const button = page.locator('[data-ui="InfoTip"] button').first();
    // None started: pressed now, to know that this press does open it.
    if (!await page.evaluate(() => (window as unknown as { __tried?: boolean }).__tried)) await button.evaluate((element) => (element as HTMLElement).click());
    await page.waitForTimeout(300);
    assert.equal(await button.getAttribute('aria-expanded'), 'true', 'a press as a view transition started was lost');
    await context.close();
  },
  /**
   * Chosen while the scripts are held back, so before React has the page. In a
   * Japanese browser the page's English is hidden for them, 3 s at most.
   */
  async 'a choice before the page is taken over'(browser) {
    for (const [browserLocale, locale, url] of [['en-US', 'ja', '/ja'], ['ja-JP', 'en', '/']] as const) {
      const context = await browser.newContext({ locale: browserLocale, viewport: PHONE, serviceWorkers: 'block', colorScheme: 'light' });
      context.setDefaultTimeout(10_000);
      const page = await context.newPage();
      let release = () => {};
      const chosen = new Promise<void>((resolve) => { release = resolve; });
      await context.route(/\/_next\/static\/.*\.js/, async (route) => {
        await chosen;
        await route.continue().catch(() => { /* Given up by the page. */ });
      });
      await page.goto(`${BASE}/`, { waitUntil: 'commit' });
      await choose(page, locale);
      await page.locator('#settings [data-ui="Segmented"] button').nth(2).click();
      const before = await page.evaluate(() => {
        const menu = document.querySelector<HTMLSelectElement>('[data-ui="Select"] select')!;
        const w = window as unknown as { __menu: string[] };
        w.__menu = [];
        const look = () => {
          const value = document.querySelector<HTMLSelectElement>('[data-ui="Select"] select')?.value;
          if (value !== undefined && value !== w.__menu.at(-1)) w.__menu.push(value);
          requestAnimationFrame(look);
        };
        look();
        return { taken: Object.keys(menu).some((key) => key.startsWith('__react')), y: Math.round(window.scrollY) };
      });
      assert.ok(!before.taken, 'React had the page before the choice');
      release();
      await words(page, locale);
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark').catch(() => { assert.fail('the theme pressed did not come'); });
      await page.waitForURL(`${BASE}${url}`);
      await page.waitForTimeout(700);
      await shows(page, 'top', locale);
      assert.deepEqual(await page.evaluate(() => (window as unknown as { __menu: string[] }).__menu), [locale], 'the menu showed another language meanwhile');
      assert.equal(await scrolled(page), before.y, 'the page moved');
      // Kept, and chosen again as ever.
      await page.reload();
      await words(page, locale);
      const other = locale === 'en' ? 'ja' : 'en';
      await choose(page, other);
      await words(page, other);
      await context.close();
    }
  },
  /** With a query and a hash, each change leaves the page where it was scrolled, and loads nothing whole. */
  async 'a query in the URL'(browser) {
    const context = await browser.newContext({ locale: 'en-US', viewport: PHONE, serviceWorkers: 'block' });
    context.setDefaultTimeout(10_000);
  const page = await context.newPage();
    for (const rest of ['?x=1', '?x=1#y', '']) {
      await page.goto('about:blank');
      await page.goto(`${BASE}/${rest}`, { waitUntil: 'networkidle' });
      await mark(page);
      for (const locale of ['ja', 'en', 'vi', 'en', 'ja'] as const) {
        await page.evaluate(() => window.scrollTo(0, 300));
        await choose(page, locale);
        await page.waitForURL(`${BASE}/${locale === 'en' ? '' : PATH_SEGMENTS[locale]}${rest}`);
        await words(page, locale);
        await page.waitForTimeout(700);
        assert.equal(await scrolled(page), 300, `${rest || 'no query'}, ${locale}: the page moved`);
        assert.equal(at(page).replace(/^\/$/, ''), `/${locale === 'en' ? '' : PATH_SEGMENTS[locale]}${rest}`.replace(/^\/$/, ''));
      }
      assert.ok(await sameDocument(page), `${rest}: a change loaded the page whole`);
    }
    await context.close();
  },
};

/** A page whose move to `target` waits, at the question whether it is there or at the move itself, until let go. */
async function slow(browser: Browser, held: 'the copy asked for' | 'the move', target: string, from: string) {
  const context = await browser.newContext({ locale: 'en-US', viewport: PHONE, hasTouch: true, serviceWorkers: 'block' });
  context.setDefaultTimeout(10_000);
  const page = await context.newPage();
  await page.goto(`${BASE}${from}`, { waitUntil: 'networkidle' });
  let go = () => {}, ask = () => {};
  const let_go = new Promise<void>((resolve) => { go = resolve; });
  const asked = new Promise<void>((resolve) => { ask = resolve; });
  await context.route((url) => url.pathname === target, async (route) => {
    const request = route.request();
    const move = new URL(request.url()).searchParams.has('_rsc') && !request.headers()['next-router-prefetch'];
    if (held === 'the move' ? move : request.method() === 'HEAD') {
      ask();
      await let_go;
    }
    await route.continue().catch(() => { /* Given up by the page. */ });
  });
  return { context, page, release: { go, asked } };
}

/**
 * A finger scrolls the page up, and rests before it is lifted; returns where
 * the page came to. A real one in Chromium, each of its touches answered
 * before the next (a gesture timed by the browser scrolled nothing once, in
 * CI); in WebKit, which takes none from outside, its events and the scroll.
 * The page may not go back up meanwhile.
 */
async function swipe(page: Page): Promise<number> {
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { __finger: seen });
    for (const type of ['pointerdown', 'pointercancel', 'scroll']) window.addEventListener(type, () => { seen.push(type === 'scroll' ? String(Math.round(window.scrollY)) : type); }, true);
  });
  if (page.context().browser()!.browserType() === chromium) {
    const session = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) => session.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x: 200, y }] });
    await touch('touchStart', 600);
    for (let y = 580; y >= 340; y -= 20) {
      await touch('touchMove', y);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(200);
    await touch('touchEnd');
    await session.detach();
  } else {
    await page.evaluate(() => {
      const finger = { bubbles: true, pointerType: 'touch', clientX: 200, clientY: 600 };
      document.elementFromPoint(200, 600)!.dispatchEvent(new PointerEvent('pointerdown', finger));
      window.scrollBy(0, 250);
      document.elementFromPoint(200, 600)!.dispatchEvent(new PointerEvent('pointercancel', finger));
    });
  }
  await page.waitForTimeout(300);
  const seen = await page.evaluate(() => (window as unknown as { __finger: string[] }).__finger);
  const places = seen.map(Number).filter((place) => !Number.isNaN(place));
  const y = await scrolled(page);
  assert.ok(seen[0] === 'pointerdown' && y > 100, `the finger did not scroll (${y}): ${seen.join(' ')}`);
  assert.deepEqual(places, [...places].sort((a, b) => a - b), 'the page went back up under the finger');
  return y;
}

const worker = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const folders = /LANGUAGE_FOLDERS = \[([^\]]*)\]/.exec(worker)?.[1].match(/[\w-]+/g);
assert.deepEqual([...folders ?? []].sort(), Object.values(PATH_SEGMENTS).sort(), 'the service worker knows other languages than the app');

/** Where in this file a case failed. */
const linesOf = (error: unknown) => [...(error instanceof Error ? error.stack ?? '' : '').matchAll(/verify-language-change\.mts:(\d+)/g)].map(([, line]) => line).join(' < ');
const failed: string[] = [];
await Promise.all([chromium, webkit].map(async (engine) => {
  const browser = await engine.launch();
  try {
    await expectWorkingBrowser(browser);
    const waiting = Object.entries(cases).filter(([name]) => only.length === 0 || only.includes(name));
    await Promise.all(Array.from({ length: 3 }, async () => {
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        const [name, run] = next;
        try {
          await run(browser);
          console.log(`ok: ${engine.name()}, ${name}`);
        } catch (error) {
          failed.push(`${engine.name()}, ${name}`);
          console.error(`FAILED: ${engine.name()}, ${name}, at line ${linesOf(error)}\n  ${String(error instanceof Error ? error.message : error).split('\n').slice(0, 6).join('\n  ')}`);
        }
      }
    }));
  } finally {
    await browser.close();
  }
}));
assert.deepEqual(failed, [], `${failed.length} cases failed`);
console.log('ok: a change of language, with and without a connection');
