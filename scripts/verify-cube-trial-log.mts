// The Android trial build's log of a smart cube (lib/smart-cube/cube-trial.ts),
// through the real store and transport over a stand-in plugin: why a packet
// is invalid, with its length and never what is in it (one of them holds the
// cube's address); every turn, the turns asked for again, a state taken from
// the cube, a lost link and its return; and that the search and the first
// connection stay in it however long it gets. The packets of a real GAN i4
// (scripts/fixtures) are read too. Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-cube-trial-log.mts
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

process.env.NEXT_PUBLIC_CUBE_TRIAL = '1';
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
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'Android', maxTouchPoints: 5 } });
Object.assign(globalThis, { __cfopNative: true, __cfopAndroid: true });

const load = (specifier: string) => import(specifier);
const { trialLines, clearTrial, noteTrial } = await import('@/lib/smart-cube/cube-trial');
const { tellingHandlers } = await import('@/lib/smart-cube/cube-trial-client');
const { startCubeSession } = await import('@/lib/smart-cube/cube-session');
const { GAN_GEN4 } = await import('@/lib/smart-cube/gan-protocols');
const { TEST_CUBE_MAC } = await import('@/lib/smart-cube/test-cube');
const store = await import('@/lib/smart-cube-store');
const { fakeBle, resetFakeBle, BleClient, FAKE_DEVICE_NAME } = await load('@capacitor-community/bluetooth-le') as typeof import('./fakes/bluetooth-le.mjs');

let failures = 0;
let checks = 0;
function check(label: string, ok: boolean, detail = '') {
  checks++;
  if (ok) return;
  failures++;
  console.error(`FAIL ${label}${detail ? `: ${detail}` : ''}`);
}
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
async function until(condition: () => boolean, ms = 4000) {
  const end = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > end) return false;
    await delay(5);
  }
  return true;
}
const text = () => trialLines().join('\n');
const has = (part: string | RegExp) => (typeof part === 'string' ? text().includes(part) : part.test(text()));

// A real i4: three answers about its hardware are the only packets not valid, and each is told why.
{
  const capture = JSON.parse(readFileSync(new URL('./fixtures/smart-cube/gan-gen4-GANi4.json', import.meta.url), 'utf8')) as {
    device: { name: string; mac: string }; traffic: { op: string; data: string }[];
  };
  const { mac, name } = capture.device;
  const handlers = tellingHandlers({ onEvent: () => {}, onDisconnect: () => {} }, 'gen4', []);
  const session = startCubeSession(GAN_GEN4, 'gan', name, GAN_GEN4.createDriver({ deviceName: name, macs: [mac] }), handlers, { write: async () => {}, close: () => {} });
  const notified = capture.traffic.filter((t) => t.op === 'notify');
  for (const { data } of notified) session.receive(GAN_GEN4.notify[0].characteristic, new Uint8Array(Buffer.from(data, 'hex')));
  session.receive(GAN_GEN4.notify[0].characteristic, new Uint8Array(7));
  const invalid = trialLines().filter((line) => line.includes('INVALID'));
  check('each invalid packet is told', invalid.length === 4, invalid.join(' | '));
  for (const kind of ['0xff', '0xf6', '0xf5']) check(`${kind}: its length and kind`, invalid.some((line) => line.endsWith(`20 bytes, first byte ${kind}: an answer the reader does not use, about the hardware`)), invalid.join(' | '));
  check('half a message is told as such', invalid.some((line) => line.endsWith('7 bytes, too short or not to be read')), invalid.join(' | '));
  const backwards = mac.split(':').reverse().join('').toLowerCase();
  check('the address is in none of it', !has(backwards) && !has(mac.replaceAll(':', '').toLowerCase()) && !has(mac));
  session.close('end of the capture');
  const turns = trialLines().filter((line) => / turns /.test(line));
  check('every turn is in it', turns.length > 0 && has(/turns [URFDLB]'?( [URFDLB]'?)* \(\d+, number \d+ to \d+, \d+ ms by the cube, \d+ ms here\)/), turns.join(' | '));
  check('the kinds are counted as the link ends', has('valid, 4 invalid (0xff 1, 0xf6 1, 0xf5 1, unread 1)'), trialLines().at(-1));
}

// Found, connected, turned, a turn lost, the link lost and back: all in one log.
clearTrial();
resetFakeBle();
fakeBle.android = {
  deviceId: TEST_CUBE_MAC, initializedWith: [], scannedWith: [], nameless: false, connectsToFail: 0,
  refuse: null, away: false, enabled: true, others: [],
};
await store.startScan();
await until(() => store.getSnapshot().found.length === 1);
await store.connectFound(TEST_CUBE_MAC);
check('connected', await until(() => store.getSnapshot().state !== null), store.getSnapshot().status);
check('the search is in it', has(`CUBE found ${TEST_CUBE_MAC}: name "${FAKE_DEVICE_NAME}"`), text());
check('what the cube is asked', has('asked the cube for its state') && has('asked the cube for its hardware'), text());
check('its state is known', has('state is known'), text());
fakeBle.cube.turn('R', 1);
fakeBle.cube.turn('U', 3);
check('turns are told after a pause', await until(() => has("turns R U' (2, number 1 to 2")), text());
fakeBle.cube.fault('drop-move');
fakeBle.cube.turn('F', 1);
fakeBle.cube.turn('D', 1);
check('a turn that did not arrive is asked for', await until(() => has('asked the cube for turns that did not arrive: 2 up to number 3')), text());
await BleClient.disconnect(TEST_CUBE_MAC);
// Turned while the link is down: nobody saw it.
fakeBle.cube.turn('B', 1);
check('the loss is told, and why', await until(() => has('the cube is lost (dropped), tried again for 30 s') && has('screen: connected, connecting again')), text());
check('and the return', await until(() => has(/the cube is back after \d+ ms/)), text());
check('the state taken from the cube then is told', await until(() => has('not the one its turns gave')), text());
check('the first connection is still in it', text().indexOf('CUBE found') < text().indexOf('the cube is lost'), text());
store.disconnect();
await until(() => !fakeBle.connected);

// A result's way: each mark, what is missing said so, and only the longest told.
{
  const { resultWayLine } = await import('@/lib/result-trial');
  const line = resultWayLine('the last turn', {
    marks: new Map([['context made', 40.4], ['shaders linked', 210]] as const), contextMs: 11.6, programs: 6,
    frames: [{ at: 30, ms: 280, what: 'scripts 200, layout 40' }], tasks: [], files: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ at: n * 10, ms: n, what: `${n}.js` })),
  });
  check('a result’s way in one line', line === 'the result’s way, ms after the last turn: context made 40 in 12, shaders asked for not seen, shaders linked 210 (6), first cube frame begun not seen, '
    + 'first cube frame drawn not seen, transition ready not seen, fonts ready not seen; long frames 30+280 (scripts 200, layout 40); long tasks none; files 30+3 (3.js) 40+4 (4.js) 50+5 (5.js) 60+6 (6.js) 70+7 (7.js) and 2 more', line);
}

// However long: the start and the end stay.
for (let i = 1; i <= 2000; i++) noteTrial(`line ${i}`);
check('a long log keeps its start', has('CUBE found') && has('the cube is lost'), trialLines()[0]);
check('... and its end', trialLines().at(-1)?.endsWith('line 2000') === true, trialLines().at(-1));
check('... and says what went', has(/\(\d+ lines left out here\)/) && trialLines().length <= 801, `${trialLines().length}`);
clearTrial();
check('Clear empties it', trialLines().length === 0);

if (failures > 0) {
  console.error(`${failures} of ${checks} checks failed`);
  process.exit(1);
}
console.log(`The trial log: ${checks} checks passed.`);
process.exit(0);
