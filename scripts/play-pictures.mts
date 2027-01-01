// Run with Node 24 and ffmpeg, on the apps' web files (npm run build:ios:web):
// node --import ./scripts/register-src-alias.mjs scripts/play-pictures.mts [options]
//
// Google Play's pictures (docs/google-play/README.md), into the folder's
// <Play language>/images as fastlane's supply names them:
// - phoneScreenshots/1.png to 6.png, 9:16: the App Store's words, in its order,
//   over the app's screen, set in no drawn device (Google asks for none);
// - sevenInchScreenshots and tenInchScreenshots: the screens alone, upright 9:16
//   and lying 16:9, as Google wants no words added on large ones;
// - featureGraphic.png and icon.png, which have no language.
//
// The screens are the app's own, with the App Store's invented records and its
// ways to each shot (store-screenshots.mts --web), in Chromium, which is what
// draws the app on Android, with a stand-in for the native side. No emulator: a
// picture has no system bars. The letters a phone takes from its system come from
// Noto, as there, not from this Mac.
//
// Options:
//   --web <folder>     the apps' web files (out); they are copied, not changed
//   --out <folder>     needed: outside the repository, the pictures are not in Git
//   --language <l,...> some of LANGUAGES (else all)     --only <kinds>  of phone,seven,ten,graphic,icon
//   --pictures <n,...> some of the six, to look at one again
//   --theme <t> --backdrop <name>  as store-promo.mts
//   --wait <command>   run before the browser starts, to wait for a free machine
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import { native } from './fakes/app-native.mts';
import { type Device, FACES, fontFile, IMAGES, openSheet, readLook, readWords } from './store-promo-layout.mts';

const args = process.argv.slice(2);
const option = (name: string) => { const at = args.indexOf(name); return at < 0 ? undefined : args[at + 1]; };
const WEB = resolve(option('--web') ?? 'out');
assert.ok(option('--out'), '--out <folder>: where the pictures go');
const OUT = resolve(option('--out')!);
const look = readLook(option);

/** Play Console's languages: the App Store's words for each, and the browser's language. */
const LANGUAGES: Record<string, { words: string; browser: string }> = {
  'en-US': { words: 'en-US', browser: 'en-US' }, 'ja-JP': { words: 'ja', browser: 'ja-JP' }, 'de-DE': { words: 'de-DE', browser: 'de-DE' },
  'es-419': { words: 'es-MX', browser: 'es-419' }, 'fr-FR': { words: 'fr-FR', browser: 'fr-FR' }, th: { words: 'th', browser: 'th-TH' },
  vi: { words: 'vi', browser: 'vi-VN' }, 'zh-CN': { words: 'zh-Hans', browser: 'zh-CN' }, 'zh-TW': { words: 'zh-Hant', browser: 'zh-TW' },
};
const languages = (option('--language') ?? Object.keys(LANGUAGES).join()).split(',');
for (const language of languages) assert.ok(LANGUAGES[language], `--language ${language}: not one of ${Object.keys(LANGUAGES)}`);
const KINDS = ['phone', 'seven', 'ten', 'graphic', 'icon'] as const;
const kinds = (option('--only') ?? KINDS.join()).split(',');
for (const kind of kinds) assert.ok(KINDS.includes(kind as (typeof KINDS)[number]), `--only ${kind}: not one of ${KINDS}`);

/** The pictures asked for, 1 to 6. */
const wanted = (option('--pictures') ?? '1,2,3,4,5,6').split(',').map(Number);

/**
 * A device's window in CSS px, as tall as what a picture shows of it, so no
 * page ends in the middle of something: between two rows of the PLL list's
 * cases, and under the top page's tiles. `windows`, a shot's own where one size does
 * not do for all: of the picture's shape, or taller than is shown. `pixels`, the picture's size on a tablet.
 */
interface Size { width: number; height: number }
interface Screen extends Size { folder: string; windows?: Record<string, Size>; pixels?: Size }
/** A phone's pixels for each of CSS. */
const SCALE = 3;
// A solve's page (on the 7-inch too): its cube is as much larger as the window is taller, so its table ends under a row. A case's: a large phone's, whose first algorithm is whole.
const PHONE: Screen = { folder: 'phoneScreenshots', width: 412, height: 640, windows: { '02-stages': { width: 412, height: 665 }, '04-case': { width: 450, height: 699 } } };
const TABLETS: Record<string, Screen> = {
  seven: { folder: 'sevenInchScreenshots', width: 684, height: 1216, pixels: { width: 1368, height: 2432 }, windows: { '02-stages': { width: 684, height: 1233 } } },
  ten: {
    folder: 'tenInchScreenshots', width: 1344, height: 756, pixels: { width: 2560, height: 1440 },
    windows: { '05-list': { width: 1248, height: 702 }, '03-stats': { width: 1248, height: 702 } },
  },
};
/** The phone's image, 9:16: its words take a fifth of the height at the most. No bezel: a card, not a device. */
const IMAGE: Device = {
  folder: 'phoneScreenshots', width: 1440, height: 2560, top: 104, frameTop: 690, headline: 130, explain: 50, screen: 1204, bezel: 0, corner: 56,
};
/** Google: "Taglines should not take up more than 20% of the image." */
const WORDS = 0.2;

// --- The app's web files with the records, and their server

const temporary = mkdtempSync(join(tmpdir(), 'play-pictures-'));
process.on('exit', () => { rmSync(temporary, { recursive: true, force: true }); });
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(130));
interface Shot { name: string; path: string; records: string }
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };

async function serve(web: string): Promise<{ base: string; close: () => void }> {
  const server = createServer(async (request, response) => {
    const path = decodeURIComponent(request.url!.split('?')[0]);
    if (path.startsWith('/play-font/')) return void response.writeHead(200, { 'content-type': 'font/ttf' }).end(await fontFile(path.slice(11)));
    let file = join(web, path);
    try {
      if (statSync(file).isDirectory()) file = join(file, 'index.html');
      response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
    } catch { response.writeHead(404).end(); }
  });
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}

/** The letters Geist lacks from Noto, as on a phone, after the app's own faces. */
function letters(face: string) {
  const begin = () => {
    const style = document.createElement('style');
    style.textContent = `@font-face { font-family: PlayNoto; src: url(/play-font/${face}); font-weight: 100 900 }`;
    document.head.append(style);
    const root = document.documentElement;
    for (const name of ['--font-geist-sans', '--font-geist-mono']) root.style.setProperty(name, `${getComputedStyle(root).getPropertyValue(name)}, PlayNoto`);
  };
  if (document.head) begin(); else document.addEventListener('readystatechange', begin, { once: true });
}

/**
 * Words the window or a part of it cuts off at their side, or that do not fit where they
 * are and end in "…": in no picture. It is run in the page.
 */
function cutWords(): string[] {
  const found: string[] = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (walk.nextNode()) {
    const text = walk.currentNode.textContent!.trim(), parent = walk.currentNode.parentElement!;
    if (!text || !parent.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || parent.closest('script, style, .sr-only')) continue;
    range.selectNodeContents(walk.currentNode);
    const { left, right, top, bottom, width, height } = range.getBoundingClientRect();
    if (width < 2 || height < 2 || bottom < 0 || top > window.innerHeight) continue;
    let aside = false;
    for (let box: HTMLElement | null = parent; box && box !== document.body; box = box.parentElement) {
      const { overflowX } = getComputedStyle(box);
      if (overflowX === 'visible') continue;
      // What is scrolled sideways, as the activity grid to its latest weeks, goes on at its edge.
      if (overflowX !== 'hidden' && overflowX !== 'clip') { aside = true; break; }
      const edge = box.getBoundingClientRect();
      if (left < edge.left - 1 || right > edge.right + 1) { found.push(`${text}: cut by ${box.dataset.ui ?? box.tagName}`); break; }
    }
    if (!aside && (left < -0.5 || right > document.documentElement.clientWidth + 0.5)) found.push(`${text}: outside the window`);
  }
  return found;
}

/**
 * A machine without a GPU, as GitHub's, draws the 3D cubes flat (lib/cube-look.ts), phones
 * raised and lit. So the renderer is told by a phone's name, and the cubes are as there.
 */
function asOnAPhone() {
  const UNMASKED_RENDERER = 37446;
  for (const { prototype } of [WebGLRenderingContext, WebGL2RenderingContext]) {
    const asked = prototype.getParameter;
    prototype.getParameter = function (this: WebGLRenderingContext, name: number) { return name === UNMASKED_RENDERER ? 'Mali-G710' : asked.call(this, name); };
  }
}

/** What is wrong with the pictures, told once all are made. */
const faults: string[] = [];
/** The app's screens in a language on a device, in the store's order. */
async function screens(browser: Browser, base: string, all: Shot[], language: string, kind: string, screen: Screen): Promise<Buffer[]> {
  const { words, browser: locale } = LANGUAGES[language];
  /** How much of a window its picture shows. */
  const shownOf = ({ width, height }: Size) => Math.min(height, Math.round(width * screen.height / screen.width));
  /** A window of a size, its scale the one that gives the picture's pixels. */
  const openWindow = async ({ width, height }: Size) => {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: screen.pixels ? screen.pixels.width / width : SCALE, isMobile: true, hasTouch: true, locale, colorScheme: look.theme, serviceWorkers: 'block' });
    context.setDefaultTimeout(45_000);
    await context.route((url) => !url.href.startsWith(base), (route) => route.abort());
    await context.addInitScript(native, { platform: 'android' as const });
    await context.addInitScript(asOnAPhone);
    await context.addInitScript((shown) => { Object.assign(window, { shownHeight: shown }); }, shownOf({ width, height }));
    if (FACES[words]) await context.addInitScript(letters, FACES[words]);
    return context.newPage();
  };
  const open = async (page: Page, path: string, shot: string) => {
    await page.goto(`${base}/robots.txt`);
    await page.evaluate((what) => { localStorage.setItem('native:store-shots', what); localStorage.removeItem('native:store-shots-ready'); }, shot);
    await page.goto(base + path);
    const said = await (await page.waitForFunction(() => localStorage.getItem('native:store-shots-ready'))).jsonValue();
    assert.equal(said, shot, `${shot}: ${said}`);
  };
  const windows = new Map<string, { page: Page; records: string }>();
  const pictures: Buffer[] = [];
  for (const [index, { shot: name }] of IMAGES.entries()) {
    if (!wanted.includes(index + 1)) continue;
    const shot = all.find((one) => one.name === name)!;
    const size = screen.windows?.[name] ?? screen;
    const key = `${size.width}x${size.height}`;
    if (!windows.has(key)) windows.set(key, { page: await openWindow(size), records: '' });
    const one = windows.get(key)!;
    if (one.records !== shot.records) await open(one.page, '/store-shots/', `${words}/${kind}/${shot.records}`);
    // A shot with records of its own times a solve: they are put there anew for the next.
    one.records = shot.records === 'cube' ? 'cube' : '';
    await open(one.page, `${shot.path.replace(/\/$/, '')}/`, `${words}/${kind}/${name}`);
    faults.push(...(await one.page.evaluate(cutWords)).map((what) => `${language} ${kind} ${index + 1}: ${what}`));
    pictures[index] = await one.page.screenshot(screen.pixels ? { clip: { x: 0, y: 0, width: size.width, height: shownOf(size) } } : {});
  }
  for (const { page } of windows.values()) await page.context().close();
  return pictures;
}

// --- The files

const ffmpeg = (input: Buffer, ...how: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-f', 'png_pipe', '-i', '-', ...how, '-frames:v', '1', '-map_metadata', '-1', '-f', 'image2pipe', '-c:v', 'png', '-'], { input, maxBuffer: 1 << 28 });
const made: string[] = [];
/** Writes a picture and looks at it as Google does: its size, 24 bits and no alpha channel but the icon's 32, and how large the file is. */
function write(file: string, picture: Buffer, width: number, height: number, { alpha = false, most }: { alpha?: boolean; most: number }) {
  const data = ffmpeg(picture, '-pix_fmt', alpha ? 'rgba' : 'rgb24');
  assert.deepEqual([data.readUInt32BE(16), data.readUInt32BE(20), data[24], data[25]], [width, height, 8, alpha ? 6 : 2], `${file}: width, height, bits and colour type`);
  assert.ok(data.length <= most, `${file}: ${data.length} bytes, more than ${most}`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
  made.push(file);
}
const MB = 1024 * 1024;
/** A device's six beside each other, to look at: not for the store. */
function sheet(folder: string, file: string, columns: number) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '1', '-i', join(folder, '%d.png'), '-vf', `scale=${columns === 3 ? 1280 : 640}:-1:flags=lanczos,tile=${columns}x${IMAGES.length / columns}:padding=12:color=0x808080`, '-frames:v', '1', file]);
}

/** 1024 x 500: the logo as the app's top page draws it in the dark, large, in the light of its colours. Its middle holds all, as Google Play may cut the edges. */
async function featureGraphic(browser: Browser, base: string): Promise<Buffer> {
  const context = await browser.newContext({ viewport: { width: 1024, height: 500 }, locale: 'en-US', colorScheme: 'dark', serviceWorkers: 'block' });
  await context.route((url) => !url.href.startsWith(base), (route) => route.abort());
  await context.addInitScript(native, { platform: 'android' as const });
  const page = await context.newPage();
  await page.goto(`${base}/`);
  await page.locator('[data-ui="LandingPage"] h1').waitFor();
  await page.evaluate(({ blue, red }) => {
    const logo = document.querySelector('[data-ui="LandingPage"] h1')!.cloneNode(true) as HTMLElement;
    logo.style.cssText = '--h: 216px; position: relative; gap: 52px';
    const light = (colour: string, place: string) => {
      const one = document.createElement('div');
      one.style.cssText = `position: absolute; width: 520px; height: 520px; border-radius: 50%; filter: blur(90px); opacity: .5; background: ${colour}; ${place}`;
      return one;
    };
    document.body.style.cssText = 'margin: 0; width: 1024px; height: 500px; min-height: 0; overflow: hidden; background: #0f172a; display: flex; flex-direction: row; align-items: center; justify-content: center; position: relative';
    document.body.replaceChildren(light(blue, 'left: -120px; top: 60px'), light(red, 'right: -140px; top: -120px'), logo);
  }, STICKER_COLOURS);
  const image = page.locator('h1 img');
  await image.evaluate((one: HTMLImageElement) => one.decode());
  await page.evaluate(() => document.fonts.ready);
  const { x, y, width, height } = (await page.locator('h1').boundingBox())!;
  assert.ok(x > 110 && y > 110 && x + width < 1024 - 110 && y + height < 500 - 110, `the logo at ${[x, y, width, height]}: too near the edges`);
  const picture = await page.screenshot();
  await context.close();
  return picture;
}

const wait = option('--wait');
if (wait) execFileSync('sh', ['-c', wait], { stdio: 'inherit' });
const started = Date.now();
// Else Linux sets letters on whole px, unevenly, as no phone does.
const browser = await chromium.launch({ args: ['--font-render-hinting=none', '--enable-font-subpixel-positioning'] });
try {
  if (kinds.includes('icon')) {
    // A full square: Google Play rounds it itself.
    const icon = readFileSync('ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png');
    write(join(OUT, 'icon.png'), ffmpeg(icon, '-vf', 'scale=512:512:flags=lanczos'), 512, 512, { alpha: true, most: MB });
  }
  if (kinds.includes('graphic')) {
    const site = await serve(WEB);
    write(join(OUT, 'featureGraphic.png'), await featureGraphic(browser, site.base), 1024, 500, { most: 15 * MB });
    site.close();
  }
  if (kinds.some((kind) => kind === 'phone' || kind in TABLETS)) {
    const web = join(temporary, 'web');
    cpSync(WEB, web, { recursive: true });
    execFileSync(process.execPath, ['--no-warnings', '--import', './scripts/register-src-alias.mjs', 'scripts/store-screenshots.mts', '--web', web, '--theme', look.theme], { stdio: 'inherit' });
    const all = JSON.parse(readFileSync(join(web, 'store-shots/shots.json'), 'utf8')) as Shot[];
    const site = await serve(web);
    for (const language of languages) {
      const folder = join(OUT, language, 'images');
      const phone = async () => {
        const pictures = await screens(browser, site.base, all, language, 'phone', PHONE);
        const words = readWords(LANGUAGES[language].words);
        const { page, draw, headlineSize } = await openSheet(browser, LANGUAGES[language].words, look);
        const size = await headlineSize(IMAGE);
        for (const [index, { key, shot }] of IMAGES.entries()) {
          if (!pictures[index]) continue;
          const { headline, explain, gap } = await draw({ ...IMAGE, shot: PHONE.windows?.[shot] ?? PHONE }, index, size, words[key], ffmpeg(pictures[index], '-vf', `scale=${IMAGE.screen}:-1:flags=lanczos`));
          const lines = [...headline, ...explain];
          const tall = Math.max(...lines.map((line) => line.bottom)) - Math.min(...lines.map((line) => line.top));
          assert.ok(tall <= IMAGE.height * WORDS, `${language} ${key}: words over ${Math.round(tall)} px of ${IMAGE.height}`);
          assert.ok(gap > IMAGE.explain * 0.9 && lines.every((line) => line.rows === 1 && line.left >= 0 && line.right <= IMAGE.width), `${language} ${key}: words out of their place`);
          write(join(folder, PHONE.folder, `${index + 1}.png`), await page.screenshot(), IMAGE.width, IMAGE.height, { most: 8 * MB });
        }
        await page.close();
      };
      const tablet = async (kind: string, screen: Screen) => {
        for (const [index, picture] of (await screens(browser, site.base, all, language, kind, screen)).entries()) {
          if (picture) write(join(folder, screen.folder, `${index + 1}.png`), picture, screen.pixels!.width, screen.pixels!.height, { most: 8 * MB });
        }
      };
      // Side by side: most of it is waiting.
      await Promise.all([...(kinds.includes('phone') ? [phone()] : []), ...Object.entries(TABLETS).filter(([kind]) => kinds.includes(kind)).map(([kind, screen]) => tablet(kind, screen))]);
      for (const [kind, screen] of Object.entries({ phone: PHONE, ...TABLETS })) if (kinds.includes(kind) && wanted.length === IMAGES.length) sheet(join(folder, screen.folder), join(OUT, language, `sheet-${kind}.png`), kind === 'ten' ? 3 : 6);
      console.log(`${language}: ${Math.round((Date.now() - started) / 1000)} s`);
    }
    site.close();
  }
} finally {
  await browser.close();
}
console.log(`${made.length} pictures in ${OUT}`);
assert.deepEqual(faults, []);
