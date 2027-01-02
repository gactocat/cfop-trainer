// The App Store's promotional images: what they show and how they are laid out,
// for store-promo.mts, which draws them, and verify-store-images.mts, which
// measures them. HTML and CSS, laid out in Chromium at the images' own size.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { Browser, Page } from 'playwright';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import { BACKDROPS, WASHES, washOf } from '@/lib/share-image/backdrop';

const ROOT = resolve(import.meta.dirname, '..');
const TEXTS = join(ROOT, 'docs/app-store/promo-text');
/** Where the fonts are kept once downloaded. */
const FONTS = resolve(process.env.STORE_PROMO_FONTS ?? join(ROOT, 'node_modules/.cache/store-promo-fonts'));

/** The listing's languages, by their folders in docs/app-store/metadata, English (the primary one) first. */
export const LOCALES = ['en-US', 'ja', 'de-DE', 'es-MX', 'fr-FR', 'vi', 'th', 'zh-Hans', 'zh-Hant'] as const;

/**
 * The images in the store's order: the words' key, and the screenshot under
 * them, whose own number says nothing of the place. A search shows the first
 * three, and many people have no smart cube, so those say what the app is for
 * without one.
 */
export const IMAGES = [
  { key: 'method', shot: '07-home' },
  { key: 'algorithms', shot: '04-case' },
  { key: 'random', shot: '05-list' },
  { key: 'timing', shot: '08-timing' },
  { key: 'smart-cube', shot: '02-stages' },
  { key: 'stats', shot: '03-stats' },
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
  { folder: 'iphone-duo-inner', width: 2007, height: 2853, top: 122, frameTop: 800, headline: 156, explain: 60, screen: 1435, bezel: 26, corner: 84 },
  { folder: 'ipad-13', width: 2064, height: 2752, top: 122, frameTop: 800, headline: 156, explain: 60, screen: 1491, bezel: 34, corner: 56 },
];
/** How much of a screen, from its top, the image shows: where its bottom edge cuts it. */
export const shownShare = (d: Device) => (d.height - d.frameTop - d.bezel) * d.width / d.screen / d.height;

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

// --- What the frame stands on

/** The app's theme in the screenshots. */
export const THEMES = ['light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

type Glow = keyof typeof WASHES;
/** A backdrop: its colour and what lies on it, under the words and the frame, and the colours that read on it. */
interface Backdrop {
  colour: string;
  headline: string;
  /** Verified against the backdrop by verify-store-images.mts. */
  explain: string;
  paint: (device: Device, index: number) => { image: string; under?: string };
  /** The frame's edge, by the screen's theme, as a box-shadow; `u` is a px of the iPhone's image. */
  edge: Record<Theme, (u: number) => string>;
}

/**
 * The colours' centres are on the images' edges, half in one image and half
 * in the next, so side by side in the store the six are one picture. The
 * first image has the share image's colours in the share image's corners. A
 * colour belongs to a place, so an image that moves is drawn again.
 * Behind the words no orange or yellow, which are brown and olive so dark.
 */
const UPPER: Glow[] = ['blue', 'red', 'green', 'blue', 'red', 'green', 'blue'];
const LOWER: Glow[] = ['green', 'orange', 'blue', 'yellow', 'green', 'orange', 'red'];
/** Washes on both edges: behind the words, at the headline's height and well over the explanation, and beside the phone. */
function washes({ width: w, height: h, frameTop }: Device, index: number, strength: (colour: Glow, upper: boolean) => number): string {
  const at = (colour: Glow, upper: boolean, x: number, y: number) =>
    washOf(colour, `${x}px ${Math.round(y)}px`, Number(strength(colour, upper).toFixed(3)), `${Math.round(w * 0.74)}px`);
  return [0, 1].flatMap((side) => [
    at(UPPER[index + side], true, side * w, frameTop * 0.36),
    at(LOWER[index + side], false, side * w, h * 0.72),
  ]).join(', ');
}
/** Stronger than the share image's: there they lie in the open, here the phone leaves only a strip at each side. */
const GLOW = 2.5;

/**
 * The light behind the frame in `halo`: strongest at its edge and faint at the
 * image's, where the next image's begins in the same colour. Blurred as one,
 * so no colour ends in a line.
 */
function halo({ width: w, frameTop, screen, bezel }: Device, index: number): string {
  const u = w / 1206;
  const side = (w - screen) / 2 - bezel - 44 * u;
  const across = (colours: Glow[]) => `linear-gradient(to right, ${STICKER_COLOURS[colours[index]]} 20%, ${STICKER_COLOURS[colours[index + 1]]} 80%)`;
  const fill = `position: absolute; inset: 0; border-radius: ${150 * u}px`;
  return `<div style="position: absolute; left: ${side}px; right: ${side}px; top: ${frameTop - 14 * u}px; bottom: ${-300 * u}px; filter: blur(${46 * u}px)">
    <div style="${fill}; background: ${across(LOWER)}"></div>
    <div style="${fill}; background: ${across(UPPER)}; mask-image: linear-gradient(to bottom, #000 30%, transparent 62%)"></div></div>`;
}

const DARK = BACKDROPS.dark.backdrop;
/** Zinc 100: a darker grey is hard to read over the red and the green. */
const ON_DARK = { colour: DARK, headline: '#ffffff', explain: '#f4f4f5' };
const SHADE = (u: number) => `0 ${40 * u}px ${80 * u}px rgb(0 0 0 / .4)`;
/** Round a light screen: the same px on every device. */
const DIM_EDGE = () => `0 0 0 3px #52525c, 0 0 0 6px #0d0d10, ${SHADE(1)}`;
/** Round a dark screen, whose frame is as dark as the backdrop: the rim alone draws the device. */
const LIT_EDGE = (u: number) => `0 0 0 ${4 * u}px #a1a1aa, 0 0 0 ${7 * u}px #0d0d10, ${SHADE(u)}`;

/** By the names --backdrop takes. The share image and the link cards have their own values, in backdrop.ts. */
export const LOOKS = {
  /** The share image's in its dark look, stronger. */
  glow: {
    ...ON_DARK,
    paint: (d, i) => ({ image: washes(d, i, (colour) => WASHES[colour].dark * BACKDROPS.dark.wash * GLOW) }),
    edge: { light: DIM_EDGE, dark: LIT_EDGE },
  },
  /** The same colours as a light behind the device, calm behind the words. */
  halo: {
    ...ON_DARK,
    paint: (d, i) => ({ image: washes(d, i, (colour, upper) => (upper ? WASHES[colour].dark * 0.7 : 0)), under: halo(d, i) }),
    edge: { light: DIM_EDGE, dark: (u) => `0 0 0 ${3 * u}px #d4d4d8, 0 0 0 ${6 * u}px #0d0d10, 0 0 ${36 * u}px rgb(255 255 255 / .4)` },
  },
  /** The share image's in its light look, much stronger: a dark device stands out by itself. */
  bright: {
    colour: BACKDROPS.light.backdrop, headline: '#09090b', explain: '#27272a',
    paint: (d, i) => ({ image: washes(d, i, (_, upper) => (upper ? 0.68 : 0.9)) }),
    edge: { light: DIM_EDGE, dark: (u) => `0 0 0 ${3 * u}px #71717a, 0 0 0 ${6 * u}px #18181b, 0 ${30 * u}px ${70 * u}px rgb(9 9 11 / .45)` },
  },
} as const satisfies Record<string, Backdrop>;
/** How a set is drawn. */
export interface Look { backdrop: keyof typeof LOOKS; theme: Theme }
/** From a command's options, --backdrop <name> and --theme <theme>, else the look the owner chose for 1.1. */
export function readLook(option: (name: string) => string | undefined): Look {
  const backdrop = option('--backdrop') ?? 'halo';
  const theme = option('--theme') ?? 'dark';
  assert.ok(Object.hasOwn(LOOKS, backdrop), `--backdrop ${backdrop}: not one of ${Object.keys(LOOKS)}`);
  assert.ok(THEMES.includes(theme as Theme), `--theme ${theme}: not one of ${THEMES}`);
  return { backdrop, theme } as Look;
}

/** The page all of a language's images are drawn on: its fonts and the common styles. */
function pageOf(locale: string, { backdrop }: Look): string {
  const face = FACES[locale];
  const { colour, headline, explain } = LOOKS[backdrop];
  return `<!doctype html><html lang="${locale}"><meta charset="utf-8"><style>
    ${['Geist', ...(face ? [face] : [])].map((f) => `@font-face { font-family: ${f}; src: url(/font/${f}); font-weight: 100 900 }`).join('\n')}
    * { margin: 0; box-sizing: border-box }
    body { overflow: hidden; position: relative; background-color: ${colour}; color: ${headline}; font-family: Geist${face ? `, ${face}` : ''}; -webkit-font-smoothing: antialiased }
    .words { position: absolute; left: 0; right: 0; text-align: center }
    h1, p { display: grid; justify-items: center }
    span { white-space: nowrap }
    /* A Japanese or Simplified Chinese stop or comma is half empty: left out where a line is centred. */
    .stop { margin-right: -.5em }
    h1 { font-weight: 800; line-height: 1.24; letter-spacing: ${face ? '0' : '-.03em'}; font-feature-settings: "palt" }
    .explain { font-weight: 500; line-height: 1.5; color: ${explain} }
    .frame { position: absolute; background: #09090b }
    .frame img { display: block }
    </style><body></body></html>`;
}

function imageOf(d: Device, index: number, headline: number, lines: Words, locale: string, look: Look): string {
  const half = locale === 'ja' || locale === 'zh-Hans';
  const spans = (all: string[], stops: boolean) => all.map((l) => `<span${stops && /[。、，]$/.test(l) ? ' class="stop"' : ''}>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</span>`).join('');
  const { paint, edge }: Backdrop = LOOKS[look.backdrop];
  const { image, under = '' } = paint(d, index);
  const outer = d.screen + 2 * d.bezel;
  return `<style>
    body { width: ${d.width}px; height: ${d.height}px; background-image: ${image} }
    .words { top: ${d.top}px }
    h1 { font-size: ${headline}px }
    .explain { font-size: ${d.explain}px; margin-top: ${d.explain * 0.7}px }
    .frame { top: ${d.frameTop}px; left: ${(d.width - outer) / 2}px; width: ${outer}px; padding: ${d.bezel}px; border-radius: ${d.corner + d.bezel}px ${d.corner + d.bezel}px 0 0; box-shadow: ${edge[look.theme](d.width / 1206)} }
    .frame img { border-radius: ${d.corner}px ${d.corner}px 0 0; width: ${d.screen}px; height: ${Math.round(d.height * d.screen / d.width)}px }
    </style>${under}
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
export async function openSheet(browser: Browser, locale: string, look: Look): Promise<Sheet> {
  const page = await browser.newPage();
  await page.route('**/*', async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: pageOf(locale, look) });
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
        // The empty half of a stop, which hangs out of the line (.stop), is no part of its words.
        const drawn = right + parseFloat(getComputedStyle(e).marginRight);
        return { text: e.textContent!, left, right: drawn, top, bottom, rows: new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size };
      });
      return { headline: lines('h1 span'), explain: lines('p span'), gap: box('.frame').top - box('.words').bottom, cut: box('.frame').bottom - window.innerHeight };
    }, [imageOf(device, index, headline, words, locale, look), shot && `data:image/png;base64,${shot.toString('base64')}`] as const);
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
