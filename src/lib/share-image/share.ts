import { isNativeApp } from '@/lib/native';
import type { SharePayload } from './payload';

// A solve's share image on the device: asked of the server (POST
// /api/share-image, render.tsx), which draws it the same for every device,
// then handed to the system's share sheet, or saved where there is none.
// The app (Capacitor) calls the website's and shares through its Share
// plugin, from a file written to its cache (native-share.ts, loaded only
// there).

const ENDPOINT = process.env.NEXT_PUBLIC_NATIVE_APP === '1' ? 'https://cfop.app/api/share-image' : '/api/share-image';
const TIMEOUT_MS = 20_000;

/** Why no image came: the device is offline, or the server could not be reached or refused. */
export class ShareImageError extends Error {
  constructor(readonly reason: 'offline' | 'failed', cause?: unknown) {
    super(`share image ${reason}`, { cause });
  }
}

/** The image the server draws for `payload`, as a PNG file named `name`. */
export async function fetchShareImage(payload: SharePayload, name: string): Promise<File> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ShareImageError('offline');
  let response: Response;
  try {
    response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new ShareImageError(navigator.onLine === false ? 'offline' : 'failed', error);
  }
  if (!response.ok || response.headers.get('Content-Type') !== 'image/png') throw new ShareImageError('failed', response.status);
  return new File([await response.blob()], name, { type: 'image/png' });
}

/** Saves the image as a download (a computer's Save image). */
export function saveImage(file: File) {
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
 * A Mac's desktop browser, not an iPad (which also calls itself
 * Macintosh, but has touch points). macOS's share sheet copies wrongly
 * when given text before a file, as Chrome gives them: its Copy drops the
 * text and puts the image on the clipboard twice, so pasting gives two
 * images. With the file alone it copies one image.
 */
function macOsDesktop(): boolean {
  return /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints <= 1;
}

/** A device that shares through a share sheet, so asks where first: the app, or a touch browser that shares files. */
export function sharesToSheet(): boolean {
  if (isNativeApp()) return true;
  if (typeof navigator.canShare !== 'function' || macOsDesktop() || !matchMedia('(pointer: coarse)').matches) return false;
  return navigator.canShare({ files: [new File([''], 'probe.png', { type: 'image/png' })] });
}

/**
 * Hands the image to the share sheet, with `text` when given (a line for
 * the post, with the site's link, as the image's own text cannot be
 * tapped): the app's own sheet, or the browser's where it takes files (Web
 * Share API); else the image is saved, without the text. Where a target
 * takes only one of them, the sheet's app decides which. On a Mac the text
 * is left out (macOsDesktop), as it is where the browser would not take it
 * with the file. A share sheet closed without sharing is nothing; one the
 * browser refuses (the press too long ago, as the image took its time)
 * saves the image instead.
 */
export async function shareImage(file: File, text?: string): Promise<void> {
  if (isNativeApp()) {
    const { shareNative } = await import('@/lib/native-share');
    await shareNative(file, text);
    return;
  }
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    const withText = text !== undefined && !macOsDesktop() && navigator.canShare({ files: [file], text });
    try {
      await navigator.share(withText ? { files: [file], text } : { files: [file] });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
    }
  }
  saveImage(file);
}
