// Checks how a GAN Gen4 cube (named as the i4 advertises, GANi4_XXXX) gets
// its MAC, through the real store and transports over stand-in Bluetooth
// stacks: a MAC saved by an earlier version connects without asking, so does
// one read from the advertisement or typed in, a cube that also has another
// GAN service is still read as Gen4, and a saved MAC is never thrown away.
// The MACs are made up. Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-smart-cube-mac.mts
import { register } from 'node:module';

const fakes = new URL('./fakes/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`
  const fakes = {
    '@/lib/native': '${fakes}native.mts',
    '@capacitor-community/bluetooth-le': '${fakes}bluetooth-le.mts',
    'fake:web-bluetooth': '${fakes}web-bluetooth.mts',
  };
  export async function resolve(specifier, context, next) {
    if (specifier in fakes) return { url: fakes[specifier], shortCircuit: true };
    return next(specifier, context);
  }
`)}`);

const SETTINGS_KEY = 'cfop:smart-cube:v1';
const events = new EventTarget();
const storage = new Map<string, string>();
let chooserDevice: BluetoothDevice | null = null;
Object.assign(globalThis, {
  window: globalThis,
  isSecureContext: true,
  location: { pathname: '/', origin: 'http://localhost', hostname: 'localhost' },
  document: { hidden: false },
  addEventListener: events.addEventListener.bind(events),
  removeEventListener: events.removeEventListener.bind(events),
  dispatchEvent: events.dispatchEvent.bind(events),
  localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
    removeItem: (key: string) => { storage.delete(key); },
  },
});
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: {
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
    maxTouchPoints: 0,
    bluetooth: {
      requestDevice: async () => {
        if (!chooserDevice) throw new DOMException('User cancelled the requestDevice() chooser.', 'NotFoundError');
        return chooserDevice;
      },
    },
  },
});
const native = (on: boolean) => { (globalThis as { __cfopNative?: boolean }).__cfopNative = on; };

const load = (specifier: string) => import(specifier);
const store = await import('@/lib/smart-cube-store');
const settings = await import('@/lib/smart-cube-settings-store');
const { TEST_CUBE_MAC } = await import('@/lib/smart-cube/test-cube');
const { fakeWebCube } = await load('fake:web-bluetooth') as typeof import('./fakes/web-bluetooth.mjs');
const ble = await load('@capacitor-community/bluetooth-le') as typeof import('./fakes/bluetooth-le.mjs');

let failures = 0;
let checks = 0;
function check(label: string, ok: boolean, detail = '') {
  checks++;
  if (ok) return;
  failures++;
  console.error(`FAIL ${label}${detail ? `: ${detail}` : ''}`);
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
async function until(condition: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > end) return false;
    await delay(5);
  }
  return true;
}
const ready = () => until(() => store.getSnapshot().status === 'connected' && store.getSnapshot().state !== null);
const show = () => `${store.getSnapshot().status} ${store.getSnapshot().problem ?? ''}`.trim();

const NAME = 'GANi4_7E57';
/** The fake cube's MAC as people type it: lower case, dashes. */
const TYPED = TEST_CUBE_MAC.toLowerCase().replaceAll(':', '-');
/** A MAC that is not the cube's. */
const OTHER_MAC = 'CF:0D:00:00:12:34';

/** Settings as a version before this one saved them, read afresh as on a new page load. */
function savedBefore(macs: Record<string, string>) {
  storage.set(SETTINGS_KEY, JSON.stringify({ holding: 'white-green', macs, autoAdvance: true, noScramble: false }));
  events.dispatchEvent(Object.assign(new Event('storage'), { key: SETTINGS_KEY }));
}
const savedMac = () => settings.getSnapshot().macs[NAME] ?? null;

/** Every status the store passes through until `stop()`. */
function watchStatuses() {
  const seen = new Set<string>();
  const stop = store.subscribe(() => seen.add(store.getSnapshot().status));
  return { seen, stop };
}

async function disconnect(connected: () => boolean) {
  store.disconnect();
  await until(() => !connected());
  await until(() => store.getSnapshot().status === 'idle');
}

// --- browser (Web Bluetooth)
native(false);

{
  // A MAC saved by the version before, then the i4 chosen: no question, Gen4.
  savedBefore({ [NAME]: TEST_CUBE_MAC });
  const cube = fakeWebCube(NAME);
  chooserDevice = cube.device;
  const { seen, stop } = watchStatuses();
  await store.connect();
  check('web saved: the i4 connects with the saved MAC', await ready(), show());
  stop();
  check('web saved: ... without asking for or reading a MAC', !seen.has('needs-mac') && !seen.has('reading-mac'), [...seen].join());
  check('web saved: ... as Gen4', store.getSnapshot().link?.protocol === 'gen4', store.getSnapshot().link?.protocol);
  check('web saved: ... and the MAC stays saved', savedMac() === TEST_CUBE_MAC, String(savedMac()));
  check('web saved: the settings saved before keep their holding', settings.getSnapshot().holding === 'white-green', settings.getSnapshot().holding);
  await disconnect(() => cube.connected);
}

{
  // The saved MAC as an earlier page may have kept it (case, separators, name spacing).
  savedBefore({ [` ${NAME.toLowerCase()} `]: TYPED });
  const cube = fakeWebCube(NAME);
  chooserDevice = cube.device;
  await store.connect();
  check('web saved loosely: connects without asking', await ready(), show());
  await disconnect(() => cube.connected);
}

{
  // The cube also has GAN Gen2's service, and it is listed first.
  savedBefore({ [NAME]: TEST_CUBE_MAC });
  const cube = fakeWebCube(NAME, { gen2Service: true });
  chooserDevice = cube.device;
  await store.connect();
  check('web Gen2 service too: connects as Gen4', await ready() && store.getSnapshot().link?.protocol === 'gen4',
    `${show()} ${store.getSnapshot().link?.protocol}`);
  await disconnect(() => cube.connected);
}

{
  // No service list and the Gen4 service not ready at the first lookup: the
  // attempt fails as a link problem; it is not read as Gen2 (whose noise
  // used to count as a wrong MAC and erase the saved one).
  savedBefore({ [NAME]: TEST_CUBE_MAC });
  const cube = fakeWebCube(NAME, { gen2Service: true, noServiceList: true, gen4LookupFailures: 1 });
  chooserDevice = cube.device;
  const { seen, stop } = watchStatuses();
  await store.connect();
  await until(() => store.getSnapshot().status === 'idle' || store.getSnapshot().status === 'connected');
  check('web Gen4 not ready: not taken for Gen2', store.getSnapshot().link?.protocol !== 'gen2' && store.getSnapshot().problem !== 'wrong-mac', show());
  check('web Gen4 not ready: ... the MAC stays saved', savedMac() === TEST_CUBE_MAC, String(savedMac()));
  await store.connect();
  check('web Gen4 not ready: the next try connects as Gen4', await ready() && store.getSnapshot().link?.protocol === 'gen4',
    `${show()} ${store.getSnapshot().link?.protocol}`);
  stop();
  check('web Gen4 not ready: ... never asking for a MAC', !seen.has('needs-mac'), [...seen].join());
  await disconnect(() => cube.connected);
}

{
  // Nothing saved; Chrome reads the MAC from the advertisement (with its flag).
  savedBefore({});
  const cube = fakeWebCube(NAME, { advertisedMac: TEST_CUBE_MAC });
  chooserDevice = cube.device;
  const { seen, stop } = watchStatuses();
  await store.connect();
  check('web advertised: connects with the MAC read from the advertisement', await ready(), show());
  stop();
  check('web advertised: ... read before connecting, never asked', seen.has('reading-mac') && !seen.has('needs-mac'), [...seen].join());
  check('web advertised: ... and saved', await until(() => savedMac() === TEST_CUBE_MAC), String(savedMac()));
  await disconnect(() => cube.connected);
}

{
  // Nothing saved and no advertisement: asked for, then typed in.
  savedBefore({});
  const cube = fakeWebCube(NAME);
  chooserDevice = cube.device;
  await store.connect();
  check('web typed: asks for the MAC', store.getSnapshot().status === 'needs-mac' && store.getSnapshot().problem === null, show());
  await store.connectChosen(TYPED);
  check('web typed: connects with the MAC typed in', await ready(), show());
  check('web typed: ... and saves it', await until(() => savedMac() === TEST_CUBE_MAC), String(savedMac()));
  await disconnect(() => cube.connected);
}

{
  // Typed in before choosing the cube.
  savedBefore({});
  const cube = fakeWebCube(NAME);
  chooserDevice = cube.device;
  await store.connect(TYPED);
  check('web typed first: connects', await ready(), show());
  await disconnect(() => cube.connected);
}

{
  // A wrong MAC typed in: told so, and a saved MAC is not thrown away.
  savedBefore({ [NAME]: TEST_CUBE_MAC });
  const cube = fakeWebCube(NAME);
  chooserDevice = cube.device;
  await store.connect(OTHER_MAC);
  check('web wrong typed: told the MAC is wrong', await until(() => store.getSnapshot().problem === 'wrong-mac', 15000), show());
  check('web wrong typed: ... the saved MAC is kept', savedMac() === TEST_CUBE_MAC, String(savedMac()));
  await store.connectChosen();
  check('web wrong typed: the saved MAC then connects', await ready(), show());
  await disconnect(() => cube.connected);
}

// --- iOS app (Capacitor Bluetooth plugin)
native(true);
chooserDevice = null;

async function scanAndPick(typed = '') {
  await store.startScan();
  await until(() => store.getSnapshot().found.length > 0);
  const found = store.getSnapshot().found[0];
  if (!found) return null;
  await store.connectFound(found.deviceId, typed);
  return found;
}

{
  // A MAC saved before, the cube with a Gen2 service listed first, nothing advertised.
  savedBefore({ [NAME]: TEST_CUBE_MAC });
  ble.resetFakeBle();
  Object.assign(ble.fakeBle, { name: NAME, gen2Service: true });
  const { seen, stop } = watchStatuses();
  const found = await scanAndPick();
  check('app saved: the i4 is found', found?.name === NAME, JSON.stringify(found));
  check('app saved: connects as Gen4 with the saved MAC', await ready() && store.getSnapshot().link?.protocol === 'gen4',
    `${show()} ${store.getSnapshot().link?.protocol}`);
  stop();
  check('app saved: ... without asking', !seen.has('needs-mac'), [...seen].join());
  await disconnect(() => ble.fakeBle.connected);
}

{
  // Nothing saved: the MAC from the scan.
  savedBefore({});
  ble.resetFakeBle();
  Object.assign(ble.fakeBle, { name: NAME, advertisedMac: TEST_CUBE_MAC });
  const found = await scanAndPick();
  check('app advertised: the scan reads the MAC', found?.mac === TEST_CUBE_MAC, JSON.stringify(found));
  check('app advertised: connects with it', await ready(), show());
  check('app advertised: ... and saves it', await until(() => savedMac() === TEST_CUBE_MAC), String(savedMac()));
  await disconnect(() => ble.fakeBle.connected);
}

{
  // Nothing saved or advertised: asked for, then typed in.
  savedBefore({});
  ble.resetFakeBle();
  Object.assign(ble.fakeBle, { name: NAME });
  await scanAndPick();
  check('app typed: asks for the MAC', store.getSnapshot().status === 'needs-mac', show());
  await store.connectChosen(TYPED);
  check('app typed: connects with the MAC typed in', await ready(), show());
  await disconnect(() => ble.fakeBle.connected);
}

await delay(50);
if (failures > 0) {
  console.error(`${failures} of ${checks} check(s) failed`);
  process.exit(1);
}
console.log(`All ${checks} smart cube MAC checks passed`);
process.exit(0);
