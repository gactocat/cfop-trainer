// Run with Node 24, against a running app (npm run build && npm start):
// node --import ./scripts/register-src-alias.mjs scripts/verify-locale-pages.mts [base URL, default http://localhost:3000] [--browser=webkit]
//
// The public pages' copies in the languages with pages of their own
// (PATH_LOCALES: /de, /es, /fr, /vi, /th, /ja, /zh-hans, /zh-hant; lib/locale-path.ts, docs/i18n.md). Plain
// requests: each is served in its language in its HTML (title, description,
// Content-Language, the page's words, a list's intro) with itself as canonical, and a page and
// its copies all name each other (hreflang, x-default the English one); the
// sitemap lists them all; pages of someone's own data have no copy, but a
// solve's records (noindex, unlisted), which keep the solve behind them. In a
// browser, for each language: the URL follows the language shown (its browser
// moves to its copy, one chosen in the settings moves there or out of it),
// links stay in it, and a browser in another language is offered its own
// once. A browser in Traditional Chinese, or a language the app lacks, stays on
// the English URL in English and is offered English elsewhere. In WebKit,
// Japanese fills its lines (docs/i18n.md, Where Japanese wraps). Before all that,
// without the app: no case's caption names a colour, in any language.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { caseCaption } from '@/i18n/case-captions';
import { LOCALE_OFFER_WORDS, LOCALES, type Locale } from '@/i18n/locales';
import { MESSAGES } from '@/i18n/messages';
import { PAGE_WORDS } from '@/i18n/page-words';
import { PATH_LOCALES, PATH_SEGMENTS, type PathLocale } from '@/i18n/path-locales';
import { localePath, UNLISTED_LOCALE_PATHS } from '@/lib/locale-path';
import { indexedPaths } from '@/lib/site-pages';
import { SOLVE_STATS_PATH } from '@/lib/solve/solve-pages';
import { F2L_IDS } from '@/types/f2l';
import { OLL_IDS } from '@/types/oll';
import { PLL_IDS } from '@/types/pll';
import { expectWorkingBrowser } from './browser-state.mts';
import { timeSolve } from './timer-keys.mts';

const args = process.argv.slice(2);
const BASE = (args.find((arg) => !arg.startsWith('--')) ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const engine = args.includes('--browser=webkit') ? webkit : chromium;
const SITE = 'https://cfop.app';
const LANGUAGES = ['en', ...PATH_LOCALES] as const;
/** What a title and a description in each language have and no other's do. */
const OWN: Record<PathLocale, RegExp> = {
  de: /\b(?:Algorithmen|Timer für|Zauberwürfel|Fälle|Übe|Datenschutz|Hilfe|deine[mrn]?|und|zu)\b/,
  es: /\b(?:algoritmos|cronómetro|casos|política|soporte|guarda|preguntas)\b/i,
  'zh-Hans': /计时器|随机|练习|情况|隐私|设备|开发者/,
  'zh-Hant': /計時器|隨機|練習|隱私|裝置|開發者/,
  ja: /[\u3040-\u30ff]/,
  vi: /[ăđơưạảấầậắằẵếềểệịọốồổộớờởợụủứừửữựỹ]/i,
  th: /[\u0e00-\u0e7f]/,
  fr: /\b(?:algorithmes|chronomètre|cas|les|des|votre|et|politique|assistance)\b/i,
};
/** A title's own words where the description's do not do: "PLL 公式" is the same in both Chinese languages, German joins its words. */
const OWN_TITLE: Partial<Record<PathLocale, RegExp>> = { de: /-(?:Algorithmen|Timer)\b|Datenschutz|Hilfe/, 'zh-Hans': /公式|计时器|隐私|支持/, 'zh-Hant': /公式|計時器|隱私|支援/ };
const TAG: Record<PathLocale, string> = { de: 'de-AT', es: 'es-MX', fr: 'fr-FR', vi: 'vi-VN', th: 'th-TH', ja: 'ja-JP', 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-TW' };
const url = (path: string) => `${SITE}${path === '/' ? '' : path}`;
const unescape = (text: string) => text.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');

/** A cube's colours, and the word colour, in each language. */
const COLOURS: Record<Locale, RegExp> = {
  en: /\b(?:colou?r|white|yellow|red|orange|blue|green|black)/i,
  ja: /[色白黄赤橙青緑黒]|オレンジ/,
  de: /(?<!\p{L})(?:farbe|weiß|gelb|rot(?!i)|orange|blau|grün|schwarz)/iu,
  es: /(?<!\p{L})(?:color|blanc|amarill|roj|naranja|azul|verde|negr)/iu,
  'zh-Hans': /[色白黄红橙蓝绿黑]/,
  'zh-Hant': /[色白黃紅橘橙藍綠黑]/,
  vi: /(?<!\p{L})(?:màu|trắng|vàng|đỏ|cam|xanh|đen)(?!\p{L})/iu,
  th: /สี(?!่)|ขาว|เหลือง|แดง|ส้ม|น้ำเงิน|ฟ้า|เขียว|ดำ/,
  fr: /(?<!\p{L})(?:couleur|blanc|jaune|rouge|orange|bleu|vert|noir)/iu,
};
for (const [practice, ids] of [['pll', PLL_IDS], ['oll', OLL_IDS], ['f2l', F2L_IDS]] as const) {
  for (const id of ids) for (const locale of LOCALES) {
    const caption = caseCaption(practice, id, locale);
    assert.ok(caption && !COLOURS[locale].test(caption), `${practice} ${id} ${locale}: a caption names a colour: ${caption}`);
  }
}

/** The words searches use that a list's intro says once, in its HTML. */
const SEARCHED: Partial<Record<Locale, string>> = { ja: '一覧', de: 'Zauberwürfel', fr: "Rubik's Cube", th: 'รูบิค' };

const problems: string[] = [];
const paths = indexedPaths();
const titles = new Map<string, string>();
async function check(path: string, locale: (typeof LANGUAGES)[number]) {
  const page = localePath(path, locale);
  const response = await fetch(`${BASE}${page}`);
  if (response.status !== 200) { problems.push(`${page}: ${response.status}`); return; }
  const html = await response.text();
  const head = html.slice(0, html.indexOf('</head>'));
  if (!head.includes(`<link rel="canonical" href="${url(page)}"/>`)) problems.push(`${page}: canonical is not itself`);
  const alternates = [...LANGUAGES.map((language) => [language, localePath(path, language)]), ['x-default', path]]
    .map(([language, copy]) => `<link rel="alternate" hrefLang="${language}" href="${url(copy)}"/>`);
  if (head.match(/<link rel="alternate" hrefLang/g)?.length !== alternates.length) problems.push(`${page}: not ${alternates.length} hreflang`);
  for (const alternate of alternates) if (!head.includes(alternate)) problems.push(`${page}: no ${alternate}`);
  const title = unescape(/<title>([^<]*)<\/title>/.exec(head)?.[1] ?? '');
  const description = unescape(/<meta name="description" content="([^"]*)"/.exec(head)?.[1] ?? '');
  if (!/^[^|]+ \| CFOP Trainer$/.test(title) && !(path === '/' && title === 'CFOP Trainer')) problems.push(`${page}: title "${title}"`);
  if (!description || description.length > 260) problems.push(`${page}: description of ${description.length}`);
  if (path !== '/') {
    // The two Chinese languages may write one title for the same page.
    const other = titles.get(title);
    if (other && other.replace('/zh-hant/', '/zh-hans/') !== page.replace('/zh-hant/', '/zh-hans/')) problems.push(`${page}: the title of ${other}`);
    titles.set(title, page);
  }
  if (!head.includes(`<meta property="og:locale" content="${PAGE_WORDS[locale].ogLocale}"/>`)) problems.push(`${page}: og:locale`);
  const [, list, id] = /^\/(pll|oll|f2l)\/(.+)$/.exec(path) ?? [];
  if (list) {
    const caption = caseCaption(list as 'pll', decodeURIComponent(id), locale);
    if (!caption || !unescape(html).includes(`>${caption}</p>`)) problems.push(`${page}: its caption is not in its HTML`);
  }
  const listed = /^\/(pll|oll|f2l)$/.exec(path)?.[1] as 'pll' | 'oll' | 'f2l' | undefined;
  if (listed) {
    const intro = MESSAGES[locale][`list.intro.${listed}`];
    const searched = SEARCHED[locale];
    if (!unescape(html).includes(`>${intro}</p>`)) problems.push(`${page}: its intro is not in its HTML`);
    if (searched && intro.split(searched).length !== 2) problems.push(`${page}: its intro does not say "${searched}" once`);
  }
  if (locale === 'en') {
    for (const [language, own] of Object.entries(OWN)) if (own.test(title + description)) problems.push(`${page}: ${language} in the English page's title or description`);
    return;
  }
  if (response.headers.get('content-language') !== locale) problems.push(`${page}: no Content-Language: ${locale}`);
  if (!head.includes(`<meta http-equiv="content-language" content="${locale}"/>`)) problems.push(`${page}: no content-language meta`);
  if (!OWN[locale].test(description)) problems.push(`${page}: the description is not in ${locale}`);
  if (path !== '/' && !(OWN_TITLE[locale] ?? OWN[locale]).test(title)) problems.push(`${page}: the title is not in ${locale}`);
}
const pages = paths.flatMap((path) => LANGUAGES.map((locale) => [path, locale] as const));
await Promise.all(Array.from({ length: 8 }, async () => { for (let next = pages.pop(); next; next = pages.pop()) await check(...next); }));

for (const locale of PATH_LOCALES) {
  for (const path of ['/stats', '/account', '/pll/random', '/pll/T/times', '/pll/T/practice', '/s', '/pll/X', '/solve/oh']) {
    const { status } = await fetch(`${BASE}/${PATH_SEGMENTS[locale]}${path}`);
    if (status !== 404) problems.push(`/${PATH_SEGMENTS[locale]}${path}: ${status}, not 404`);
  }
  // A solve's records and Stats under Full Solve have a copy, so the solve stays behind them, but unlisted.
  for (const path of UNLISTED_LOCALE_PATHS) {
    const page = localePath(path, locale);
    const response = await fetch(`${BASE}${page}`);
    if (response.status !== 200) { problems.push(`${page}: ${response.status}`); continue; }
    const head = (await response.text()).split('</head>')[0];
    if (!head.includes('<meta name="robots" content="noindex, follow"/>')) problems.push(`${page}: not noindex`);
    if (head.includes('hrefLang')) problems.push(`${page}: hreflang on an unlisted page`);
    // Stats under the solve is Stats, which has one URL.
    const canonical = path === SOLVE_STATS_PATH ? '/stats' : page;
    if (!head.includes(`<link rel="canonical" href="${url(canonical)}"/>`)) problems.push(`${page}: canonical is not ${canonical}`);
  }
}
// A Mac's disk takes /zh-Hans for /zh-hans (and /JA for /ja); Vercel's and CI's do not.
const cased = process.platform === 'darwin' ? [] : ['/zh-Hans', '/zh-Hans/pll', '/zh-Hant'];
for (const path of ['/xx', '/xx/pll', '/zh', '/zh/pll', '/zh-tw', '/zh-tw/pll', '/en', ...cased]) {
  const { status } = await fetch(`${BASE}${path}`);
  if (status !== 404) problems.push(`${path}: ${status}, not 404`);
}
const sitemap = await (await fetch(`${BASE}/sitemap.xml`)).text();
const locs = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map(([, loc]) => loc);
assert.equal(new Set(locs).size, locs.length, 'the sitemap lists a page twice');
assert.deepEqual(new Set(locs), new Set(paths.flatMap((path) => LANGUAGES.map((locale) => url(localePath(path, locale))))), 'the sitemap lists each page in each language');
assert.equal([...sitemap.matchAll(/<xhtml:link rel="alternate"/g)].length, locs.length * (LANGUAGES.length + 1), 'the sitemap names each page\'s alternates');
assert.deepEqual(problems.slice(0, 20), [], `${problems.length} problems with the pages in ${LANGUAGES.join(', ')}`);
console.log(`ok: ${paths.length} pages in ${LANGUAGES.join(', ')}, ${locs.length} in the sitemap`);

async function open(browser: Browser, locale: string, path: string, chosen?: string): Promise<Page> {
  const context = await browser.newContext({ locale, viewport: { width: 1000, height: 800 }, serviceWorkers: 'block' });
  if (chosen) await context.addInitScript((value) => { if (!localStorage.getItem('pll-app:locale:v1')) localStorage.setItem('pll-app:locale:v1', value); }, chosen);
  const page = await context.newPage();
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
  return page;
}
const offer = (page: Page) => page.locator('[data-ui="LocaleOffer"] button').first();
const offered = (page: Page) => page.locator('[data-ui="LocaleOffer"]').isVisible();
const heading = (page: Page) => page.locator('main h1').first().textContent();
const lang = (page: Page) => page.evaluate(() => document.documentElement.lang);
const at = (page: Page) => new URL(page.url()).pathname;
const mark = (page: Page) => page.evaluate(() => { (window as unknown as { __clientMove: boolean }).__clientMove = true; });
const marked = (page: Page) => page.evaluate(() => (window as unknown as { __clientMove?: boolean }).__clientMove === true);
const listHeading = (locale: keyof typeof MESSAGES) => MESSAGES[locale]['pll.grid.title'];

async function language(browser: Browser, locale: PathLocale) {
  const own = `/${PATH_SEGMENTS[locale]}`;
  // Nothing chosen, a browser in the language: an English URL moves to its copy, in place.
  let page = await open(browser, TAG[locale], '/pll');
  await page.waitForURL(`${BASE}${own}/pll`);
  assert.equal(await lang(page), locale);
  assert.equal(await heading(page), listHeading(locale));
  assert.equal(await offered(page), false, `a ${locale} browser is offered another language`);
  // Its links stay in the language.
  await mark(page);
  await page.locator(`a[href="${own}/pll/T"]`).first().click();
  await page.waitForURL(`${BASE}${own}/pll/T`);
  assert.ok(await marked(page), `a link under ${own} loaded the page again`);
  await page.context().close();

  // Nothing chosen, an English browser: the copy stays in its language.
  page = await open(browser, 'en-US', `${own}/pll`);
  await page.waitForTimeout(500);
  assert.equal(at(page), `${own}/pll`);
  assert.equal(await heading(page), listHeading(locale));
  assert.equal(await offer(page).textContent(), 'View in English');
  // The offer chooses English, as the settings do, and leads to the English page.
  await offer(page).click();
  await page.waitForURL(`${BASE}/pll`);
  assert.equal(await heading(page), listHeading('en'));
  assert.equal(await page.evaluate(() => localStorage.getItem('pll-app:locale:v1')), 'en');
  // Chosen, so the copy leads back to English.
  await page.goto(`${BASE}${own}/oll`, { waitUntil: 'networkidle' });
  await page.waitForURL(`${BASE}/oll`);
  await page.context().close();

  // A browser in the language on another language's copy: offered its own, which leads to its own copy.
  const other = PATH_SEGMENTS[PATH_LOCALES[(PATH_LOCALES.indexOf(locale) + 1) % PATH_LOCALES.length]];
  page = await open(browser, TAG[locale], `/${other}/pll/T`);
  assert.equal(await offer(page).textContent(), LOCALE_OFFER_WORDS[locale].viewIn);
  assert.equal(at(page), `/${other}/pll/T`);
  await offer(page).click();
  await page.waitForURL(`${BASE}${own}/pll/T`);
  assert.equal(await offered(page), false, 'still offered once chosen');
  await page.context().close();

  // The offer closed, it stays closed in this browser.
  page = await open(browser, TAG[locale], `/${other}/pll/T`);
  await page.locator('[data-ui="LocaleOffer"] button[aria-label]').click();
  assert.equal(await offered(page), false, 'the offer did not close');
  await page.reload({ waitUntil: 'networkidle' });
  assert.equal(await offered(page), false, 'the closed offer came back');
  assert.equal(at(page), `/${other}/pll/T`);
  await page.context().close();

  // The language chosen in an English browser: the English URL and another language's move to its copy.
  page = await open(browser, 'en-US', '/solve/cfop', locale);
  await page.waitForURL(`${BASE}${own}/solve/cfop`);
  assert.equal(await offered(page), false, 'offered though a language is chosen');
  await page.goto(`${BASE}/${other}/f2l`, { waitUntil: 'networkidle' });
  await page.waitForURL(`${BASE}${own}/f2l`);
  await page.context().close();

  // A solve stays behind the page its header's button opens (KeptScreen): timed with the keyboard,
  // its result is there again on the way back. Full Solve's is Stats, the others' their records.
  for (const [mode, under] of [['cfop', 'stats'], ['cross', 'records']] as const) {
    const solve = `${own}/solve/${mode}`;
    page = await open(browser, TAG[locale], solve);
    await mark(page);
    await timeSolve(page);
    // The shortest crosses are worked out after the result shows: the same words only once they are here.
    if (mode === 'cross') await page.locator('[data-ui="OptimalCross"][aria-busy="false"]').waitFor();
    const result = await page.locator('main').innerText();
    await page.locator('#header-actions [data-ui="HeaderPageLink"][href]').click();
    const front = page.locator('[data-ui="StatsPage"], [data-ui="SolveRecords"]');
    await front.waitFor();
    const there = at(page);
    await page.goBack();
    await page.waitForURL(`${BASE}${solve}`);
    // The URL is there a moment before its page is.
    await front.waitFor({ state: 'hidden' });
    await page.locator('main').filter({ hasText: /\S/ }).waitFor();
    assert.ok(await marked(page), `${solve}: ${under} loaded the page again`);
    assert.equal(await page.locator('main').innerText(), result, `${solve}: the solve was not kept behind its ${under}`);
    assert.equal(there, `${solve}/${under}`);
    if (mode === 'cfop') await page.context().close();
  }
  await page.context().close();
}

/** The move to the copy never costs the page: a solve begun while it is on its way goes on, whether it is answered or fails. */
async function solveBegun(browser: Browser, how: 'answered' | 'failed') {
  const context = await browser.newContext({ locale: TAG.es, serviceWorkers: 'block' });
  const page = await context.newPage();
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  let asked = () => {};
  const moving = new Promise<void>((resolve) => { asked = resolve; });
  await context.route((to) => to.pathname === '/es/solve/cfop' && to.searchParams.has('_rsc'), async (route) => {
    asked();
    await held;
    await (how === 'failed' ? route.abort() : route.continue());
  });
  await page.goto(`${BASE}/solve/cfop`);
  await moving;
  await mark(page);
  const timing = () => page.evaluate(() => document.documentElement.hasAttribute('data-timer-focus'));
  // Before the scramble has come there is nothing to time.
  await page.waitForFunction(() => (document.querySelector('[data-ui="ScrambleMoves"]')?.textContent?.match(/[RLUDFB]/g)?.length ?? 0) >= 5);
  // The first press may only start the inspection.
  for (let attempt = 0; attempt < 3 && !await timing(); attempt++) {
    await page.keyboard.down('Space');
    await page.waitForTimeout(900);
    await page.keyboard.up('Space');
    await page.waitForTimeout(300);
  }
  assert.ok(await timing(), 'the solve did not begin');
  release();
  await page.waitForTimeout(1500);
  assert.ok(await marked(page), `the move ${how}: the page was loaded again during a solve`);
  assert.ok(await timing(), `the move ${how}: the solve was lost`);
  assert.equal(at(page), '/solve/cfop');
  await context.close();
}

/** Opened without a connection, a page the service worker has stays, in the language chosen. */
async function opensOffline(browser: Browser) {
  const context = await browser.newContext({ locale: TAG.es });
  const page = await context.newPage();
  await page.goto(`${BASE}/pll`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.goto(`${BASE}/pll`, { waitUntil: 'networkidle' });
  await context.setOffline(true);
  await page.goto(`${BASE}/pll`);
  await page.waitForFunction(() => document.documentElement.lang === 'es');
  // Its words come after that. Then it has the time to move.
  await page.locator('main h1', { hasText: listHeading('es') }).first().waitFor();
  await page.waitForTimeout(1500);
  assert.equal(at(page), '/pll', 'moved without a connection');
  assert.equal(await heading(page), listHeading('es'), 'another page in its place without a connection');
  await context.close();
}

/** The moves people make every day load no document again, and only a page about to move asks for its copy. */
async function ordinaryMoves(browser: Browser, locale: PathLocale) {
  const own = `/${PATH_SEGMENTS[locale]}`;
  const watch = (page: Page) => {
    const seen = { documents: 0, asked: [] as string[] };
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) seen.documents++;
      if (request.method() === 'HEAD') seen.asked.push(new URL(request.url()).pathname);
    });
    return seen;
  };
  // The first visit on an English URL: one document, its copy asked for once.
  let context = await browser.newContext({ locale: TAG[locale], viewport: { width: 1000, height: 800 }, serviceWorkers: 'block' });
  let page = await context.newPage();
  let seen = watch(page);
  await page.goto(`${BASE}/pll`, { waitUntil: 'networkidle' });
  await page.waitForURL(`${BASE}${own}/pll`);
  assert.deepEqual(seen, { documents: 1, asked: [`${own}/pll`] }, `${locale}: the first visit`);
  // A link, back and forward: already in the language, so nothing is asked for.
  await page.locator(`a[href="${own}/pll/T"]`).first().click();
  await page.waitForURL(`${BASE}${own}/pll/T`);
  await page.goBack();
  await page.waitForURL(`${BASE}${own}/pll`);
  await page.waitForFunction((text) => document.querySelector('main h1')?.textContent === text, listHeading(locale));
  await page.goForward();
  await page.waitForURL(`${BASE}${own}/pll/T`);
  await page.waitForTimeout(500);
  assert.deepEqual(seen, { documents: 1, asked: [`${own}/pll`] }, `${locale}: a link, back and forward`);
  await context.close();

  // A copy opened by its own URL, and an English page read in English, ask for nothing.
  for (const [tag, path] of [[TAG[locale], `${own}/pll`], ['en-US', '/pll']]) {
    context = await browser.newContext({ locale: tag, serviceWorkers: 'block' });
    page = await context.newPage();
    seen = watch(page);
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    assert.deepEqual(seen, { documents: 1, asked: [] }, `${tag} on ${path}`);
    assert.equal(at(page), path);
    await context.close();
  }

  // The copy answers too late: the page stays, in the language, and its links lead to the copies.
  context = await browser.newContext({ locale: TAG[locale], viewport: { width: 1000, height: 800 }, serviceWorkers: 'block' });
  page = await context.newPage();
  seen = watch(page);
  await context.route((to) => to.pathname === `${own}/pll` && !to.search, async (route) => {
    if (route.request().method() === 'HEAD') await new Promise((resolve) => setTimeout(resolve, 4000));
    await route.continue().catch(() => { /* Given up by the page. */ });
  });
  await page.goto(`${BASE}/pll`);
  await page.waitForFunction((value) => document.documentElement.lang === value, locale);
  await page.waitForTimeout(5000);
  assert.equal(at(page), '/pll', `${locale}: moved long after the page opened`);
  assert.equal(await heading(page), listHeading(locale));
  await page.locator(`a[href="${own}/pll/T"]`).first().click();
  await page.waitForURL(`${BASE}${own}/pll/T`);
  assert.equal(seen.documents, 1, `${locale}: a slow answer loaded the page again`);
  await context.close();
}

const browser = await engine.launch();
await expectWorkingBrowser(browser);
try {
  // Side by side, each in contexts of its own, as CI has little time to spare;
  // a few at a time, as more on a busy machine make a move outlast its wait.
  const checks: (() => Promise<void>)[] = PATH_LOCALES.map((locale) => () => language(browser, locale));
  checks.push(...PATH_LOCALES.map((locale) => () => ordinaryMoves(browser, locale)));
  checks.push(() => solveBegun(browser, 'answered'), () => solveBegun(browser, 'failed'));
  // Playwright gives only Chromium's contexts service workers.
  if (engine === chromium) checks.push(() => opensOffline(browser));

  // A language the app lacks: the English URL, in English, is not left, and no
  // copy is offered there; on another language's copy English is.
  checks.push(...['it-IT'].map((tag) => async () => {
    const page = await open(browser, tag, '/pll');
    await page.waitForTimeout(500);
    assert.equal(at(page), '/pll', `${tag} left the English URL`);
    assert.equal(await heading(page), listHeading('en'), tag);
    assert.equal(await lang(page), 'en', tag);
    assert.equal(await offered(page), false, `${tag} is offered another language on the English page`);
    for (const copy of ['/zh-hans/pll', '/vi/pll']) {
      await page.goto(`${BASE}${copy}`, { waitUntil: 'networkidle' });
      assert.equal(at(page), copy);
      assert.equal(await offer(page).textContent(), 'View in English', tag);
    }
    await page.context().close();
  }));
  // Each Chinese by each tag a browser gives it: led to its own copy, and on the other's offered its own.
  const chinese = [...['zh', 'zh-SG', 'zh-Hans-CN', 'zh-Hans-HK'].map((tag) => [tag, 'zh-Hans', '/zh-hant']), ...['zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant', 'zh-Hant-TW'].map((tag) => [tag, 'zh-Hant', '/zh-hans'])] as [string, 'zh-Hans' | 'zh-Hant', string][];
  checks.push(...chinese.map(([tag, locale, other]) => async () => {
    const page = await open(browser, tag, '/pll');
    await page.waitForURL(`${BASE}/${PATH_SEGMENTS[locale]}/pll`);
    assert.equal(await lang(page), locale, tag);
    await page.goto(`${BASE}${other}/pll`, { waitUntil: 'networkidle' });
    assert.equal(at(page), `${other}/pll`);
    assert.equal(await offer(page).textContent(), LOCALE_OFFER_WORDS[locale].viewIn, tag);
    await page.context().close();
  }));
  await Promise.all(Array.from({ length: 4 }, async () => { for (let next = checks.shift(); next; next = checks.shift()) await next(); }));

  // The settings' Language on the top page: each language's copy, and back.
  const page = await open(browser, 'ja-JP', '/ja');
  await mark(page);
  for (const locale of ['en', ...PATH_LOCALES, 'en', 'ja'] as const) {
    await page.locator('[data-ui="Select"] select').first().selectOption(locale);
    await page.waitForURL(`${BASE}${localePath('/', locale)}`);
    await page.waitForFunction((value) => document.documentElement.lang === value, locale);
  }
  assert.ok(await marked(page), 'a language chosen loaded the page again');
  await page.context().close();
} finally {
  await browser.close();
}
console.log('ok: the URL follows the language shown');

/** The lines of a page's Japanese sentences that end though what comes next would fit. */
function shortLines(): string[] {
  const short: string[] = [];
  const range = document.createRange();
  for (const sentence of document.querySelectorAll('[data-ui="PageIntro"] p, [data-ui="CaseDetail.summary"]')) {
    const node = sentence.firstChild as Text;
    const box = (text: Node, from: number, to: number) => { range.setStart(text, from); range.setEnd(text, to); return range.getBoundingClientRect(); };
    const style = getComputedStyle(sentence);
    const room = sentence.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const starts = [0];
    for (let i = 1; i < node.data.length; i++) if (box(node, i, i + 1).top > box(node, i - 1, i).top + 8) starts.push(i);
    // Measured unwrapped: the space a line ends at has no width there, but would if the line went on.
    const whole = sentence.cloneNode(true) as HTMLElement;
    whole.style.cssText = 'position: absolute; white-space: nowrap; max-width: none; width: max-content';
    sentence.after(whole);
    starts.slice(1).forEach((next, line) => {
      // What cannot be parted from the next line's first letter: the rest of a Latin word, and what may not start a line.
      const { length } = /^(?:[A-Za-z0-9]+|.)[、。・：」）)ーぁぃぅぇぉっゃゅょァィゥェォッャュョ]*/.exec(node.data.slice(next))![0];
      if (box(whole.firstChild!, starts[line], next + length).width < room - 1) short.push(node.data.slice(starts[line], next));
    });
    whole.remove();
  }
  return short;
}
const safari = await webkit.launch();
await expectWorkingBrowser(safari);
try {
  const page = await safari.newPage({ locale: 'ja-JP' });
  for (const path of ['/ja', '/ja/f2l/F2L-35']) {
    await page.goto(`${BASE}${path}`);
    for (const width of [320, 382, 669]) {
      await page.setViewportSize({ width, height: 819 });
      assert.deepEqual(await page.evaluate(shortLines), [], `${path} at ${width}: lines end early`);
    }
  }
} finally {
  await safari.close();
}
console.log('ok: Japanese fills its lines');
