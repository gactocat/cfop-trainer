// Run with Node 24, against a running app (npm run build && npm start):
// node scripts/verify-deploy-watch.mts [base URL, default http://localhost:3000]
//
// Once /api/build names another build (a deploy is out), the next move is a
// full page load (lib/deploy-watch.ts), but not while a smart cube is
// connected: a full load ends its Web Bluetooth link. Checks, over a GoCube
// stood in for Web Bluetooth in the page:
// - with no cube, a link is a full load;
// - with a cube connected, a link and back stay client-side and the cube
//   stays connected;
// - after the cube is disconnected, the first link is a full load.
// And a part of the page that fails to load, in Chromium and WebKit:
// - going on to another page while it loads gets there (Safari stops it as
//   the page is left, which is no file gone), also where nothing says that
//   the page is being left, as on an iPhone;
// - gone with a newer build, the page loads itself anew at once;
// - lost on the way, it does so once the page has stayed.
import assert from 'node:assert/strict';
import { chromium, webkit, type Page, type Route } from 'playwright';
import { fakeBluetooth } from './fakes/gocube-page.mts';
import { expectWorkingBrowser, learnsBuild, noteBuildRead } from './browser-state.mts';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');

const browser = await chromium.launch();
await expectWorkingBrowser(browser);
// The service worker would answer /api/build itself; the check routes it.
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
await context.addInitScript(fakeBluetooth);
await context.addInitScript(noteBuildRead);
// A device that has connected this cube before, so the connect button opens
// the chooser at once (a first cube's steps are not this check's matter).
await context.addInitScript(() => {
  const key = 'cfop:smart-cube:v1';
  if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ webBrand: 'gocube', verified: true }));
});
// A newer deploy is out.
await context.route('**/api/build', (route) => route.fulfill({ status: 200, contentType: 'text/plain; charset=utf-8', body: 'a-newer-build\n' }));
const errors: string[] = [];

async function open(path: string): Promise<Page> {
  const page = await context.newPage();
  page.on('pageerror', (error) => {
    // Back from the top page to a solve reports this without any deploy or
    // cube too (a view transition's own rejection); not this check's matter.
    if (error.message.startsWith('Transition was skipped')) return;
    errors.push(error.message);
  });
  await page.clock.install();
  await page.goto(`${BASE}${path}`);
  await page.waitForLoadState('networkidle');
  return page;
}

/** Past the wait between checks, then back to the front: the tab asks and learns of the deploy. */
const learnOfDeploy = (page: Page) => learnsBuild(page, 'a-newer-build', async () => {
  await page.clock.fastForward(6 * 60_000);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
});

const mark = (page: Page) => page.evaluate(() => { (window as unknown as { __kept?: boolean }).__kept = true; });
const kept = (page: Page) => page.evaluate(() => (window as unknown as { __kept?: boolean }).__kept === true);
const cubeUp = (page: Page) => page.evaluate(() => (window as unknown as { __fakeCube?: { connected: boolean } }).__fakeCube?.connected === true);

async function follow(page: Page, selector: string, to: string) {
  await page.locator(selector).first().click();
  await page.waitForURL(`${BASE}${to}`);
  await page.waitForLoadState('networkidle');
}

// (c) No cube: the first link after the deploy is a full load.
{
  const page = await open('/');
  await learnOfDeploy(page);
  await mark(page);
  await follow(page, 'main a[href="/pll"]', '/pll');
  assert.equal(await kept(page), false, 'with no cube, a link after a deploy should load its page whole');
  await page.close();
  console.log('ok: no cube, a full load');
}

// (a) A cube connected: links and back stay client-side and the cube stays up.
{
  const page = await open('/solve/cfop');
  // Learnt before the cube connects: the clock's jump would run its timers
  // (the link checks and the reconnect's limit) as if minutes had passed.
  await learnOfDeploy(page);
  const chip = page.locator('[data-ui="CubeConnection"]');
  await chip.click();
  await page.waitForFunction(() => document.querySelector('[data-ui="CubeConnection"]')?.getAttribute('aria-label') !== null);
  assert.ok(await cubeUp(page), 'the fake cube did not connect');
  await mark(page);
  await follow(page, 'header a[href="/"]', '/');
  assert.ok(await kept(page), 'with a cube connected, a link after a deploy should stay client-side');
  assert.ok(await cubeUp(page), 'the cube should stay connected across the move');
  await page.goBack();
  await page.waitForURL(`${BASE}/solve/cfop`);
  await page.waitForLoadState('networkidle');
  assert.ok(await kept(page), 'with a cube connected, back after a deploy should stay client-side');
  assert.ok(await cubeUp(page), 'the cube should stay connected across back');
  console.log('ok: a cube connected, client-side moves and the cube kept');

  // (b) Disconnected: the first move is a full load.
  await chip.click();
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await page.waitForFunction(() => !(window as unknown as { __fakeCube: { connected: boolean } }).__fakeCube.connected);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  assert.ok(await kept(page), 'disconnecting should not load the page');
  await follow(page, 'header a[href="/"]', '/');
  assert.equal(await kept(page), false, 'after the cube is disconnected, the first link should load its page whole');
  await page.close();
  console.log('ok: after disconnecting, a full load');
}

await browser.close();

/** A case's page whose 3D cube's code, asked for once the page has loaded, is held; and every page asked for. */
async function openHeld(type: typeof chromium, silent: boolean) {
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', serviceWorkers: 'block' });
  // iPhone's Safari has no such event.
  if (silent) await context.addInitScript(() => window.addEventListener('beforeunload', (event) => event.stopImmediatePropagation(), true));
  const own = await (await fetch(`${BASE}${CASE}`)).text();
  const held: Route[] = [];
  let holds = true;
  await context.route('**/_next/static/chunks/*.js', (route) => {
    if (!holds || own.includes(new URL(route.request().url()).pathname)) return route.continue();
    held.push(route);
  });
  const pages: string[] = [];
  const page = await context.newPage();
  page.on('request', (request) => { if (request.isNavigationRequest()) pages.push(new URL(request.url()).pathname); });
  await page.goto(`${BASE}${CASE}`, { waitUntil: 'commit' });
  await until(() => held.length > 0, 'the 3D cube\'s code is asked for');
  // The effects of the drawing that asked for it have all run.
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done)))));
  /** Every part held is answered so, and what is asked for from now on goes through. */
  const answer = async (how: (route: Route) => Promise<void>) => { holds = false; await Promise.all(held.splice(0).map((route) => how(route).catch(() => {}))); };
  return { browser, context, page, pages, answer };
}
const CASE = '/f2l/F2L-1';
async function until(test: () => boolean, what: string) {
  for (const end = Date.now() + 15_000; Date.now() < end; await new Promise((ok) => setTimeout(ok, 50))) if (test()) return;
  assert.fail(`not within 15 s: ${what}`);
}

for (const type of [chromium, webkit]) {
  const name = type.name();
  for (const silent of [false, true]) {
    const { browser, context, page, pages } = await openHeld(type, silent);
    // The next page takes a second to answer, in which this one still runs.
    await context.route(`${BASE}/oll`, async (route) => { await new Promise((ok) => setTimeout(ok, 1000)); await route.continue(); });
    await page.evaluate(() => { location.href = '/oll'; });
    await page.waitForURL(`${BASE}/oll`, { waitUntil: 'commit' }).catch(() => {});
    assert.deepEqual(pages, [CASE, '/oll'], `${name}${silent ? ', as on an iPhone' : ''}: going on to /oll while a part loads`);
    await browser.close();
  }
  {
    const { browser, context, pages, answer } = await openHeld(type, false);
    await context.route('**/api/build', (route) => route.fulfill({ status: 200, contentType: 'text/plain; charset=utf-8', body: 'a-newer-build\n' }));
    await answer((route) => route.fulfill({ status: 404, body: '' }));
    await until(() => pages.length > 1, `${name}: a page whose part is gone with a newer build loads itself anew`);
    assert.deepEqual(pages, [CASE, CASE]);
    await browser.close();
  }
  {
    const { browser, pages, answer } = await openHeld(type, false);
    await answer((route) => route.abort());
    await until(() => pages.length > 1, `${name}: a page whose part was lost on the way loads itself anew`);
    assert.deepEqual(pages, [CASE, CASE]);
    await browser.close();
  }
  console.log(`ok: ${name}, a part of the page that does not load`);
}
assert.deepEqual(errors, [], 'page errors');
console.log('ok: no page errors');
