// Run with Node 24, on the iOS app's web files (npm run build:ios:web):
// node --import ./scripts/register-src-alias.mjs scripts/verify-native-intros.mts [folder, default out]
//
// The cube's trademark is allowed on the website only, and so is the German
// Zauberwürfel, which may be one. In the app, the three lists' intros
// (PageIntro) never say it, in any language, nor does any other of its words;
// that the website's French, German and Thai intros do is checked by
// verify-locale-pages.mts.
//
// And what the app says while it looks for a cube, when it finds none and
// when it needs the cube's MAC is there to its last word, in every language
// on narrow phones: the end of each is what the person has to do. While the app
// is not allowed to use Bluetooth, Open Settings is there in place of the
// buttons to connect, whole also in letters 4 % wider, and they are back once
// it is allowed. A stand-in answers for the app's native side; there is no
// Bluetooth.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { chromium, type Page } from 'playwright';
import { LOCALES, WORDS_FOLDER } from '@/i18n/locales';
import { MESSAGES } from '@/i18n/messages';
import { live } from './browser-state.mts';

const ROOT = process.argv[2] ?? 'out';
const TRADEMARK = /rubik|ルービック|鲁比克|魯比克|รูบิ[คก]|zauberwürfel/i;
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

/** The app's native side: Bluetooth on (not allowed with #denied, until `allow` is called), and nothing nearby until `advertise` is called. */
function native() {
  type Result = { device: { deviceId: string; name: string }; localName: string };
  const w = window as unknown as Record<string, unknown> & { advertise: (name: string) => void; allow: () => void; asked: string[] };
  let allowed = location.hash !== '#denied';
  let active = (state: { isActive: boolean }) => { void state; };
  w.asked = [];
  let found = (result: Result) => { void result; };
  const answers: Record<string, unknown> = {
    'BluetoothLe.isEnabled': { value: true }, 'BluetoothLe.getDevices': { devices: [] }, 'BluetoothLe.getConnectedDevices': { devices: [] }, 'NativeBridge.get': { value: null }, 'NativeBridge.sideStrip': { strip: null },
    'Preferences.get': { value: null }, 'Preferences.keys': { keys: [] }, 'Network.getStatus': { connected: true, connectionType: 'wifi' }, 'App.getState': { isActive: true },
  };
  const plugin = (name: string, methods: string[]) => ({ name, methods: [...methods.map((m) => ({ name: m, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'callback' }] });
  w.webkit = { messageHandlers: { bridge: { postMessage() {} } } };
  w.Capacitor = {
    PluginHeaders: [
      plugin('NativeBridge', ['get', 'set', 'remove', 'keepAwake', 'setAppearance', 'ready', 'sideStrip', 'debugLog', 'appInfo']), plugin('Preferences', ['get', 'set', 'remove', 'keys', 'clear']),
      plugin('Network', ['getStatus']), plugin('App', ['getLaunchUrl', 'getState', 'getInfo']), plugin('BluetoothLe', ['initialize', 'isEnabled', 'getDevices', 'getConnectedDevices', 'requestLEScan', 'stopLEScan', 'disconnect', 'openAppSettings']),
    ],
    nativePromise: async (name: string, method: string) => {
      if (name === 'BluetoothLe') w.asked.push(method);
      if (method === 'initialize' && !allowed) throw new Error('BLE permission denied');
      return answers[`${name}.${method}`] ?? (name === 'App' ? undefined : {});
    },
    nativeCallback: (_: string, __: string, options: { eventName?: string }, call: (result: unknown) => void) => {
      if (options?.eventName === 'onScanResult') found = call;
      if (options?.eventName === 'appStateChange') active = call;
      return '0';
    },
  };
  // Back from Settings, where Bluetooth was allowed.
  w.allow = () => { allowed = true; active({ isActive: true }); };
  w.advertise = (name) => found({ device: { deviceId: 'stand-in', name }, localName: name });
}
const WIDTHS = [320, 390, 411];
const PANEL = '[data-ui="SmartCubePanel"]';
const cut: string[] = [];
let sentences = 0;
/** `sentence` is in `row`, whole, at each width, in the size of a sentence to be read. */
async function whole(page: Page, row: string, sentence: string, where: string) {
  const line = page.locator(row).getByText(sentence, { exact: true });
  await line.waitFor();
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    const { lost, size } = await line.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const words = [...range.getClientRects()];
      let lost = words.some(({ left, right }) => left < 0 || right > innerWidth);
      for (let at: Element | null = element; at && !at.matches('[data-ui="SettingRow"]'); at = at.parentElement) {
        const box = at.getBoundingClientRect();
        if (getComputedStyle(at).overflowX !== 'visible' && words.some(({ right, bottom }) => right > box.right + 1 || bottom > box.bottom + 1)) lost = true;
      }
      return { lost, size: getComputedStyle(element).fontSize };
    });
    sentences++;
    if (lost || size !== '14px') cut.push(`${where}, ${width} px: ${lost ? 'cut off' : `${size}, not 14px`}: ${sentence}`);
  }
}
/** Not allowed to use Bluetooth: one green button, Open Settings, and once allowed Find cubes in its place. */
async function denied(page: Page, says: (typeof MESSAGES)[keyof typeof MESSAGES], locale: string) {
  // A page of its own: the hash alone would not load it anew.
  await page.goto('about:blank');
  await page.goto(`${base}/solve/cross/#denied`);
  await page.waitForFunction((lang) => document.documentElement.lang === lang, locale);
  const chip = '[data-ui="CubeConnection"]';
  await live(page, chip);
  await page.locator(chip).click();
  await whole(page, PANEL, says['smartCube.problem.bluetoothDenied'], `${locale}, Bluetooth not allowed`);
  const settings = page.locator('[data-ui="SmartCubePanel.openSettings"]');
  const buttons = () => page.locator(`${PANEL} [data-ui="SettingRow"]`).first().getByRole('button').allInnerTexts();
  assert.deepEqual(await buttons(), [says['smartCube.openSettings']], `${locale}: Open Settings alone while Bluetooth is not allowed`);
  for (const wider of [0, 0.04]) {
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      const fits = await settings.evaluate((button, more) => {
        button.style.letterSpacing = '';
        const range = document.createRange();
        range.selectNodeContents(button);
        if (more) button.style.letterSpacing = `${(range.getBoundingClientRect().width * more) / button.textContent!.length}px`;
        const words = range.getBoundingClientRect(), box = button.getBoundingClientRect(), row = button.closest('[data-ui="SettingRow"]')!.getBoundingClientRect();
        return range.getClientRects().length === 1 && words.left >= box.left && words.right <= box.right && box.left >= row.left && box.right <= row.right;
      }, wider);
      if (!fits) cut.push(`${locale}, ${width} px${wider ? ', letters 4 % wider' : ''}: Open Settings does not fit`);
    }
  }
  await settings.click();
  await page.waitForFunction(() => (window as unknown as { asked: string[] }).asked.includes('openAppSettings'));
  await page.evaluate(() => { (window as unknown as { allow: () => void }).allow(); });
  await settings.waitFor({ state: 'detached' });
  assert.deepEqual(await buttons(), [says['smartCube.scan']], `${locale}: Find cubes is back once Bluetooth is allowed`);
  await page.locator(PANEL).getByRole('button', { name: says['smartCube.scan'], exact: true }).click();
  await page.locator(PANEL).getByText(says['smartCube.status.scanning'], { exact: true }).waitFor();
}

await Promise.all([0, 1, 2].map(async (lane) => {
  for (const locale of LOCALES.filter((_, i) => i % 3 === lane)) {
    const context = await browser.newContext({ locale, viewport: { width: 390, height: 800 } });
    await context.addInitScript(native);
    const page = await context.newPage();
    const says = MESSAGES[locale];
    await page.goto(`${base}/pll/random/`);
    await page.waitForFunction((lang) => document.documentElement.lang === lang, locale);
    const gear = '[data-ui="PracticeToolbar"] > button';
    await live(page, gear);
    await page.locator(gear).click();
    // The dialog looks for a cube as it opens.
    await page.locator('dialog [data-ui="CubeConnection"]').click();
    const press = (name: string) => page.locator(PANEL).getByRole('button', { name, exact: true }).click();
    await whole(page, PANEL, says['smartCube.status.scanning'], `${locale}, looking for a cube`);
    await press(says['smartCube.stopScan']);
    await whole(page, PANEL, says['smartCube.problem.noneFound'], `${locale}, none found`);
    // The practice's settings say it too.
    await page.keyboard.press('Escape');
    await page.locator(PANEL).waitFor({ state: 'detached' });
    if (!await page.locator('dialog [data-ui="CubeConnection"]').count()) await page.locator(gear).click();
    await whole(page, 'dialog [data-ui="SettingRow"]', says['smartCube.problem.noneFound'], `${locale}, none found, in the practice's settings`);
    await page.locator('dialog [data-ui="CubeConnection"]').click();
    await page.locator(PANEL).getByText(says['smartCube.status.scanning'], { exact: true }).waitFor();
    // A GAN that tells no MAC.
    await page.evaluate(() => { (window as unknown as { advertise: (name: string) => void }).advertise('GAN12uiFP_7E57'); });
    await press(says['smartCube.connectFound']);
    await whole(page, PANEL, says['smartCube.status.needsMac'], `${locale}, the MAC to type`);
    await denied(page, says, locale);
    await context.close();
  }
}));
await browser.close();
files.close();
assert.deepEqual(cut, [], 'the app\'s words on finding a cube are not to be read whole');
assert.equal(words.size, LOCALES.length * 3, 'an intro was not read in its own language');
assert.deepEqual(named, [], 'the app names the cube by its trademark');

// Every word the app has, but the smart cube with the name in its own.
const media = join(ROOT, WORDS_FOLDER);
const sources = (await readdir(media)).filter((name) => /^words\..*\.json$/.test(name));
assert.equal(sources.length, LOCALES.length, 'a file of words for each language');
const said: string[] = [];
for (const name of sources) {
  const { messages, captions } = JSON.parse(await readFile(join(media, name), 'utf8')) as Record<'messages' | 'captions', Record<string, string>>;
  for (const [key, text] of Object.entries({ ...messages, ...captions })) if (TRADEMARK.test(text.replaceAll(/Rubik's\sConnected/g, ''))) said.push(`${name} ${key}: ${text}`);
}
assert.deepEqual(said, [], 'the app names the cube by its trademark');
console.log(`ok: ${words.size} list intros in the app and its ${sources.length} languages' words, none with the cube's trademark; ${sentences} times a sentence on finding a cube, each whole`);
