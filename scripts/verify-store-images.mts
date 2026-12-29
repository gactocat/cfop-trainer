// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-store-images.mts [folder] [--words] [--theme <t>] [--backdrop <name>]
//
// The App Store's promotional images (store-promo.mts): in the folder, all 162
// (nine languages, three devices, six images) and nothing else, each in its
// exact size without alpha; and, laid out again in Chromium, that every line of
// words is one line and inside the picture, a headline is one of two lines at
// most and large enough to read in a search result, the words keep clear of
// the frame, the frame runs off the bottom edge, which cuts no line of the
// screen's words, the words stand out from the backdrop (their contrast with
// the place under each line that is most like them), and every letter is drawn by our own
// fonts (a missing one would come from the Mac's, and in Chinese as another
// country's form). --words looks at the texts alone, without a browser or the
// images; --theme and --backdrop are those the images were made with
// (without them the defaults: dark, halo).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readdirSync, readSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium, type Page } from 'playwright';
import { DEVICES, fileName, IMAGES, LOCALES, LOOKS, openSheet, readLook, readWords, ROOM, type Line } from './store-promo-layout.mts';

const args = process.argv.slice(2);
const wordsOnly = args.includes('--words');
const look = readLook((name) => { const at = args.indexOf(name); return at < 0 ? undefined : args[at + 1]; });
const FOLDER = resolve(args.find((a, i) => !a.startsWith('--') && !['--theme', '--backdrop'].includes(args[i - 1])) ?? 'ios/App/output/store-images/final');
const TRADEMARK = /rubik|rubic|รูบิ[คก]|zauberwürfel|ルービック|鲁比克|魯比克/i;
const MAKER = /\bgan\b|moyu|qiyi|giiker|gocube|魔域|奇艺|奇藝|计客/i;
const PLATFORM = /android|google|chrome|windows/i;
/** Claims of rank and prices (guidelines 2.3.1 and 2.3.7); Best alone is a figure's name. */
const CLAIM = /no\. ?1|nr\. ?1|n\.? ?º ?1|#1|the best|beste app|el mejor|le meilleur|tốt nhất|ดีที่สุดใน|ナンバーワン|最高の|第一名|最好的|[$€¥฿₫]|free|gratis|kostenlos|gratuit|miễn phí|ฟรี|無料|免费|免費/i;
const faults: string[] = [];
const need = (ok: boolean, fault: string) => { if (!ok) faults.push(fault); };

for (const locale of LOCALES) {
  const words = readWords(locale);
  assert.deepEqual(Object.keys(words), IMAGES.map((i) => i.key), `${locale}: the images' keys, in their order`);
  for (const [key, { headline, explain }] of Object.entries(words)) {
    const at = `${locale} ${key}`;
    need(headline.length >= 1 && headline.length <= 2, `${at}: a headline of ${headline.length} lines`);
    need(explain.length >= 1 && explain.length <= 2, `${at}: an explanation of ${explain.length} lines`);
    const text = [...headline, ...explain].join('\n');
    for (const [name, pattern] of Object.entries({ 'the cube’s trademark': TRADEMARK, 'a maker': MAKER, 'another platform': PLATFORM, 'a claim or a price': CLAIM })) need(!pattern.test(text), `${at}: ${name}: ${text.match(pattern)?.[0]}`);
    // Letters alone, not their Thai marks or a comma.
    for (const line of [...headline, ...explain]) need([...line].filter((c) => /[\p{L}\p{N}]/u.test(c)).length > 2 && line === line.trim(), `${at}: a line of one or two characters, or with space round it: ${line}`);
    if (locale === 'fr-FR') need(!/ [:;?!»]|« /.test(text), `${at}: a plain space where French has a no-break one`);
  }
}

/** Contrast as WCAG measures it, which asks for 3 for large bold words and 4.5 for others; the explanation is small in the store, so more. */
const ENOUGH = { headline: 4, explain: 5.5 };
/** WCAG's relative luminance of a colour's three values, 0 to 255. */
const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const lightOf = (hex: string) => luminance([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));
const INK = { headline: lightOf(LOOKS[look.backdrop].headline), explain: lightOf(LOOKS[look.backdrop].explain) };
/** The page as drawn, a value for each square of CELL px: how light it is there. */
const CELL = 8;
/** The least contrast of words as light as `ink` with a square under a line. */
type Under = (line: Line, ink: number) => number;
async function under(page: Page): Promise<Under> {
  const picture = `data:image/png;base64,${(await page.screenshot()).toString('base64')}`;
  const { width, data } = await page.evaluate(async ([src, cell]) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = new OffscreenCanvas(Math.ceil(image.width / cell), Math.ceil(image.height / cell));
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { width: canvas.width, data: [...context.getImageData(0, 0, canvas.width, canvas.height).data] };
  }, [picture, CELL] as const);
  return ({ left, right, top, bottom }, ink) => {
    let least = Infinity;
    for (let y = Math.floor(top / CELL); y < bottom / CELL; y++) for (let x = Math.floor(left / CELL); x < right / CELL; x++) least = Math.min(least, contrast(ink, luminance(data.slice((y * width + x) * 4, (y * width + x) * 4 + 3))));
    return least;
  };
}

if (!wordsOnly) {
  // The files.
  const expected = LOCALES.flatMap((l) => DEVICES.flatMap((d) => IMAGES.map((_, i) => ({ file: join(l, d.folder, fileName(i)), d, i }))));
  assert.equal(expected.length, 162);
  const there = existsSync(FOLDER) ? readdirSync(FOLDER, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && e.name !== '.DS_Store').map((e) => join(e.parentPath, e.name)) : [];
  for (const file of there) need(expected.some((e) => join(FOLDER, e.file) === file), `${file}: not one of the 162`);
  for (const { file, d, i } of expected) {
    if (!there.includes(join(FOLDER, file))) { need(false, `${file}: missing`); continue; }
    const head = Buffer.alloc(26);
    const open = openSync(join(FOLDER, file), 'r');
    readSync(open, head, 0, 26, 0);
    closeSync(open);
    // Colour type 2: RGB, no alpha channel.
    const [width, height, depth, type] = [head.readUInt32BE(16), head.readUInt32BE(20), head[24], head[25]];
    need(head.toString('latin1', 1, 4) === 'PNG' && width === d.width && height === d.height && depth === 8 && type === 2, `${file}: ${width} x ${height}, ${depth} bits, colour type ${type}`);
    // Where the bottom edge cuts the screen, no words: many sharp steps in a row of dots. The list's cubes may be cut.
    if (IMAGES[i].shot === '05-list') continue;
    const row = execFileSync('ffmpeg', ['-v', 'error', '-i', join(FOLDER, file), '-vf', `crop=${d.screen}:1:${(d.width - d.screen) / 2}:${d.height - 1},format=gray`, '-f', 'rawvideo', '-']);
    const steps = row.reduce((n, dot, x) => n + (x > 0 && Math.abs(dot - row[x - 1]) > 40 ? 1 : 0), 0);
    need(steps <= 8, `${file}: the bottom edge cuts a line of words (change the device's screen width in store-promo-layout.mts)`);
  }

  // The words, laid out as they were for them.
  const browser = await chromium.launch();
  const places = new Map<string, Under>();
  /** The least contrast found, of headlines and of explanations. */
  const least = { headline: Infinity, explain: Infinity };
  try {
    for (const locale of LOCALES) {
      const words = readWords(locale);
      const { page, draw, headlineSize } = await openSheet(browser, locale, look);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      const sizes: string[] = [];
      for (const device of DEVICES) {
        const size = await headlineSize(device);
        sizes.push(`${device.folder} ${size} px`);
        // 12.5 px high in a picture 200 px wide.
        need(size >= device.width / 16, `${locale} ${device.folder}: headlines of ${size} px, too small for a search result`);
        need(size >= device.headline * 0.93, `${locale} ${device.folder}: a long line makes all headlines ${size} px, of ${device.headline}`);
        for (const [index, { key }] of IMAGES.entries()) {
          const at = `${locale} ${device.folder} ${key}`;
          // The backdrop is the same in every language: looked at once, without words.
          const place = `${device.folder} ${key}`;
          if (!places.has(place)) { await draw(device, index, size, { headline: [], explain: [] }); places.set(place, await under(page)); }
          const { headline, explain, gap, cut } = await draw(device, index, size, words[key]);
          const margin = device.width * (1 - ROOM) / 2 - 1;
          for (const line of [...headline, ...explain]) {
            need(line.rows === 1, `${at}: broken by the browser: ${line.text}`);
            need(line.left >= margin && line.right <= device.width - margin, `${at}: from ${Math.round(line.left)} to ${Math.round(line.right)} of ${device.width}: ${line.text}`);
          }
          for (const [kind, lines] of [['headline', headline], ['explain', explain]] as const) for (const line of lines) {
            const found = places.get(place)!(line, INK[kind]);
            least[kind] = Math.min(least[kind], found);
            need(found >= ENOUGH[kind], `${at}: contrast ${found.toFixed(1)}, less than ${ENOUGH[kind]}: ${line.text}`);
          }
          need(gap > device.explain * 0.9, `${at}: only ${Math.round(gap)} px from the words to the frame`);
          need(cut > 0, `${at}: the frame ends above the bottom edge`);
        }
      }
      // Every line's letters, once: which fonts drew them.
      await draw(DEVICES[0], 0, 100, { headline: IMAGES.flatMap(({ key }) => words[key].headline), explain: IMAGES.flatMap(({ key }) => words[key].explain) });
      const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
      const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '.words span' });
      const fonts = new Map<string, number>();
      for (const nodeId of nodeIds) {
        for (const font of (await cdp.send('CSS.getPlatformFontsForNode', { nodeId })).fonts) {
          fonts.set(font.familyName, (fonts.get(font.familyName) ?? 0) + font.glyphCount);
          need(font.isCustomFont, `${locale}: ${font.glyphCount} glyphs of the machine's ${font.familyName}`);
        }
      }
      console.log(`${locale.padEnd(8)}headlines: ${sizes.join(', ')}; glyphs: ${[...fonts].map(([name, n]) => `${name} ${n}`).join(', ')}`);
      await page.close();
    }
    console.log(`contrast at least: headlines ${least.headline.toFixed(1)}, explanations ${least.explain.toFixed(1)}`);
  } finally {
    await browser.close();
  }
}
assert.deepEqual(faults, []);
console.log(`verify-store-images: ok (${wordsOnly ? 'the words' : '162 images'})`);
