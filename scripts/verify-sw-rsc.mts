// Run with Node 24, against a running app (npm run build && npm start):
// node scripts/verify-sw-rsc.mts [base URL, default http://localhost:3000]
//
// The service worker leaves the router's RSC requests to the network: none
// is answered by it and none is kept in its cache. A cached payload from an
// earlier deploy would load that deploy's chunks into the tab and mix its
// modules with the current ones (a case page threw on presets.map).
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const fromWorker: string[] = [];
let rscSeen = 0;
page.on('response', (response) => {
  const url = new URL(response.url());
  if (!url.searchParams.has('_rsc')) return;
  rscSeen += 1;
  if (response.fromServiceWorker()) fromWorker.push(url.pathname + url.search);
});

await page.goto(`${BASE}/`);
await page.evaluate(async () => { await navigator.serviceWorker.ready; });
// Load again so the worker controls the page, then move around by links.
await page.reload();
await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
for (const [from, to] of [['/', '/pll'], ['/pll', '/pll/Ua'], [null, '/pll'], [null, '/'], ['/', '/oll'], ['/oll', '/oll/OLL-10']] as const) {
  if (from === null) await page.goBack();
  else await page.locator(`main a[href="${to}"]`).first().click();
  await page.waitForURL(`${BASE}${to}`);
  await page.waitForTimeout(800);
}

const cached = await page.evaluate(async () => {
  const urls: string[] = [];
  for (const name of await caches.keys()) {
    for (const request of await (await caches.open(name)).keys()) urls.push(request.url);
  }
  return urls;
});
await browser.close();

assert.ok(rscSeen > 0, 'no RSC request was made; the check did not run');
assert.deepEqual(fromWorker, [], 'RSC responses answered by the service worker');
assert.deepEqual(cached.filter((url) => new URL(url).searchParams.has('_rsc')), [], 'RSC responses in the cache');
console.log(`ok: ${rscSeen} RSC responses, none from the service worker or its cache (${cached.length} cached URLs)`);
