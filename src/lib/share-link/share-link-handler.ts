// The server's side of a short share link (POST /api/share-link, a web-only
// route; the iOS app calls the website's): takes a long link's data, checks
// that it reads as a solve or a practice attempt, and keeps it through the
// database's save_share_link with the public key. The function makes the id
// and keeps the limits; it gets a short hash of the connection's address for
// them, never the address. Nothing says who made the link.
//
// Framework-free, with fetch and the settings passed in, so
// scripts/verify-share-link.mts can drive it with fixtures.

import { APP_ORIGINS } from '@/lib/app-origins';
import { senderHash } from '@/lib/inquiry/inquiry-handler';
import { decodePracticeLink } from '@/lib/practice-link';
import { isLongLink, isShareLinkId } from '@/lib/share-link/share-link';
import { decodeSolveLink, SOLVE_LINK_MAX } from '@/lib/solve/solve-link';

export interface ShareLinkOptions {
  supabaseUrl?: string;
  supabaseKey?: string;
  fetcher?: typeof fetch;
  now?: () => Date;
}

const BODY_MAX = SOLVE_LINK_MAX + 1024;
const TIMEOUT_MS = 8000;

export function createShareLinkHandler(options: ShareLinkOptions) {
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? (() => new Date());
  const supabase = options.supabaseUrl?.replace(/\/+$/, '');
  return async function handle(request: Request): Promise<Response> {
    const origin = request.headers.get('Origin');
    const cors: Record<string, string> = origin && APP_ORIGINS.includes(origin)
      ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
    const reply = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), {
      status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors },
    });
    const refuse = (status: number, reason: string) => reply(status, { ok: false, reason });

    if (request.method === 'OPTIONS') {
      if (!cors['Access-Control-Allow-Origin']) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: {
        ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'content-type',
        'Access-Control-Max-Age': '600', 'Cache-Control': 'no-store',
      } });
    }
    if (request.method !== 'POST') return refuse(405, 'method');
    if (!supabase || !options.supabaseKey) return refuse(503, 'not configured');
    if (Number(request.headers.get('Content-Length') ?? 0) > BODY_MAX) return refuse(413, 'too large');
    const raw = await request.text().catch(() => '');
    if (raw.length > BODY_MAX) return refuse(413, 'too large');
    let data: unknown = null;
    try { data = (JSON.parse(raw) as { d?: unknown } | null)?.d; } catch { /* checked below */ }
    if (typeof data !== 'string') return refuse(400, 'body');
    if (!isLongLink(data)) return refuse(400, 'short');
    if (!decodeSolveLink(data) && !decodePracticeLink(data)) return refuse(400, 'not a solve');

    try {
      const saved = await fetcher(`${supabase}/rest/v1/rpc/save_share_link`, {
        method: 'POST',
        headers: { apikey: options.supabaseKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_data: data, p_source: await senderHash(request, now(), 'cfop-share-link') }),
        cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (saved.status === 429) return refuse(429, 'limit');
      // The migration has not been run (docs/share-links.md): the long link is given.
      if (saved.status === 404) return refuse(503, 'not ready');
      const id: unknown = saved.ok ? await saved.json() : null;
      if (!isShareLinkId(id)) {
        console.error(`Share link: the database answered HTTP ${saved.status}`);
        return refuse(502, `database ${saved.status}`);
      }
      return reply(200, { ok: true, id });
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'request failed';
      console.error(`Share link: ${reason}`);
      return refuse(502, reason);
    }
  };
}
