// Run with Node 24, on a Mac with Xcode, axe and ffmpeg:
// npm run store:images -- [options]
//
// Makes the App Store's images again, all of them, with one command: the plain
// screenshots in nine languages on three devices (store-screenshots.mts), the
// promotional images round them (store-promo.mts) and the check
// (verify-store-images.mts). Into the folder: shots/, final/<locale>/<device>/
// 01.png to 06.png (what goes to App Store Connect) and sheets/ to look at:
// each language's six of a device, and small.png, every language's first
// three on iPhone 200 px wide, as a search shows them.
//
// Options:
//   --out <folder>    instead of ios/App/output/store-images (not in Git)
//   --app <App.app>   a Release build for the simulator made before; else one is built
//   --keep-shots      only the words or the layout changed: the screenshots there are used again
//   --theme <t>       the app's theme in the screenshots, dark (the default) or light
//   --backdrop <name> what the frames stand on, one of LOOKS in store-promo-layout.mts (the default: halo)
//   --wait <command>  run before each heavy step, to wait for a free machine
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DEVICES, fileName, IMAGES, LOCALES } from './store-promo-layout.mts';

const args = process.argv.slice(2);
const option = (name: string) => { const at = args.indexOf(name); return at < 0 ? undefined : args[at + 1]; };
const pass = (name: string) => { const value = option(name); return value ? [name, value] : []; };
const OUT = resolve(option('--out') ?? 'ios/App/output/store-images');
const look = [...pass('--theme'), ...pass('--backdrop')];
const [shots, final, sheets] = ['shots', 'final', 'sheets'].map((name) => join(OUT, name));

function step(name: string, ...argv: string[]) {
  const started = Date.now();
  const { status } = spawnSync(process.execPath, ['--no-warnings', '--import', './scripts/register-src-alias.mjs', ...argv], { stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
  console.log(`-- ${name}: ${Math.round((Date.now() - started) / 1000)} s`);
}

// The words first: a fault there is known in a second.
step('the words', 'scripts/verify-store-images.mts', '--words');
if (!args.includes('--keep-shots')) step('the screenshots', 'scripts/store-screenshots.mts', '--locale', 'all', '--out', shots, ...pass('--theme'), ...pass('--app'), ...pass('--wait'));
rmSync(final, { recursive: true, force: true });
step('the images', 'scripts/store-promo.mts', '--shots', shots, '--out', final, ...look, ...pass('--wait'));
step('the check', 'scripts/verify-store-images.mts', final, ...look);

/** Pictures side by side, in rows of the same number. */
function sheet(rows: string[][], width: number, to: string) {
  const files = rows.flat();
  const cells = files.map((_, i) => `[${i}]scale=${width}:-1:flags=lanczos,pad=iw+16:ih+16:8:8:0x9ca3af[s${i}]`);
  const across = rows.map((row, y) => `${row.map((_, x) => `[s${y * row.length + x}]`).join('')}hstack=inputs=${row.length}[r${y}]`);
  const down = rows.length > 1 ? `${rows.map((_, y) => `[r${y}]`).join('')}vstack=inputs=${rows.length}` : '[r0]null';
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...files.flatMap((f) => ['-i', f]), '-filter_complex', [...cells, ...across, down].join(';'), '-frames:v', '1', to]);
}
rmSync(sheets, { recursive: true, force: true });
mkdirSync(sheets, { recursive: true });
const all = IMAGES.map((_, i) => fileName(i));
for (const locale of LOCALES) for (const { folder } of DEVICES) sheet([all.map((name) => join(final, locale, folder, name))], 480, join(sheets, `${locale}-${folder}.png`));
sheet([0, 3, 6].map((from) => LOCALES.slice(from, from + 3).flatMap((locale) => all.slice(0, 3).map((name) => join(final, locale, 'iphone-63', name)))), 200, join(sheets, 'small.png'));
console.log(`${final}: for App Store Connect; ${sheets}: to look at`);
