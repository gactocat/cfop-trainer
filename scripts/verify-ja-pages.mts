// Run with Node 24, against a running app (npm run build && npm start):
// node --import ./scripts/register-src-alias.mjs scripts/verify-ja-pages.mts [base URL, default http://localhost:3000]
//
// The public pages' Japanese copies under /ja (lib/locale-path.ts,
// docs/i18n.md). Plain requests: each is served in Japanese in its HTML
// (title, description, Content-Language) with itself as canonical, and each
// English page and its copy name each other (hreflang en, ja, x-default);
// the sitemap lists both; pages of someone's own data have no copy, but a
// solve's records (noindex, unlisted), which keep the solve behind them. In a
// browser: the URL follows the language shown (a Japanese browser moves to
// /ja, a language chosen in the settings moves out of it), links under /ja
// stay there, and a browser in another language is offered its own once.
import assert from 'node:assert/strict';
import { chromium, type Browser, type Page } from 'playwright';
import { localePath, UNLISTED_LOCALE_PATHS } from '@/lib/locale-path';
import { indexedPaths } from '@/lib/site-pages';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const SITE = 'https://cfop.app';
const JAPANESE = /[\u3040-\u30ff\u4e00-\u9fff]/;
const url = (path: string) => `${SITE}${path === '/' ? '' : path}`;

const problems: string[] = [];
const paths = indexedPaths();
for (const path of paths) {
  const ja = localePath(path, 'ja');
  const alternates = [`hrefLang="en" href="${url(path)}"`, `hrefLang="ja" href="${url(ja)}"`, `hrefLang="x-default" href="${url(path)}"`];
  for (const [page, own] of [[path, false], [ja, true]] as const) {
    const response = await fetch(`${BASE}${page}`);
    if (response.status !== 200) { problems.push(`${page}: ${response.status}`); continue; }
    const html = await response.text();
    const head = html.slice(0, html.indexOf('</head>'));
    if (!head.includes(`<link rel="canonical" href="${url(page)}"/>`)) problems.push(`${page}: canonical is not itself`);
    for (const alternate of alternates) if (!head.includes(`<link rel="alternate" ${alternate}/>`)) problems.push(`${page}: no ${alternate}`);
    const title = /<title>([^<]*)<\/title>/.exec(head)?.[1] ?? '';
    const description = /<meta name="description" content="([^"]*)"/.exec(head)?.[1] ?? '';
    if (!own) {
      if (JAPANESE.test(title + description)) problems.push(`${page}: Japanese in the English page's title or description`);
      continue;
    }
    if (response.headers.get('content-language') !== 'ja') problems.push(`${page}: no Content-Language: ja`);
    if (!head.includes('<meta http-equiv="content-language" content="ja"/>')) problems.push(`${page}: no content-language meta`);
    if (!JAPANESE.test(description)) problems.push(`${page}: the description is not Japanese`);
    if (path !== '/' && !JAPANESE.test(title)) problems.push(`${page}: the title is not Japanese`);
    if (!/^[^|]+ \| CFOP Trainer$/.test(title) && title !== 'CFOP Trainer') problems.push(`${page}: title "${title}"`);
    if (!head.includes('<meta property="og:locale" content="ja_JP"/>')) problems.push(`${page}: og:locale`);
  }
}
for (const path of ['/ja/stats', '/ja/account', '/ja/pll/random', '/ja/pll/T/times', '/ja/pll/T/practice', '/ja/s']) {
  const { status } = await fetch(`${BASE}${path}`);
  if (status !== 404) problems.push(`${path}: ${status}, not 404`);
}
// A solve's records have a copy, so the solve stays behind them, but unlisted.
for (const path of UNLISTED_LOCALE_PATHS) {
  const page = localePath(path, 'ja');
  const response = await fetch(`${BASE}${page}`);
  if (response.status !== 200) { problems.push(`${page}: ${response.status}`); continue; }
  const head = (await response.text()).split('</head>')[0];
  if (!head.includes('<meta name="robots" content="noindex, follow"/>')) problems.push(`${page}: not noindex`);
  if (head.includes('hrefLang')) problems.push(`${page}: hreflang on an unlisted page`);
  if (!head.includes(`<link rel="canonical" href="${url(page)}"/>`)) problems.push(`${page}: canonical is not itself`);
}
const sitemap = await (await fetch(`${BASE}/sitemap.xml`)).text();
const locs = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map(([, loc]) => loc);
assert.equal(locs.length, paths.length * 2, 'the sitemap lists each page in both languages');
assert.equal(locs.filter((loc) => loc === `${SITE}/ja` || loc.startsWith(`${SITE}/ja/`)).length, paths.length, 'the sitemap lists each Japanese page');
assert.equal([...sitemap.matchAll(/<xhtml:link rel="alternate"/g)].length, paths.length * 2 * 3, 'the sitemap names each page\'s alternates');
assert.deepEqual(problems.slice(0, 20), [], `${problems.length} problems with the pages under /ja`);
console.log(`ok: ${paths.length} pages, each in English and under /ja`);

async function open(browser: Browser, locale: string, path: string, chosen?: string): Promise<Page> {
  const context = await browser.newContext({ locale, viewport: { width: 1000, height: 800 }, serviceWorkers: 'block' });
  if (chosen) await context.addInitScript((value) => { if (!localStorage.getItem('pll-app:locale:v1')) localStorage.setItem('pll-app:locale:v1', value); }, chosen);
  const page = await context.newPage();
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
  return page;
}
const offer = (page: Page) => page.locator('[data-ui="LocaleOffer"] button').first();
const heading = (page: Page) => page.locator('main h1').first().textContent();
const at = (page: Page) => new URL(page.url()).pathname;

const browser = await chromium.launch();
try {
  // Nothing chosen, a Japanese browser: an English URL moves to /ja, in place.
  let page = await open(browser, 'ja-JP', '/pll');
  await page.waitForURL(`${BASE}/ja/pll`);
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'ja');
  assert.equal(await page.locator('[data-ui="LocaleOffer"]').isVisible(), false, 'a Japanese browser is offered another language');
  // Its links stay under /ja, but for pages with no copy there (random practice).
  assert.ok(await page.locator('a[href="/ja/pll/T"]').count() > 0, 'a case\'s link under /ja');
  await page.evaluate(() => { (window as unknown as { __clientMove: boolean }).__clientMove = true; });
  await page.locator('a[href="/ja/pll/T"]').first().click();
  await page.waitForURL(`${BASE}/ja/pll/T`);
  assert.ok(await page.evaluate(() => (window as unknown as { __clientMove?: boolean }).__clientMove === true), 'a link under /ja loaded the page again');
  await page.context().close();

  // Nothing chosen, an English browser: /ja stays Japanese, /pll English.
  page = await open(browser, 'en-US', '/ja/pll');
  await page.waitForTimeout(500);
  assert.equal(at(page), '/ja/pll');
  assert.match(await heading(page) ?? '', JAPANESE);
  assert.equal(await offer(page).textContent(), 'View in English');
  // The offer chooses English, as the settings do, and leads to the English page.
  await offer(page).click();
  await page.waitForURL(`${BASE}/pll`);
  assert.doesNotMatch(await heading(page) ?? '', JAPANESE);
  assert.equal(await page.evaluate(() => localStorage.getItem('pll-app:locale:v1')), 'en');
  // Chosen, so /ja leads back to English.
  await page.goto(`${BASE}/ja/oll`, { waitUntil: 'networkidle' });
  await page.waitForURL(`${BASE}/oll`);
  await page.context().close();

  // Vietnamese: offered in Vietnamese; closed, it stays closed in this browser.
  page = await open(browser, 'vi-VN', '/ja/pll/T');
  assert.equal(await offer(page).textContent(), 'Xem bằng tiếng Việt');
  await page.locator('[data-ui="LocaleOffer"] button[aria-label]').click();
  assert.equal(await page.locator('[data-ui="LocaleOffer"]').isVisible(), false, 'the offer did not close');
  await page.reload({ waitUntil: 'networkidle' });
  assert.equal(await page.locator('[data-ui="LocaleOffer"]').isVisible(), false, 'the closed offer came back');
  assert.equal(at(page), '/ja/pll/T');
  await page.context().close();

  // A language the app lacks: English.
  page = await open(browser, 'de-DE', '/ja');
  assert.equal(await offer(page).textContent(), 'View in English');
  await page.context().close();

  // Japanese chosen in an English browser: the English URL moves to /ja.
  page = await open(browser, 'en-US', '/solve/cfop', 'ja');
  await page.waitForURL(`${BASE}/ja/solve/cfop`);
  assert.equal(await page.locator('[data-ui="LocaleOffer"]').isVisible(), false, 'offered though a language is chosen');
  await page.context().close();

  // Read in Japanese, a solve stays behind its records (KeptScreen): timed
  // with the keyboard, its result is there again on the way back.
  page = await open(browser, 'ja-JP', '/ja/solve/cfop');
  await page.evaluate(() => { (window as unknown as { __clientMove: boolean }).__clientMove = true; });
  const records = page.locator('#header-actions a[href="/ja/solve/cfop/records"]');
  for (let attempt = 0; attempt < 3 && await records.count() === 0; attempt++) {
    await page.keyboard.press('Space');
    await page.waitForTimeout(600);
    await page.keyboard.down('Space');
    await page.waitForTimeout(800);
    await page.keyboard.up('Space');
    await page.waitForTimeout(800);
    await page.keyboard.press('Space');
    await page.waitForTimeout(1200);
  }
  const result = await page.locator('main').innerText();
  await records.click();
  await page.waitForURL(`${BASE}/ja/solve/cfop/records`);
  await page.goBack();
  await page.waitForURL(`${BASE}/ja/solve/cfop`);
  await page.waitForTimeout(800);
  assert.ok(await page.evaluate(() => (window as unknown as { __clientMove?: boolean }).__clientMove === true), 'the records loaded the page again');
  assert.equal(await page.locator('main').innerText(), result, 'the solve was not kept behind its records');
  await page.context().close();

  // The settings' Language on the top page: its pair.
  page = await open(browser, 'ja-JP', '/ja');
  await page.locator('[data-ui="Select"] select').first().selectOption('en');
  await page.waitForURL(`${BASE}/`);
  await page.locator('[data-ui="Select"] select').first().selectOption('ja');
  await page.waitForURL(`${BASE}/ja`);
  await page.context().close();
} finally {
  await browser.close();
}
console.log('ok: the URL follows the language shown');
