// Checks what the app says of a device it cannot connect, through the real
// store and browser transport over stand-in Bluetooth devices: every protocol
// the app knows is still picked, GAN's other devices and failed reads are
// each told by their own name (`unsupported_kind`), the failure shows without
// waiting for that, and the event carries nothing but fixed values. The
// devices are made from what docs/smart-cube.md ("GAN devices") lists.
// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-unsupported-cube.mts
import { register } from 'node:module';

const fakes = new URL('./fakes/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`
  const fakes = {
    '@/lib/native': '${fakes}native.mts',
    '@/lib/analytics': '${fakes}analytics.mts',
    'fake:web-gatt': '${fakes}web-gatt.mts',
  };
  export async function resolve(specifier, context, next) {
    if (specifier in fakes) return { url: fakes[specifier], shortCircuit: true };
    return next(specifier, context);
  }
`)}`);

type Fake = import('./fakes/web-gatt.mjs').FakeGatt;
type Options = import('./fakes/web-gatt.mjs').FakeGattOptions;
type Services = import('./fakes/web-gatt.mjs').FakeServices;

const events = new EventTarget();
const storage = new Map<string, string>();
const page = { hidden: false };
let chosen: Fake | null = null;
let asked: { filters: { namePrefix: string }[]; optionalServices: string[]; optionalManufacturerData: number[] } | null = null;
Object.assign(globalThis, {
  window: globalThis,
  isSecureContext: true,
  location: { pathname: '/', origin: 'http://localhost', hostname: 'localhost' },
  document: page,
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
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
    maxTouchPoints: 0,
    bluetooth: {
      requestDevice: async (options: NonNullable<typeof asked>) => {
        asked = options;
        chosen!.allowed = options.optionalServices;
        return chosen!.device;
      },
    },
  },
});

const store = await import('@/lib/smart-cube-store');
const { identifyTiming } = await import('@/lib/smart-cube/gan-web-bluetooth');
const { CUBE_FAMILIES, CUBE_NAME_PREFIXES } = await import('@/lib/smart-cube/protocols');
const { GAN_CIC_LIST } = await import('@/lib/smart-cube/gan-gen4');
const specifier = 'fake:web-gatt';
const { fakeGatt } = await import(specifier) as typeof import('./fakes/web-gatt.mjs');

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
const text = (words: string) => new TextEncoder().encode(words);
const sent = () => (globalThis as { __analyticsEvents?: { event: string; properties: Record<string, unknown> }[] }).__analyticsEvents!;
const failed = () => sent().filter((e) => e.event === 'smart_cube_connect_failed');

const MAC = 'CF:0D:00:00:7E:57';
const SERIAL = 'SN7E57CAFE';

// --- the protocols the app knows, each picked as before
const NAMES: Record<string, string> = { gan: 'GANx_7E57', giiker: 'GiC7E57', gocube: 'GoCube_7E57', qiyi: 'QY-QYSC-S-7E57' };
for (const family of CUBE_FAMILIES) {
  for (const protocol of family.protocols) {
    const services: Services = { '1800': {}, '180a': {} };
    for (const { service, characteristic } of protocol.write) (services[service] ??= {})[characteristic] = { write: true };
    for (const { service, characteristic } of protocol.notify) (services[service] ??= {})[characteristic] = { ...services[service][characteristic], notify: true };
    const name = NAMES[family.brand] ?? `${family.prefixes[0]}2_7E57`;
    chosen = fakeGatt(name, services);
    await store.connect(family.mac === 'none' ? '' : MAC);
    const link = store.getSnapshot().link;
    check(`${name} with ${protocol.id}'s service connects as it`, link?.protocol === protocol.id && link.brand === family.brand,
      `${store.getSnapshot().status} ${store.getSnapshot().problem} ${link?.protocol}`);
    store.disconnect();
    await until(() => !chosen!.connected);
  }
}
check('the chooser lists the devices it listed', asked!.filters.map((f) => f.namePrefix).join() === CUBE_NAME_PREFIXES.join()
  && asked!.filters.every((f) => Object.keys(f).join() === 'namePrefix'), JSON.stringify(asked!.filters));
check('the chooser asks for the manufacturer data it asked for', asked!.optionalManufacturerData.join() === GAN_CIC_LIST.join());
check('no protocol the app knows is told as a failure of kind', failed().every((e) => e.properties.unsupported_kind === null), JSON.stringify(failed()));

// --- what is not supported, told apart
const info = (model?: string): Services => ({ '1800': {}, '180a': { ...(model ? { '2a24': { value: text(model) } } : {}), '2a25': { value: text(SERIAL) } } });
const GEN1 = { fff2: {}, fff4: { notify: true }, fff5: {}, fff6: {}, fff7: {} };
const TIMER = { fff2: {}, fff3: {}, fff5: { notify: true, write: true } };
const ROBOT2 = {
  fff1: { write: true }, fff2: {}, fff3: { write: true }, fff4: { write: true, notify: true }, fff5: { write: true },
  fff6: { write: true }, fff7: { write: true }, fff8: { write: true },
};
const QIYI = { fff4: {}, fff5: { write: true }, fff6: { write: true, notify: true }, fff7: {} };
const NAME = 'GAN-SECRET-7E57';
const cases: [string, string | undefined, Services, Options, string][] = [
  ['GAN356 i (Gen1)', NAME, { ...info(), fff0: GEN1 }, {}, 'gan_gen1'],
  ['GAN timer, by its model', NAME, { ...info('GAN CubeTimerLG'), fff0: TIMER }, {}, 'gan_timer'],
  ['GAN timer without a model', NAME, { ...info(), fff0: TIMER }, {}, 'gan_timer'],
  ['GAN Halo timer (FFF7 too)', NAME, { ...info(), fff0: { ...TIMER, fff7: { notify: true, write: true } } }, {}, 'gan_timer'],
  ['GAN robot V1, by its model', NAME, { ...info('GAN RobotCube'), fff0: { fff1: { write: true }, fff2: {}, fff3: { write: true } } }, {}, 'gan_robot'],
  ['GAN robot V2, by its model', NAME, { ...info('GAN RobotCubeV2'), fff0: ROBOT2 }, {}, 'gan_robot'],
  ['GAN robot V2 without a model', NAME, { ...info(), fff0: ROBOT2 }, {}, 'gan_robot'],
  ['a GAN name on a QiYi cube', NAME, { ...info(), fff0: QIYI }, {}, 'qiyi'],
  ['a GAN name on a MoYu cube', NAME, { ...info(), '0783b03e-7735-b5a0-1760-a305d2795cb0': {} }, {}, 'moyu32'],
  ['FFF0 with something else in it', NAME, { ...info(), fff0: { fff1: {}, fff9: {} } }, {}, 'fff0_other'],
  ['FFF0 as Gen1 but written to as a robot', NAME, { ...info(), fff0: { ...GEN1, fff3: { write: true } } }, {}, 'fff0_other'],
  ['FFF0 whose characteristics cannot be read', NAME, { ...info(), fff0: GEN1 }, { characteristics: 'fail' }, 'fff0_unread'],
  ['FFF0, the link dropping meanwhile', NAME, { ...info(), fff0: GEN1 }, { dropsWhileRead: true }, 'fff0_unread'],
  ['a newer GAN (a service the app does not know)', NAME, { ...info(), '0000beef-1111-2222-3333-444455556666': { fff1: {} } }, {}, 'unknown_service'],
  ['only a service the app does not know', NAME, { '0000beef-1111-2222-3333-444455556666': {} }, {}, 'none_visible'],
  ['no service at all', NAME, {}, {}, 'none_visible'],
  ['the list of services fails', NAME, info(), { listFails: 'NetworkError' }, 'read_failed'],
  ['the list fails, FFF0 answers when asked for', NAME, { ...info(), fff0: GEN1 }, { listFails: 'NetworkError' }, 'gan_gen1'],
  ['a GoCube name with no GoCube service', 'Rubiks_7E57', info(), {}, 'unknown_service'],
  ['no name', undefined, info(), {}, 'unknown_name'],
];
const KINDS = new Set([...cases.map((c) => c[4]), 'gen2', 'gen3', 'gen4', 'giiker', 'gocube']);
const KEYS = 'attempt,brand,flag,platform,protocol,stage,unsupported_kind,via';
for (const [label, name, services, options, want] of cases) {
  chosen = fakeGatt(name, services, options);
  const before = failed().length;
  await store.connect();
  check(`${label}: said not supported`, store.getSnapshot().status === 'idle' && store.getSnapshot().problem === 'unsupported', store.getSnapshot().problem ?? '');
  await until(() => failed().length > before);
  const event = failed().at(-1);
  check(`${label}: ${want}`, failed().length === before + 1 && event?.properties.unsupported_kind === want && event.properties.stage === 'unsupported',
    JSON.stringify(event?.properties));
  check(`${label}: the link is ended`, !chosen.connected && (want === 'unknown_name' || chosen.log.includes('disconnect')), chosen.log.join());
}

// --- a device that does not answer: the failure shows at once, the event soon after
identifyTiming.totalMs = 300;
for (const [label, options] of [['characteristics', { characteristics: 'hang' }], ['model', { readHangs: true }]] as const) {
  chosen = fakeGatt(NAME, { ...info('GAN CubeTimerLG'), fff0: TIMER }, options);
  const before = failed().length;
  const start = performance.now();
  await store.connect();
  const shown = performance.now() - start;
  check(`${label} never answer: the failure shows at once`, store.getSnapshot().problem === 'unsupported' && shown < 150, `${Math.round(shown)} ms`);
  check(`${label} never answer: ... before the kind is known`, failed().length === before);
  check(`${label} never answer: told in time`, await until(() => failed().length === before + 1, 600), JSON.stringify(failed().at(-1)));
  check(`${label} never answer: ... the link ended`, !chosen.connected);
  await delay(50);
  check(`${label} never answer: ... once`, failed().length === before + 1);
}
identifyTiming.totalMs = 60_000;
{
  chosen = fakeGatt(NAME, { ...info(), fff0: TIMER }, { characteristics: 'hang' });
  let before = failed().length;
  await store.connect();
  page.hidden = true;
  events.dispatchEvent(new Event('visibilitychange'));
  check('page left meanwhile: told at once', await until(() => failed().length === before + 1, 100) && !chosen.connected);
  page.hidden = false;

  // The same device again at once: the first look ends, and both attempts are told apart.
  before = failed().length;
  await store.connect();
  const again = store.connect();
  await again;
  events.dispatchEvent(new Event('visibilitychange'));
  check('connected again meanwhile: the first is told', await until(() => failed().length === before + 1, 100));
  page.hidden = true;
  events.dispatchEvent(new Event('visibilitychange'));
  await until(() => failed().length === before + 2, 100);
  const [first, second] = failed().slice(before);
  check('connected again meanwhile: ... each with its own attempt', !!second && Number(second.properties.attempt) === Number(first.properties.attempt) + 1,
    JSON.stringify([first?.properties, second?.properties]));
  check('connected again meanwhile: ... and no link stays', !chosen.connected, chosen.log.join());
  page.hidden = false;
}

// --- nothing that names a device leaves
for (const { properties } of failed()) {
  check('the event has its fixed properties only', Object.keys(properties).sort().join() === KEYS, Object.keys(properties).join());
  check('the kind is one of the list', properties.unsupported_kind === null || KINDS.has(String(properties.unsupported_kind)), String(properties.unsupported_kind));
  check('every value is a short word, a number or a flag', Object.values(properties).every((v) => v === null || typeof v === 'boolean' || typeof v === 'number'
    || (typeof v === 'string' && /^[a-z0-9_]{1,20}$/.test(v))), JSON.stringify(properties));
}
const all = JSON.stringify(sent()).toLowerCase();
for (const secret of ['secret', '7e57', MAC, SERIAL, 'cubetimer', 'robotcube', 'beef', '-0000-1000-8000', '0783b03e']) {
  check(`no event carries "${secret}"`, !all.includes(secret.toLowerCase()));
}

if (failures > 0) {
  console.error(`${failures} of ${checks} check(s) failed`);
  process.exit(1);
}
console.log(`Unsupported cubes: ${checks} checks passed`);
process.exit(0);
