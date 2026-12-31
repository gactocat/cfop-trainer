// Run with Node 24, on the apps' web files built with a PostHog key that is none (scripts/ci-jobs.mts, 'app, accounts'):
//   NEXT_PUBLIC_POSTHOG_KEY=phc_stand_in npm run build:ios:web
//   node --import ./scripts/register-src-alias.mjs scripts/verify-app-errors.mts out
//
// What the apps tell PostHog (lib/native-error-tracking.ts), as it leaves the
// page: the Android app in Chromium, the iOS app in WebKit, each with a
// stand-in for its native side and for PostHog, which never hears of it. Each
// sends an uncaught error, a rejection, a smart cube that would not connect
// and one that did, once each and with its own platform, and nothing else: no
// page view, nothing on its start, nobody's address, ID or cube. Both send the
// same properties. An error met offline goes once the network is back. A
// developer's device sends nothing, and neither does the iOS app before 1.1.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { chromium, webkit, type Browser } from 'playwright';
import { expectWorkingBrowser, live } from './browser-state.mts';
import { native, type FakeBle, type Platform } from './fakes/app-native.mts';

const FOLDER = process.argv[2] ?? 'out';
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain' };
const files = createServer((request, response) => {
  let file = join(FOLDER, decodeURIComponent(request.url!.split('?')[0]));
  try {
    if (statSync(file).isDirectory()) file = join(file, 'index.html');
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  } catch { response.writeHead(404).end(); }
});
await new Promise<void>((resolve) => { files.listen(0, '127.0.0.1', resolve); });
const BASE = `http://127.0.0.1:${(files.address() as AddressInfo).port}`;

type Told = { event: string; uuid: string; properties: Record<string, unknown> };
/** As a phone's web view names itself: PostHog's library drops what a browser without a window or a driven one sends. */
const USER_AGENT: Record<Platform, string> = {
  android: 'Mozilla/5.0 (Linux; Android 12; stand-in Build/1; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/145.0.0.0 Mobile Safari/537.36',
  ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
};
/** What must not leave: an address, an ID, the cube's name and its MAC. */
const EMAIL = 'someone@example.test', ID = '123e4567-e89b-12d3-a456-426614174000', CUBE = 'GoCube_7E31C', MAC = 'C4:19:D1:7E:31:0C';
const SECRETS = [EMAIL, ID, CUBE, '7E31C', MAC, MAC.replaceAll(':', ''), 'secret'];
const DEVELOPER = 'cfop:analytics-developer-device:v1';
const PANEL = '[data-ui="SmartCubePanel"]';

async function until(what: string, done: () => unknown, ms = 15_000) {
  for (const end = Date.now() + ms; !(await done()); await new Promise((r) => { setTimeout(r, 50); })) if (Date.now() > end) throw new Error(`Not within ${ms / 1000} s: ${what}`);
}

/** The app, newly installed on a device of its own. */
async function device(browser: Browser, platform: Platform, version: string, developer = false) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', serviceWorkers: 'block', userAgent: USER_AGENT[platform] });
  context.setDefaultTimeout(15_000);
  const told: Told[] = [], elsewhere: string[] = [], raw: string[] = [];
  const net = { on: true, /** Requests to PostHog, answered or not. */ asked: 0 };
  // Each request is told of twice: as it is asked, and once it is answered. One that failed is asked again by the library.
  await context.exposeFunction('sends', (url: string, body: string, answered: boolean) => {
    if (!new URL(url, BASE).hostname.endsWith('posthog.com')) return;
    const bytes = Buffer.from(body, 'base64');
    let text: string;
    try { text = gunzipSync(bytes).toString(); } catch { text = bytes.toString(); }
    if (!answered) { raw.push(url, text); return; }
    const all = JSON.parse(text) as Told | Told[] | { batch: Told[] };
    told.push(...(Array.isArray(all) ? all : 'batch' in all ? all.batch : [all]));
  });
  await context.route((url) => !url.href.startsWith(BASE), (route) => {
    const url = new URL(route.request().url());
    if (url.hostname.endsWith('posthog.com')) {
      net.asked++;
      return net.on ? route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"status":1}' }) : route.abort('internetdisconnected');
    }
    if (url.href === 'https://cfop.app/app-config.json') return route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' });
    elsewhere.push(url.href);
    return route.abort();
  });
  const ble: FakeBle = { le: true, locationToScan: false, locationAllowed: true, locationOn: true, allowed: true, on: true, cube: { deviceId: MAC, name: CUBE, connects: false } };
  await context.addInitScript(native, { platform, version, ble });
  await context.addInitScript((flag) => {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
    Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined });
    if (flag) localStorage.setItem(flag, '1');
    // What a request carries is read here: WebKit does not tell Playwright of a body that is a Blob.
    const page = window as unknown as { sends(url: string, body: string, answered: boolean): Promise<void> };
    const note = async (url: string, body: unknown, answered: boolean) => {
      const bytes = new Uint8Array(await new Response(body as BodyInit).arrayBuffer());
      await page.sends(url, btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join('')), answered);
    };
    // Sent as the page is left, a beacon or a request kept alive goes past the stand-in, to PostHog itself: a beacon
    // is only noted, and nothing is kept alive.
    const { fetch: ask } = window;
    window.fetch = async (input, init) => {
      if (!init?.body) return ask(input, init);
      const url = String(input instanceof Request ? input.url : input);
      void note(url, init.body, false);
      const answer = await ask(input, { ...init, keepalive: false });
      void note(url, init.body, true);
      return answer;
    };
    navigator.sendBeacon = (url, body) => { void note(String(url), body, false); void note(String(url), body, true); return true; };
    const { open, send } = XMLHttpRequest.prototype;
    const asked = new WeakMap<XMLHttpRequest, string>();
    XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...given: unknown[]) { asked.set(this, String(given[1])); return (open as (...all: unknown[]) => void).apply(this, given); } as typeof open;
    XMLHttpRequest.prototype.send = function (body) {
      if (body) {
        void note(asked.get(this) ?? '', body, false);
        this.addEventListener('load', () => { void note(asked.get(this) ?? '', body, true); });
      }
      return send.call(this, body);
    };
  }, developer ? DEVELOPER : null);
  const page = await context.newPage();
  /** Whether an error of the page is caught by the reports now. */
  const watched = () => page.evaluate(() => '__POSTHOG_INSTRUMENTED__' in (window.onerror ?? {}));
  return {
    context, page, told, raw, elsewhere, net, watched,
    open: async (path: string, watching = true) => {
      await page.goto(BASE + path);
      await live(page, '[data-ui="AppHeader"] a');
      // Under the start's screen, until the session is read, errors are dropped on purpose (docs/analytics.md, The apps' errors).
      await until('the app has read its session', () => page.evaluate(() => (window as unknown as { appReady?: boolean }).appReady));
      if (watching) await until('the app watches its errors', watched);
    },
    /** An error nobody catches, of the page's own; over once the page has heard of it. */
    fails: (text: string) => page.evaluate((words) => new Promise<void>((heard) => { setTimeout(() => { setTimeout(heard, 0); throw new Error(words); }, 0); }), text),
    rejects: (text: string) => page.evaluate((words) => { void Promise.reject(new Error(words)); }, text),
    said: (text: string) => told.filter(({ event, properties }) => event === '$exception' && JSON.stringify(properties.$exception_list).includes(text)).length,
  };
}

/** Everything one app tells; returns its properties' names, by event. */
async function everything(browser: Browser, platform: Platform, version: string): Promise<Record<string, string[]>> {
  const at = await device(browser, platform, version);
  const { page, told, net } = at;
  await at.open(`/solve/cross/?x=secret#${ID}`);
  assert.equal(net.asked, 0, 'nothing is sent as the app starts');

  await at.fails(`first of ${EMAIL} with ${ID} on ${CUBE} ${MAC} at ${platform === 'ios' ? 'capacitor' : 'https'}://localhost/s/?d=secret`);
  await until('the error is sent', () => at.said('first of') > 0);
  await at.rejects('second, a rejection');
  await until('the rejection is sent', () => at.said('second, a rejection') > 0);

  // A cube that does not let the phone connect, and then does.
  await page.locator('[data-ui="CubeConnection"]').first().click();
  await page.locator(PANEL).waitFor();
  const button = (name: string) => page.locator(PANEL).getByRole('button', { name, exact: true });
  await button('Connect').click();
  await until('the failure is sent', () => told.some(({ event }) => event === 'smart_cube_connect_failed'), 30_000);
  await page.evaluate(() => { (window as unknown as { ble: FakeBle }).ble.cube!.connects = true; });
  if (!(await button('Connect').isVisible())) await button('Find cubes').click();
  await button('Connect').click();
  await until('the connection is sent', () => told.some(({ event }) => event === 'smart_cube_connected'));

  // Pages are opened, by a link and by loading them; none of it is told.
  await page.keyboard.press('Escape');
  await at.open('/pll/');
  await page.locator('a[href*="/pll/"]').first().click();
  await page.waitForURL((url) => url.pathname !== '/pll/');
  await at.open('/stats/');
  await at.fails('third, the last');
  await until('the last error is sent', () => at.said('third, the last') > 0);

  assert.deepEqual(told.map(({ event }) => event), ['$exception', '$exception', 'smart_cube_connect_failed', 'smart_cube_connected', '$exception'], `${platform}: these events, once each, and no other`);
  assert.equal(new Set(told.map(({ uuid }) => uuid)).size, told.length);
  for (const { event, properties } of told) {
    assert.deepEqual([properties.app_platform, properties.$app_version, properties.$app_build, properties.$os_version, properties.$device_model, properties.$geoip_disable], [platform, version, '1', '12', 'stand-in', true], `${platform}: ${event}`);
    assert.equal(properties.$process_person_profile, false, 'no person is made of it');
  }
  const [failed, connected] = [told[2], told[3]].map(({ properties }) => [properties.platform, properties.brand, properties.model, properties.stage]);
  assert.deepEqual([failed, connected], [[platform, 'gocube', null, 'failed'], [platform, 'gocube', 'GoCube', undefined]]);
  const sent = at.raw.join('\n');
  for (const secret of SECRETS) assert.ok(!sent.toLowerCase().includes(secret.toLowerCase()), `${platform}: ${secret} left the device`);
  const kept = await page.evaluate(() => [document.cookie, ...Object.keys(localStorage), ...Object.keys(sessionStorage)]);
  assert.deepEqual(kept.filter((name) => /^ph_|posthog/i.test(name)), [], 'nothing of PostHog\'s is kept on the device');
  assert.deepEqual(at.elsewhere, [], 'nothing is asked of anybody else');
  await at.context.close();
  return Object.fromEntries(told.slice(1, 4).map(({ event, properties }) => [event, Object.keys(properties).sort()]));
}

/** An error met without a network. */
async function offline(browser: Browser, platform: Platform, version: string) {
  const at = await device(browser, platform, version);
  await at.open('/pll/');
  at.net.on = false;
  await at.context.setOffline(true);
  await at.fails('without a network');
  await until('it is tried', () => at.net.asked > 0);
  assert.equal(at.told.length, 0);
  at.net.on = true;
  await at.context.setOffline(false);
  await until('it is sent once the network is back', () => at.said('without a network') > 0, 25_000);
  await at.fails('with one again');
  await until('the next one too', () => at.said('with one again') > 0);
  assert.equal(at.told.length, 2, 'each of them once');
  await at.context.close();
}

/** A developer's device: nothing, until it is one no longer (so what came before was kept back, not late). */
async function developer(browser: Browser, platform: Platform, version: string) {
  const at = await device(browser, platform, version, true);
  await at.open('/pll/');
  await at.fails('of a developer');
  await at.page.evaluate((flag) => { localStorage.removeItem(flag); }, DEVELOPER);
  await at.fails('of anybody else');
  await until('an error is sent from a device that is no developer\'s', () => at.said('of anybody else') > 0);
  const developers = at.said('of a developer');
  await at.context.close();
  assert.equal(developers, 0, `${platform}: a developer's error was sent`);
}

const chrome = await chromium.launch(), safari = await webkit.launch();
try {
  await Promise.all([expectWorkingBrowser(chrome), expectWorkingBrowser(safari)]);
  const [android, ios] = await Promise.all([everything(chrome, 'android', '1.0-internal.901'), everything(safari, 'ios', '1.1')]);
  assert.deepEqual(android, ios, 'both apps send the same properties');
  await Promise.all([offline(chrome, 'android', '1.0'), offline(safari, 'ios', '1.1'), developer(chrome, 'android', '1.0'), developer(safari, 'ios', '1.1')]);

  // The iOS app of before 1.1, which told the App Store of no crash data.
  const old = await device(safari, 'ios', '1.0');
  await old.open('/pll/', false);
  await old.page.waitForLoadState('networkidle');
  assert.equal(await old.watched(), false, 'iOS 1.0 watches no errors');
  assert.equal(old.net.asked, 0);
  await old.context.close();
  console.log(`ok: Android and iOS each send an error, a rejection and a smart cube's two outcomes, with the same ${android.$exception.length} properties of an error, and no page view; offline once the network is back; nothing of a developer's`);
} finally {
  await Promise.all([chrome.close(), safari.close()]);
  files.close();
}
