// The server's side of the contact form (POST /api/inquiry, a web-only
// route; the iOS app calls the website's). It checks the inquiry, keeps
// only the context fields the form shows, and saves it through the
// database's submit_inquiry with the public key, as the signed-in account
// when a token comes (the database reads the account from the verified
// token, never from the body). The function keeps the limits; this route
// hands it a short hash of the connection's address for them, never the
// address. Once saved, the inquiry's id, category and time (nothing the
// sender wrote) go to INQUIRY_WEBHOOK_URL when it is set.
//
// Framework-free, with fetch and the settings passed in, so
// scripts/verify-inquiry.mts can drive it with fixtures.

import { APP_ORIGINS } from '@/lib/app-origins';
import { cleanInquiryContext, INQUIRY_MESSAGE_MAX, isEmail, isInquiryCategory } from '@/lib/inquiry/inquiry';

export interface InquiryHandlerOptions {
  supabaseUrl?: string;
  supabaseKey?: string;
  webhookUrl?: string;
  /** Sent as `Authorization: Bearer …` to the webhook, when set. */
  webhookSecret?: string;
  fetcher?: typeof fetch;
  now?: () => Date;
}

/** What the webhook receives. */
export interface InquiryWebhookBody {
  type: 'inquiry';
  id: string;
  category: string | null;
  created_at: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BODY_MAX = 32 * 1024;
const TIMEOUT_MS = 10000;

/** The connection's address as 16 hex digits, changing every day and by what it is `for`; null without one. */
export async function senderHash(request: Request, now: Date, scope = 'cfop-inquiry'): Promise<string | null> {
  const address = request.headers.get('x-real-ip')?.trim() || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (!address) return null;
  const day = now.toISOString().slice(0, 10);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${scope}:${day}:${address}`));
  return [...new Uint8Array(digest).slice(0, 8)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function createInquiryHandler(options: InquiryHandlerOptions) {
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? (() => new Date());
  const supabase = options.supabaseUrl?.replace(/\/+$/, '');
  return async function handle(request: Request): Promise<Response> {
    const origin = request.headers.get('Origin');
    const cors: Record<string, string> = origin && APP_ORIGINS.includes(origin)
      ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
    const reply = (status: number, body: Record<string, unknown> | null) => new Response(body ? JSON.stringify(body) : null, {
      status,
      headers: { 'Cache-Control': 'no-store', ...(body ? { 'Content-Type': 'application/json' } : {}), ...cors },
    });

    if (request.method === 'OPTIONS') {
      if (!cors['Access-Control-Allow-Origin']) return reply(403, null);
      return new Response(null, { status: 204, headers: {
        ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'authorization, content-type',
        'Access-Control-Max-Age': '600', 'Cache-Control': 'no-store',
      } });
    }
    if (request.method !== 'POST') return reply(405, { ok: false, reason: 'method' });
    if (!supabase || !options.supabaseKey) return reply(503, { ok: false, reason: 'not configured' });

    const raw = await request.text().catch(() => '');
    if (raw.length > BODY_MAX) return reply(413, { ok: false, reason: 'too large' });
    let body: Record<string, unknown> | null = null;
    try { body = JSON.parse(raw) as Record<string, unknown>; } catch { /* checked below */ }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return reply(400, { ok: false, reason: 'body' });
    // A bot that fills every field is told it worked, and nothing is kept.
    if (typeof body.website === 'string' && body.website !== '') return reply(200, { ok: true });
    const { id, message, category, replyEmail } = body;
    if (typeof id !== 'string' || !UUID.test(id)) return reply(400, { ok: false, reason: 'id' });
    if (typeof message !== 'string' || !message.trim() || message.length > INQUIRY_MESSAGE_MAX) return reply(400, { ok: false, reason: 'message' });
    if (category !== null && category !== undefined && !isInquiryCategory(category)) return reply(400, { ok: false, reason: 'category' });
    const email = typeof replyEmail === 'string' ? replyEmail.trim() : '';
    if (email && !isEmail(email)) return reply(400, { ok: false, reason: 'email' });
    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];

    try {
      const saved = await fetcher(`${supabase}/rest/v1/rpc/submit_inquiry`, {
        method: 'POST',
        headers: {
          apikey: options.supabaseKey, 'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          p_id: id, p_message: message, p_category: category ?? null, p_reply_email: email || null,
          p_context: cleanInquiryContext(body.context) ?? {}, p_source: await senderHash(request, now()),
        }),
        cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (saved.status === 429) return reply(429, { ok: false, reason: 'limit' });
      if (saved.status === 401) return reply(401, { ok: false, reason: 'token' });
      if (saved.status === 400) return reply(400, { ok: false, reason: 'invalid' });
      if (!saved.ok) {
        console.error(`Inquiry ${id}: the database answered HTTP ${saved.status}`);
        return reply(502, { ok: false, reason: `database ${saved.status}` });
      }
      const createdAt = await saved.json() as unknown;
      const at = typeof createdAt === 'string' ? new Date(createdAt).toISOString() : now().toISOString();

      let notified = false;
      if (options.webhookUrl) {
        const hook: InquiryWebhookBody = { type: 'inquiry', id, category: isInquiryCategory(category) ? category : null, created_at: at };
        try {
          const sent = await fetcher(options.webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(options.webhookSecret ? { Authorization: `Bearer ${options.webhookSecret}` } : {}) },
            body: JSON.stringify(hook), cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS),
          });
          notified = sent.ok;
          if (!sent.ok) console.error(`Inquiry ${id}: the webhook answered HTTP ${sent.status}`);
        } catch (error) {
          console.error(`Inquiry ${id}: the webhook failed (${error instanceof Error ? error.name : 'request failed'})`);
        }
      }
      // Saved either way: the webhook only tells the developers sooner.
      return reply(200, { ok: true, notified });
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'request failed';
      console.error(`Inquiry ${id}: ${reason}`);
      return reply(502, { ok: false, reason });
    }
  };
}
