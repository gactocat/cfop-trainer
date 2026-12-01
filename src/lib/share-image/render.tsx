// The server's side of a share image (POST /api/share-image, a web-only
// route): the body checked (payload.ts), then drawn (card.tsx) as a PNG
// with the app's fonts (src/fonts/share, scripts/share-image-fonts.py) and
// logo. Nothing is stored and no secret is used. The iOS app calls the
// website's, from capacitor://localhost.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { ShareCard } from './card';
import { SQUARE_LAYOUTS, SquareCard, SquareHandCard } from './card-square';
import { parseSharePayload, SHARE_IMAGE, SHARE_PAYLOAD_MAX, type SharePayload } from './payload';

const APP_ORIGINS = ['capacitor://localhost'];

type FontWeight = 400 | 500 | 600 | 700 | 800;
const FONTS: readonly { name: string; file: string; weight: FontWeight; locale?: SharePayload['locale'] }[] = [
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
  const payload = parseSharePayload(body);
  if (!payload) return fail(400, 'payload');

  try {
    const { fonts, logo } = await loadAssets();
    // Trial layouts (branch share-image-square): ?layout=a..g for a solve
    // with stages, ?layout=hand1|hand2|hand3 for one without; none for the 4:5 card.
    const layout = new URL(request.url).searchParams.get('layout') ?? '';
    const square = SQUARE_LAYOUTS[layout];
    const hand = layout === 'hand1' ? 1 : layout === 'hand2' ? 2 : layout === 'hand3' ? 3 : null;
    const card = square && payload.stages.length > 0 ? <SquareCard payload={payload} logo={logo} layout={square} />
      : hand || square ? <SquareHandCard payload={payload} logo={logo} columns={hand ?? 1} />
        : <ShareCard payload={payload} logo={logo} />;
    const size = square && payload.stages.length > 0 ? { width: 1080, height: square.height }
      : hand || square ? { width: 1080, height: 1080 } : SHARE_IMAGE;
    const image = new ImageResponse(card, {
      ...size,
      fonts: fonts.filter((f) => !f.locale || f.locale === payload.locale).map(({ name, data, weight }) => ({ name, data, weight, style: 'normal' as const })),
    });
    // Drawn here, so a failure is answered as one rather than as a broken stream.
    const png = await image.arrayBuffer();
    return new Response(png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store', ...cors } });
  } catch (error) {
    console.error('share image', error);
    return fail(500, 'draw');
  }
}
