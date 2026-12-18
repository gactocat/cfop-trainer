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
import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');

// A GoCube behind navigator.bluetooth: it connects, answers the battery
// request (so the link counts as up) and stays quiet otherwise.
function fakeBluetooth() {
  const SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
  const WRITE = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
  const NOTIFY = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
  const frame = (type: number, payload: number[]) => {
    const body = [0x2a, payload.length + 4, type, ...payload];
    return Uint8Array.from([...body, body.reduce((a, b) => a + b, 0) & 0xff, 0x0d, 0x0a]);
  };
  const device = new EventTarget() as EventTarget & Record<string, unknown>;
  const notify = new EventTarget() as EventTarget & Record<string, unknown>;
  const write = new EventTarget() as EventTarget & Record<string, unknown>;
  let connected = false;
  let notifying = false;
  const send = (bytes: Uint8Array) => {
    if (!notifying) return;
    setTimeout(() => {
      notify.value = new DataView(bytes.buffer);
      notify.dispatchEvent(new Event('characteristicvaluechanged'));
    }, 0);
  };
  Object.assign(notify, {
    uuid: NOTIFY,
    properties: { notify: true, write: false, writeWithoutResponse: false },
    value: null,
    startNotifications: async () => { notifying = true; return notify; },
    stopNotifications: async () => { notifying = false; return notify; },
  });
  Object.assign(write, {
    uuid: WRITE,
    properties: { notify: false, write: true, writeWithoutResponse: true },
    writeValueWithResponse: async (data: Uint8Array) => { if (data[0] === 0x32) send(frame(0x05, [64])); },
  });
  const service = {
    uuid: SERVICE,
    getCharacteristic: async (uuid: string) => {
      if (uuid === NOTIFY) return notify;
      if (uuid === WRITE) return write;
      throw new DOMException('No Characteristics matching UUID found in Service.', 'NotFoundError');
    },
  };
  const gatt = {
    device,
    get connected() { return connected; },
    connect: async () => { connected = true; return gatt; },
    disconnect: () => {
      if (!connected) return;
      connected = false;
      notifying = false;
      device.dispatchEvent(new Event('gattserverdisconnected'));
    },
    getPrimaryService: async (uuid: string) => {
      if (uuid === SERVICE) return service;
      throw new DOMException('No Services matching UUID found in Device.', 'NotFoundError');
    },
  };
  Object.assign(device, { name: 'GoCube_fake', id: 'fake-gocube', gatt });
  Object.defineProperty(navigator, 'bluetooth', {
    configurable: true,
    value: { requestDevice: async () => device, getAvailability: async () => true },
  });
  (window as unknown as { __fakeCube: { connected: boolean } }).__fakeCube = gatt;
}

const browser = await chromium.launch();
// The service worker would answer /api/build itself; the check routes it.
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
await context.addInitScript(fakeBluetooth);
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
async function learnOfDeploy(page: Page) {
  await page.clock.fastForward(6 * 60_000);
  const answer = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/build');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await answer;
  await page.waitForTimeout(100);
}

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
assert.deepEqual(errors, [], 'page errors');
console.log('ok: no page errors');
