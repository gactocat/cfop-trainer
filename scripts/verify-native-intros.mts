// Run with Node 24, on the iOS app's web files (npm run build:ios:web):
// node --import ./scripts/register-src-alias.mjs scripts/verify-native-intros.mts [folder, default out]
//
// The cube's trademark is allowed on the website only. In the app, the three
// lists' intros (PageIntro) never say it, in any language; that the website's
// French and Thai ones do is checked by verify-locale-pages.mts.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { chromium } from 'playwright';
import { LOCALES } from '@/i18n/locales';
import { MESSAGES } from '@/i18n/messages';

const ROOT = process.argv[2] ?? 'out';
const TRADEMARK = /rubik|ルービック|鲁比克|魯比克|รูบิ[คก]/i;
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

const files = createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? '/', 'http://localhost');
  const file = join(ROOT, extname(pathname) ? pathname : join(pathname, 'index.html'));
  try {
    const body = await readFile(file);
    response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch { response.writeHead(404).end(); }
});
await new Promise<void>((ready) => { files.listen(0, '127.0.0.1', ready); });
const base = `http://127.0.0.1:${(files.address() as AddressInfo).port}`;

const browser = await chromium.launch();
const named: string[] = [];
const words = new Set<string>();
for (const locale of LOCALES) {
  const context = await browser.newContext({ locale });
  const page = await context.newPage();
  for (const list of ['pll', 'oll', 'f2l'] as const) {
    await page.goto(`${base}/${list}/`);
    // The page is in English until the app shows the reader's language.
    const english = MESSAGES.en[`list.intro.${list}`];
    await page.waitForFunction(([lang, first]) => document.documentElement.lang === lang
      && (document.querySelector('[data-ui="PageIntro"] p')?.textContent === first) === (lang === 'en'), [locale, english] as const);
    const band = await page.locator('[data-ui="PageIntro"]').innerText();
    words.add(band);
    if (TRADEMARK.test(band)) named.push(`${locale} /${list}: ${band.split('\n').at(-1)}`);
  }
  await context.close();
}
await browser.close();
files.close();
assert.equal(words.size, LOCALES.length * 3, 'an intro was not read in its own language');
assert.deepEqual(named, [], 'the app names the cube by its trademark');
console.log(`ok: ${words.size} list intros in the app, none with the cube's trademark`);
