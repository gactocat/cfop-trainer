// Run with Node 24, after store-screenshots.mts, whose pictures it sets in a frame:
// node --import ./scripts/register-src-alias.mjs scripts/store-promo.mts [options]
// (store-images.mts runs both, and the check)
//
// Makes the App Store's promotional images (docs/app-store/promo.md): a
// headline, an explanation and the app's screen in a drawn frame that runs off
// the bottom edge, as <out>/<locale>/<device>/01.png to 06.png. The words are
// in docs/app-store/promo-text/<locale>.json, a string for each line: the
// browser breaks none. The layout is store-promo-layout.mts.
//
// Options:
//   --shots <folder>  instead of docs/app-store/screenshots      --out <folder>   instead of ios/App/output/store-images/final
//   --locale <l>      one language       --device <d>   one folder of DEVICES       --only <keys>   as timing,smart-cube
//   --theme <t>       dark (the default) or light: the app's in the screenshots, which the frame's edge goes by
//   --backdrop <name> one of LOOKS (the default: halo)
//   --wait <command>  run before the browser starts, to wait for a free machine
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import { DEVICES, fileName, IMAGES, LOCALES, openSheet, readLook, readWords } from './store-promo-layout.mts';

const args = process.argv.slice(2);
const option = (name: string) => { const at = args.indexOf(name); return at < 0 ? undefined : args[at + 1]; };
const SHOTS = resolve(option('--shots') ?? 'docs/app-store/screenshots');
const OUT = resolve(option('--out') ?? 'ios/App/output/store-images/final');
const look = readLook(option);
const run = promisify(execFile);

/** The screenshot at the frame's size: made smaller here, not by the browser, so its text stays sharp. */
async function shrink(source: string, width: number): Promise<Buffer> {
  assert.ok(existsSync(source), `${source}: missing; run store-screenshots.mts`);
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', source, '-vf', `scale=${width}:-1:flags=lanczos`, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-'], { encoding: 'buffer', maxBuffer: 1 << 28 });
  return stdout;
}

/** Writes a picture without its alpha channel, which App Store Connect does not take. */
function write(file: string, picture: Buffer): Promise<void> {
  mkdirSync(dirname(file), { recursive: true });
  return new Promise((done, fail) => {
    const child = execFile('ffmpeg', ['-v', 'error', '-y', '-f', 'png_pipe', '-i', '-', '-pix_fmt', 'rgb24', '-map_metadata', '-1', file], (error) => (error ? fail(error) : done()));
    child.stdin!.end(picture);
  });
}

const only = option('--only')?.split(',');
const locales = LOCALES.filter((l) => l === (option('--locale') ?? l));
const devices = DEVICES.filter((d) => d.folder === (option('--device') ?? d.folder));
const images = IMAGES.map((image, index) => ({ ...image, index })).filter((i) => only?.includes(i.key) ?? true);
assert.ok(locales.length && devices.length && images.length, 'nothing to make');

const wait = option('--wait');
if (wait) execFileSync('sh', ['-c', wait], { stdio: 'inherit' });
const browser = await chromium.launch();
try {
  let writing: Promise<void> = Promise.resolve();
  for (const locale of locales) {
    const words = readWords(locale);
    const { page, draw, headlineSize } = await openSheet(browser, locale, look);
    for (const device of devices) {
      const size = await headlineSize(device);
      for (const { key, shot, index } of images) {
        await draw(device, index, size, words[key], await shrink(join(SHOTS, locale, device.folder, `${shot}.png`), device.screen));
        const picture = await page.screenshot();
        // One is written while the next is drawn.
        await writing;
        writing = write(join(OUT, locale, device.folder, fileName(index)), picture);
      }
      console.log(`${locale} ${device.folder}: ${images.length} images, headlines of ${size} px`);
    }
    await page.close();
  }
  await writing;
} finally {
  await browser.close();
}
