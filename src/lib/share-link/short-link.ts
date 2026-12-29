// A share link made short, on the device: asked of the website's
// /api/share-link as the Share dialog opens (SolveShare.tsx). Whatever goes
// wrong (offline, the server, a limit, the database without its table) the
// answer is null and the long link is given, as before there were short ones.

import { appInfo } from '@/lib/app-info';
import { versionAtLeast } from '@/lib/app-version';
import { isAndroidApp } from '@/lib/native';
import { isLongLink, isShareLinkId, shareLinkPath } from '@/lib/share-link/share-link';
import { SOLVE_LINK_PARAM } from '@/lib/solve/solve-link';

const NATIVE = process.env.NEXT_PUBLIC_NATIVE_APP === '1';
const ENDPOINT = NATIVE ? 'https://cfop.app/api/share-link' : '/api/share-link';
/** The first version of the iOS app that keeps links: 1.0's App Privacy answers do not have them. The Android app does from its first. */
const APP_FROM_VERSION = '1.1';
const TIMEOUT_MS = 10_000;

/** The short links had on this page load, by the long one. */
const known = new Map<string, string>();
const asked = new Map<string, Promise<string | null>>();

/** The short link had already for `link`, if any. */
export const knownShortLink = (link: string): string | null => known.get(link) ?? null;

async function ask(link: string, data: string): Promise<string | null> {
  if (NATIVE && !isAndroidApp()) {
    const info = await appInfo();
    if (!info || !versionAtLeast(info.version, APP_FROM_VERSION)) return null;
  }
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ d: data }),
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) return null;
  const { id } = await response.json() as { id?: unknown };
  if (!isShareLinkId(id)) return null;
  const short = new URL(shareLinkPath(id), link).href;
  known.set(link, short);
  return short;
}

/** The short link for a long one; null where it is short enough as it is, or cannot be had now. */
export function shortLink(link: string): Promise<string | null> {
  const had = known.get(link);
  if (had) return Promise.resolve(had);
  const data = new URL(link).searchParams.get(SOLVE_LINK_PARAM);
  if (!data || !isLongLink(data) || navigator.onLine === false) return Promise.resolve(null);
  let answer = asked.get(link);
  if (!answer) {
    answer = ask(link, data).catch(() => null).finally(() => asked.delete(link));
    asked.set(link, answer);
  }
  return answer;
}

/**
 * Copies a text still on its way, from the tap itself. Safari writes to the
 * clipboard only in the tap, but takes a promise of the text there
 * (ClipboardItem); a browser without that copies once the text is in.
 */
export async function copyText(text: Promise<string>): Promise<void> {
  if (typeof ClipboardItem === 'function' && typeof navigator.clipboard.write === 'function') {
    try {
      const blob = text.then((value) => new Blob([value], { type: 'text/plain' }));
      return await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
    } catch {
      // One that takes no promise: as below.
    }
  }
  await navigator.clipboard.writeText(await text);
}
