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
    '@/lib/analytics': '${fakes}analytics.mts',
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
/** The name prefixes the last chooser was opened with. */
let chooserPrefixes: string[] = [];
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
      requestDevice: async (options: { filters: { namePrefix: string }[] }) => {
        chooserPrefixes = options.filters.map((f) => f.namePrefix);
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

/** A MAC that ends as the cube's name does but is not its MAC. */
const WRONG_SUFFIXED = 'CF:0D:00:11:7E:57';
/** A System ID holding a MAC as TI-style stacks make it: the MAC's bytes little-endian, FF:FE in the middle. */
const systemIdOf = (mac: string) => {
  const b = mac.split(':').reverse();
  return [...b.slice(0, 3), 'fe', 'ff', ...b.slice(3)].join('').toLowerCase();
};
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
  // The Bluetooth page's Manufacturer Data pasted, in the shape a GAN i4 shows
  // (a real one: 0x0001 0x000000f0b5d7f517c864636f6e00ffffffffffff), with
  // this cube's MAC in it: the MAC read is the one connected, saved, and used
  // again on the next connection, as a typed one is.
  const { readMacEntry } = await import('@/lib/smart-cube/mac-entry');
  const back = TEST_CUBE_MAC.split(':').reverse().join('').toLowerCase();
  const pasted = `0x0001 0x000000${back}64636f6e00ffffffffffff`;
  const entry = readMacEntry(pasted, NAME);
  check('web pasted: reads the cube\'s MAC', entry.mac === TEST_CUBE_MAC && entry.tailMatches === true, JSON.stringify(entry));
  const real = readMacEntry('0x0001 0x000000f0b5d7f517c864636f6e00ffffffffffff', 'GANi4_B5F0');
  check('web pasted: a real i4\'s reads as its MAC', real.mac === 'C8:17:F5:D7:B5:F0' && real.tailMatches === true, JSON.stringify(real));
  savedBefore({});
  const cube = fakeWebCube(NAME);
  chooserDevice = cube.device;
  await store.connect();
  check('web pasted: asks for the MAC', store.getSnapshot().status === 'needs-mac', show());
  await store.connectChosen(entry.mac ?? '');
  check('web pasted: connects with the MAC read', await ready() && store.getSnapshot().link?.mac === TEST_CUBE_MAC, show());
  check('web pasted: ... and saves that MAC', await until(() => savedMac() === TEST_CUBE_MAC), String(savedMac()));
  await disconnect(() => cube.connected);
  const again = fakeWebCube(NAME);
  chooserDevice = again.device;
  const { seen, stop } = watchStatuses();
  await store.connect();
  check('web pasted: next time connects with the saved MAC', await ready() && !seen.has('needs-mac'), `${show()} ${[...seen].join()}`);
  stop();
  await disconnect(() => again.connected);
}

{
  // A GATT connect that never settles (seen on macOS after the link that
  // asked for the MAC closed): it is given up and tried once more, and two
  // such end as a failure instead of connecting for ever.
  const { gattTiming } = await import('@/lib/smart-cube/gan-web-bluetooth');
  const before = gattTiming.connectMs;
  gattTiming.connectMs = 200;
  for (const [hangs, connects] of [[1, true], [3, false]] as const) {
    savedBefore({});
    const cube = fakeWebCube(NAME, { connectHangs: 0 });
    chooserDevice = cube.device;
    await store.connect();
    const stuck = fakeWebCube(NAME, { connectHangs: hangs });
    // The same cube, its next connects pending: swap the device's GATT for the hanging one.
    Object.assign(cube.device, { gatt: (stuck.device as unknown as { gatt: unknown }).gatt });
    // The dialog is on the MAC step all along: connecting, the retry, and back with the reason.
    const onStep = new Set<string>();
    const stopWatch = store.subscribe(() => onStep.add(`${store.getSnapshot().status}:${store.getSnapshot().macStep}`));
    const going = store.connectChosen(TYPED);
    await delay(50);
    check(`web connect pending ${hangs}: on the MAC step while connecting`, store.getSnapshot().status === 'connecting' && store.getSnapshot().macStep, show());
    await going;
    stopWatch();
    if (connects) {
      check('web connect pending: given up, then connects on the retry', await until(() => store.getSnapshot().status === 'connected', 4000), show());
      check('web connect pending: ... and leaves the MAC step once connected', !store.getSnapshot().macStep, show());
      check('web connect pending: ... on the MAC step until then', [...onStep].filter((v) => !v.startsWith('connected')).every((v) => v.endsWith(':true')), [...onStep].join());
      await disconnect(() => stuck.connected);
    } else {
      check('web connect pending twice: ends as a failure, back on the MAC step', await until(() => store.getSnapshot().status === 'needs-mac', 4000)
        && store.getSnapshot().problem === 'failed' && store.getSnapshot().macStep, show());
      check('web connect pending twice: ... never off the MAC step meanwhile', [...onStep].every((v) => v.endsWith(':true')), [...onStep].join());
    }
  }
  gattTiming.connectMs = before;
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

{
  // Nothing saved or advertised; the cube's Device Information holds its MAC
  // in the System ID (an EUI-64 with FF:FE in the middle, in the order
  // little-endian stacks read it): connected without asking.
  savedBefore({});
  const cube = fakeWebCube(NAME, { deviceInfo: { systemId: systemIdOf(TEST_CUBE_MAC), firmware: '1.2' } });
  chooserDevice = cube.device;
  const { seen, stop } = watchStatuses();
  await store.connect();
  check('web System ID: connects without asking for the MAC', await ready(), show());
  stop();
  check('web System ID: ... never asked', !seen.has('needs-mac'), [...seen].join());
  check('web System ID: ... as Gen4 with the MAC from the System ID',
    store.getSnapshot().link?.protocol === 'gen4' && store.getSnapshot().link?.mac === TEST_CUBE_MAC, JSON.stringify(store.getSnapshot().link));
  check('web System ID: ... and saves it', await until(() => savedMac() === TEST_CUBE_MAC), String(savedMac()));
  const info = store.getSnapshot().deviceInfo;
  check('web System ID: what was read is kept for the monitor',
    info?.values.systemId?.hex === systemIdOf(TEST_CUBE_MAC) && info.values.serial?.error === 'blocklisted' && info.values.firmware?.text === '1.2',
    JSON.stringify(info));
  await disconnect(() => cube.connected);
  // Next time the saved MAC is used at once.
  const again = fakeWebCube(NAME);
  chooserDevice = again.device;
  await store.connect();
  check('web System ID: the next connection uses the saved MAC', await ready(), show());
  await disconnect(() => again.connected);
}

{
  // Two guesses that fit the name: a wrong one first (in the System ID), the
  // right one in the firmware string. The one whose data reads is kept.
  savedBefore({});
  const cube = fakeWebCube(NAME, { deviceInfo: { systemId: systemIdOf(WRONG_SUFFIXED), firmware: `v1 ${TEST_CUBE_MAC.replaceAll(':', '')}` } });
  chooserDevice = cube.device;
  await store.connect();
  check('web two guesses: connects with the one whose data reads', await ready() && store.getSnapshot().link?.mac === TEST_CUBE_MAC,
    `${show()} ${store.getSnapshot().link?.mac}`);
  check('web two guesses: ... and saves that one', await until(() => savedMac() === TEST_CUBE_MAC), String(savedMac()));
  await disconnect(() => cube.connected);
}

for (const [label, deviceInfo] of [
  ['System ID without the MAC', { systemId: '0102030405060708' }],
  ['a wrong MAC that fits the name', { systemId: systemIdOf(WRONG_SUFFIXED) }],
  ['no Device Information service', undefined],
  ['System ID blocklisted', { systemId: 'blocklisted' as const }],
] as const) {
  // Nothing to use: asked for the MAC (not told one is wrong), only after trying, then typed in.
  savedBefore({});
  const cube = fakeWebCube(NAME, deviceInfo ? { deviceInfo } : {});
  chooserDevice = cube.device;
  const order: string[] = [];
  const stop = store.subscribe(() => { const s = store.getSnapshot().status; if (order.at(-1) !== s) order.push(s); });
  await store.connect();
  check(`web ${label}: asks for the MAC`,
    await until(() => store.getSnapshot().status === 'needs-mac', 15000) && store.getSnapshot().problem === null, show());
  stop();
  check(`web ${label}: ... after trying to connect`, order.indexOf('connecting') !== -1 && order.indexOf('connecting') < order.indexOf('needs-mac'), order.join());
  check(`web ${label}: ... the link is let go`, await until(() => !cube.connected), show());
  await store.connectChosen(TYPED);
  check(`web ${label}: the MAC typed in connects`, await ready(), show());
  await disconnect(() => cube.connected);
}

// --- browser: the steps of connecting, and what analytics is told
{
  const sent = () => (globalThis as { __analyticsEvents?: { event: string; properties: Record<string, unknown> }[] }).__analyticsEvents!;
  const since = (n: number) => sent().slice(n);
  const steps = (list: ReturnType<typeof sent>) => list.filter((e) => e.event === 'smart_cube_connect_step').map((e) => e.properties.step);
  const dialog = await import('@/lib/app-dialog');
  const noName = (list: ReturnType<typeof sent>) => list.every((e) => !JSON.stringify(e.properties).includes(NAME) && !JSON.stringify(e.properties).toUpperCase().includes(TEST_CUBE_MAC));

  // A MAC that cannot be read is said so, and no chooser opens.
  savedBefore({});
  let n = sent().length;
  await store.connect('AB:12');
  check('web invalid MAC: told so', store.getSnapshot().problem === 'invalid-mac', show());
  check('web invalid MAC: ... without opening the chooser', !steps(since(n)).includes('chooser_opened'), steps(since(n)).join());

  // Closing the chooser: a step, not a failure.
  chooserDevice = null;
  n = sent().length;
  await store.connect();
  const closed = since(n).find((e) => e.properties.step === 'chooser_closed');
  check('web chooser closed: noted as cancelled', closed?.properties.result === 'cancelled' && closed.properties.error_name === null, JSON.stringify(closed));
  check('web chooser closed: ... not as a failed attempt', !since(n).some((e) => e.event === 'smart_cube_connect_failed'));

  // A first cube: the brand picked, the chooser lists only its cubes, the MAC is asked for in the dialog.
  savedBefore({});
  check('web first cube: not known here', !settings.cubeKnownHere());
  dialog.closeAppDialog();
  const cube = fakeWebCube(NAME);
  chooserDevice = cube.device;
  n = sent().length;
  await store.connectBrand('gan');
  check('web first cube: the chooser lists GAN cubes only', chooserPrefixes.join() === 'GAN,MG', chooserPrefixes.join());
  check('web first cube: asks for the MAC', await until(() => store.getSnapshot().status === 'needs-mac', 15000), show());
  check('web first cube: ... in the dialog, opened by itself', dialog.getAppDialog() === 'smartCube');
  const failed = since(n).find((e) => e.event === 'smart_cube_connect_failed');
  check('web first cube: the attempt ends at mac_needed, by the chooser, flag off',
    failed?.properties.stage === 'mac_needed' && failed.properties.via === 'chooser' && failed.properties.flag === false && typeof failed.properties.attempt === 'number', JSON.stringify(failed?.properties));
  check('web first cube: steps in order', steps(since(n)).join() === 'model_picked,chooser_opened,chooser_closed,mac_shown,dialog_opened', steps(since(n)).join());
  check('web first cube: dialog_opened says auto', since(n).some((e) => e.properties.step === 'dialog_opened' && e.properties.source === 'auto'));

  // The MAC typed, its link failing once: tried again after a second, connected, no failure reported.
  cube.away = true;
  n = sent().length;
  const typing = store.connectChosen(TYPED);
  await delay(300);
  cube.away = false;
  await typing;
  check('web typed MAC, link fails once: connects on the second try', await ready(), show());
  check('web typed MAC, link fails once: ... with no failure reported', !since(n).some((e) => e.event === 'smart_cube_connect_failed'), JSON.stringify(since(n)));
  check('web typed MAC: the check after a first connection shows', await until(() => store.getSnapshot().verify), show());
  check('web typed MAC: ... noted', steps(sent()).includes('verify_shown'));
  check('web typed MAC: connected says flag off', since(n).some((e) => e.event === 'smart_cube_connected' && e.properties.flag === false));
  cube.cube.turn('R', 1);
  check('web check: a turn passes it', await until(() => settings.getSnapshot().verified) && steps(sent()).includes('verify_passed'));
  check('web check: the brand is kept, so the next connect skips the steps', settings.getSnapshot().webBrand === 'gan' && settings.cubeKnownHere());
  store.finishVerify();
  check('web check: Start ends it and closes the dialog', !store.getSnapshot().verify && dialog.getAppDialog() === null);
  await disconnect(() => cube.connected);

  // A typed MAC whose link fails twice: one failure, from the field.
  savedBefore({});
  const away = fakeWebCube(NAME);
  chooserDevice = away.device;
  await store.connect();
  await until(() => store.getSnapshot().status === 'needs-mac', 15000);
  away.away = true;
  n = sent().length;
  await store.connectChosen(TYPED);
  await until(() => store.getSnapshot().status === 'idle', 5000);
  const twice = since(n).filter((e) => e.event === 'smart_cube_connect_failed');
  check('web typed MAC, link fails twice: one failure, via the field', twice.length === 1 && twice[0].properties.via === 'field' && twice[0].properties.stage === 'failed', JSON.stringify(twice));
  check('web: no event carries the cube name or MAC', noName(sent()));
  dialog.closeAppDialog();
}

// --- pure: reading what is typed on the MAC step
{
  const { parseMac, formatMac } = await import('@/lib/smart-cube/gan-gen4');
  const { readMacEntry, macTailFromName } = await import('@/lib/smart-cube/mac-entry');
  const mac = (text: string) => { const b = parseMac(text); return b ? formatMac(b) : null; };
  check('parseMac: twelve digits alone (Windows)', mac('cf0d00007e57') === TEST_CUBE_MAC);
  check('parseMac: eleven digits are not a MAC', mac('cf0d00007e5') === null);
  check('tail: four digits give two bytes', macTailFromName('GANi4_B5F0') === 'B5:F0' && macTailFromName('GAN12ui--B3C') === null);
  const cases: [string, string, string | null, string, boolean | null][] = [
    ['CF0D0000', NAME, TEST_CUBE_MAC, 'plain', true],
    ['cf:0d:00:00', NAME, TEST_CUBE_MAC, 'colons', true],
    ['cf-0d-00-00-', NAME, TEST_CUBE_MAC, 'dashes', true],
    [TYPED, NAME, TEST_CUBE_MAC, 'dashes', true],
    ['cf0d00007e57', NAME, TEST_CUBE_MAC, 'plain', true],
    ['CF:0D:00:00:12:34', NAME, 'CF:0D:00:00:12:34', 'colons', false],
    ['CF:0D:00', NAME, null, 'invalid', null],
    ['CF0D0000', 'GAN12ui--B3C', null, 'invalid', null],
    ['AB:12:CD:34:5B:3C', 'GAN12ui--B3C', 'AB:12:CD:34:5B:3C', 'colons', true],
    ['cf:0d-00:00', NAME, TEST_CUBE_MAC, 'mixed', true],
  ];
  // The Bluetooth page's Manufacturer Data for a GAN i4 (chrome://bluetooth-internals,
  // a real cube's, 2026-12-19): bytes 3 to 8 of the data, backwards, are its MAC.
  const I4 = 'GANi4_B5F0';
  const I4_MAC = 'C8:17:F5:D7:B5:F0';
  cases.push(
    ['0x0001 0x000000f0b5d7f517c8', I4, I4_MAC, 'manufacturer_data', true],
    ['0x0001 0x000000f0b5d7f517c8…', I4, I4_MAC, 'manufacturer_data', true],
    ['  0x0001\n0x000000F0B5D7F517C8a1b2  ', I4, I4_MAC, 'manufacturer_data', true],
    ['0x0001 0x00 00 00 f0:b5:d7:f5:17:c8', I4, I4_MAC, 'manufacturer_data', true],
    ['0x004c 0x0215aabbccddeeff00 | 0x0101 0x000000f0b5d7f517c8', I4, I4_MAC, 'manufacturer_data', true],
    ['000000f0b5d7f517c8', I4, I4_MAC, 'manufacturer_data', true],
    ['0x0001 0x000000f0b5d7f517c8', 'GANi4_1234', null, 'manufacturer_data', false],
    ['0x0001 0x000000f0b5d7f517c8', 'GAN356i3', I4_MAC, 'manufacturer_data', null],
    ['0x004c 0x000000f0b5d7f517c8', I4, null, 'invalid', null],
    ['0x0001 0x000000f0b5d7f5', I4, null, 'invalid', null],
  );
  for (const [typed, name, want, format, tail] of cases) {
    const entry = readMacEntry(typed, name);
    check(`entry "${typed}" for ${name}`, entry.mac === want && entry.format === format && entry.tailMatches === tail, JSON.stringify(entry));
  }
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
  check('app: the check after a first connection shows in the app too', await until(() => store.getSnapshot().verify), show());
  await disconnect(() => ble.fakeBle.connected);
}

{
  // The app asks for no MAC in a dialog of its own and sends no connection steps.
  const dialog = await import('@/lib/app-dialog');
  const sent = (globalThis as { __analyticsEvents?: { event: string }[] }).__analyticsEvents!;
  const n = sent.length;
  dialog.closeAppDialog();
  savedBefore({});
  ble.resetFakeBle();
  Object.assign(ble.fakeBle, { name: NAME, advertisedMac: null });
  await scanAndPick();
  await until(() => store.getSnapshot().status === 'needs-mac' || store.getSnapshot().status === 'connected', 5000);
  check('app: no web step is noted', !sent.slice(n).some((e) => e.event === 'smart_cube_connect_step'));
  check('app: the dialog is not opened by the store', dialog.getAppDialog() === null);
  if (store.getSnapshot().status === 'connected') await disconnect(() => ble.fakeBle.connected);
  else store.disconnect();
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

// --- pure: guesses from Device Information, and a GAN driver given several MACs
{
  const { macCandidatesFromDeviceInfo, macsMatchingName, nameMacSuffix } = await import('@/lib/smart-cube/device-info');
  const guesses = (hex: string) => macCandidatesFromDeviceInfo({ values: { systemId: { hex } } });
  check('device info: EUI-64 little-endian gives the MAC', guesses(systemIdOf('AB:12:CD:34:EF:56')).includes('AB:12:CD:34:EF:56'));
  check('device info: EUI-64 in display order gives the MAC', guesses('ab12cdfffe34ef56').includes('AB:12:CD:34:EF:56'));
  check('device info: a MAC in text', macCandidatesFromDeviceInfo({ values: { firmware: { hex: '', text: 'SN ab-12-cd-34-ef-56' } } }).includes('AB:12:CD:34:EF:56'));
  check('device info: nothing from an empty or failed read', macCandidatesFromDeviceInfo({ values: { systemId: { error: 'blocklisted' } } }).length === 0
    && macCandidatesFromDeviceInfo(null).length === 0 && guesses('0000000000000000').length === 0);
  check('device info: name suffixes', nameMacSuffix('GANi4_B5F0') === 'B5F0' && nameMacSuffix('GAN12ui--B3C') === 'B3C'
    && nameMacSuffix('QY-QYSC-S-A0E6') === 'A0E6' && nameMacSuffix('GANicXXX') === null);
  check('device info: guesses kept by the name', macsMatchingName(guesses(systemIdOf('AB:12:CD:34:EF:56')), 'GANi4_EF56').join() === 'AB:12:CD:34:EF:56',
    macsMatchingName(guesses(systemIdOf('AB:12:CD:34:EF:56')), 'GANi4_EF56').join());

  const { readFileSync } = await import('node:fs');
  const { GAN_GEN2, GAN_GEN4 } = await import('@/lib/smart-cube/gan-protocols');
  for (const [file, protocol] of [['gan-gen4-GANi4.json', GAN_GEN4], ['gan-gen2-GAN12ui.json', GAN_GEN2]] as const) {
    const capture = JSON.parse(readFileSync(new URL(`./fixtures/smart-cube/${file}`, import.meta.url), 'utf8'));
    const right: string = capture.device.mac.toUpperCase();
    const wrong = `${right.slice(0, 9)}${((parseInt(right.slice(9, 11), 16) + 1) & 0xff).toString(16).padStart(2, '0').toUpperCase()}${right.slice(11)}`;
    const driver = protocol.createDriver({ deviceName: capture.device.name, macs: [wrong, right], probe: true });
    const sent: number[] = [];
    let ended = false;
    const ctx = { now: () => 0, send: () => { sent.push(1); }, emit() {}, disconnect: () => { ended = true; }, setTimeout() {} };
    driver.start?.(ctx);
    const events: string[] = [];
    for (const r of capture.traffic) {
      if (r.op !== 'notify') continue;
      events.push(...driver.receive(ctx, r.characteristic, Uint8Array.from(Buffer.from(r.data, 'hex')), r.t).events.map((e) => e.type));
    }
    check(`probe ${file}: keeps the MAC whose data reads`, driver.mac === right, String(driver.mac));
    check(`probe ${file}: ... and reads the cube with it`, events.includes('MOVE') && !ended, events.slice(0, 5).join());
    const lone = protocol.createDriver({ deviceName: capture.device.name, macs: [wrong], probe: true });
    for (const r of capture.traffic) if (r.op === 'notify') lone.receive(ctx, r.characteristic, Uint8Array.from(Buffer.from(r.data, 'hex')), r.t);
    check(`probe ${file}: a wrong MAC alone is never kept`, lone.mac === wrong && lone.receive(ctx, '', new Uint8Array(20), 0).valid === undefined);
  }
}

// The web's MAC guide: which browser's pages to copy.
{
  const { macGuideEnvironment, flagsUrl, internalsUrl, IOS_APP_RELEASED } = await import('@/lib/smart-cube/mac-guide');
  const UA = {
    chromeMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    edgeMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
    chromeWindows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    edgeWindows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
    chromeAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    edgeAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0',
  };
  const expect = { chromeMac: 'chrome', edgeMac: 'edge', chromeWindows: 'chrome', edgeWindows: 'edge', chromeAndroid: 'chrome', edgeAndroid: 'edge' } as const;
  for (const [name, ua] of Object.entries(UA)) {
    const env = macGuideEnvironment(ua);
    const browser = expect[name as keyof typeof expect];
    check(`guide ${name}: ${browser}`, env.browser === browser, JSON.stringify(env));
  }
  const firstWay = { chromeMac: 'internals', edgeMac: 'internals', chromeWindows: 'internals', edgeWindows: 'internals', chromeAndroid: 'internals', edgeAndroid: 'internals' } as const;
  for (const [name, ua] of Object.entries(UA)) {
    const env = macGuideEnvironment(ua);
    const way = firstWay[name as keyof typeof firstWay];
    check(`guide ${name}: ${way} first`, env.ways[0] === way && env.ways.includes('app') === IOS_APP_RELEASED && env.ways.length === (IOS_APP_RELEASED ? 3 : 2), JSON.stringify(env));
  }
  check('guide: every system the same ways', Object.values(UA).every((ua) => macGuideEnvironment(ua).ways.join() === macGuideEnvironment(UA.chromeWindows).ways.join()));
  check('guide: Android reads as Android', macGuideEnvironment(UA.chromeAndroid).os === 'android');
  check('guide: Edge Bluetooth page', internalsUrl('edge') === 'edge://bluetooth-internals/#devices');
  check('guide: Chrome flag', flagsUrl('chrome') === 'chrome://flags/#enable-experimental-web-platform-features');
  check('guide: Edge flag', flagsUrl('edge') === 'edge://flags/#enable-experimental-web-platform-features');
}

await delay(50);
if (failures > 0) {
  console.error(`${failures} of ${checks} check(s) failed`);
  process.exit(1);
}
console.log(`All ${checks} smart cube MAC checks passed`);
process.exit(0);
