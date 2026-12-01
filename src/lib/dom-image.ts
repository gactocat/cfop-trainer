// Drawing part of the page as an image from its DOM (modern-screenshot copies
// it into an SVG), shared by developer notes' screenshots and a solve's
// share image. Safari can draw such an SVG before it has laid it out, which
// comes out one colour: callers draw again after a pause (REDRAW_MS) until
// it does not.

/** Pauses before drawing a copy again when it came out one colour (Safari lays it out late). */
export const REDRAW_MS = [0, 120, 300, 700, 1500];

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('image'));
    image.src = src;
  });
}

/** Drops a canvas's pixels at once (iOS limits the memory all canvases hold). */
export function release(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

/** Whether a canvas is one colour, from a grid of samples. */
export function oneColour(context: CanvasRenderingContext2D, width: number, height: number): boolean {
  const { data } = context.getImageData(0, 0, width, height);
  const step = Math.max(1, Math.floor(Math.min(width, height) / 24));
  const at = (x: number, y: number) => (y * width + x) * 4;
  const first = at(0, 0);
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = at(x, y);
      if (Math.abs(data[i] - data[first]) > 3 || Math.abs(data[i + 1] - data[first + 1]) > 3 || Math.abs(data[i + 2] - data[first + 2]) > 3) return false;
    }
  }
  return true;
}

/**
 * The CSS properties copied: the standard ones. Custom properties (Tailwind
 * defines hundreds, and every element inherits them) would be copied onto
 * every element and more than double the copy, though the values that use
 * them are already worked out in the standard ones.
 */
let standard: string[] | null = null;
export const standardProperties = () => (standard ??= Array.from(getComputedStyle(document.documentElement)).filter((name) => !name.startsWith('--')));

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const svgUrl = (svg: SVGElement) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  new XMLSerializer().serializeToString(svg).replace(/[\u0000-\u0008\v\f\u000E-\u001F\uD800-\uDFFF￾￿]/gu, ''))}`;
