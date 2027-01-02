// What a page has drawn, as pixels: for the checks that read a bar's two
// shades of a stage's colour, recognition's and execution's (recogColour and
// stageFill in components/SolveStages.tsx).
import type { Page } from 'playwright';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import type { SolveStage } from '@/lib/solve/cfop-split';

export type Rgb = readonly number[];
/** How far two colours are apart, in their furthest channel. */
export const apart = (a: Rgb, b: Rgb) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Each stage's colour, said here again: a change to the app's own is seen. */
const COLOUR: Record<SolveStage, Rgb> = (() => {
  const [blue, green, yellow, red] = (['blue', 'green', 'yellow', 'red'] as const).map((name) => rgb(STICKER_COLOURS[name]));
  return {
    cross: blue, f2l1: green, f2l2: green, f2l3: green, f2l4: green, lbl1: green, lbl2: green, m2l1: green, m2l2: green, oll: yellow, pll: red,
    fb: blue, sb: green, cmll: yellow, lse: red,
  };
})();
/** A card's surface in each theme (--surface). */
const SURFACE = { light: [255, 255, 255], dark: [24, 24, 27] } as const;
export type Theme = keyof typeof SURFACE;

/** Execution's colour in a stage, and recognition's: 65 % of it over the surface (here too). */
export const stageShades = (stage: SolveStage, theme: Theme): { exec: Rgb; recog: Rgb; surface: Rgb } => ({ exec: COLOUR[stage], recog: COLOUR[stage].map((v, i) => v * 0.65 + SURFACE[theme][i] * 0.35), surface: SURFACE[theme] });

/** Every pixel of the whole page as drawn now, at `scale` to a CSS pixel; `at` takes CSS pixels from the page's top left. */
export async function drawnPage(page: Page, scale: number): Promise<{ at(x: number, y: number): Rgb }> {
  const png = (await page.screenshot({ fullPage: true })).toString('base64');
  // Read in the browser, which has the decoder, and brought over as it lies there.
  const { width, data } = await page.evaluate(async (png) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const context = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')!;
    context.drawImage(image, 0, 0);
    const bytes = context.getImageData(0, 0, image.width, image.height).data;
    let data = '';
    for (let i = 0; i < bytes.length; i += 0x8000) data += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { width: image.width, data: btoa(data) };
  }, png);
  const bytes = Buffer.from(data, 'base64');
  return { at: (x, y) => { const i = (Math.floor(y * scale) * width + Math.floor(x * scale)) * 4; return [bytes[i], bytes[i + 1], bytes[i + 2]]; } };
}
