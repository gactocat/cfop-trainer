// Run with Node 24, on the apps' web files built with every sign-in on and a stand-in Supabase (as verify-app-sign-in.mts):
//   node --import ./scripts/register-src-alias.mjs scripts/verify-android-words.mts out [a language]
//
// What the Android app alone says (docs/android.md, Its words), in every
// language, with stand-ins for its native side and Supabase: signing in and
// what Google's sheet can answer, an account of Apple's, what stands between a
// phone and its cube, an update, the support page. And Stats under Full Solve with
// its list of solves, in both apps the same: the ways between them are Android's back's too.
//
// - Each of these is said on its screen in the reader's language, and nothing
//   of the screen is cut off or wider than a phone of 320 and 360 px. What Google's
//   sheet ended in is in view without scrolling.
// - Words the iOS app has too are said for Android: no word of the app's
//   own for Android names iOS alone, the App Store or Apple's sign-in as its own.
// - The page shown over an old WebView is Android's, in its own strings: every
//   language has them all, with what is put into them.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { chromium } from 'playwright';
import { LOCALES, type Locale } from '@/i18n/locales';
import { MESSAGES, type MessageKey } from '@/i18n/messages';
import { evaluationFixtures } from './evaluation-solves.mjs';
import { native, type FakeBle, type Platform } from './fakes/app-native.mts';
import { FakeSupabase } from './fakes/supabase.mts';

const [FOLDER = 'out', only] = process.argv.slice(2);
const WIDTHS = [320, 360];
const SUPABASE = 'http://127.0.0.1:54321';
const UPDATES = 'https://cfop.app/app-config.json';
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

// --- The words themselves

const problems: string[] = [];
const androidKeys = (Object.keys(MESSAGES.en) as MessageKey[]).filter((key) => key.endsWith('.android') && key !== 'licenses.group.android' && !key.startsWith('smartCube.bluetoothOff.'));
/** Two are the same in both apps' English; a language may have the same word for both. */
const SAME = new Set<MessageKey>(['smartCube.openSettings.android']);
for (const locale of LOCALES) {
  const says = MESSAGES[locale];
  for (const key of androidKeys) {
    const text = says[key];
    if (!text) { problems.push(`${locale}: no ${key}`); continue; }
    if (locale !== 'en' && text === MESSAGES.en[key]) problems.push(`${locale} ${key} is English: ${text}`);
    if (!SAME.has(key) && text === says[key.replace(/\.android$/, '') as MessageKey]) problems.push(`${locale} ${key} says what the iOS app does: ${text}`);
    if (/App Store|iPhone|iPad|Apple/.test(text) || (/iOS/.test(text) && !/Android/.test(text))) problems.push(`${locale} ${key} speaks of iOS: ${text}`);
  }
}

const FOLDERS: Record<Locale, string> = { en: 'values', de: 'values-de', es: 'values-es', fr: 'values-fr', vi: 'values-vi', th: 'values-th', ja: 'values-ja', 'zh-Hans': 'values-zh-rCN', 'zh-Hant': 'values-zh-rTW' };
const stringsOf = (locale: Locale) => {
  const file = `android/app/src/main/res/${FOLDERS[locale]}/strings.xml`;
  if (!existsSync(file)) return new Map<string, string>();
  return new Map([...readFileSync(file, 'utf8').matchAll(/<string name="(\w+)"[^>]*>([\s\S]*?)<\/string>/g)].map(([, name, text]) => [name, text]));
};
const english = [...stringsOf('en')].filter(([name]) => name.startsWith('old_webview'));
assert.equal(english.length, 3, 'the old WebView\'s page has three strings');
for (const locale of LOCALES) {
  const own = stringsOf(locale);
  for (const [name, text] of english) {
    const said = own.get(name);
    if (!said || (locale !== 'en' && said === text)) problems.push(`${locale}: Android's string ${name} is ${said ? 'English' : 'missing'}`);
    else if (/%1\$d/.test(text) && !(said.includes('%1$d') && said.includes('%2$s'))) problems.push(`${locale}: Android's string ${name} lacks what is put into it`);
    if (said && /(^|[^\\])'/.test(said)) problems.push(`${locale}: Android's string ${name} has a bare ', which Android drops`);
  }
}

// --- On the screens

const files = createServer((request, response) => {
  let file = join(FOLDER, decodeURIComponent(request.url!.split('?')[0]));
  try {
    if (statSync(file).isDirectory()) file = join(file, 'index.html');
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  } catch { response.writeHead(404).end(); }
});
await new Promise<void>((resolve) => { files.listen(0, '127.0.0.1', resolve); });
const BASE = `http://127.0.0.1:${(files.address() as AddressInfo).port}`;

/** The words in `root` that a phone does not show whole: past the window's side, or out of a box that hides what is over. */
function lost(root: Element) {
  const out: string[] = [];
  if (document.documentElement.scrollWidth > innerWidth) out.push(`the page is ${document.documentElement.scrollWidth} px wide`);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent!.trim();
    const parent = node.parentElement!;
    if (!text || !parent.checkVisibility({ visibilityProperty: true }) || parent.closest('.sr-only, [aria-hidden="true"]')) continue;
    // Scrolled sideways by design and opened at the latest weeks: verify-activity-months.mts looks at it.
    if (parent.closest('[data-ui="ActivityGrid"] .overflow-x-auto')) continue;
    // The period over a chart of Stats ends in … where its figures leave it no room (at 320 px, French and Spanish at 360 too),
    // on the site and in both apps since Stats is there. Known, and not the Android app's own.
    if (parent.matches('[data-ui="ProgressChart"] > p > .truncate')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const lines = [...range.getClientRects()].filter(({ width }) => width > 0);
    let cut = lines.some(({ left, right }) => left < -0.5 || right > innerWidth + 0.5);
    for (let at: Element | null = parent; at && !cut; at = at.parentElement) {
      const style = getComputedStyle(at);
      const box = at.getBoundingClientRect();
      // A box that scrolls down shows all in time; one that hides does not, and none scrolls sideways here.
      if (style.overflowX !== 'visible') cut ||= lines.some(({ left, right }) => left < box.left - 1 || right > box.right + 1);
      if (style.overflowY === 'hidden' || style.overflowY === 'clip') cut ||= lines.some(({ bottom }) => bottom > box.bottom + 1.5);
      // A button's words stay in it.
      if (at.matches('button, a[class*="rounded"]')) cut ||= lines.some(({ left, right, top, bottom }) => left < box.left - 0.5 || right > box.right + 0.5 || top < box.top - 1.5 || bottom > box.bottom + 1.5);
      if (style.position === 'fixed') break;
    }
    if (cut) out.push(text.slice(0, 80));
  }
  return out;
}

let looks = 0;
const solves = (evaluationFixtures().cfop as { id: string }[]).slice(0, 24);
const browser = await chromium.launch();

async function language(locale: Locale) {
  const says = MESSAGES[locale];
  const where = (what: string, width?: number) => `${locale}, ${what}${width ? `, ${width} px` : ''}`;
  const server = new FakeSupabase(SUPABASE);
  server.add('apple@example.test', { password: 'long enough', providers: ['apple', 'email'], data: {} });
  const ble: FakeBle = { le: true, locationToScan: false, locationAllowed: false, locationOn: true, allowed: true, on: true };
  let config = '{}';
  let sheet: { refused: true; code: string | null } = { refused: true, code: 'canceled' };
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, locale, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  context.setDefaultTimeout(10_000);
  await context.exposeFunction('sheet', () => sheet);
  await context.route((url) => !url.href.startsWith(BASE), async (route) => {
    const request = route.request();
    if (request.url() === UPDATES) return route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: config });
    if (!request.url().startsWith(SUPABASE)) return route.abort();
    return route.fulfill(await server.answer({ method: request.method(), url: request.url(), headers: { ...request.headers(), origin: 'https://localhost' }, body: request.postData() ?? '' }));
  });
  await context.addInitScript(native, { platform: 'android' as Platform, ble });
  const page = await context.newPage();
  page.on('pageerror', (error) => { problems.push(`${where('an error of the page')}: ${error.message}`); });

  /** `words` are said in `root`, and all of it is whole at both widths. */
  const look = async (what: string, root: string, words: string) => {
    const said = page.locator(root).getByText(words).first();
    try { await said.waitFor(); } catch { problems.push(`${where(what)}: not said: ${words}`); return; }
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 740 });
      await page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); }));
      for (const text of await page.locator(root).first().evaluate(lost)) problems.push(`${where(what, width)}: cut off: ${text}`);
      looks++;
    }
  };
  const open = async (path: string) => {
    await page.goto(`${BASE}${path}`);
    await page.waitForFunction((lang) => document.documentElement.lang === lang, locale);
  };

  // Stats as Full Solve opens it, and every solve behind it, for a guest: these solves in place of what is kept.
  const keep = (kept: { id: string }[]) => page.evaluate((records) => new Promise<void>((done, fail) => {
    const request = indexedDB.open('cfop-solves', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('solves', { keyPath: 'id' }).createIndex('event', ['event', 'recordedAt']);
    request.onerror = () => fail(request.error);
    request.onsuccess = () => {
      const tx = request.result.transaction('solves', 'readwrite');
      tx.objectStore('solves').clear();
      for (const record of records) tx.objectStore('solves').put(record);
      tx.oncomplete = () => { request.result.close(); done(); };
      tx.onerror = () => fail(tx.error);
    };
  }), kept);
  await open('/support/');
  await keep(solves);
  const all = says['stats.list.all'].replace('{count}', String(solves.length));
  await open('/solve/cfop/stats/');
  await look('Stats', '[data-ui="StatsPage"]', all);
  await look('Stats\' header', '[data-ui="AppHeader"]', says['stats.title']);
  await page.locator('[data-ui="StatsSolves.all"]').click();
  await page.locator('[data-ui="SolveRecords"] [data-ui="SolveRow"]').first().waitFor();
  await look('every solve', '[data-ui="SolveRecords"]', says['solve.records.sortDate']);
  await keep([]);

  // Signing in, and what Google's sheet can answer.
  const ACCOUNT = '[data-ui="AccountPanel"]';
  await open('/account/');
  await page.locator('#account-email').waitFor();
  await look('signing in', ACCOUNT, says['account.appleElsewhere'].replace('{reset}', says['account.reset']));
  for (const [code, key] of [['canceled', 'account.googleClosed'], ['no-account', 'account.googleNoAccount'], ['unavailable', 'account.googleUnavailable'], [null, 'account.providerFailed.android']] as const) {
    sheet = { refused: true, code };
    await page.locator(`${ACCOUNT} button[data-provider="google"]`).click();
    // Google's sheet closes over the form's top: the words come into view by themselves.
    const words = page.locator(ACCOUNT).getByText(says[key]).first();
    await words.waitFor();
    const below = await words.evaluate((element) => {
      let end = innerHeight;
      for (let at = element.parentElement; at; at = at.parentElement) if (getComputedStyle(at).overflowY !== 'visible') end = Math.min(end, at.getBoundingClientRect().bottom);
      return element.getBoundingClientRect().bottom - end;
    });
    if (below > 1) problems.push(`${where(key)}: ${Math.round(below)} px of it below what is seen`);
    await look(key, ACCOUNT, says[key]);
    await page.setViewportSize({ width: 320, height: 640 });
  }
  // An account of Apple's, to be deleted on the website.
  await page.locator('#account-email').fill('apple@example.test');
  await page.locator('#account-password').fill('long enough');
  await page.locator(`${ACCOUNT} form button`).last().click();
  await page.locator(ACCOUNT).waitFor({ state: 'detached' });
  await open('/account/');
  await page.locator(ACCOUNT).getByRole('button', { name: says['account.delete'], exact: true }).click();
  await look('deleting an account of Apple\'s', ACCOUNT, says['account.deleteOnWebsite']);

  // What stands between the phone and its cube.
  const CUBE = '[data-ui="SmartCubePanel"]';
  const problem = async (state: Partial<FakeBle>, key: MessageKey, press?: MessageKey) => {
    await open('/solve/cross/');
    await page.evaluate((next) => { const w = window as unknown as { ble: FakeBle }; w.ble = { ...w.ble, ...next }; }, state);
    await page.locator('[data-ui="CubeConnection"]').first().click();
    await page.locator(CUBE).waitFor();
    if (press) await page.locator(CUBE).getByRole('button', { name: says[press], exact: true }).click();
    await look(key, CUBE, says[key]);
  };
  await problem({ le: false }, 'smartCube.problem.bluetoothMissing');
  await problem({ on: false }, 'smartCube.problem.bluetoothOff.android');
  await problem({ allowed: false }, 'smartCube.problem.bluetoothDenied.android');
  await problem({ locationToScan: true }, 'smartCube.problem.locationNeeded');
  await problem({ locationToScan: true, allowed: false }, 'smartCube.problem.locationDenied', 'smartCube.continue');
  await problem({ locationToScan: true, locationAllowed: true, locationOn: false }, 'smartCube.problem.locationOff');
  await problem({}, 'smartCube.status.scanning');

  // The support page, which both apps have.
  await open('/support/');
  for (const key of ['support.intro.android', 'support.practice.body.android', 'support.sync.body.android', 'support.email.body.android'] as const) await look(key, '[data-ui="PublicPage"]', says[key]);
  const support = await page.locator('[data-ui="PublicPage"]').innerText();
  for (const key of ['support.intro', 'support.practice.body', 'support.sync.body', 'support.email.body'] as const) if (support.includes(says[key])) problems.push(`${where('the support page')}: says the iOS app's ${key}`);

  // An update, wished for and needed.
  config = JSON.stringify({ android: { minimumVersion: '1.0', latestVersion: '1.1' } });
  await open('/');
  await look('an update is out', 'dialog[open]', says['update.available.body.android'].replace('{version}', '1.1'));
  config = JSON.stringify({ android: { minimumVersion: '1.1', latestVersion: '1.1' } });
  await open('/');
  await look('an update is needed', '[data-ui="AppUpdate.required"]', says['update.required.body.android']);
  await context.close();
}

try {
  const left = LOCALES.filter((locale) => !only || locale === only);
  await Promise.all([0, 1, 2].map(async () => {
    for (let locale = left.shift(); locale; locale = left.shift()) await language(locale);
  }));
} finally {
  await browser.close();
  files.close();
}
assert.deepEqual(problems, [], 'the Android app\'s words');
console.log(`ok: ${androidKeys.length} texts of the Android app's own in ${LOCALES.length} languages; ${looks} looks at its screens at ${WIDTHS.join(' and ')} px, all whole`);
