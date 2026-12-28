// The server's side of a share image (POST /api/share-image, a web-only
// route): the body checked (payload.ts), then drawn (card.tsx) as a PNG
// with the app's fonts (src/fonts/share, scripts/share-image-fonts.py),
// logo and cube (src/images/share-cube, scripts/make-share-cube.mts).
// Nothing is stored and no secret is used. The iOS app calls the
// website's, from capacitor://localhost. A share link's card (GET
// /api/solve-card?d=…&v=…, card-address.ts) is drawn the same way from the
// solve in the link (solve-link.ts), the same image for the same address,
// so it is cached.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ReactElement } from 'react';
import { ImageResponse } from 'next/og';
import { holdingFrame } from '@/lib/smart-cube/holding';
import { decodePracticeLink } from '@/lib/practice-link';
import { sharedSharePayload } from '@/lib/practice-share';
import { decodeSolveLink, SOLVE_LINK_PARAM } from '@/lib/solve/solve-link';
import { CARD_VERSION, CARD_VERSION_PARAM, solveCardPath } from './card-address';
import { linkCard, shareCard, type CardAssets, type CubeDrawer } from './card';
import { cubePicture, sheetName, type CubeKind } from './cube-pieces';
import { sharePayload } from './from-record';
import { anyShareImageSize, isPracticePayload, LINK_IMAGE, parseAnySharePayload, SHARE_PAYLOAD_MAX, type AnySharePayload } from './payload';
import { decodePng, encodePng } from './png';

const APP_ORIGINS = ['capacitor://localhost'];

type FontWeight = 400 | 500 | 600 | 700 | 800;
const FONTS: readonly { name: string; file: string; weight: FontWeight; locale?: AnySharePayload['locale'] }[] = [
  { name: 'Geist', file: 'Geist-400.ttf', weight: 400 },
  { name: 'Geist', file: 'Geist-500.ttf', weight: 500 },
  { name: 'Geist', file: 'Geist-600.ttf', weight: 600 },
  { name: 'Geist', file: 'Geist-800.ttf', weight: 800 },
  { name: 'Geist Mono', file: 'GeistMono-400.ttf', weight: 400 },
  { name: 'Geist Mono', file: 'GeistMono-500.ttf', weight: 500 },
  { name: 'Geist Mono', file: 'GeistMono-600.ttf', weight: 600 },
  { name: 'Timer Segments', file: 'TimerSegments-700.ttf', weight: 700 },
  { name: 'Noto Sans JP', file: 'NotoSansJP-400.ttf', weight: 400, locale: 'ja' },
  { name: 'Noto Sans SC', file: 'NotoSansSC-400.ttf', weight: 400, locale: 'zh-Hans' },
  { name: 'Noto Sans TC', file: 'NotoSansTC-400.ttf', weight: 400, locale: 'zh-Hant' },
  { name: 'Noto Sans Thai', file: 'NotoSansThai-500.ttf', weight: 500, locale: 'th' },
];

let assets: Promise<{ fonts: { name: string; data: Buffer; weight: FontWeight; locale?: string }[]; logo: string }> | null = null;
function loadAssets() {
  assets ??= (async () => {
    const root = process.cwd();
    const fonts = await Promise.all(FONTS.map(async (font) => ({ ...font, data: await readFile(join(root, 'src/fonts/share', font.file)) })));
    const logo = `data:image/svg+xml;base64,${(await readFile(join(root, 'public/logo.svg'))).toString('base64')}`;
    return { fonts, logo };
  })();
  assets.catch(() => { assets = null; });
  return assets;
}

/** Each sheet's cube by its name, its pieces read the first time an image shows it. */
const cubes: Partial<Record<string, Promise<CubeDrawer>>> = {};
function loadCube(kind: CubeKind, theme: AnySharePayload['theme']): Promise<CubeDrawer> {
  const name = sheetName(kind, theme);
  // The folder is written out: Next.js reads it from here, and packs the whole repository with the function when it cannot.
  const loaded = cubes[name] ??= readFile(join(process.cwd(), 'src/images/share-cube', name)).then((file) => {
    const sheet = decodePng(file);
    return (stickers, height) => {
      const picture = cubePicture(sheet, stickers, height);
      return { src: `data:image/png;base64,${encodePng(picture).toString('base64')}`, width: picture.width, height: picture.height };
    };
  });
  loaded.catch(() => { delete cubes[name]; });
  return loaded;
}
/** Whose cube an image shows; an OLL's or PLL's has none: its case is drawn from above. */
function cubeOf(payload: AnySharePayload): CubeKind | null {
  if (isPracticePayload(payload)) return payload.practice === 'f2l' ? 'f2l' : null;
  return payload.cube === null ? null : 'solve';
}
const noCube: CubeDrawer = () => { throw new Error('an image without a cube drew one'); };

export async function handleShareImage(request: Request): Promise<Response> {
  const origin = request.headers.get('Origin');
  const cors: Record<string, string> = origin && APP_ORIGINS.includes(origin)
    ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
  const fail = (status: number, reason: string) => new Response(JSON.stringify({ ok: false, reason }), {
    status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors },
  });

  if (request.method === 'OPTIONS') {
    if (!cors['Access-Control-Allow-Origin']) return new Response(null, { status: 403 });
    return new Response(null, { status: 204, headers: {
      ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'content-type',
      'Access-Control-Max-Age': '600', 'Cache-Control': 'no-store',
    } });
  }
  if (request.method !== 'POST') return fail(405, 'method');
  if (Number(request.headers.get('Content-Length') ?? 0) > SHARE_PAYLOAD_MAX) return fail(413, 'too large');
  const raw = await request.text().catch(() => '');
  if (raw.length > SHARE_PAYLOAD_MAX) return fail(413, 'too large');
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return fail(400, 'json'); }
  const payload = parseAnySharePayload(body);
  if (!payload) return fail(400, 'payload');

  try {
    const png = await draw(payload, (assets) => shareCard(payload, assets, new URL(request.url).searchParams.get('recog') === 'b'), anyShareImageSize(payload));
    return new Response(png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store', ...cors } });
  } catch (error) {
    console.error('share image', error);
    return fail(500, 'draw');
  }
}

/** The PNG of a card for `payload`, with its language's fonts. Drawn here, so a failure is thrown rather than sent as a broken stream. */
async function draw(payload: AnySharePayload, card: (assets: CardAssets) => unknown, size: { width: number; height: number }): Promise<ArrayBuffer> {
  const kind = cubeOf(payload);
  const [{ fonts, logo }, cube] = await Promise.all([loadAssets(), kind ? loadCube(kind, payload.theme) : noCube]);
  const image = new ImageResponse(card({ logo, cube }) as ReactElement, {
    ...size,
    fonts: fonts.filter((f) => !f.locale || f.locale === payload.locale).map(({ name, data, weight }) => ({ name, data, weight, style: 'normal' as const })),
  });
  return image.arrayBuffer();
}

/**
 * A share link's card: the solve (or practice attempt) in its `d`, drawn in English and the dark
 * theme (no viewer's settings are known), a solve timed by hand held white
 * top, green front. The same address always gives the same image, so
 * browsers and the CDN keep it; one without this drawing's version is led to
 * the one with it (card-address.ts), so a link's card asked for ahead by an
 * app from before is still there when X reads it.
 */
export async function handleSolveCard(request: Request): Promise<Response> {
  const { searchParams } = new URL(request.url);
  const data = searchParams.get(SOLVE_LINK_PARAM);
  const record = decodeSolveLink(data);
  // Or a practice attempt's link (practice-link.ts), drawn as its share image is.
  const attempt = record ? null : decodePracticeLink(data);
  const payload = record ? sharePayload(record, holdingFrame('white-green'), 'en', 'dark') : attempt && sharedSharePayload(attempt, 'en', 'dark');
  if (!payload || !data) return new Response('Not a solve', { status: 404, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'public, max-age=3600' } });
  if (searchParams.get(CARD_VERSION_PARAM) !== CARD_VERSION) return new Response(null, { status: 307, headers: { Location: solveCardPath(data), 'Cache-Control': 'no-store' } });
  try {
    const png = await draw(payload, (assets) => linkCard(payload, assets), LINK_IMAGE);
    return new Response(png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable' } });
  } catch (error) {
    console.error('solve card', error);
    return new Response('Not drawn', { status: 500, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });
  }
}
