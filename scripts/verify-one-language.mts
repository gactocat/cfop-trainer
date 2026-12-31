// Run with Node 24, against a running app (npm run build && npm start):
// node --import ./scripts/register-src-alias.mjs scripts/verify-one-language.mts [base URL, default http://localhost:3000] [case...]
//
// A visitor's browser fetches the words of the language read, and English
// where the page's HTML is in it (src/i18n/words.ts), in Chromium and WebKit:
// - no script and no page carries another language's words, and a page asks
//   for its languages' files only, each once;
// - never a moment in another language, however late the words come;
// - words that do not come leave the page in the language it shows, usable,
//   with no bare key on it, and are there once they can be had; a file that a
//   newer build has removed loads the page anew.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type BrowserContext, type Page } from 'playwright';
import { LOCALES, type Locale } from '@/i18n/locales';
import { MESSAGES } from '@/i18n/messages';
import { PATH_LOCALES } from '@/i18n/path-locales';
import { DISPLAY_HINT_KEY } from '@/lib/display-hint';
import { localePath } from '@/lib/locale-path';
import { expectWorkingBrowser } from './browser-state.mts';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const only = process.argv.slice(3);
const TAG: Record<Locale, string> = { en: 'en-US', de: 'de-DE', es: 'es-MX', fr: 'fr-FR', vi: 'vi-VN', th: 'th-TH', ja: 'ja-JP', 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-TW' };
const WORDS = /\/_next\/static\/media\/(words|dev)\.([\w-]+)\.\w+\.json/;
const wordsFile = (locale: Locale) => (url: URL) => WORDS.exec(url.pathname)?.[2] === locale;

/** Sentences of one language that no other has. */
const onlyIn = (locale: Locale) => (Object.keys(MESSAGES.en) as (keyof typeof MESSAGES.en)[])
  .filter((key) => /^(?:privacy|support|help)\..*(?:body|solve|list)/.test(key) && !key.startsWith('help.dev.'))
  .map((key) => MESSAGES[locale][key].slice(0, 40)).filter((text) => text.length > 15 && LOCALES.every((other) => other === locale || !Object.values(MESSAGES[other]).some((words) => words.startsWith(text))));

async function scripts() {
  const pages = ['/', '/pll', '/pll/T', '/solve/cfop', '/stats', '/pll/random', '/support', '/privacy', '/delete-account', '/contact', '/licenses', '/help-texts', '/components', '/drills/auf', '/ja', '/ja/pll/T'];
  const names = new Set<string>();
  for (const path of pages) {
    const html = await (await fetch(`${BASE}${path}`)).text();
    for (const [name] of html.matchAll(/\/_next\/static\/chunks\/[\w.~-]+\.js/g)) names.add(name);
    // Developer mode's text has its place in no page's HTML, by its key neither.
    assert.doesNotMatch(html, />(?:drills|devMode|devNotes|helpTexts|catalog|cubeMonitor)\.[\w.]+</, `${path}: a bare key in its HTML`);
  }
  const texts = await Promise.all([...names].map(async (name) => [name, await (await fetch(`${BASE}${name}`)).text()] as const));
  for (const locale of LOCALES) {
    const sentences = onlyIn(locale);
    assert.ok(sentences.length > 10, `too few sentences to tell ${locale} by`);
    for (const [name, text] of texts) for (const sentence of sentences) assert.ok(!text.includes(sentence), `${name} has words of ${locale}: ${sentence}`);
  }
  console.log(`ok: ${texts.length} scripts of ${pages.length} pages, no language's words in them`);
}

async function open(browser: Browser, locale: Locale): Promise<{ context: BrowserContext; page: Page; asked: string[]; errors: string[] }> {
  const context = await browser.newContext({ locale: TAG[locale], viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  context.setDefaultTimeout(10_000);
  const page = await context.newPage();
  const asked: string[] = [];
  const errors: string[] = [];
  page.on('request', (request) => {
    const file = WORDS.exec(request.url());
    if (file) asked.push(`${file[1] === 'dev' ? 'dev ' : ''}${file[2]}`);
  });
  // WebKit's words for a link's RSC payload still on its way as the page is left.
  page.on('pageerror', (error) => { if (!/[?&]_rsc=\S+ due to access control checks/.test(error.message)) errors.push(error.message); });
  return { context, page, asked, errors };
}
/** Where a page stands, for a case that failed. */
const state = (page: Page) => Promise.race([page.evaluate(() => JSON.stringify({
  path: location.pathname, lang: document.documentElement.lang, pending: document.documentElement.hasAttribute('data-locale-pending'), title: document.querySelector('main h1')?.textContent,
  select: document.querySelector<HTMLSelectElement>('[data-ui="Select"] select')?.value, chosen: localStorage.getItem('pll-app:locale:v1'), at: Math.round(performance.now()),
  words: performance.getEntriesByType('resource').filter(({ name }) => name.includes('/words.')).map(({ name, startTime, duration }) => `${name.split('/words.')[1].split('.')[0]} ${Math.round(startTime)}+${Math.round(duration)}`),
})).catch(String), new Promise<string>((resolve) => { setTimeout(resolve, 5000, 'no answer in 5 s'); })]);
const lang = (page: Page, locale: Locale) => page.waitForFunction((value) => document.documentElement.lang === value && !document.documentElement.hasAttribute('data-locale-pending'), locale);
const heading = (page: Page, locale: Locale) => page.locator('main h1', { hasText: MESSAGES[locale]['pll.grid.title'] }).waitFor();
/** What the page says is no message's key. */
const noKeys = async (page: Page) => assert.doesNotMatch(await page.locator('body').innerText(), /(?:^|\s)(?:landing|settings|common|pll|list|privacy|solve|trainer|legal)\.[a-z][\w.]+(?:\s|$)/i, 'a bare key on the page');
/** React has the page: a press is answered. (It marks the elements before it takes the page over.) */
const usable = (page: Page) => page.waitForFunction(() => {
  const link = document.querySelector('main a[href]') as unknown as Record<string, { return: unknown; stateNode: { current: { memoizedState: { isDehydrated: boolean } } } }> | null;
  const key = Object.keys(link ?? {}).find((name) => name.startsWith('__reactFiber'));
  let fiber = key ? link![key] : null;
  while (fiber?.return) fiber = fiber.return as typeof fiber;
  return fiber?.stateNode.current.memoizedState.isDehydrated === false;
});
/** The settings are read, so a choice made now is kept (HtmlLang writes the hint then). */
const settings = (page: Page) => page.waitForFunction((key) => localStorage.getItem(key)?.includes('"locale"'), DISPLAY_HINT_KEY);

/** Notes each language the visible page is seen in, by its heading, from the first frame on. */
function watchLanguage(headings: Record<string, string>) {
  const w = window as unknown as { __seen: string[] };
  w.__seen = [];
  const look = () => {
    const title = document.querySelector('main h1');
    if (title?.textContent && getComputedStyle(title).visibility !== 'hidden' && !document.documentElement.hasAttribute('data-locale-pending')) {
      const seen = Object.entries(headings).find(([, text]) => title.textContent === text)?.[0] ?? title.textContent;
      if (w.__seen.at(-1) !== seen) w.__seen.push(seen);
    }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}
const HEADINGS = Object.fromEntries(LOCALES.map((locale) => [locale, MESSAGES[locale]['pll.grid.title']]));
const seen = (page: Page) => page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);

const cases: Record<string, (browser: Browser) => Promise<void>> = {
  /** Each language under its own folder and from the English URL; a page of someone's own data; English. */
  async 'the files asked for'(browser) {
    const waiting = [...LOCALES];
    const visit = async (locale: Locale) => {
      const { context, page, asked, errors } = await open(browser, locale);
      await context.addInitScript(watchLanguage, HEADINGS);
      for (const [path, files] of [[localePath('/pll', locale), [locale]], ['/pll', locale === 'en' ? ['en'] : ['en', locale]], ['/stats', locale === 'en' ? ['en'] : ['en', locale]]] as const) {
        asked.length = 0;
        await page.goto(`${BASE}${path}`, { waitUntil: 'load' });
        await lang(page, locale);
        if (path !== '/stats') await heading(page, locale);
        await page.waitForTimeout(500);
        assert.deepEqual([...asked].sort(), [...files].sort(), `${path} in ${locale}`);
        if (path !== '/stats') assert.deepEqual(await seen(page), [locale], `${path} in ${locale}: seen in another language`);
        await noKeys(page);
        await page.waitForURL(`${BASE}${path === '/stats' ? path : localePath('/pll', locale)}`);
      }
      assert.deepEqual(errors, []);
      await context.close();
    };
    // Three at a time, however many languages there are: a page that has not begun after
    // 3 s shows its English by design (display-init-script.ts), and all at once take that long.
    await Promise.all(Array.from({ length: 3 }, async () => {
      for (let locale = waiting.shift(); locale; locale = waiting.shift()) await visit(locale);
    }));
  },
  /** A shared link that is not there: its HTML is empty, and React draws the page without the head script having run. */
  async 'a page without a head script'(browser) {
    for (const locale of ['en', 'ja'] as const) {
      const { context, page, errors } = await open(browser, locale);
      const response = await page.goto(`${BASE}/s/x`);
      assert.equal(response!.status(), 404);
      await page.locator('[data-ui="SharedSolvePage.broken"]', { hasText: MESSAGES[locale]['solve.link.broken'] }).waitFor();
      await lang(page, locale);
      await noKeys(page);
      assert.deepEqual(errors.filter((error) => !/NEXT_HTTP_ERROR_FALLBACK|NEXT_NOT_FOUND/.test(error)), []);
      await context.close();
    }
  },
  /** An English browser on a copy, and the settings: a language chosen is fetched then. */
  async 'a language chosen'(browser) {
    const { context, page, asked, errors } = await open(browser, 'en');
    await page.goto(`${BASE}/ja`, { waitUntil: 'load' });
    await usable(page);
    assert.deepEqual(asked, ['ja']);
    await page.goto(`${BASE}/`, { waitUntil: 'load' });
    await usable(page);
    await settings(page);
    asked.length = 0;
    const select = page.locator('[data-ui="Select"] select').first();
    for (const locale of PATH_LOCALES) {
      await select.selectOption(locale);
      await lang(page, locale);
      await page.waitForURL(`${BASE}${localePath('/', locale)}`);
      await page.waitForTimeout(500);
      assert.equal(await select.inputValue(), locale);
    }
    assert.deepEqual(asked, [...PATH_LOCALES]);
    assert.deepEqual(errors, []);
    await context.close();
  },
  /** The words come long after the scripts: the page waits in its own language, or hidden, never in another. */
  async 'words that come late'(browser) {
    await Promise.all((['/ja/pll', '/pll'] as const).map(async (path) => {
      const { context, page, errors } = await open(browser, 'ja');
      await context.addInitScript(watchLanguage, HEADINGS);
      await context.route(wordsFile('ja'), async (route) => { await new Promise((resolve) => setTimeout(resolve, 1800)); await route.continue(); });
      await page.goto(`${BASE}${path}`, { waitUntil: 'load' });
      if (path === '/ja/pll') assert.deepEqual(await seen(page), ['ja'], 'the page was not readable before its words came');
      await lang(page, 'ja');
      await usable(page);
      await page.waitForURL(`${BASE}/ja/pll`);
      await heading(page, 'ja');
      assert.deepEqual(await seen(page), ['ja'], `${path}: seen in another language`);
      assert.deepEqual(errors, []);
      await context.close();
    }));
  },
  /** The language's file fails once, as on a bad line: asked for again, and the page is as ever. */
  async 'words that come at the second try'(browser) {
    await Promise.all((['/ja/pll', '/pll'] as const).map(async (path) => {
      const { context, page, errors } = await open(browser, 'ja');
      let failed = false;
      await context.route(wordsFile('ja'), (route) => { const first = !failed; failed = true; return first ? route.abort() : route.continue(); });
      await page.goto(`${BASE}${path}`, { waitUntil: 'load' });
      await page.waitForURL(`${BASE}/ja/pll`);
      await lang(page, 'ja');
      await usable(page);
      await heading(page, 'ja');
      await noKeys(page);
      assert.deepEqual(errors.filter((error) => !/hydrat|#418|#423|#425/i.test(error)), []);
      await context.close();
    }));
  },
  /** It never comes: English, all of it, and it works; the language is there once the file is. */
  async 'words that do not come'(browser) {
    await Promise.all((['/ja/pll', '/pll'] as const).map(async (path) => {
      const { context, page } = await open(browser, 'ja');
      let gone = true;
      await context.route(wordsFile('ja'), (route) => (gone ? route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>404</h1>' }) : route.continue()));
      await page.goto(`${BASE}${path}`, { waitUntil: 'load' });
      await usable(page);
      await lang(page, 'en');
      await heading(page, 'en');
      await noKeys(page);
      await page.locator('a[href$="/pll/T"]').first().click();
      await page.waitForURL(/\/pll\/T$/);
      await page.locator('[data-ui="AlgorithmRow"], [data-ui="CaseDetail.summary"]').first().waitFor();
      await noKeys(page);
      gone = false;
      await page.goto(`${BASE}${path}`, { waitUntil: 'load' });
      await lang(page, 'ja');
      await heading(page, 'ja');
      await context.close();
    }));
  },
  /** Chosen in the settings in vain: the language shown stays, the choice shows it, and the file's return brings it. */
  async 'a language chosen in vain'(browser) {
    const { context, page, errors } = await open(browser, 'en');
    let gone = true;
    await context.route(wordsFile('fr'), (route) => (gone ? route.fulfill({ status: 404, body: '' }) : route.continue()));
    await page.goto(`${BASE}/`, { waitUntil: 'load' });
    await usable(page);
    await settings(page);
    const select = page.locator('[data-ui="Select"] select').first();
    await select.selectOption('fr');
    // The choice stays while its words are asked for, and goes back once they are known not to come.
    await page.waitForFunction(() => document.querySelector<HTMLSelectElement>('[data-ui="Select"] select')?.value === 'en').catch(() => assert.fail('the choice shows a language the page is not in'));
    await lang(page, 'en');
    assert.equal(new URL(page.url()).pathname, '/');
    await noKeys(page);
    gone = false;
    await lang(page, 'fr');
    await page.waitForURL(`${BASE}/fr`);
    assert.equal(await select.inputValue(), 'fr');
    assert.deepEqual(errors, []);
    await context.close();
  },
  /** Removed by a newer build: the page is loaded anew, once, in the language chosen. */
  async 'a file a deploy removed'(browser) {
    const { context, page } = await open(browser, 'en');
    await page.goto(`${BASE}/`, { waitUntil: 'load' });
    await usable(page);
    await settings(page);
    let documents = 1;
    await context.route(wordsFile('vi'), (route) => (documents === 1 ? route.fulfill({ status: 404, body: '' }) : route.continue()));
    await context.route((url) => url.pathname === '/api/build', (route) => route.fulfill({ contentType: 'text/plain', body: 'a-later-build' }));
    page.on('request', (request) => { if (request.isNavigationRequest()) documents += 1; });
    await page.locator('[data-ui="Select"] select').first().selectOption('vi');
    await lang(page, 'vi');
    await page.waitForURL(`${BASE}/vi`);
    assert.equal(documents, 2, 'the page was not loaded anew once');
    await context.close();
  },
};

/** The lines of this script an error came through, the innermost first. */
const linesOf = (error: unknown) => [...String((error as Error)?.stack).matchAll(/verify-one-language\.mts:(\d+)/g)].map((match) => match[1]).join(' < ');

assert.ok(only.every((name) => name in cases), `no such case: ${only.join(', ')}`);
if (only.length === 0) await scripts();
const failed: string[] = [];
const wanted = Object.keys(cases).filter((name) => only.length === 0 || only.includes(name));
/** By itself, before the others: it asks for a page within the 3 s the head script hides it for, 1.8 s of them the words'. */
const ALONE = 'words that come late';
async function attempt(browser: Browser, name: string) {
  const which = `${browser.browserType().name()}, ${name}`;
  // Each case in a view of the browser of its own, which knows the pages it left open.
  const contexts: BrowserContext[] = [];
  const own = { newContext: async (options: Parameters<Browser['newContext']>[0]) => { const context = await browser.newContext(options); contexts.push(context); return context; } } as Browser;
  try {
    await cases[name](own);
    console.log(`ok: ${which}`);
  } catch (error) {
    failed.push(which);
    console.error(`FAILED: ${which}, at line ${linesOf(error)}\n  ${String(error instanceof Error ? error.message : error).split('\n').slice(0, 12).join('\n  ')}`);
    for (const page of contexts.flatMap((context) => context.pages())) console.error(`  its page: ${await state(page)}`);
    await Promise.all(contexts.map((context) => context.close().catch(() => {})));
  }
}
const browsers = await Promise.all([chromium, webkit].map((engine) => engine.launch()));
try {
  for (const browser of browsers) {
    await expectWorkingBrowser(browser);
    if (wanted.includes(ALONE)) await attempt(browser, ALONE);
  }
  await Promise.all(browsers.map(async (browser) => {
    const waiting = wanted.filter((name) => name !== ALONE);
    await Promise.all(Array.from({ length: 3 }, async () => { for (let name = waiting.shift(); name; name = waiting.shift()) await attempt(browser, name); }));
  }));
} finally {
  await Promise.all(browsers.map((browser) => browser.close()));
}
assert.deepEqual(failed, [], `${failed.length} cases failed`);
console.log('ok: a visitor gets the words of their own language');
