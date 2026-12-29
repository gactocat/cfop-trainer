// Run with Node 24: node --import ./scripts/register-src-alias.mjs scripts/verify-inquiry.mts
// The /api/inquiry handler with in-memory fixtures for Supabase and the webhook,
// and the context the server keeps.
import assert from 'node:assert/strict';
import { createInquiryHandler, type InquiryWebhookBody } from '@/lib/inquiry/inquiry-handler';
import { cleanInquiryContext } from '@/lib/inquiry/inquiry';

const id = '44444444-4444-4444-8444-444444444444';
const createdAt = '2026-12-14T01:02:03.456+00:00';
let calls: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
let dbStatus = 200;
let webhookStatus = 200;
let webhookThrows = false;
const fetcher: typeof fetch = async (input, init) => {
  const url = String(input);
  const headers = new Headers(init?.headers);
  calls.push({ url, headers, body: JSON.parse(String(init?.body)) });
  if (url.startsWith('https://hook.test/')) {
    if (webhookThrows) throw new DOMException('timed out', 'TimeoutError');
    return new Response('ok', { status: webhookStatus });
  }
  assert.equal(url, 'https://db.test/rest/v1/rpc/submit_inquiry');
  assert.equal(headers.get('apikey'), 'public-key');
  return dbStatus === 200 ? Response.json(createdAt) : Response.json({ code: 'PT429' }, { status: dbStatus });
};
const options = {
  supabaseUrl: 'https://db.test/', supabaseKey: 'public-key', webhookUrl: 'https://hook.test/inquiry', fetcher,
  now: () => new Date('2026-12-14T00:00:00Z'),
};
const good = {
  id, message: 'The timer stops by itself.', category: 'bug', replyEmail: ' me@example.com ',
  context: {
    platform: 'web', buildId: 'dpl_1', os: 'macOS', locale: 'ja', theme: 'system/dark', signedIn: false,
    viewport: { width: 1280, height: 800, devicePixelRatio: 2 }, smartCube: { brand: 'gan', protocol: 'gen4', model: 'GAN12 ui' },
    errors: ['TypeError: x is undefined'], pages: ['/pll/random?id=secret#access_token=1', '/'],
    // Not a field the form shows: dropped.
    password: 'hunter2', deviceName: 'GAN-ab12', mac: 'AB:CD:EF:01:02:03',
  },
  website: '',
};
const request = (body: unknown = good, headers: Record<string, string> = {}, method = 'POST') => new Request('https://cfop.app/api/inquiry', {
  method, headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.9, 10.0.0.1', ...headers },
  body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
});
const reset = () => { calls = []; dbStatus = 200; webhookStatus = 200; webhookThrows = false; };

// Saved, then announced with its id, category and time only.
const handler = createInquiryHandler({ ...options, webhookSecret: 'hook-secret' });
let response = await handler(request());
assert.equal(response.status, 200);
assert.deepEqual(await response.json(), { ok: true, notified: true });
assert.equal(calls.length, 2);
const saved = calls[0];
assert.equal(saved.headers.get('Authorization'), null, 'a guest is saved with the public key alone');
assert.equal(saved.body.p_id, id);
assert.equal(saved.body.p_reply_email, 'me@example.com');
assert.equal(saved.body.p_category, 'bug');
assert.match(String(saved.body.p_source), /^[0-9a-f]{16}$/);
assert.ok(!JSON.stringify(saved.body).includes('203.0.113.9'), 'the address itself is never sent');
assert.deepEqual(saved.body.p_context, {
  platform: 'web', buildId: 'dpl_1', os: 'macOS', locale: 'ja', theme: 'system/dark', signedIn: false,
  viewport: { width: 1280, height: 800, devicePixelRatio: 2 }, smartCube: { brand: 'gan', protocol: 'gen4', model: 'GAN12 ui' },
  errors: ['TypeError: x is undefined'], pages: ['/pll/random', '/'],
});
const hook = calls[1];
assert.equal(hook.headers.get('Authorization'), 'Bearer hook-secret');
assert.deepEqual(hook.body as unknown as InquiryWebhookBody, { type: 'inquiry', id, category: 'bug', created_at: '2026-12-14T01:02:03.456Z' });

// The same address hashes the same within a day, differently the next.
reset();
await createInquiryHandler(options)(request());
const first = calls[0].body.p_source;
await createInquiryHandler({ ...options, now: () => new Date('2026-12-15T00:00:00Z') })(request());
assert.notEqual(calls[2].body.p_source, first);
reset();
await createInquiryHandler(options)(request(good, { 'x-forwarded-for': '' }));
assert.equal(calls[0].body.p_source, null);

// Signed in: the token goes to the database, which reads the account from it.
reset();
response = await createInquiryHandler(options)(request(good, { Authorization: 'Bearer user-token' }));
assert.equal(response.status, 200);
assert.equal(calls[0].headers.get('Authorization'), 'Bearer user-token');

// No context (left off on the form): an empty object.
reset();
await createInquiryHandler(options)(request({ ...good, context: null, category: null, replyEmail: null }));
assert.deepEqual(calls[0].body.p_context, {});
assert.equal(calls[0].body.p_category, null);
assert.equal(calls[0].body.p_reply_email, null);
assert.equal(calls[1].body.category, null);

// No webhook: saved, nothing announced.
reset();
response = await createInquiryHandler({ ...options, webhookUrl: undefined })(request());
assert.deepEqual(await response.json(), { ok: true, notified: false });
assert.equal(calls.length, 1);

// A webhook that fails leaves the inquiry saved.
reset();
webhookStatus = 500;
response = await createInquiryHandler(options)(request());
assert.equal(response.status, 200);
assert.deepEqual(await response.json(), { ok: true, notified: false });
reset();
webhookThrows = true;
response = await createInquiryHandler(options)(request());
assert.equal(response.status, 200);

// The honeypot: told it worked, nothing saved.
reset();
response = await createInquiryHandler(options)(request({ ...good, website: 'https://spam.example' }));
assert.equal(response.status, 200);
assert.deepEqual(await response.json(), { ok: true });
assert.equal(calls.length, 0);

// Refusals, before anything is asked.
for (const [body, reason] of [
  ['not json', 'body'],
  [[], 'body'],
  [{ ...good, id: 'x' }, 'id'],
  [{ ...good, message: '  ' }, 'message'],
  [{ ...good, message: 'x'.repeat(4001) }, 'message'],
  [{ ...good, category: 'spam' }, 'category'],
  [{ ...good, replyEmail: 'not an address' }, 'email'],
] as const) {
  reset();
  response = await createInquiryHandler(options)(request(body));
  assert.equal(response.status, 400, String(reason));
  assert.equal((await response.json()).reason, reason);
  assert.equal(calls.length, 0);
}
reset();
response = await createInquiryHandler(options)(request(JSON.stringify({ ...good, message: 'x'.repeat(40000) })));
assert.equal(response.status, 413);

// The database's limit, a refused token and a failure.
reset();
dbStatus = 429;
response = await createInquiryHandler(options)(request());
assert.equal(response.status, 429);
assert.equal(calls.length, 1, 'nothing announced');
reset();
dbStatus = 401;
assert.equal((await createInquiryHandler(options)(request())).status, 401);
reset();
dbStatus = 500;
assert.equal((await createInquiryHandler(options)(request())).status, 502);

// Not configured, other methods, and CORS for the apps only.
reset();
assert.equal((await createInquiryHandler({ ...options, supabaseUrl: undefined })(request())).status, 503);
assert.equal((await createInquiryHandler(options)(request(undefined, {}, 'GET'))).status, 405);
for (const origin of ['capacitor://localhost', 'https://localhost']) {
  response = await createInquiryHandler(options)(request(undefined, { Origin: origin }, 'OPTIONS'));
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
}
assert.equal((await createInquiryHandler(options)(request(undefined, { Origin: 'https://evil.example' }, 'OPTIONS'))).status, 403);
response = await createInquiryHandler(options)(request(good, { Origin: 'capacitor://localhost' }));
assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'capacitor://localhost');

// The context: only known fields, cut to length.
assert.equal(cleanInquiryContext(null), null);
assert.equal(cleanInquiryContext([1]), null);
const long = cleanInquiryContext({ platform: 'ios', device: 'x'.repeat(500), errors: Array(9).fill('e'), pages: ['nope', '/a', '/b', '/c', '/d'], smartCube: null });
assert.equal(long?.device?.length, 120);
assert.equal(long?.errors?.length, 5);
assert.deepEqual(long?.pages, ['/b', '/c', '/d']);
assert.equal(long?.smartCube, null);
assert.equal(long?.platform, 'ios');
assert.equal(cleanInquiryContext({ platform: 'android' })?.platform, 'android');
assert.equal(cleanInquiryContext({ platform: 'windows' })?.platform, 'web');

console.log('inquiry handler: all checks passed');
