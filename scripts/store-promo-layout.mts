// The App Store's promotional images: what they show and how they are laid out,
// for store-promo.mts, which draws them, and verify-store-images.mts, which
// measures them. HTML and CSS, laid out in Chromium at the images' own size.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { Browser, Page } from 'playwright';
import { BACKDROPS, WASHES, washOf } from '@/lib/share-image/backdrop';

const ROOT = resolve(import.meta.dirname, '..');
const TEXTS = join(ROOT, 'docs/app-store/promo-text');
/** Where the fonts are kept once downloaded. */
const FONTS = resolve(process.env.STORE_PROMO_FONTS ?? join(ROOT, 'node_modules/.cache/store-promo-fonts'));

/** The listing's languages, by their folders in docs/app-store/metadata, English (the primary one) first. */
export const LOCALES = ['en-US', 'ja', 'de-DE', 'es-MX', 'fr-FR', 'vi', 'th', 'zh-Hans', 'zh-Hant'] as const;

/** The images in the store's order (a search shows the first three): the words' key, and the screenshot under them. */
export const IMAGES = [
  { key: 'smart-cube', shot: '01-result' },
  { key: 'stages', shot: '02-stages' },
  { key: 'stats', shot: '03-stats' },
  { key: 'algorithms', shot: '04-case' },
  { key: 'random', shot: '06-practice' },
  { key: 'cases', shot: '05-list' },
] as const;
/** An image's file, 01.png to 06.png. */
export const fileName = (index: number) => `${String(index + 1).padStart(2, '0')}.png`;

/** A string for each line. */
export interface Words { headline: string[]; explain: string[] }
export function readWords(locale: string): Record<string, Words> {
  return JSON.parse(readFileSync(join(TEXTS, `${locale}.json`), 'utf8')) as Record<string, Words>;
}

export interface Device {
  folder: string; width: number; height: number;
  /** From the top edge to the headline, and to the frame. */
  top: number; frameTop: number;
  headline: number; explain: number;
  /** The screen's width in the frame, the frame's thickness and the screen's corner. */
  screen: number; bezel: number; corner: number;
}
/**
 * The devices of store-screenshots.mts. A screen's width also says where the
 * bottom edge cuts it: these cut no line of words in any of the six.
 */
export const DEVICES: Device[] = [
  { folder: 'iphone-63', width: 1206, height: 2622, top: 122, frameTop: 676, headline: 128, explain: 46, screen: 912, bezel: 20, corner: 104 },
  { folder: 'iphone-duo-inner', width: 2007, height: 2853, top: 122, frameTop: 800, headline: 156, explain: 60, screen: 1440, bezel: 26, corner: 84 },
  { folder: 'ipad-13', width: 2064, height: 2752, top: 122, frameTop: 800, headline: 156, explain: 60, screen: 1522, bezel: 34, corner: 56 },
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

// --- The backdrop: the share image's, in its dark look

type Glow = keyof typeof WASHES;
/**
 * The colours' centres are on the images' edges, half in one image and half
 * in the next, so side by side in the store the six are one picture. The
 * first image has the share image's colours in the share image's corners.
 * Behind the words no orange or yellow, which are brown and olive so dark.
 */
const UPPER: Glow[] = ['blue', 'red', 'green', 'blue', 'red', 'green', 'blue'];
const LOWER: Glow[] = ['green', 'orange', 'blue', 'yellow', 'green', 'orange', 'red'];
/** Stronger than the share image's: there they lie in the open, here the phone leaves only a strip at each side. */
const GLOW = 2.5;
/** Behind the words, at the headline's height and well over the explanation, and beside the phone. */
function backdrop({ width: w, height: h, frameTop }: Device, index: number): string {
  const at = (colour: Glow, x: number, y: number, reach: number) =>
    washOf(colour, `${x}px ${Math.round(y)}px`, Number((WASHES[colour].dark * BACKDROPS.dark.wash * GLOW).toFixed(3)), `${Math.round(reach)}px`);
  return [0, 1].flatMap((side) => [
    at(UPPER[index + side], side * w, frameTop * 0.36, w * 0.74),
    at(LOWER[index + side], side * w, h * 0.72, w * 0.74),
  ]).join(', ');
}

/** Zinc 100: a darker grey is hard to read over the red and the green. verify-store-images.mts measures it. */
export const EXPLAIN_COLOUR = '#f4f4f5';

/** The page all of a language's images are drawn on: its fonts and the common styles. */
function pageOf(locale: string): string {
  const face = FACES[locale];
  return `<!doctype html><html lang="${locale}"><meta charset="utf-8"><style>
    ${['Geist', ...(face ? [face] : [])].map((f) => `@font-face { font-family: ${f}; src: url(/font/${f}); font-weight: 100 900 }`).join('\n')}
    * { margin: 0; box-sizing: border-box }
    body { overflow: hidden; position: relative; background-color: ${BACKDROPS.dark.backdrop}; color: #fff; font-family: Geist${face ? `, ${face}` : ''}; -webkit-font-smoothing: antialiased }
    .words { position: absolute; left: 0; right: 0; text-align: center }
    h1, p { display: grid; justify-items: center }
    span { white-space: nowrap }
    /* A Japanese or Simplified Chinese stop or comma is half empty: left out where a line is centred. */
    .stop { margin-right: -.5em }
    h1 { font-weight: 800; line-height: 1.24; letter-spacing: ${face ? '0' : '-.03em'}; font-feature-settings: "palt" }
    .explain { font-weight: 500; line-height: 1.5; color: ${EXPLAIN_COLOUR} }
    .frame { position: absolute; background: #09090b; box-shadow: 0 0 0 3px #52525c, 0 0 0 6px #0d0d10, 0 40px 80px rgb(0 0 0 / .4) }
    .frame img { display: block }
    </style><body></body></html>`;
}

function imageOf(d: Device, index: number, headline: number, lines: Words, locale: string): string {
  const half = locale === 'ja' || locale === 'zh-Hans';
  const spans = (all: string[], stops: boolean) => all.map((l) => `<span${stops && /[。、，]$/.test(l) ? ' class="stop"' : ''}>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</span>`).join('');
  const outer = d.screen + 2 * d.bezel;
  return `<style>
    body { width: ${d.width}px; height: ${d.height}px; background-image: ${backdrop(d, index)} }
    .words { top: ${d.top}px }
    h1 { font-size: ${headline}px }
    .explain { font-size: ${d.explain}px; margin-top: ${d.explain * 0.7}px }
    .frame { top: ${d.frameTop}px; left: ${(d.width - outer) / 2}px; width: ${outer}px; padding: ${d.bezel}px; border-radius: ${d.corner + d.bezel}px ${d.corner + d.bezel}px 0 0 }
    .frame img { border-radius: ${d.corner}px ${d.corner}px 0 0; width: ${d.screen}px; height: ${Math.round(d.height * d.screen / d.width)}px }
    </style>
    <div class="words"><h1>${spans(lines.headline, false)}</h1><p class="explain">${spans(lines.explain, half)}</p></div>
    <div class="frame"><img></div>`;
}

// --- The page in Chromium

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

/** What Chromium made of an image's page, in px. */
export interface Measured {
  /** Each line of words as laid out: its box, and how many lines it takes. */
  headline: Line[]; explain: Line[];
  /** Between the words and the frame, and how far the frame goes on under the bottom edge. */
  gap: number; cut: number;
}
export interface Line { text: string; left: number; right: number; top: number; bottom: number; rows: number }

export interface Sheet {
  page: Page;
  /** Draws an image; without a screenshot its frame is empty. */
  draw: (device: Device, index: number, headline: number, words: Words, shot?: Buffer) => Promise<Measured>;
  /** One size for a language's headlines on a device: the largest, up to the device's, that all of them fit in. */
  headlineSize: (device: Device) => Promise<number>;
}

/** How much of the width the words may take. */
export const ROOM = 0.9;

/** A language's page, its fonts loaded once. Everything comes from here, and only a font not kept yet from the network. */
export async function openSheet(browser: Browser, locale: string): Promise<Sheet> {
  const page = await browser.newPage();
  await page.route('**/*', async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: pageOf(locale) });
    if (pathname.startsWith('/font/')) return route.fulfill({ contentType: 'font/ttf', body: await fontFile(pathname.slice(6)) });
    return route.abort();
  });
  await page.goto('http://promo.test/');
  const lay = async (device: Device, index: number, headline: number, words: Words, shot?: Buffer): Promise<Measured> => {
    await page.setViewportSize({ width: device.width, height: device.height });
    return page.evaluate(async ([body, src]) => {
      document.body.innerHTML = body;
      const picture = document.querySelector('img')!;
      if (src) { picture.src = src; await picture.decode(); }
      await document.fonts.ready;
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const lines = (selector: string) => [...document.querySelectorAll(selector)].map((e) => {
        const range = document.createRange();
        range.selectNodeContents(e);
        const { left, right, top, bottom } = range.getBoundingClientRect();
        return { text: e.textContent!, left, right, top, bottom, rows: new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size };
      });
      return { headline: lines('h1 span'), explain: lines('p span'), gap: box('.frame').top - box('.words').bottom, cut: box('.frame').bottom - window.innerHeight };
    }, [imageOf(device, index, headline, words, locale), shot && `data:image/png;base64,${shot.toString('base64')}`] as const);
  };
  return {
    page, draw: lay,
    headlineSize: async (device) => {
      const words = readWords(locale);
      const { headline } = await lay(device, 0, device.headline, { headline: IMAGES.flatMap(({ key }) => words[key].headline), explain: [] });
      return Math.min(device.headline, Math.floor(device.headline * device.width * ROOM / Math.max(...headline.map((l) => l.right - l.left))));
    },
  };
}
