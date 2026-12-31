// Run with Node 24, against the built app (npm run build && npm start):
//   node --import ./scripts/register-src-alias.mjs scripts/verify-app-store-ways.mts [base URL, default http://localhost:3000] [--only chromium|webkit]
// and on the iOS app's web files (npm run build:ios:web):
//   node --import ./scripts/register-src-alias.mjs scripts/verify-app-store-ways.mts --app out
//
// The website's ways to the iOS app (docs/app-store/website.md).
// Safari's banner: its tag is in the <head> of the HTML the server sends for
// the top page, the lists and every case, in every language, once and with no
// more than the app's ID, and on no other page: a timer must not lose height
// to it. It comes and goes with a move inside the site.
// The badge: at the end of the top page's last panel and on no other page,
// Apple's file for the language shown and no other, fetched once it is near
// the window, at Apple's least height and clear space; its link leads to the
// App Store page. Without its picture its name is there as a link.
// Apple's credit line: once, at the very end of the support page, in the
// language shown, and on no other page.
// The data for search engines: on the top page alone, the app described once, in
// the page's language and with its URL, the App Store page named as the same
// thing (sameAs), and no rating or review.
// The app has neither the tag, the badge nor its files, nor the credit line, and
// its data does not name the App Store page.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit, type Page } from 'playwright';
import { LOCALES } from '@/i18n/locales';
import { MESSAGES } from '@/i18n/messages';
import { PATH_LOCALES } from '@/i18n/path-locales';
import { localePath } from '@/lib/locale-path';
import { APP_STORE_ID, APP_STORE_URL, SITE_URL } from '@/lib/site-metadata';
import { indexedPaths } from '@/lib/site-pages';

const args = process.argv.slice(2);
const valueOf = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const APP = valueOf('--app');
const ONLY = valueOf('--only');
const BASE = (args.find((arg, i) => !arg.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'http://localhost:3000').replace(/\/$/, '');
const FOLDER = 'app-store-badge';
const BADGE = '[data-ui="AppStoreBadge"]';
const CREDIT = 'PublicPage.trademarks';
/** In every language's credit line, in Apple's own letters. */
const APPLES = ['Apple Inc.', 'App Store'];
const TAG = /<meta\b[^>]*\bapple-itunes-app\b[^>]*>/g;
const HAS_BANNER = /^\/(?:$|(?:pll|oll|f2l)(?:\/[^/]+)?$)/;

/** What a page's HTML tells search engines (JSON-LD), parsed: broken JSON throws. */
const dataIn = (html: string): Record<string, unknown>[] =>
  [...html.matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/g)].map(([, json]) => JSON.parse(json));

const problems: string[] = [];
const check = (right: boolean, what: string) => { if (!right) problems.push(what); };
const report = (done: string) => {
  assert.deepEqual(problems.slice(0, 20), [], `${problems.length} problems`);
  console.log(`ok: ${done}`);
};

if (APP) {
  const files = readdirSync(APP, { recursive: true, encoding: 'utf8' });
  const pages = files.filter((name) => name.endsWith('.html'));
  assert.ok(pages.length > 100, `${APP} has ${pages.length} pages: is it the app's web files?`);
  let described = 0;
  for (const name of files.filter((file) => /\.(?:html|js|txt)$/.test(file))) {
    const text = readFileSync(join(APP, name), 'utf8');
    for (const word of ['apple-itunes-app', `/${FOLDER}/`, CREDIT]) check(!text.includes(word), `${name} has ${word}`);
    if (name.endsWith('.html')) {
      check(!text.includes('data-ui="AppStoreBadge"'), `${name} has the badge`);
      check(!text.includes(MESSAGES.en['support.trademarks']), `${name} has the credit line`);
      described += dataIn(text).filter((data) => data['@type'] === 'WebApplication').length;
    }
    // Scripts may have it, for the words on a browser without Bluetooth.
    if (!name.endsWith('.js')) check(!text.includes(APP_STORE_URL), `${name} names the App Store page`);
  }
  check(described > 0, 'no page has the data for search engines: is it read right?');
  check(!existsSync(join(APP, FOLDER)), `the badge's files are in ${APP}`);
  report(`the app's ${pages.length} pages and their scripts have neither the banner's tag, the badge nor the credit line, and its data does not name the App Store page`);
  process.exit(0);
}

// --- The HTML the server sends

const others = [
  '/random', '/pll/random', '/oll/random', '/f2l/random', '/pll/random/session', '/pll/T/practice', '/pll/T/practice/session', '/pll/T/times', '/pll/T/times/detail', '/oll/OLL-27/times', '/f2l/F2L-1/times',
  '/solve/cfop/records', '/solve/cfop/records/detail', '/solve/cfop/stats', '/stats', '/stats/oll', '/stats/oll/solves', '/s', '/account', '/auth/google', '/contact', '/inquiries',
  '/console', '/components', '/reports', '/dev-notes', '/help-texts', '/cube-monitor', '/drills/auf', '/drills/f2l-lookahead', '/no-such-page', '/ja/no-such-page',
];
const wanted = new Map<string, boolean>();
for (const path of indexedPaths()) for (const locale of ['en' as const, ...PATH_LOCALES]) wanted.set(localePath(path, locale), HAS_BANNER.test(path));
for (const path of others) wanted.set(path, false);
const withBanner = [...wanted.values()].filter(Boolean).length;
assert.equal(withBanner, 9 * (1 + 3 + indexedPaths().filter((path) => /^\/(?:pll|oll|f2l)\//.test(path)).length), 'the pages that should have the tag');

/** The top pages and their languages. */
const tops = new Map(['en' as const, ...PATH_LOCALES].map((locale) => [localePath('/', locale), locale]));
/** The support pages and their languages. */
const supports = new Map(['en' as const, ...PATH_LOCALES].map((locale) => [localePath('/support', locale), locale]));
for (const locale of LOCALES) check(APPLES.every((name) => MESSAGES[locale]['support.trademarks'].includes(name)), `${locale}: Apple's names are not in the credit line`);
const queue = [...wanted];
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let next = queue.pop(); next; next = queue.pop()) {
    const [path, tagged] = next;
    const html = await (await fetch(`${BASE}${path}`)).text();
    const head = html.slice(0, html.indexOf('</head>'));
    const tags = html.match(TAG) ?? [];
    check(tags.length === (tagged ? 1 : 0), `${path}: ${tags.length} banner tags in the HTML`);
    if (tagged) check(head.includes(`<meta name="apple-itunes-app" content="app-id=${APP_STORE_ID}"/>`), `${path}: the tag is not in <head> as it should be: ${tags[0]}`);
    // /account is the top page too, with the account dialog over it.
    const top = path === '/account' || tops.has(path);
    check(html.includes('data-ui="AppStoreBadge"') === top, `${path}: ${top ? 'no badge' : 'a badge'} in the HTML`);
    const apps = dataIn(html).filter((data) => data['@type'] === 'WebApplication');
    const language = tops.get(path);
    check(apps.length === (language ? 1 : 0), `${path}: the app is described ${apps.length} times in the data for search engines`);
    if (language && apps.length === 1) {
      const [app] = apps;
      check(app.sameAs === APP_STORE_URL, `${path}: the data's sameAs is ${app.sameAs}, not the App Store page`);
      check(app.url === `${SITE_URL}${path}` && (app.inLanguage ?? 'en') === language, `${path}: the data is for ${app.url} in ${app.inLanguage}`);
      check(!('aggregateRating' in app) && !('review' in app), `${path}: the data has a rating or a review`);
    }
    const locale = supports.get(path);
    const credits = html.split(`data-ui="${CREDIT}"`).length - 1;
    check(credits === (locale ? 1 : 0), `${path}: ${credits} credit lines in the HTML`);
    if (locale) check(new RegExp(`<p data-ui="${CREDIT}"[^>]*>([^<]*)</p></article>`).exec(html)?.[1] === MESSAGES[locale]['support.trademarks'], `${path}: its credit line is not the page's last words, in ${locale}`);
  }
}));

// --- In a browser

const asked = (page: Page) => {
  const names: string[] = [];
  page.on('request', (request) => { const { pathname } = new URL(request.url()); if (pathname.startsWith(`/${FOLDER}/`)) names.push(pathname); });
  return names;
};
const banners = (page: Page) => page.locator('meta[name="apple-itunes-app"]').count();

for (const type of [chromium, webkit]) {
  if (ONLY && ONLY !== type.name()) continue;
  const browser = await type.launch();
  const name = type.name();
  for (const locale of LOCALES) {
    const context = await browser.newContext({ locale, viewport: { width: 390, height: 664 } });
    const page = await context.newPage();
    const files = asked(page);
    // The English URL, which moves to the reader's language's.
    await page.goto(`${BASE}/`);
    await page.waitForURL(`${BASE}${localePath('/', locale)}`);
    const link = page.locator(`${BADGE} a`);
    await page.waitForFunction(([lang, words, badge]) => document.documentElement.lang === lang && document.querySelector(`${badge} a`)?.getAttribute('aria-label') === words, [locale, MESSAGES[locale]['appStore.badge'], BADGE] as const);
    check(files.length === 0, `${name} ${locale}: ${files} fetched before it was near the window`);
    const before = await link.boundingBox();
    await page.locator(BADGE).scrollIntoViewIfNeeded();
    const file = `/${FOLDER}/${locale}.svg`;
    await page.waitForFunction((badge) => { const image = document.querySelector<HTMLImageElement>(`${badge} img`); return image?.complete && image.naturalWidth > 0; }, BADGE);
    check(files.length > 0 && files.every((each) => each === file), `${name} ${locale}: fetched ${files}, not ${file} alone`);
    check(await link.getAttribute('href') === APP_STORE_URL && await link.getAttribute('target') === '_blank', `${name} ${locale}: the badge leads to ${await link.getAttribute('href')}`);
    const { box, inside, words, natural } = await page.evaluate((badge) => {
      const image = document.querySelector<HTMLImageElement>(`${badge} img`)!;
      const rect = (element: Element) => { const { left, top, right, bottom, width, height } = element.getBoundingClientRect(); return { left, top, right, bottom, width, height }; };
      const panel = image.closest('[data-ui="Panel"]')!;
      return { box: rect(image), inside: rect(panel), words: rect([...panel.querySelectorAll('p')].at(-1)!), natural: image.naturalWidth / image.naturalHeight };
    }, BADGE);
    check(box.height === 40 && Math.abs(box.width / box.height - natural) < 0.05, `${name} ${locale}: drawn ${box.width} x ${box.height}`);
    check(before?.width === box.width && before.height === box.height, `${name} ${locale}: its place was ${before?.width} x ${before?.height} before it came`);
    const clear = [box.top - words.bottom, box.left - inside.left, inside.right - box.right, inside.bottom - box.bottom];
    check(clear.every((gap) => gap >= box.height / 4), `${name} ${locale}: ${clear.map(Math.round)} px clear above, left, right and below`);
    // A list keeps the tag, a timer has none, and back at the top it is there again.
    if (locale === 'en' || locale === 'ja') {
      check(await banners(page) === 1, `${name} ${locale}: ${await banners(page)} tags on the top page`);
      for (const [href, tags] of [['/pll', 1], ['/solve/cfop', 0]] as const) {
        await page.locator(`[data-ui="LandingPage.entry"][href="${localePath(href, locale)}"]`).click();
        await page.waitForURL(`${BASE}${localePath(href, locale)}`);
        await page.waitForFunction((count) => document.querySelectorAll('meta[name="apple-itunes-app"]').length === count, tags, { timeout: 10_000 }).catch(() => {});
        check(await banners(page) === tags, `${name} ${locale}: ${await banners(page)} tags after a move to ${href}`);
        await page.goBack();
        await page.waitForURL(`${BASE}${localePath('/', locale)}`);
        await page.locator(BADGE).waitFor();
      }
    }
    await context.close();
  }
  // The credit line in the reader's language, also from the English URL, and nothing below it.
  for (const locale of LOCALES) {
    const context = await browser.newContext({ locale, viewport: { width: 390, height: 664 } });
    const page = await context.newPage();
    await page.goto(`${BASE}/support`);
    await page.waitForURL(`${BASE}${localePath('/support', locale)}`);
    await page.waitForFunction((lang) => document.documentElement.lang === lang, locale);
    const line = page.locator(`[data-ui="${CREDIT}"]`);
    await line.filter({ hasText: MESSAGES[locale]['support.trademarks'] }).waitFor({ timeout: 10_000 }).catch(() => problems.push(`${name} ${locale}: no credit line on the support page`));
    if (await line.count() === 1) {
      const below = await line.evaluate((element) => {
        const range = document.createRange();
        range.setStartAfter(element);
        range.setEndAfter(document.querySelector('main')!);
        return range.toString().trim();
      });
      check(below === '' && await line.isVisible(), `${name} ${locale}: after the credit line there is "${below}"`);
    } else check(false, `${name} ${locale}: ${await line.count()} credit lines`);
    await context.close();
  }
  // A wide window has it near at once: still the reader's alone, though the HTML is in English.
  for (const locale of ['de', 'ja'] as const) {
    const context = await browser.newContext({ locale, viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const files = asked(page);
    await page.goto(`${BASE}/`);
    await page.waitForURL(`${BASE}${localePath('/', locale)}`);
    await page.waitForFunction((badge) => (document.querySelector<HTMLImageElement>(`${badge} img`)?.naturalWidth ?? 0) > 0, BADGE);
    check(files.every((each) => each === `/${FOLDER}/${locale}.svg`), `${name} ${locale}: fetched ${files} in a wide window`);
    await context.close();
  }
  // Its picture does not come: its name in its place, still a link.
  const context = await browser.newContext({ locale: 'en', viewport: { width: 390, height: 664 }, serviceWorkers: 'block' });
  await context.route(`**/${FOLDER}/**`, (route) => route.abort());
  const page = await context.newPage();
  await page.goto(`${BASE}/`);
  const height = (await page.locator(BADGE).boundingBox())?.height;
  await page.locator(BADGE).scrollIntoViewIfNeeded();
  const words = page.locator(`${BADGE} a`, { hasText: MESSAGES.en['appStore.badge'] });
  await words.waitFor({ timeout: 10_000 }).catch(() => problems.push(`${name}: nothing in place of a picture that does not come`));
  check(await page.locator(`${BADGE} img`).count() === 0 && (await page.locator(BADGE).boundingBox())?.height === height, `${name}: the place of a missing picture is broken`);
  await browser.close();
}
report(`the banner's tag on ${withBanner} of ${wanted.size} pages, the badge, Apple's credit line and the data for search engines in ${LOCALES.length} languages`);
