// Run with Node 24, after store-screenshots.mts, whose pictures it sets in a frame:
// node scripts/store-promo.mts [options]
//
// Makes the App Store's promotional images (docs/app-store/promo.md): a
// headline, a line of explanation and the app's screen in a drawn frame that
// runs off the bottom edge. The page is HTML and CSS, drawn by Chromium at
// the exact size. The words are in docs/app-store/promo-text/<locale>.json, a
// string for each line: no line is ever broken by the browser. A headline too
// wide makes the whole language's headlines smaller, and one that would get
// too small to read in a search result is an error.
//
// Options:
//   --look <a|b|c>    the design (LOOKS); several, as a,b,c, go to look-a, look-b, ... in the folder
//   --locale <l>      one language of promo-text     --device <d>   one folder of DEVICES
//   --only <keys>     the images of these keys, as smart-cube,stages   --names        with the smart cubes' makers named
//   --shots <folder>  instead of docs/app-store/screenshots         --out <folder>   instead of docs/app-store/promo
//   --sheet <file>    a contact sheet of what was made; --sheet-width <px> an image's width there (default 600)
//   --fonts <folder>  where the fonts are kept (downloaded once; default node_modules/.cache/store-promo-fonts)
//   --wait <command>  run before the browser starts, to wait for a free machine
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const option = (name: string) => { const at = args.indexOf(name); return at < 0 ? undefined : args[at + 1]; };
const ROOT = resolve(import.meta.dirname, '..');
const TEXTS = join(ROOT, 'docs/app-store/promo-text');
const SHOTS = resolve(option('--shots') ?? join(ROOT, 'docs/app-store/screenshots'));
const OUT = resolve(option('--out') ?? join(ROOT, 'docs/app-store/promo'));
const FONTS = resolve(option('--fonts') ?? join(ROOT, 'node_modules/.cache/store-promo-fonts'));

// --- What is made

/** The palette of the app's cubes, icon and stages (lib/cube-colors.ts, public/icon.svg). */
const COLOUR = { blue: '#4779e8', green: '#43bd89', yellow: '#f5d83b', red: '#ee6262', orange: '#f2a544', navy: '#0f172a' };

/** The images in the store's order: the words' key, the screenshot, and the colour of its own. */
const IMAGES: { key: string; shot: string; colour: keyof typeof COLOUR }[] = [
  { key: 'smart-cube', shot: '01-result', colour: 'blue' },
  { key: 'stages', shot: '02-stages', colour: 'yellow' },
  { key: 'algorithms', shot: '04-case', colour: 'red' },
  { key: 'random', shot: '06-practice', colour: 'green' },
  { key: 'cases', shot: '05-list', colour: 'orange' },
  { key: 'stats', shot: '03-stats', colour: 'navy' },
];

interface Device {
  folder: string; width: number; height: number;
  /** From the top edge to the headline, and to the frame. */
  top: number; frameTop: number;
  headline: number; explain: number;
  /** The screen's width in the frame, the frame's thickness and the screen's corner. */
  screen: number; bezel: number; corner: number;
}
const DEVICES: Device[] = [
  { folder: 'iphone-63', width: 1206, height: 2622, top: 122, frameTop: 676, headline: 128, explain: 46, screen: 912, bezel: 20, corner: 104 },
  { folder: 'iphone-duo-inner', width: 2007, height: 2853, top: 122, frameTop: 800, headline: 156, explain: 60, screen: 1440, bezel: 26, corner: 84 },
  { folder: 'ipad-13', width: 2064, height: 2752, top: 122, frameTop: 800, headline: 156, explain: 60, screen: 1560, bezel: 34, corner: 56 },
];

/** A language's faces after Geist, which draws the Latin letters of all (Vietnamese too). */
const FACES: Record<string, string> = { ja: 'NotoSansJP', 'zh-Hans': 'NotoSansSC', 'zh-Hant': 'NotoSansTC', th: 'NotoSansThai' };
/** From github.com/google/fonts at one commit, all under the SIL OFL 1.1: too large to keep in the repository. */
const FONT_SOURCE = 'https://raw.githubusercontent.com/google/fonts/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl';
const FONT_FILES: Record<string, { path: string; sha256: string }> = {
  Geist: { path: 'geist/Geist[wght].ttf', sha256: '73894e0448cae90a92b6c2f8732b7bb9acb7b94c418bff559dad4a18e1de9659' },
  NotoSansJP: { path: 'notosansjp/NotoSansJP[wght].ttf', sha256: 'c2f3b4d463500a2ddcd3849cded1fceeb9fd6d1c32e6cbecd568453ba50fc68f' },
  NotoSansSC: { path: 'notosanssc/NotoSansSC[wght].ttf', sha256: 'a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da' },
  NotoSansTC: { path: 'notosanstc/NotoSansTC[wght].ttf', sha256: '864727d210d54f2537bbe23b3a839436c3992af72de9322af5270897246bd44f' },
  NotoSansThai: { path: 'notosansthai/NotoSansThai[wdth,wght].ttf', sha256: '5a1c559bb539583c8a1fd99d1c5b9491e5e14478c9cd2bd0970d5c3096cc9ef8' },
};

type Words = Record<string, { headline: string[]; explain: string[]; explainNames?: string[] }>;

// --- Drawings

/** A colour mixed with another, in sRGB. */
function mix(a: string, b: string, part: number): string {
  const read = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const to = read(b);
  return `#${read(a).map((v, i) => Math.round(v + (to[i] - v) * part).toString(16).padStart(2, '0')).join('')}`;
}

type CubeFace = 'top' | 'left' | 'right';
/**
 * The app icon's cube, its top layer turned as the icon's is, with its three
 * by three stickers. `x`, `y` are where the top layer's front corner is and
 * `size` the cube's height in px; `fill` gives a sticker's paint, `body` the
 * cube's between them.
 */
function cube(x: number, y: number, size: number, fill: (face: CubeFace, row: number, column: number) => string, body: string): string {
  const unit = size / 337.6;
  // The icon's edges, as steps on the picture: to the left and to the right from the front corner of the turned layer and of the two under it.
  const turned = { corner: [0, 0], left: [-180.2, -56.7], right: [138.2, -73.9] };
  const still = { corner: [-42, 69], left: [-138.2, -73.8], right: [180.2, -56.6] };
  const layer = 69;
  const stickers = (from: number[], across: number[], down: number[], face: CubeFace, rows: number[]) =>
    rows.flatMap((row, i) => [0, 1, 2].map((column) => {
      const at = [0, 1].map((k) => from[k] + across[k] * column + down[k] * i);
      return `<rect x="0.045" y="0.045" width="0.91" height="0.91" rx="0.13" fill="${fill(face, row, column)}" transform="matrix(${across[0]} ${across[1]} ${down[0]} ${down[1]} ${at[0]} ${at[1]})"/>`;
    })).join('');
  const third = (v: number[]) => v.map((n) => n / 3);
  const wall = (c: number[], side: number[], height: number) => `<path fill="${body}" d="M${c} l${side} v${height} l${side.map((n) => -n)}z"/>`;
  const lid = (c: number[], a: number[], b: number[]) => `<path fill="${body}" d="M${c} l${a} l${b} l${a.map((n) => -n)}z"/>`;
  return `<g transform="translate(${x} ${y}) scale(${unit})">
    ${lid(still.corner, still.left, still.right)}${wall(still.corner, still.left, 2 * layer)}${wall(still.corner, still.right, 2 * layer)}
    ${stickers(still.corner, third(still.left), [0, layer], 'left', [1, 2])}${stickers(still.corner, third(still.right), [0, layer], 'right', [1, 2])}
    ${lid(turned.corner, turned.left, turned.right)}${wall(turned.corner, turned.left, layer)}${wall(turned.corner, turned.right, layer)}
    ${stickers(turned.corner, third(turned.left), [0, layer], 'left', [0])}${stickers(turned.corner, third(turned.right), [0, layer], 'right', [0])}
    ${stickers(turned.corner, third(turned.left), third(turned.right), 'top', [0, 1, 2])}
  </g>`;
}

interface Look { css: string; back: string }
/** The side faces seen with yellow on top, as one walks round the cube: each image has the next two. */
const SIDES = [[COLOUR.blue, COLOUR.red], [COLOUR.red, COLOUR.green], [COLOUR.green, COLOUR.orange], [COLOUR.orange, COLOUR.blue]];
/** Look C's grounds: the palette, blue and red a step deeper so white words are easy to read on them. */
const GROUND: Record<string, { fill: string; ink: string; light: string; dark: string }> = {
  blue: { fill: '#3a6ce0', ink: '#ffffff', light: '#5c88ea', dark: '#2a55bd' },
  yellow: { fill: COLOUR.yellow, ink: COLOUR.navy, light: '#fae672', dark: '#eabd1c' },
  red: { fill: '#e2504f', ink: '#ffffff', light: '#ee7371', dark: '#c23b3c' },
  green: { fill: COLOUR.green, ink: COLOUR.navy, light: '#6bd0a5', dark: '#2b9f6f' },
  orange: { fill: COLOUR.orange, ink: COLOUR.navy, light: '#f8bf74', dark: '#dd8622' },
  navy: { fill: '#1e2c4a', ink: '#ffffff', light: '#31436a', dark: '#131d33' },
};
/** The designs. Each gives its styles and what is drawn behind the words and the frame. */
const LOOKS: Record<string, (d: Device, colour: keyof typeof COLOUR, index: number) => Look> = {
  // Dark: the icon's cube, larger than the picture, coming out of the dark behind the phone. From image to image one walks round it.
  a: ({ width: w, height: h }, _, index) => {
    const [left, right] = SIDES[index % SIDES.length];
    return {
      css: `body { background: #0a101f; color: #fff } .explain { color: #c3cde0 }
        .frame { background: #05080f; box-shadow: 0 0 0 3px #55627e, 0 0 0 6px #0a0f1b, 0 30px 110px 10px rgb(2 5 12 / .7) }`,
      back: `<defs>
          <linearGradient id="dusk" x1="0" y1="0" x2="0" y2="1"><stop offset=".3" stop-color="#0a101f" stop-opacity=".62"/><stop offset=".62" stop-color="#0a101f" stop-opacity=".08"/><stop offset="1" stop-color="#0a101f" stop-opacity=".5"/></linearGradient>
        </defs>
        ${cube(w * 0.53, h * 0.42, h * 0.95, (face) => (face === 'top' ? '#1a2540' : face === 'left' ? left : right), '#070b16')}
        <rect width="${w}" height="${h}" fill="url(#dusk)"/>`,
    };
  },
  // Light: the app's own page, with the squares of its practice calendar in its green, and what one gets in green words.
  b: ({ width: w, height: h }) => {
    const across = 9;
    const step = w / across;
    const greens = ['#f0f5f3', '#e3f3ec', '#cfeee0', '#b3e5d0'];
    const squares: string[] = [];
    for (let row = 0; row * step < h; row++) {
      for (let column = 0; column < across; column++) {
        const shade = greens[((row * 7 + column * 5 + row * column * 3) % 11) % greens.length];
        squares.push(`<rect x="${column * step + step * 0.05}" y="${row * step + step * 0.05}" width="${step * 0.9}" height="${step * 0.9}" rx="${step * 0.17}" fill="${shade}"/>`);
      }
    }
    return {
      css: `body { background: #fafbfb; color: #18181b } h1 span:last-child { color: #00875a } .explain { color: #52525c }
        .frame { background: linear-gradient(#f1f2f4, #dfe1e5); box-shadow: 0 0 0 2px #b9bcc4, inset 0 0 0 3px #fff, 0 30px 80px rgb(6 78 59 / .22) }
        .frame img { box-shadow: 0 0 0 2px #cfd1d7 }`,
      back: `<defs><linearGradient id="mist" x1="0" y1="0" x2="0" y2="1"><stop offset=".235" stop-color="#fafbfb"/><stop offset=".5" stop-color="#fafbfb" stop-opacity="0"/></linearGradient></defs>${squares.join('')}<rect width="${w}" height="${h}" fill="url(#mist)"/>`,
    };
  },
  // One strong colour an image, with the icon's cube in its shades.
  c: ({ width: w, height: h, frameTop }, colour) => {
    const { fill, ink, light, dark } = GROUND[colour];
    const size = h * 0.8;
    // The cube's far corner behind the frame, so nothing but its sides stands out.
    const corner = frameTop + h * 0.02 + size * (130.6 / 337.6);
    const shade = { top: light, left: mix(fill, dark, 0.45), right: dark };
    return {
      css: `body { background: ${fill}; color: ${ink} }
        .frame { background: ${COLOUR.navy}; box-shadow: 0 30px 90px rgb(15 23 42 / .35) }`,
      back: cube(w * 0.53, corner, size, (face) => shade[face], fill),
    };
  },
};

/** The page all of a language's images are drawn on: its fonts and the common styles. */
function pageOf(locale: string): string {
  const face = FACES[locale];
  return `<!doctype html><html lang="${locale}"><meta charset="utf-8"><style>
    ${['Geist', ...(face ? [face] : [])].map((f) => `@font-face { font-family: ${f}; src: url(/font/${f}); font-weight: 100 900 }`).join('\n')}
    * { margin: 0; box-sizing: border-box }
    body { overflow: hidden; position: relative; font-family: Geist${face ? `, ${face}` : ''}; -webkit-font-smoothing: antialiased }
    svg { position: absolute; inset: 0 }
    .words { position: absolute; left: 0; right: 0; text-align: center }
    h1, p { display: grid; justify-items: center }
    span { white-space: nowrap }
    /* A full-width stop or comma is half empty: left out where a line is centred. */
    .stop { margin-right: -.5em }
    h1 { font-weight: 800; line-height: 1.24; letter-spacing: ${face ? '0' : '-.03em'}; font-feature-settings: "palt" }
    .explain { font-weight: 500; line-height: 1.5 }
    .frame { position: absolute }
    .frame img { display: block }
    </style><body></body></html>`;
}

function imageOf(d: Device, look: Look, headline: number, lines: { headline: string[]; explain: string[] }): string {
  const spans = (all: string[], stops: boolean) => all.map((l) => `<span${stops && /[。、]$/.test(l) ? ' class="stop"' : ''}>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</span>`).join('');
  const outer = d.screen + 2 * d.bezel;
  return `<style>
    body { width: ${d.width}px; height: ${d.height}px }
    .words { top: ${d.top}px }
    h1 { font-size: ${headline}px }
    .explain { font-size: ${d.explain}px; margin-top: ${d.explain * 0.7}px }
    .frame { top: ${d.frameTop}px; left: ${(d.width - outer) / 2}px; width: ${outer}px; padding: ${d.bezel}px; border-radius: ${d.corner + d.bezel}px ${d.corner + d.bezel}px 0 0 }
    .frame img { border-radius: ${d.corner}px ${d.corner}px 0 0 }
    ${look.css}
    </style><svg viewBox="0 0 ${d.width} ${d.height}">${look.back}</svg>
    <div class="words"><h1>${spans(lines.headline, false)}</h1><p class="explain">${spans(lines.explain, true)}</p></div>
    <div class="frame"><img width="${d.screen}"></div>`;
}

// --- Making them

async function fontFile(name: string): Promise<Buffer> {
  const { path, sha256 } = FONT_FILES[name];
  const file = join(FONTS, basename(path));
  if (!existsSync(file)) {
    const answer = await fetch(`${FONT_SOURCE}/${encodeURI(path)}`);
    assert.ok(answer.ok, `${name}: ${answer.status}`);
    mkdirSync(FONTS, { recursive: true });
    writeFileSync(file, Buffer.from(await answer.arrayBuffer()));
  }
  const data = readFileSync(file);
  assert.equal(createHash('sha256').update(data).digest('hex'), sha256, `${file}: not the font this was made with; delete it to load it again`);
  return data;
}

const ffmpeg = (...rest: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...rest], { maxBuffer: 1 << 28 });

/** Writes a picture without its alpha channel, which App Store Connect does not take. */
async function write(file: string, picture: Buffer, device: Device) {
  await new Promise<void>((done, fail) => {
    const child = execFile('ffmpeg', ['-v', 'error', '-y', '-f', 'png_pipe', '-i', '-', '-pix_fmt', 'rgb24', '-map_metadata', '-1', file], (error) => (error ? fail(error) : done()));
    child.stdin!.end(picture);
  });
  const png = readFileSync(file);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20), png[25]], [device.width, device.height, 2], `${file}: width, height, RGB without alpha`);
  console.log(`${file} (${Math.round(png.length / 1000)} KB)`);
}

const looks = (option('--look') ?? 'a').split(',');
for (const look of looks) assert.ok(LOOKS[look], `--look ${look}: not one of ${Object.keys(LOOKS)}`);
const only = option('--only')?.split(',');
for (const key of only ?? []) assert.ok(IMAGES.some((i) => i.key === key), `--only ${key}: not one of ${IMAGES.map((i) => i.key)}`);
const locales = readdirSync(TEXTS).map((f) => basename(f, '.json')).filter((l) => l === (option('--locale') ?? l));
const devices = DEVICES.filter((d) => d.folder === (option('--device') ?? d.folder));
const images = IMAGES.filter((i) => only?.includes(i.key) ?? true);
assert.ok(locales.length && devices.length && images.length, 'nothing to make');

const wait = option('--wait');
if (wait) execFileSync('sh', ['-c', wait], { stdio: 'inherit' });
const browser = await chromium.launch();
const made: string[] = [];
const writing: Promise<void>[] = [];
try {
  for (const locale of locales) {
    const texts = JSON.parse(readFileSync(join(TEXTS, `${locale}.json`), 'utf8')) as Words;
    const page = await browser.newPage();
    // The page and its fonts come from here, and nothing from the network.
    await page.route('**/*', async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: pageOf(locale) });
      if (pathname.startsWith('/font/')) return route.fulfill({ contentType: 'font/ttf', body: await fontFile(pathname.slice(6)) });
      return route.abort();
    });
    await page.goto('http://promo.test/');
    const draw = (html: string, shot?: string) => page.evaluate(async ([body, src]) => {
      document.body.innerHTML = body;
      const picture = document.querySelector('img');
      if (picture && src) { picture.src = src; await picture.decode(); }
      await document.fonts.ready;
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const widest = (selector: string) => Math.max(0, ...[...document.querySelectorAll(selector)].map((e) => e.getBoundingClientRect().width));
      return { headline: widest('h1 span'), explain: widest('p span'), gap: box('.frame').top - box('.words').bottom, cut: box('.frame').bottom - window.innerHeight };
    }, [html, shot] as const);

    for (const device of devices) {
      await page.setViewportSize({ width: device.width, height: device.height });
      // One size for a language's headlines on a device: the largest that all of them fit in.
      const room = device.width * 0.9;
      const plain = { css: '', back: '' };
      const all = await draw(imageOf(device, plain, device.headline, {
        headline: IMAGES.flatMap(({ key }) => {
          assert.ok(texts[key], `${locale}: no words for ${key}`);
          assert.ok(texts[key].headline.length <= 2 && texts[key].explain.length <= 2, `${locale} ${key}: over two lines`);
          return texts[key].headline;
        }),
        explain: IMAGES.flatMap(({ key }) => [...texts[key].explain, ...(texts[key].explainNames ?? [])]),
      }));
      const headline = Math.min(device.headline, Math.floor(device.headline * room / all.headline));
      // 12.5 px high in a picture 200 px wide.
      assert.ok(headline >= device.width / 16, `${locale} ${device.folder}: headlines of ${headline} px, too small to read in a search result`);
      assert.ok(all.explain <= room, `${locale} ${device.folder}: a line of explanation is ${Math.round(all.explain)} px, over ${Math.round(room)}`);

      console.log(`${locale} ${device.folder}: headlines of ${headline} px`);
      for (const { key, shot, colour } of images) {
        const source = join(SHOTS, locale, device.folder, `${shot}.png`);
        assert.ok(existsSync(source), `${source}: missing; run store-screenshots.mts`);
        // Made smaller here, not by the browser, so its text stays sharp.
        const small = ffmpeg('-i', source, '-vf', `scale=${device.screen}:-1:flags=lanczos`, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-');
        const words = texts[key];
        const explain = flag('--names') ? words.explainNames ?? words.explain : words.explain;
        const index = IMAGES.findIndex((i) => i.key === key);
        for (const look of looks) {
          const { gap, cut } = await draw(imageOf(device, LOOKS[look](device, colour, index), headline, { headline: words.headline, explain }), `data:image/png;base64,${small.toString('base64')}`);
          assert.ok(gap > device.explain, `${locale} ${device.folder} ${key}: the words are too close to the frame`);
          assert.ok(cut > device.bezel, `${locale} ${device.folder} ${key}: the frame ends above the bottom edge`);
          const file = join(OUT, looks.length > 1 ? `look-${look}` : '', locale, device.folder, `${String(index + 1).padStart(2, '0')}-${key}.png`);
          mkdirSync(dirname(file), { recursive: true });
          writing.push(write(file, await page.screenshot(), device));
          made.push(file);
        }
        // Written while the next image is drawn, those of two at a time.
        if (writing.length > 2 * looks.length) await Promise.all(writing.splice(0, looks.length));
      }
    }
    await page.close();
  }
  await Promise.all(writing);
} finally {
  await browser.close();
}

const sheet = option('--sheet');
if (sheet) {
  const width = option('--sheet-width') ?? '600';
  ffmpeg(...made.flatMap((f) => ['-i', f]), '-filter_complex',
    `${made.map((_, i) => `[${i}]scale=${width}:-1:flags=lanczos,pad=iw+40:ih+40:20:20:0x9ca3af[s${i}]`).join(';')};${made.map((_, i) => `[s${i}]`).join('')}${made.length > 1 ? `hstack=inputs=${made.length}` : 'null'}`, '-frames:v', '1', resolve(sheet));
  console.log(resolve(sheet));
}
