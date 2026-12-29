// Smart cubes in the Android app, through the real store and transport over a
// stand-in plugin that answers as it does there (fakes/bluetooth-le.mts):
// what is asked of the system and when, a cube found, connected, looked for
// and tried again, its MAC taken from its address, scans held back, the words
// for whatever is in the way, and only this app's own links let go. And that
// none of it happens on iOS. Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-smart-cube-android.mts
import { register } from 'node:module';

const fakes = new URL('./fakes/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`
  const fakes = {
    '@/lib/native': '${fakes}native.mts',
    '@capacitor-community/bluetooth-le': '${fakes}bluetooth-le.mts',
  };
  export async function resolve(specifier, context, next) {
    if (specifier in fakes) return { url: fakes[specifier], shortCircuit: true };
    return next(specifier, context);
  }
`)}`);

const events = new EventTarget();
const storage = new Map<string, string>();
Object.assign(globalThis, {
  window: globalThis,
  isSecureContext: true,
  location: { pathname: '/', origin: 'https://localhost', hostname: 'localhost' },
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
  value: { userAgent: 'Mozilla/5.0 (Linux; Android 16; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36', maxTouchPoints: 5 },
});
const switches = globalThis as { __cfopNative?: boolean; __cfopAndroid?: boolean; __cfopSupport?: object };
switches.__cfopNative = true;
switches.__cfopAndroid = true;

const load = (specifier: string) => import(specifier);
const store = await import('@/lib/smart-cube-store');
const settings = await import('@/lib/smart-cube-settings-store');
const android = await import('@/lib/smart-cube/android-bluetooth');
const { TEST_CUBE_MAC } = await import('@/lib/smart-cube/test-cube');
const ble = await load('@capacitor-community/bluetooth-le') as typeof import('./fakes/bluetooth-le.mjs');
const { fakeBle, resetFakeBle } = ble;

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
const now = () => store.getSnapshot();
const ready = () => until(() => now().status === 'connected' && now().state !== null);
const show = () => `${now().status}, ${now().problem}; ${fakeBle.log.join(', ')}`;
const count = (call: string) => fakeBle.log.filter((entry) => entry === call).length;
type OnAndroid = NonNullable<typeof fakeBle.android>;
/** A new day with Bluetooth: the plugin as on Android, the cube's address its MAC. */
function fresh(part: Partial<OnAndroid> = {}, support: object = {}) {
  resetFakeBle();
  fakeBle.android = {
    deviceId: TEST_CUBE_MAC, initializedWith: [], scannedWith: [], nameless: false, connectsToFail: 0,
    refuse: null, away: false, enabled: true, others: [], ...part,
  };
  switches.__cfopSupport = support;
}
/** The scan limit counts for the whole app: these checks move its clock on. */
const realNow = performance.now.bind(performance);
let ahead = 0;
performance.now = () => realNow() + ahead;
const later = (ms: number) => { ahead += ms; };

// What stands in the way before Bluetooth is set up: each with its own words, and no question asked.
fresh({}, { le: false });
await store.startScan();
check('no Bluetooth is said as such', now().problem === 'bluetooth-missing', show());
check('... before any question', count('initialize') === 0, show());

fresh({ refuse: 'BLE is not supported.' });
await store.startScan();
check('no Bluetooth, told by the plugin', now().problem === 'bluetooth-missing', show());

fresh({ refuse: 'Permission denied.' });
await store.startScan();
check('nearby devices refused', now().problem === 'bluetooth-denied', show());
await store.openBluetoothSettings();
check('... its settings are the app’s', fakeBle.log.includes('openAppSettings'), show());

// Android 10 and 11: why, then the system's question.
const old = { locationToScan: true, locationAllowed: false, locationOn: true };
fresh({ refuse: 'Permission denied.' }, old);
await store.startScan();
check('the location is explained first', now().problem === 'location-needed' && now().status === 'idle', show());
check('... and not asked for yet', count('initialize') === 0, show());
await store.continueAsked();
check('Continue asks', count('initialize') === 1, show());
check('the location refused', now().problem === 'location-denied', show());

fresh({}, { ...old, locationAllowed: true, locationOn: false });
await store.startScan();
check('the location switched off is said, with no scan that finds nothing', now().problem === 'location-off' && count('requestLEScan') === 0, show());
await store.openBluetoothSettings();
check('... its settings are the location’s', fakeBle.log.includes('openLocationSettings'), show());

fresh({ enabled: false });
await store.startScan();
check('Bluetooth off', now().problem === 'bluetooth-off', show());
await store.openBluetoothSettings();
check('... its settings are Bluetooth’s', fakeBle.log.includes('openBluetoothSettings'), show());

// A first cube: found by the name in its advertisement, connected with its address as the MAC, nothing typed.
fresh({ nameless: true });
await store.startScan();
check('a cube the system has no name for is found', await until(() => now().found.length === 1), show());
check('... by its advertised name', now().found[0]?.name === ble.FAKE_DEVICE_NAME, JSON.stringify(now().found));
check('Bluetooth is not asked for with the location', JSON.stringify(fakeBle.android?.initializedWith ?? []) === '[]'
  || JSON.stringify(fakeBle.android?.initializedWith) === '[{"androidNeverForLocation":true}]', JSON.stringify(fakeBle.android?.initializedWith));
check('the scan is at full speed', (fakeBle.android?.scannedWith[0] as { scanMode?: number })?.scanMode === 2, JSON.stringify(fakeBle.android?.scannedWith));
await store.connectFound(TEST_CUBE_MAC);
check('its address is its MAC: it connects with nothing typed', await ready(), show());
check('the scan stops before connecting', fakeBle.log.indexOf('stopLEScan') !== -1 && fakeBle.log.indexOf('stopLEScan') < fakeBle.log.indexOf('connect'), show());
check('a high connection priority is asked for', count('requestConnectionPriority 1') === 1, show());
check('the link is noted as this app’s', android.linkedDevices().join() === TEST_CUBE_MAC);
store.disconnect();
check('Disconnect ends the link', await until(() => !fakeBle.connected), show());
check('... and it is no longer noted', await until(() => android.linkedDevices().length === 0));

// Another cube's MAC saved under the same name must not lock this one out.
later(31_000);
fresh();
settings.rememberMac(ble.FAKE_DEVICE_NAME, 'AA:BB:CC:DD:EE:FF');
await store.startScan();
await until(() => now().found.length === 1);
await store.connectFound(TEST_CUBE_MAC);
check('the cube’s own address goes before a MAC saved by name', await ready(), show());
store.disconnect();
await until(() => !fakeBle.connected);

// The cube from last time: straight away, else looked for and tried once more.
later(31_000);
fresh();
await store.connectLast();
check('the last cube connects without a scan', await ready() && count('requestLEScan') === 0, show());
store.disconnect();
await until(() => !fakeBle.connected);

fresh({ connectsToFail: 1 });
await store.connectLast();
check('a first try that fails (GATT 133) is followed by a scan and a second one', await ready() && count('connect') === 2 && count('requestLEScan') === 1, show());
check('... the scan stopped before the second', fakeBle.log.indexOf('stopLEScan') < fakeBle.log.lastIndexOf('connect'), show());

// Lost while connected: the same second try brings it back.
later(31_000);
fakeBle.log.length = 0;
fakeBle.android!.connectsToFail = 1;
await ble.BleClient.disconnect(TEST_CUBE_MAC);
check('a lost cube is being connected again', await until(() => now().reconnecting), show());
check('... and is back after a scan and a second try', await until(() => !now().reconnecting && now().status === 'connected', 5000) && count('requestLEScan') === 1, show());
store.disconnect();
await until(() => !fakeBle.connected);

// Scans held back: the fifth within 30 seconds waits.
later(31_000);
fresh();
for (let i = 0; i < 4; i++) {
  await store.startScan();
  await until(() => now().found.length === 1);
  await store.stopScan();
}
check('four scans go through', count('requestLEScan') === 4, show());
void store.startScan();
await delay(300);
check('the fifth waits, shown as scanning', count('requestLEScan') === 4 && now().status === 'scanning', show());
await store.stopScan();
void store.startScan();
await delay(300);
later(31_000);
check('... and only the one still wanted starts', await until(() => count('requestLEScan') === 5 && now().found.length === 1), show());
await delay(400);
check('... once', count('requestLEScan') === 5 && now().status === 'scanning', show());
await store.stopScan();

// Left over from an earlier page: this app's cube only, never a watch.
later(31_000);
fresh({ others: ['11:22:33:44:55:66'] });
fakeBle.connected = true;
fakeBle.managerAlive = true;
await store.releaseLeftoverCubes();
check('a link nobody noted is left alone', fakeBle.connected, show());
android.noteLinked(TEST_CUBE_MAC, true);
await store.releaseLeftoverCubes();
check('a noted one is let go', !fakeBle.connected, show());
check('... a watch is not', !fakeBle.log.some((entry) => entry.includes('11:22')), show());

// Reading the raw advertisement.
const raw = (...bytes: number[]) => new DataView(new Uint8Array(bytes).buffer);
check('a whole name goes before a short one', android.advertisedName(raw(3, 0x08, 0x47, 0x41, 4, 0x09, 0x47, 0x41, 0x4e)) === 'GAN');
check('a short name alone', android.advertisedName(raw(3, 0x08, 0x47, 0x41, 0, 0)) === 'GA');
check('no name, or a broken packet', android.advertisedName(raw(2, 1, 6)) === null && android.advertisedName(raw(9, 0x09, 0x47)) === null && android.advertisedName(undefined) === null);

// iOS: none of it.
switches.__cfopAndroid = false;
later(31_000);
fresh();
fakeBle.android = null;
storage.clear();
await store.startScan();
await until(() => now().found.length === 1);
await store.stopScan();
await store.connectFound(ble.FAKE_DEVICE_ID, TEST_CUBE_MAC);
check('iOS: connects', await ready(), show());
check('iOS: no priority, and nothing noted', !fakeBle.log.some((entry) => entry.startsWith('requestConnectionPriority')) && android.linkedDevices().length === 0, show());
store.disconnect();
await until(() => !fakeBle.connected);

if (failures > 0) {
  console.error(`${failures} of ${checks} checks failed`);
  process.exit(1);
}
console.log(`Smart cubes on Android: ${checks} checks passed.`);
process.exit(0);
