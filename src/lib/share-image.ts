import { domToForeignObjectSvg } from 'modern-screenshot';
import { loadImage, oneColour, REDRAW_MS, release, standardProperties, svgUrl, wait } from '@/lib/dom-image';
import { isNativeApp } from '@/lib/native';

// A solve's share image: the card (ShareCard) drawn from its DOM as a PNG,
// then handed to the system's share sheet, or saved where there is none.
// The app (Capacitor) shares through its Share plugin, from a file written
// to its cache (native-share.ts, loaded only there).

const TIMEOUT_MS = 10_000;
const IMAGE_WAIT_MS = 3_000;

/** The element as a PNG, `pixels` square, drawn at that size so nothing is scaled up. */
export async function elementPng(element: HTMLElement, pixels: number): Promise<Blob> {
  await document.fonts.ready;
  // Its images loaded, each waited for a little at most (one that never loads is drawn without).
  await Promise.all(Array.from(element.querySelectorAll('img'), (image) => Promise.race([image.decode().catch(() => {}), wait(IMAGE_WAIT_MS)])));
  const { width, height } = element.getBoundingClientRect();
  const background = getComputedStyle(element).backgroundColor;
  const svg = await domToForeignObjectSvg(element, { backgroundColor: background, includeStyleProperties: standardProperties(), timeout: TIMEOUT_MS });
  const foreign = svg.querySelector('foreignObject');
  foreign?.setAttribute('x', '0');
  foreign?.setAttribute('y', '0');
  foreign?.setAttribute('width', String(width));
  foreign?.setAttribute('height', String(height));
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', String(pixels));
  svg.setAttribute('height', String(Math.round((pixels * height) / width)));
  const image = await loadImage(svgUrl(svg));
  const canvas = document.createElement('canvas');
  canvas.width = pixels;
  canvas.height = Math.round((pixels * height) / width);
  try {
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('no canvas');
    let drawn = false;
    for (const pause of REDRAW_MS) {
      await wait(pause);
      context.fillStyle = background;
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      if (!oneColour(context, canvas.width, canvas.height)) { drawn = true; break; }
    }
    if (!drawn) throw new Error('blank');
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('no image');
    return blob;
  } finally {
    release(canvas);
  }
}

function save(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Hands the image to the share sheet with `text` (a line for the post,
 * with the site's link, as the image's own text cannot be tapped): the
 * app's own sheet, or the browser's where it takes files (Web Share API);
 * else the image is saved, without the text. Where a target takes only
 * one of them, the sheet's app decides which. A share sheet
 * closed without sharing is nothing; one the browser refuses (the press
 * too long ago, as the image took its time) saves the image instead.
 */
export async function shareImage(file: File, text: string): Promise<void> {
  if (isNativeApp()) {
    const { shareNative } = await import('@/lib/native-share');
    await shareNative(file, text);
    return;
  }
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
    }
  }
  save(file);
}
