// Run with Node 24, against the built app with stand-ins for Supabase and PostHog, on a port other than 3000:
//   NEXT_PUBLIC_SUPABASE_URL=https://stand-in.supabase.test NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=stand-in \
//   NEXT_PUBLIC_AUTH_GOOGLE=1 NEXT_PUBLIC_AUTH_APPLE=1 NEXT_PUBLIC_POSTHOG_KEY=phc_stand_in NEXT_PUBLIC_INQUIRY_FORM=1 \
//   NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID=stand-in.apps.googleusercontent.com npm run build
//   npm start -- -p 3001
//   node --import ./scripts/register-src-alias.mjs scripts/verify-google-sign-in.mts [app's URL, default http://localhost:3001] [words of a case's name]
// Built without NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID, add --off. ENGINE=webkit (or chromium) for one of the two.
//
// Sign in with Google on the web (docs/auth/google-apple-setup.md), in
// Chromium and WebKit. The browser reaches the app at http://localhost:3000,
// a return address registered with Google, through a server of this script's
// own, which can be down and can serve an earlier service worker. Google and
// Supabase are stand-ins in the browser's requests; nothing reaches the real
// ones, and a request to anywhere else fails the case.
// - Google returns to /auth/google and the page hands its ID token to
//   Supabase: an existing account, a new one, a deletion's confirmation (by
//   the real function's code), and "back" afterwards.
// - Every failure ends on /account with the ordinary message, and nothing is
//   sent to Supabase without this tab's own `state`.
// - The ID token is in no request but the one to Supabase, nor in anything
//   the page keeps: seen on https://cfop.app, where analytics and session
//   replay are on (stand-ins too).
// - PostHog is told once of an account made (`account_signed_up`) and how: by
//   email, by Google or by Apple; not of one from before, one Google is linked
//   to, a load again or an email's link, and nothing at all of a developer.
//   What counts as made is in verify-sign-up-count.mts.
// - A browser that cannot write sessionStorage gets the message, and neither
//   Google nor Supabase is asked: Google refuses the way through Supabase.
// - Otherwise (no client ID, another origin; Apple) the sign-in goes through
//   Supabase's redirect.
// - Once the account dialog has closed, by hand or by itself, /account becomes
//   the top page's own address in place, so a reload does not open it again,
//   and the tab has the top page's name.
// - A link in an email that has expired says so in the dialog, once; what it
//   came back with stays in no address and reaches no analytics.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { gunzipSync } from 'node:zlib';
import { chromium, webkit, type Browser, type Page, type Route } from 'playwright';
import { LOCALES, type Locale } from '@/i18n/locales';
import { MESSAGES } from '@/i18n/messages';
import { expectWorkingBrowser } from './browser-state.mts';

const { createDeleteAccountHandler } = await import(new URL('../supabase/functions/delete-account/handler.ts', import.meta.url).href) as typeof import('../supabase/functions/delete-account/handler');

const args = process.argv.slice(2).filter((arg) => arg !== '--off');
const OFF = process.argv.includes('--off');
const APP = (args[0] ?? 'http://localhost:3001').replace(/\/$/, '');
const ONLY = args[1];
const BASE = 'http://localhost:3000';
const LIVE = 'https://cfop.app';
const SUPABASE = 'https://stand-in.supabase.test';
const GOOGLE = 'https://accounts.google.com';
const CLIENT_ID = 'stand-in.apps.googleusercontent.com';
type Case = (browser: Browser) => Promise<void>;
const INTENT = 'pll-app:oauth-intent:v1';
const FAILED = MESSAGES.en['account.providerFailed'];
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };

/** PostHog counts no headless browser, nor one that is driven. */
const USER_AGENTS: Record<string, string | undefined> = { chromium: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' };

const DIALOG = '[data-ui="AccountPanel"]';
const GOOGLE_BUTTON = 'button[data-provider="google"]';

// --- The app, as the browser reaches it ------------------------------------

/** `down`: no answer. `earlier`: the service worker from before /auth/google had a line of its own. */
const site = { down: false, earlier: false, asked: [] as string[] };
const OWN_LINES = /  \/\/ Its request is never kept[\s\S]*?\n  \}\n/;
assert.match(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), OWN_LINES);
const server = createServer(async (request, response) => {
  site.asked.push(request.url!);
  if (site.down) { response.destroy(); return; }
  try {
    const headers = Object.fromEntries(Object.entries(request.headers).filter(([name]) => !['host', 'connection', 'accept-encoding'].includes(name)).map(([name, value]) => [name, String(value)]));
    const found = await fetch(`${APP}${request.url}`, { method: request.method, headers, redirect: 'manual' });
    let body = Buffer.from(await found.arrayBuffer());
    if (request.url === '/sw.js' && site.earlier) body = Buffer.from(body.toString().replace(OWN_LINES, ''));
    const kept = Object.fromEntries([...found.headers].filter(([name]) => !['content-encoding', 'transfer-encoding', 'content-length', 'connection', 'keep-alive'].includes(name)));
    response.writeHead(found.status, kept).end(request.method === 'HEAD' ? undefined : body);
  } catch { response.destroy(); }
});
// Both families: "localhost" is either.
await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(3000, '::', resolve); });

// --- People, and what Google and Supabase say of them -----------------------

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const now = () => Math.floor(Date.now() / 1000);
interface Person { id: string; user: Record<string, unknown> & { email: string } }
const person = (name: string, digit: number, providers: string[]): Person => {
  const id = `00000000-0000-4000-8000-00000000000${digit}`;
  return { id, user: { id, aud: 'authenticated', role: 'authenticated', email: `${name}@example.test`, app_metadata: { provider: providers[0], providers }, user_metadata: {}, created_at: '2026-12-28T00:00:00Z' } };
};
// Names long enough that no random id has one by chance: PostHog's had "old" once, and the events are searched for them.
const NEW = person('newcomer', 1, ['google']);
const OLD = person('from-before', 2, ['email', 'google']);
const ALONE = person('alone-here', 3, ['google']);
const NEW_APPLE = person('new-apple', 4, ['apple']);
const BY_EMAIL = person('by-email', 5, ['email']);
const PEOPLE = [NEW, OLD, ALONE, NEW_APPLE, BY_EMAIL];
/** A session as Auth gives one; `signedIn`, in seconds, is when (its amr claim, the method "oauth" for both ways: docs/auth/google-apple-setup.md). */
const session = ({ id, user }: Person, signedIn = now()) => ({
  access_token: `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: id, exp: now() + 3600, amr: [{ method: 'oauth', timestamp: signedIn }] })}.sig`,
  token_type: 'bearer', expires_in: 3600, expires_at: now() + 3600, refresh_token: `refresh-${id}`, user,
});
const SIGNATURE = 'c2lnbmF0dXJlLW9mLXRoZS1pZC10b2tlbg';
/** Google's ID token for a person, with the nonce it was asked with. */
const idToken = ({ id, user }: Person, nonce: string) => `${base64url({ alg: 'RS256', kid: 'k', typ: 'JWT' })}.${base64url({ iss: GOOGLE, aud: CLIENT_ID, sub: id, email: user.email, email_verified: true, nonce })}.${SIGNATURE}`;

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
type Sent = { url: string; headers: string; body: Buffer };

/** A browser profile of its own, with the stand-ins in its requests. */
async function device(browser: Browser, { locale = 'en-US', dark = false, worker = false, own = false, seen = false, signedInAs = null as Person | null } = {}) {
  const context = await browser.newContext({ locale, colorScheme: dark ? 'dark' : 'light', viewport: { width: 390, height: 844 }, serviceWorkers: worker ? 'allow' : 'block', ...(seen ? { userAgent: USER_AGENTS[browser.browserType().name()] } : {}) });
  context.setDefaultTimeout(15_000);
  const sent: Sent[] = [];
  const said: string[] = [];
  const errors: string[] = [];
  const elsewhere: string[] = [];
  const supabase = { developer: false, askedDeveloper: 0, refuse: false, down: false, delay: 0, holds: null as Hold | null, holdsUser: null as Hold | null, idTokens: [] as Record<string, unknown>[], deleted: [] as string[], deletions: [] as number[], rows: new Map<string, { data: Record<string, string>; revision: number }>([[OLD.id, { data: {}, revision: 3 }], [ALONE.id, { data: {}, revision: 2 }]]) };
  // When each account was made and last signed in to, as Auth writes it (Go's nanoseconds). One not made yet is made by its first sign-in, milliseconds before it.
  const times = new Map<string, { created_at: string; last_sign_in_at?: string }>([OLD, ALONE].map(({ id }) => [id, { created_at: '2026-12-20T00:00:00.123456Z' }]));
  const stamp = (at: number) => new Date(at).toISOString().replace('Z', '456789Z');
  const asAuthHas = (who: Person): Person => ({ ...who, user: { ...who.user, ...times.get(who.id) } });
  const signIn = (who: Person): Person => {
    const at = Date.now();
    times.set(who.id, { created_at: times.get(who.id)?.created_at ?? stamp(at - 40), last_sign_in_at: stamp(at) });
    return asAuthHas(who);
  };
  const json = (route: Route, value: unknown, status = 200) => route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(value) });
  const whoOf = (authorization: string | undefined) => {
    const claims = authorization?.split('.')[1];
    const id = claims && (JSON.parse(Buffer.from(claims, 'base64url').toString()) as { sub?: string }).sub;
    const who = PEOPLE.find((one) => one.id === id);
    return who && asAuthHas(who);
  };
  // The function that deletes an account, as deployed, with Auth's answers from here.
  const deleteAccount = createDeleteAccountHandler({
    url: SUPABASE, anonKey: 'stand-in', serviceKey: 'service',
    fetcher: async (input, init) => {
      const path = String(input).slice(`${SUPABASE}/auth/v1/`.length);
      if (path === 'user') return Response.json(whoOf(new Headers(init?.headers).get('authorization') ?? undefined)?.user ?? {});
      supabase.deleted.push(path);
      return Response.json({});
    },
  });
  const askSupabase = async (address: string, headers: Record<string, string>, sentBody: string): Promise<{ status: number; body: string }> => {
    const { pathname, searchParams } = new URL(address);
    const json = (value: unknown, status = 200) => ({ status, body: JSON.stringify(value) });
    if (pathname === '/auth/v1/token' && searchParams.get('grant_type') === 'id_token') {
      const body = JSON.parse(sentBody) as { provider: string; id_token: string; nonce: string };
      supabase.idTokens.push(body);
      if (supabase.delay) await new Promise((resolve) => setTimeout(resolve, supabase.delay));
      await supabase.holds?.told;
      const claims = JSON.parse(Buffer.from(body.id_token.split('.')[1], 'base64url').toString()) as { sub: string; nonce: string };
      if (supabase.refuse || claims.nonce !== sha256(body.nonce)) return json({ error: 'invalid nonce', error_description: 'Nonces mismatch' }, 400);
      return json(session(signIn(PEOPLE.find(({ id }) => id === claims.sub)!)));
    }
    if (pathname === '/auth/v1/token' && searchParams.get('grant_type') === 'password') return json(session(signIn(PEOPLE.find(({ user }) => user.email === (JSON.parse(sentBody) as { email: string }).email)!)));
    if (pathname === '/auth/v1/signup') {
      // The address is to be confirmed first: the account is made, and nobody is signed in.
      const who = PEOPLE.find(({ user }) => user.email === (JSON.parse(sentBody) as { email: string }).email)!;
      times.set(who.id, { created_at: stamp(Date.now()) });
      return json({ ...asAuthHas(who).user, identities: [{ id: who.id, provider: 'email' }] });
    }
    const who = whoOf(headers.authorization);
    if (pathname === '/functions/v1/delete-account') {
      const answer = await deleteAccount(new Request(address, { method: 'POST', headers: { authorization: headers.authorization, 'content-type': 'application/json', origin: BASE }, body: sentBody }));
      supabase.deletions.push(answer.status);
      return { status: answer.status, body: await answer.text() };
    }
    if (pathname.endsWith('/auth/v1/user')) await supabase.holdsUser?.told;
    if (pathname.startsWith('/auth/')) return json(pathname.endsWith('/user') ? who?.user : {});
    if (!who) return json({ code: '42501', message: 'permission denied' }, 401);
    if (pathname.endsWith('/is_developer')) { supabase.askedDeveloper++; return json(supabase.developer); }
    if (pathname.endsWith('/save_account_data')) {
      const body = JSON.parse(sentBody) as { p_data: Record<string, string>; p_revision: number };
      supabase.rows.set(who.id, { data: body.p_data, revision: body.p_revision + 1 });
      return json(body.p_revision + 1);
    }
    if (pathname === '/rest/v1/account_data') {
      const row = supabase.rows.get(who.id);
      if ((headers.accept ?? '').includes('vnd.pgrst.object')) return row ? json(row) : json({ code: 'PGRST116', details: 'The result contains 0 rows', message: '' }, 406);
      return json(row ? [row] : []);
    }
    return json([]);
  };
  // With a service worker in charge WebKit's requests do not come by Playwright: the page asks here itself.
  if (worker) {
    await context.exposeFunction('askSupabase', async (...asked: Parameters<typeof askSupabase>) => (supabase.down ? null : askSupabase(...asked)));
    await context.addInitScript((from) => {
      const { fetch: ask } = window;
      window.fetch = async (input, init) => {
        const request = new Request(input, init);
        if (!request.url.startsWith(from)) return ask(input, init);
        const answer = await (window as unknown as { askSupabase: typeof askSupabase }).askSupabase(request.url, Object.fromEntries(request.headers), await request.text());
        if (!answer) throw new TypeError('Failed to fetch');
        return new Response(answer.body, { status: answer.status, headers: { 'content-type': 'application/json' } });
      };
    }, SUPABASE);
  }
  context.on('request', (request) => {
    const body = request.postDataBuffer() ?? Buffer.alloc(0);
    sent.push({ url: request.url(), headers: JSON.stringify(request.headers()), body });
  });
  await context.route((url) => !url.href.startsWith(BASE), async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === GOOGLE) return route.fulfill({ contentType: 'text/html', body: '<title>Google</title><h1>Choose an account</h1>' });
    if (url.origin === 'http://127.0.0.1:3000') return route.continue();
    if (url.origin === LIVE) {
      if (url.pathname.startsWith('/_vercel/')) {
        // Web Analytics' stand-in tells of every view as the real one does (beforeSend first), and of the address as it is when it loads.
        return route.fulfill({ contentType: url.pathname.endsWith('.js') ? 'text/javascript' : 'text/plain', body: url.pathname.endsWith('.js') ? `(function () {
          var look = null;
          var send = function (what) { fetch('/_vercel/insights/view', { method: 'POST', body: JSON.stringify(what) }).catch(function () { /* The page is left. */ }); };
          var take = function (call) {
            if (call[0] === 'beforeSend') { look = call[1]; return; }
            var seen = look({ type: call[0], url: location.origin + (call[1] && call[1].path || location.pathname) + location.search + location.hash });
            if (seen) send({ view: seen.url });
          };
          send({ loaded: location.href, referrer: document.referrer });
          (window.vaq || []).forEach(take); window.va = function () { take([].slice.call(arguments)); };
        })();` : 'ok' });
      }
      if (url.pathname === '/api/inquiry') return json(route, { ok: true });
      const found = await fetch(`${APP}${url.pathname}${url.search}`, { headers: request.headers().rsc ? { rsc: '1' } : {} });
      return route.fulfill({ status: found.status, contentType: found.headers.get('content-type') ?? undefined, body: Buffer.from(await found.arrayBuffer()) });
    }
    if (url.hostname.endsWith('.posthog.com')) {
      // Session replay's settings; what is sent is only read.
      return json(route, url.pathname.includes('/config') ? { sessionRecording: { endpoint: '/s/', recorderVersion: 'v2' }, supportedCompression: ['gzip-js'], hasFeatureFlags: false } : { status: 1 });
    }
    if (url.origin !== SUPABASE) {
      elsewhere.push(url.href);
      return route.abort();
    }
    if (supabase.down) return route.abort();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (url.pathname === '/auth/v1/authorize') return route.fulfill({ contentType: 'text/html', body: '<title>Supabase</title>' });
    const { status, body } = await askSupabase(url.href, request.headers(), request.postData() ?? '');
    return route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body });
  });
  const start = signedInAs && session(signedInAs, now() - 3 * 86_400);
  await context.addInitScript(({ start, list }) => {
    if (!location.protocol.startsWith('http') || location.hostname === 'accounts.google.com' || localStorage.getItem('seeded')) return;
    localStorage.setItem('seeded', '1');
    if (start) localStorage.setItem('sb-stand-in-auth-token', start);
    if (list) localStorage.setItem('pll-app:algorithms:v1', list);
  }, { start: start && JSON.stringify(start), list: own ? JSON.stringify([{ id: 'own', pllId: 'T', auf: 'U0', algorithm: "R U R' U' R' F R2 U' R' U' R U R' F' U2", isStarred: true, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z', v: 2, times: [] }]) : null });
  context.on('page', (page) => {
    page.on('pageerror', (error) => { if (!/due to access control checks/.test(error.message)) errors.push(error.message); });
    page.on('console', (message) => said.push(message.text()));
  });
  const page = await context.newPage();
  return { context, page, sent, said, errors, elsewhere, supabase, signIn };
}
type Device = Awaited<ReturnType<typeof device>>;

// --- What a person does, and sees -------------------------------------------

/** Presses Google's button on /account; the request Google gets. */
async function leave(page: Page, origin = BASE) {
  if (!page.url().startsWith(`${origin}/account`)) await page.goto(`${origin}/account`);
  await page.locator(GOOGLE_BUTTON).click();
  await page.waitForURL((url) => url.origin === GOOGLE);
  return new URL(page.url()).searchParams;
}
const answerTo = (asked: URLSearchParams, who: Person, state = asked.get('state')!) => `#state=${state}&id_token=${idToken(who, asked.get('nonce')!)}&authuser=0&prompt=none`;
/** Google sends the person back. */
async function back(page: Page, answer: string, origin = BASE) {
  await page.evaluate((to) => { location.assign(to); }, `${origin}/auth/google${answer}`).catch(() => { /* The page is gone. */ });
}
const shown = (page: Page) => page.locator(DIALOG);
/** Supabase's answer waits for the case: what must not have happened yet is looked at first, then `tell()`, however long the look takes. */
interface Hold { told: Promise<void>; tell: () => void }
function hold(): Hold {
  let tell = () => {};
  const told = new Promise<void>((resolve) => { tell = resolve; });
  return { told, tell };
}
/** Goes on once something is seen to have happened, however long that takes here; `never` says what has not, after 15 s. */
async function until(page: Page, seen: () => boolean | Promise<boolean>, never: string | (() => string)) {
  for (const end = Date.now() + 15_000; !await seen();) {
    if (Date.now() >= end) assert.fail(typeof never === 'string' ? never : never());
    await page.waitForTimeout(20);
  }
}
async function signedIn({ page }: Device, who: Person) {
  await page.waitForFunction((id) => localStorage.getItem('sb-stand-in-auth-token')?.includes(id), who.id);
}
/** On /account, with the ordinary message in the dialog over the top page, and nothing left of the attempt. */
async function failed({ page }: Device, message = FAILED, path = '/account') {
  await page.locator(`${DIALOG} [role="alert"]`, { hasText: message }).waitFor();
  assert.equal(page.url().replace(/^https?:\/\/[^/]+/, ''), path);
  assert.ok(await page.locator('[data-ui="LandingPage.entry"]').count() > 5, 'the page is there too');
  assert.equal(await page.evaluate((key) => sessionStorage.getItem(key), INTENT), null, 'state and nonce are gone');
}
/** Neither state nor nonce nor the token is left where the page keeps things. */
async function nothingKept({ page }: Device) {
  const kept = await page.evaluate(async () => {
    const all: string[] = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), location.href, document.documentElement.outerHTML, JSON.stringify(history.state)];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) all.push(request.url);
    }
    const page = window as unknown as Record<string, unknown>;
    all.push(...Object.keys(page).filter((key) => typeof page[key] === 'string').map((key) => String(page[key])));
    return all.join('\n');
  });
  assert.ok(!kept.includes(SIGNATURE), 'the ID token is kept somewhere');
  assert.ok(!kept.includes('/auth/google'), 'the return is kept somewhere');
}

/** A body as its reader has it: gzip and base64 undone. */
function readings(body: Buffer): string[] {
  const all = [body.toString('latin1')];
  try { all.push(gunzipSync(body).toString('utf8')); } catch { /* not gzip */ }
  for (const text of [...all]) {
    try { all.push(decodeURIComponent(text)); } catch { /* not that */ }
    const data = /(?:^|&)data=([^&]+)/.exec(text)?.[1];
    if (data) all.push(Buffer.from(decodeURIComponent(data), 'base64').toString('utf8'));
  }
  return all;
}
const carries = ({ url, headers, body }: Sent, secret: string) => [url, headers, ...readings(body)].some((text) => text.includes(secret) || text.includes(Buffer.from(secret).toString('base64').slice(2, -4)));

/** Ways back that sign nobody in. */
const FAILURES: Record<string, (d: Device) => Promise<void>> = {
  'opened by hand': async ({ page }) => { await page.goto(`${BASE}/auth/google`); },
  'an answer nobody asked for': async ({ page }) => { await page.goto(`${BASE}/auth/google#state=${'a'.repeat(64)}&id_token=${idToken(OLD, 'b')}`); },
  'another state': async ({ page }) => { const asked = await leave(page); await back(page, answerTo(asked, OLD, 'a'.repeat(64))); },
  'no state': async ({ page }) => { const asked = await leave(page); await back(page, `#id_token=${idToken(OLD, asked.get('nonce')!)}`); },
  'no token': async ({ page }) => { const asked = await leave(page); await back(page, `#state=${asked.get('state')}`); },
  'access_denied': async ({ page }) => { const asked = await leave(page); await back(page, `#error=access_denied&state=${asked.get('state')}`); },
  'an error in the query': async ({ page }) => { const asked = await leave(page); await back(page, `?error=access_denied&state=${asked.get('state')}`); },
  'too late': async ({ page }) => {
    await page.goto(`${BASE}/account`);
    // Eleven minutes at Google.
    await page.evaluate(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (key, value) { set.call(this, key, key.includes('oauth-intent') ? JSON.stringify({ ...JSON.parse(value), at: Date.now() - 11 * 60_000 }) : value); }; });
    await back(page, answerTo(await leave(page), OLD));
  },
  'no sessionStorage on the return': async ({ page, context }) => {
    const asked = await leave(page);
    await context.addInitScript(() => { if (location.pathname === '/auth/google') { const get = Storage.prototype.getItem; Storage.prototype.getItem = function (key) { if (this !== localStorage) throw new DOMException('no', 'SecurityError'); return get.call(this, key); }; Object.assign(window, { allow: () => { Storage.prototype.getItem = get; sessionStorage.clear(); } }); } });
    await back(page, answerTo(asked, OLD));
    // Refused until the page has given up; read again for what failed() looks at.
    await page.locator(`${DIALOG} [role="alert"]`, { hasText: FAILED }).waitFor();
    await page.evaluate(() => { (window as unknown as { allow: () => void }).allow(); });
  },
};
const failsBy = (way: (d: Device) => Promise<void>): Case => async (browser) => {
  const d = await device(browser);
  await way(d);
  await failed(d);
  assert.deepEqual([d.supabase.idTokens, d.errors, d.elsewhere], [[], [], []]);
  assert.equal(await d.page.evaluate(() => localStorage.getItem('sb-stand-in-auth-token')), null);
  // The form is there to go on with.
  await d.page.locator(`${GOOGLE_BUTTON}:enabled`).waitFor();
  await d.context.close();
};

const TAGS: Record<Locale, string> = { en: 'en-US', de: 'de-DE', es: 'es-ES', fr: 'fr-FR', vi: 'vi-VN', th: 'th-TH', ja: 'ja-JP', 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-TW' };
const inLanguage = (locale: Locale): Case => async (browser) => {
  for (const dark of [true, false]) {
    const d = await device(browser, { locale: TAGS[locale], dark });
    const asked = await leave(d.page);
    const { tell } = d.supabase.holds = hold();
    d.supabase.refuse = true;
    await back(d.page, answerTo(asked, OLD));
    await d.page.locator('main [data-ui="Loader"]').waitFor();
    const display = () => d.page.evaluate(() => [document.documentElement.lang, document.documentElement.dataset.theme]);
    assert.deepEqual(await display(), [locale, dark ? 'dark' : 'light']);
    tell();
    await failed(d, MESSAGES[locale]['account.providerFailed']);
    assert.deepEqual(await display(), [locale, dark ? 'dark' : 'light']);
    await d.context.close();
  }
};

/** The top page with no dialog over it, also once the account is known and a dialog has had its time to open. */
async function noDialog(page: Page) {
  await page.locator('[data-ui="LandingPage"]').waitFor();
  await page.waitForTimeout(1200);
  assert.equal(await shown(page).count(), 0, `the dialog is there at ${page.url().split('#')[0]}`);
}
/** Until the move to this page has been drawn: "back" during it is another matter. */
const moved = (page: Page) => page.evaluate(async () => { await (document as { __reactViewTransition?: ViewTransition | null }).__reactViewTransition?.finished; });
/** Once the dialog has closed: the top page's own address, and no dialog at a reload, nor away and back. */
async function staysClosed({ page, errors }: Device, home = '/') {
  await shown(page).waitFor({ state: 'detached' });
  await page.waitForURL(`${BASE}${home}`);
  await page.waitForFunction(() => document.title === 'CFOP Trainer');
  await page.reload();
  await noDialog(page);
  await page.locator(`main a[href="${home === '/' ? '' : home}/pll"]`).first().click();
  await page.waitForURL(`${BASE}${home === '/' ? '' : home}/pll`);
  await moved(page);
  await page.goBack();
  await page.waitForURL(`${BASE}${home}`);
  await noDialog(page);
  assert.deepEqual(errors, []);
}
/** The address an email's link, or a sign-in through Supabase, comes back to. */
const sessionAddress = (who: Person, type = '') => {
  const { access_token, refresh_token, expires_in, expires_at } = session(who);
  return `${BASE}/account#access_token=${access_token}&refresh_token=${refresh_token}&expires_in=${expires_in}&expires_at=${expires_at}&token_type=bearer${type && `&type=${type}`}`;
};

/** What Supabase adds to the address for a link that is too old or was used. */
const EXPIRED = '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&sb=';

/** `load`: the name of the page's load that sent it (loadOf). */
interface SentBody { url: string; body: string; load: string }
/** A device analytics counts, and what its pages send, as they send it. */
async function withAnalytics(d: Device) {
  await d.context.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }); Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined }); });
  // What the page sends, as it sends it: a beacon's body is not in the browser's word of a request.
  const bodies: SentBody[] = [];
  await d.context.exposeFunction('sentBody', (url: string, body: string, load: string) => { bodies.push({ url, body, load }); });
  await d.context.addInitScript(() => {
    // Not performance.timeOrigin: one load in WebKit was seen with two.
    const load = String(Math.random());
    Object.assign(window, { load });
    const tell = async (url: unknown, body: unknown) => {
      if (body === undefined || body === null) return;
      const bytes = new Uint8Array(await new Response(body as BodyInit).arrayBuffer());
      let text = '';
      for (const byte of bytes) text += String.fromCharCode(byte);
      void (window as unknown as { sentBody: (url: string, body: string, load: string) => void }).sentBody(String(url), btoa(text), load);
    };
    const { fetch: ask } = window;
    window.fetch = (input, init) => { void tell(input instanceof Request ? input.url : input, init?.body); return ask(input, init); };
    const beacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, body) => { void tell(url, body); return beacon(url, body); };
    const { open, send } = XMLHttpRequest.prototype;
    const urls = new WeakMap<XMLHttpRequest, unknown>();
    XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...rest: unknown[]) { urls.set(this, rest[1]); return (open as (...all: unknown[]) => void).apply(this, rest); };
    XMLHttpRequest.prototype.send = function (body) { void tell(urls.get(this), body); send.call(this, body); };
  });
  return bodies;
}

/** /account is the top page's address once its dialog has closed (docs/accounts.md). */
const addressCases: Record<string, Case> = {
  async 'the address: closed by hand'(browser) {
    for (const [who, locale, home] of [[null, 'en-US', '/'], [ALONE, 'en-US', '/'], [null, 'ja-JP', '/ja']] as const) {
      const d = await device(browser, { signedInAs: who, locale });
      await d.page.goto(`${BASE}/account`);
      await shown(d.page).locator(who ? `text=${who.user.email}` : '#account-email').waitFor();
      // Loaded again with the dialog open, it is kept.
      await d.page.reload();
      await shown(d.page).locator(who ? `text=${who.user.email}` : '#account-email').waitFor();
      await d.page.waitForLoadState('networkidle');
      const before = await d.page.evaluate(() => { Object.assign(document.querySelector('[data-ui="LandingPage"]')!, { same: true }); scrollTo(0, 120); return [history.length, scrollY]; });
      // The scroll, not the closing, brings the App Store badge near the window: its picture is here before anything is counted.
      await d.page.waitForFunction(() => document.querySelector<HTMLImageElement>('[data-ui="AppStoreBadge"] img')?.naturalWidth);
      const asked = d.sent.length;
      await d.page.keyboard.press('Escape');
      await d.page.waitForURL(`${BASE}${home}`);
      await d.page.waitForTimeout(500);
      assert.deepEqual(await d.page.evaluate(() => ['same' in document.querySelector('[data-ui="LandingPage"]')!, history.length, scrollY]), [true, ...before], 'the same page, entry and place');
      assert.deepEqual(d.sent.slice(asked).map(({ url }) => url).filter((url) => url.startsWith(BASE)), [], 'nothing is asked for');
      await staysClosed(d, home);
      // Asked for again, it opens again.
      await d.page.goto(`${BASE}/account`);
      await shown(d.page).waitFor();
      await d.context.close();
    }
  },
  async 'the address: after a sign-in through Supabase, and an email\'s link'(browser) {
    for (const type of ['', 'signup']) {
      const d = await device(browser);
      await d.page.goto(`${BASE}/pll`);
      const before = await d.page.evaluate(() => history.length);
      await d.page.goto(sessionAddress(OLD, type));
      await signedIn(d, OLD);
      await shown(d.page).waitFor({ state: 'detached' });
      await d.page.waitForURL(`${BASE}/`);
      // Supabase takes the session out of the address in an entry of its own, and back is the one before it; WebKit makes none while the page still loads, and back is /pll.
      const own = await d.page.evaluate(() => history.length) > before + 1;
      await d.page.goBack();
      // The page takes a session out of the address it steps back to once it is here.
      await d.page.waitForURL(`${BASE}${own ? '/' : '/pll'}`);
      if (own) await noDialog(d.page);
      assert.equal(d.page.url(), `${BASE}${own ? '/' : '/pll'}`);
      if (!own) await d.page.goForward();
      await staysClosed(d);
      await d.context.close();
    }
  },
  async 'the address: a password recovery'(browser) {
    const d = await device(browser);
    await d.page.goto(sessionAddress(OLD, 'recovery'));
    await shown(d.page).getByText(MESSAGES.en['account.newPassword']).waitFor();
    await d.page.waitForTimeout(1000);
    assert.equal(d.page.url().split('#')[0], `${BASE}/account`);
    await d.page.locator('#account-password').fill('password-2');
    await d.page.locator('#account-confirm-password').fill('password-2');
    await d.page.locator('#account-recovery button').click();
    await shown(d.page).getByText(MESSAGES.en['account.passwordUpdated']).waitFor();
    await d.page.keyboard.press('Escape');
    await staysClosed(d);
    await d.context.close();
  },
  async 'the address: a failed return'(browser) {
    const d = await device(browser);
    const asked = await leave(d.page);
    await back(d.page, `#error=access_denied&state=${asked.get('state')}`);
    await failed(d);
    await d.page.keyboard.press('Escape');
    await staysClosed(d);
    await d.context.close();
  },
  async 'the address: a start still to be chosen'(browser) {
    const d = await device(browser, { own: true });
    await back(d.page, answerTo(await leave(d.page), NEW));
    const choice = d.page.getByRole('button', { name: MESSAGES.en['account.importGuest'] });
    await choice.waitFor();
    assert.equal(d.page.url(), `${BASE}/account`);
    await d.page.reload();
    await choice.click();
    await staysClosed(d);
    await d.context.close();
  },
  async 'the address: closed before the session in it is read, with analytics on'(browser) {
    const d = await device(browser, { seen: true });
    const bodies = await withAnalytics(d);
    const { tell } = d.supabase.holdsUser = hold();
    const address = sessionAddress(OLD).replace(BASE, LIVE);
    const token = new URLSearchParams(new URL(address).hash.slice(1)).get('access_token')!;
    await d.page.goto(address);
    await shown(d.page).waitFor();
    await d.page.keyboard.press('Escape');
    await d.page.waitForURL((url) => url.pathname === '/');
    assert.ok(d.page.url().includes(token), 'Supabase has it still to read');
    tell();
    await signedIn(d, OLD);
    // Supabase leaves the '#' itself.
    await d.page.waitForURL((url) => url.pathname === '/' && !url.hash);
    await noDialog(d.page);
    const all = () => [...d.sent, ...bodies.map(({ url, body }) => ({ url, headers: '', body: Buffer.from(body, 'base64') }))];
    for (const end = Date.now() + 25_000; !all().some(({ url, body }) => url.includes('posthog.com') && readings(body).some((text) => text.includes('$snapshot')));) {
      assert.ok(Date.now() < end, 'PostHog\'s stand-in got no recording, so this proves nothing');
      await d.page.mouse.move(100 + Date.now() % 90, 300);
      await d.page.waitForTimeout(250);
    }
    await d.page.goto('about:blank');
    // Web Analytics' stand-in also says where it was loaded, which the real one does not.
    const analytics = () => all().filter(({ url, body }) => (url.includes('posthog.com') || url.includes('/_vercel/')) && !body.toString().startsWith('{"loaded"'));
    const says = (words: string) => analytics().some(({ body }) => readings(body).some((text) => text.includes(words)));
    await until(d.page, () => says('$pageview') && says('"view"'), () => `told of the pages: PostHog ${says('$pageview')}, Web Analytics ${says('"view"')}`);
    // And whatever else leaving sends.
    await d.page.waitForTimeout(500);
    assert.deepEqual(analytics().filter((one) => carries(one, token) || carries(one, 'access_token')).map(({ url }) => url), []);
    assert.deepEqual([d.errors, d.elsewhere], [[], []]);
    await d.context.close();
  },
  async 'the address: the tab\'s name, also come back to'(browser) {
    for (const [locale, home] of [['en-US', '/'], ['ja-JP', '/ja']] as const) {
      const d = await device(browser, { locale });
      await d.page.goto(`${BASE}/account`);
      await d.page.locator('#account-email').waitFor();
      await d.page.keyboard.press('Escape');
      await d.page.waitForURL(`${BASE}${home}`);
      assert.equal(await d.page.title(), 'CFOP Trainer');
      const list = `${home === '/' ? '' : home}/pll`;
      await d.page.locator(`main a[href="${list}"]`).first().click();
      await d.page.waitForURL(`${BASE}${list}`);
      await moved(d.page);
      assert.match(await d.page.title(), /PLL/);
      await d.page.goBack();
      await d.page.waitForURL(`${BASE}${home}`);
      await until(d.page, async () => await d.page.title() === 'CFOP Trainer', 'the tab never got the top page\'s name back');
      // And keeps it.
      await d.page.waitForTimeout(1000);
      assert.equal(await d.page.title(), 'CFOP Trainer');
      assert.deepEqual(d.errors, []);
      await d.context.close();
    }
  },
  async 'an email\'s link that has expired'(browser) {
    for (const [who, locale] of [[null, 'en'], [ALONE, 'en'], ...LOCALES.filter((one) => one !== 'en').map((one) => [null, one])] as [Person | null, Locale][]) {
      const d = await device(browser, { signedInAs: who, locale: TAGS[locale] });
      await d.page.goto(`${BASE}/account${EXPIRED}`);
      await failed(d, MESSAGES[locale]['account.linkFailed']);
      await shown(d.page).locator(who ? `text=${who.user.email}` : '#account-email').waitFor();
      if (!who && locale === 'en') {
        // Signed in after all, it is not said any more.
        await d.page.locator('#account-email').fill(OLD.user.email);
        await d.page.locator('#account-password').fill('password-1');
        await d.page.locator('#account-signIn button').click();
        await shown(d.page).waitFor({ state: 'detached' });
        await d.page.locator('main').getByRole('button', { name: MESSAGES.en['account.title'] }).first().click();
        await shown(d.page).locator(`text=${OLD.user.email}`).waitFor();
        assert.equal(await shown(d.page).locator('[role="alert"]').count(), 0, 'signed in after all');
      } else {
        // Said once: a reload opens the plain dialog.
        await d.page.reload();
        await shown(d.page).locator(who ? `text=${who.user.email}` : '#account-email').waitFor();
        await d.page.waitForTimeout(500);
        assert.equal(await shown(d.page).locator('[role="alert"]').count(), 0);
      }
      await d.context.close();
    }
  },
  async 'an email\'s link that has expired, with analytics on'(browser) {
    const d = await device(browser, { seen: true });
    const bodies = await withAnalytics(d);
    await d.page.goto(`${LIVE}/account${EXPIRED}`);
    await d.page.locator(`${DIALOG} [role="alert"]`).waitFor();
    assert.equal(d.page.url(), `${LIVE}/account`);
    const all = () => [...d.sent, ...bodies.map(({ url, body }) => ({ url, headers: '', body: Buffer.from(body, 'base64') }))];
    for (const end = Date.now() + 25_000; !all().some(({ url, body }) => url.includes('posthog.com') && readings(body).some((text) => text.includes('$snapshot')));) {
      assert.ok(Date.now() < end, 'PostHog\'s stand-in got no recording, so this proves nothing');
      await d.page.mouse.move(100 + Date.now() % 90, 300);
      await d.page.waitForTimeout(250);
    }
    await d.page.goto('about:blank');
    const analytics = () => all().filter(({ url }) => url.includes('posthog.com') || url.includes('/_vercel/'));
    await until(d.page, () => analytics().some(({ body }) => readings(body).some((text) => text.includes('$pageview'))), 'PostHog\'s stand-in was never told of the page');
    // And whatever else leaving sends.
    await d.page.waitForTimeout(500);
    assert.deepEqual(analytics().filter((one) => carries(one, 'otp_expired') || carries(one, 'error_description')).map(({ url, body }) => `${url} ${body.toString().slice(0, 120)}`), []);
    assert.deepEqual([d.errors, d.elsewhere], [[], []]);
    await d.context.close();
  },
  async 'the address: a link in the dialog'(browser) {
    const d = await device(browser);
    await d.page.goto(`${BASE}/account`);
    await shown(d.page).locator('a[href="/privacy"]').click();
    await d.page.waitForURL(`${BASE}/privacy`);
    await d.page.locator('[data-ui="AppHeader"]').waitFor();
    await moved(d.page);
    await d.page.goBack();
    await d.page.waitForURL(`${BASE}/`);
    await staysClosed(d);
    await d.context.close();
  },
};

// --- What PostHog is told of accounts ---------------------------------------

type Told = { event: string; uuid?: string; properties: Record<string, unknown> };
/** Every event in what the pages sent PostHog, once each, in the order they happened. */
function toldPostHog(d: Pick<Device, 'sent'>, bodies: SentBody[]): Told[] {
  const all = new Map<string, Told>();
  const look = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(look);
    else if (value && typeof value === 'object') {
      const one = value as Partial<Told> & { batch?: unknown };
      if (one.batch) look(one.batch);
      else if (one.event && one.properties) all.set(one.uuid ?? JSON.stringify(one), one as Told);
    }
  };
  for (const { url, body } of [...d.sent, ...bodies.map(({ url, body }) => ({ url, body: Buffer.from(body, 'base64') }))]) {
    if (url.includes('posthog.com')) for (const text of readings(body)) try { look(JSON.parse(text)); } catch { /* another reading of it */ }
  }
  // As they happened, which their ids (UUID v7) count up by: PostHog packs each request by itself, and a later one can leave first.
  return [...all.values()].sort((a, b) => (a.uuid ?? '').localeCompare(b.uuid ?? ''));
}
const accountEvents = (told: Told[]) => told.filter(({ event }) => event.startsWith('account_'));
/** What an event of the app's says beyond what PostHog adds to every one. */
const own = ({ event, properties }: Told) => [event, Object.fromEntries(Object.entries(properties).filter(([name]) => !/^\$|^(token|distinct_id|visitor_type|days_since_first_visit|title)$/.test(name)))];
/** The load a page is of now: another once it is loaded again, the same after a move of the app's. */
const loadOf = (page: Page) => page.evaluate(() => (window as unknown as { load: string }).load);
/** The pages PostHog was told of by one load, in order. */
const viewsOf = (bodies: SentBody[], load: string) => toldPostHog({ sent: [] }, bodies.filter((one) => one.load === load)).filter(({ event }) => event === '$pageview').map(({ properties }) => String(properties.$pathname));
/**
 * PostHog was told of `path` (any page without one) by the page as loaded now.
 * It starts on each load once the app knows whether a developer is signed in,
 * and tells of the page it is on by then: one left before is never told of.
 */
async function toldOf(d: Device, bodies: SentBody[], what: string, page: Page, path?: string) {
  const load = await loadOf(page);
  const views = () => viewsOf(bodies, load);
  const byAll = () => [...new Set(bodies.map((one) => one.load))].map((one) => viewsOf(bodies, one));
  await until(page, () => (path ? views().includes(path) : views().length > 0), () => `${what}: PostHog's stand-in was not told of ${path ?? 'any page'}, so this proves nothing.
Told by this load: ${JSON.stringify(views())}; by each load so far: ${JSON.stringify(byAll())}.
The page is at ${page.url().split('#')[0]}; whether a developer is signed in was asked ${d.supabase.askedDeveloper} times.`);
}
/** Exactly these were told, now and once the page is left; and nothing of who it is. */
async function told(d: Device, bodies: SentBody[], who: Person, expected: [string, string][]) {
  const seen = () => accountEvents(toldPostHog(d, bodies));
  await until(d.page, () => seen().length >= expected.length, () => `PostHog's stand-in was told ${JSON.stringify(seen().map(own))} only`);
  // Loaded again, back and forward, and in another tab: no more of them.
  await d.page.reload();
  await toldOf(d, bodies, 'loaded again', d.page, '/');
  await d.page.locator('main a[href="/pll"]').first().click();
  await d.page.waitForURL(`${LIVE}/pll`);
  await moved(d.page);
  await d.page.goBack();
  await d.page.waitForURL(`${LIVE}/`);
  const other = await d.context.newPage();
  await other.goto(`${LIVE}/pll`);
  await toldOf(d, bodies, 'loaded again, then on and back', d.page, '/pll');
  await toldOf(d, bodies, 'in another tab', other, '/pll');
  for (const page of [other, d.page]) await page.goto('about:blank');
  // And whatever else leaving sends.
  await d.page.waitForTimeout(500);
  assert.deepEqual(seen().map(own), expected.map(([event, method]) => [event, { method }]));
  // Times are looked for by their day and minute: the events have their own, the accounts' are to the nanosecond.
  for (const event of seen()) for (const secret of [who.id, who.user.email, who.user.email.split('@')[0], '456789Z', 'created_at', 'last_sign_in_at']) assert.ok(!JSON.stringify(event).includes(secret), `${event.event} says ${secret}: ${JSON.stringify(event)}`);
  assert.deepEqual([d.errors, d.elsewhere], [[], []]);
}
/** Signs in through Supabase's own redirect on cfop.app, as Apple does (and Google without a client ID). */
async function throughSupabaseTo(d: Device, provider: 'google' | 'apple', who: Person) {
  await d.page.goto(`${LIVE}/account`);
  await d.page.locator(`button[data-provider="${provider}"]`).click();
  await d.page.waitForURL((url) => url.origin === SUPABASE);
  await d.page.evaluate((to) => { location.assign(to); }, sessionAddress(d.signIn(who)).replace(BASE, LIVE)).catch(() => { /* The page is gone. */ });
  await signedIn(d, who);
}
const counted = (run: (d: Device) => Promise<void>, who: Person, expected: [string, string][]): Case => async (browser) => {
  const d = await device(browser, { seen: true });
  const bodies = await withAnalytics(d);
  await run(d);
  await d.page.waitForURL(`${LIVE}/`);
  await told(d, bodies, who, expected);
  await d.context.close();
};
const byGoogle = (who: Person) => async (d: Device) => { await back(d.page, answerTo(await leave(d.page, LIVE), who), LIVE); await signedIn(d, who); };

const countCases: Record<string, Case> = {
  'counted: a new account by Google': counted(byGoogle(NEW), NEW, [['account_signed_in', 'google'], ['account_signed_up', 'google']]),
  'counted: a new account by Apple': counted((d) => throughSupabaseTo(d, 'apple', NEW_APPLE), NEW_APPLE, [['account_signed_in', 'apple'], ['account_signed_up', 'apple']]),
  'not counted: an account from before, by Google': counted(byGoogle(ALONE), ALONE, [['account_signed_in', 'google']]),
  'not counted: an account made by email, linked to Google': counted(byGoogle(OLD), OLD, [['account_signed_in', 'google']]),
  'not counted: an account made by email, linked to Apple': counted((d) => throughSupabaseTo(d, 'apple', OLD), OLD, [['account_signed_in', 'apple']]),
  async 'counted: a new account by email, once, also back from its email'(browser) {
    const d = await device(browser, { seen: true });
    const bodies = await withAnalytics(d);
    await d.page.goto(`${LIVE}/account`);
    await shown(d.page).getByRole('button', { name: MESSAGES.en['account.signUp'], exact: true }).click();
    await d.page.locator('#account-email').fill(BY_EMAIL.user.email);
    await d.page.locator('#account-password').fill('password-1');
    await d.page.locator('#account-confirm-password').fill('password-1');
    await d.page.locator('#account-signUp button').click();
    await shown(d.page).locator('[data-ui="AccountPanel.checkEmail"]').waitFor();
    await until(d.page, () => accountEvents(toldPostHog(d, bodies)).length > 0, 'PostHog\'s stand-in was never told of the sign-up');
    await d.page.goto('about:blank');
    await d.page.goto(sessionAddress(d.signIn(BY_EMAIL), 'signup').replace(BASE, LIVE));
    await signedIn(d, BY_EMAIL);
    await d.page.waitForURL(`${LIVE}/`);
    // PostHog is told of a page once the app knows who is signed in, and with it of what waited for that.
    await toldOf(d, bodies, 'back from the email', d.page);
    await told(d, bodies, BY_EMAIL, [['account_signed_up', 'password']]);
    await d.context.close();
  },
  async 'not counted: a developer, by Google and by Apple'(browser) {
    for (const [who, arrive] of [[NEW, byGoogle(NEW)], [NEW_APPLE, (d: Device) => throughSupabaseTo(d, 'apple', NEW_APPLE)]] as const) {
      const d = await device(browser, { seen: true });
      const bodies = await withAnalytics(d);
      const asked = () => [...d.sent, ...bodies].filter(({ url }) => url.includes('posthog.com')).length;
      d.supabase.developer = true;
      // Before anyone signs in the page is a visitor's: what it sends is over before the return.
      await arrive(d);
      await d.page.waitForFunction(() => localStorage.getItem('cfop:analytics-developer-device:v1') === '1');
      assert.ok(d.supabase.askedDeveloper > 0);
      const before = asked();
      // Loaded again, and left only once the page knows who is signed in and has had its time to tell: before that it tells nothing of anyone.
      await Promise.all([d.page.waitForResponse((answer) => answer.url().endsWith('/is_developer') && answer.request().method() === 'POST'), d.page.reload()]);
      await d.page.locator('[data-ui="LandingPage"]').waitFor();
      await d.page.waitForTimeout(1000);
      await d.page.goto('about:blank');
      await d.page.waitForTimeout(500);
      assert.equal(asked(), before, 'nothing goes once they are known');
      const events = toldPostHog(d, bodies);
      assert.deepEqual(accountEvents(events), []);
      assert.ok(!JSON.stringify(events).includes(who.id));
      assert.deepEqual([d.errors, d.elsewhere], [[], []]);
      await d.context.close();
    }
  },
};

const cases: Record<string, Case> = {
  ...addressCases,
  ...countCases,
  async 'an existing account'(browser) {
    const d = await device(browser);
    const asked = await leave(d.page);
    assert.deepEqual(
      ['client_id', 'redirect_uri', 'response_type', 'scope', 'prompt'].map((name) => asked.get(name)),
      [CLIENT_ID, `${BASE}/auth/google`, 'id_token', 'openid email profile', 'select_account'],
    );
    assert.match(asked.get('state')!, /^[0-9a-f]{64}$/);
    assert.match(asked.get('nonce')!, /^[0-9a-f]{64}$/);
    const { tell } = d.supabase.holds = hold();
    await back(d.page, answerTo(asked, OLD));
    // The Loader while Supabase is asked, at an address without the token.
    await d.page.locator('main [data-ui="Loader"]').waitFor();
    assert.equal(d.page.url(), `${BASE}/auth/google`);
    assert.equal(await d.page.locator('[data-ui="AppHeader"], [data-ui="AppFooter"]').count(), 0);
    tell();
    await signedIn(d, OLD);
    // The dialog closes by itself, as after every sign-in.
    await shown(d.page).waitFor({ state: 'detached' });
    await d.page.waitForURL(`${BASE}/`);
    await d.page.locator('[data-ui="LandingPage"]').waitFor();
    assert.equal(d.supabase.idTokens.length, 1);
    const [{ provider, nonce }] = d.supabase.idTokens;
    assert.equal(provider, 'google');
    assert.equal(sha256(String(nonce)), asked.get('nonce'), 'Google has the hash, Supabase the nonce');
    await nothingKept(d);
    // A second request is another.
    await d.page.evaluate(() => localStorage.removeItem('sb-stand-in-auth-token'));
    await d.page.goto(`${BASE}/account`);
    const again = await leave(d.page);
    for (const name of ['state', 'nonce']) assert.notEqual(again.get(name), asked.get(name));
    assert.deepEqual([d.errors, d.elsewhere], [[], []]);
    await d.context.close();
  },
  async 'back, forward and a load after signing in'(browser) {
    const d = await device(browser);
    await d.page.goto(`${BASE}/`);
    await d.page.goto(`${BASE}/account`);
    await back(d.page, answerTo(await leave(d.page), OLD));
    await signedIn(d, OLD);
    await shown(d.page).waitFor({ state: 'detached' });
    // On into the app and back: the top page, not the return.
    await d.page.locator('main a[href="/pll"]').first().click();
    await d.page.waitForURL(`${BASE}/pll`);
    await d.page.goBack();
    await d.page.locator('[data-ui="LandingPage"]').waitFor();
    assert.equal(d.page.url(), `${BASE}/`);
    await d.page.reload();
    await noDialog(d.page);
    assert.equal(await d.page.getByText(FAILED).count(), 0);
    const visited: string[] = [];
    d.page.on('framenavigated', (frame) => visited.push(frame.url()));
    await d.page.goBack();
    await d.page.waitForURL((url) => url.origin === GOOGLE);
    await d.page.goBack();
    await d.page.waitForURL(`${BASE}/account`);
    await d.page.goForward();
    await d.page.waitForURL((url) => url.origin === GOOGLE);
    await d.page.goForward();
    await d.page.waitForURL(`${BASE}/`);
    assert.ok(!visited.some((url) => url.includes('/auth/google')), `never /auth/google: ${visited}`);
    assert.equal(d.supabase.idTokens.length, 1);
    await d.context.close();
  },
  async 'turned back at Google'(browser) {
    const d = await device(browser);
    await leave(d.page);
    await d.page.goBack();
    await d.page.waitForURL(`${BASE}/account`);
    // Not waiting for Google any more: the button is there to be pressed.
    await d.page.locator(`${GOOGLE_BUTTON}:enabled`).waitFor();
    assert.equal(await d.page.getByText(FAILED).count(), 0);
    // Forward again, and on: still this tab's own request.
    await d.page.goForward();
    await d.page.waitForURL((url) => url.origin === GOOGLE);
    await back(d.page, answerTo(new URL(d.page.url()).searchParams, OLD));
    await signedIn(d, OLD);
    await d.context.close();
  },
  async 'a new account, nothing on the device'(browser) {
    const d = await device(browser);
    await back(d.page, answerTo(await leave(d.page), NEW));
    await signedIn(d, NEW);
    // The session is there a moment before the dialog opens, so no dialog says nothing until the account is saved.
    for (let i = 0; i < 150 && !d.supabase.rows.has(NEW.id); i++) await d.page.waitForTimeout(100);
    await shown(d.page).waitFor({ state: 'detached' });
    assert.deepEqual(d.supabase.rows.get(NEW.id), { data: {}, revision: 1 });
    assert.deepEqual(d.errors, []);
    await d.context.close();
  },
  async 'a new account asks how to start'(browser) {
    const d = await device(browser, { own: true });
    await back(d.page, answerTo(await leave(d.page), NEW));
    await d.page.getByRole('button', { name: MESSAGES.en['account.importGuest'] }).click();
    await shown(d.page).waitFor({ state: 'detached' });
    assert.ok(d.supabase.rows.get(NEW.id)?.data['pll-app:algorithms:v1'], 'the device\'s data came along');
    await d.context.close();
  },
  async 'a deletion is confirmed'(browser) {
    const d = await device(browser, { signedInAs: ALONE });
    await d.page.goto(`${BASE}/account`);
    await shown(d.page).getByRole('button', { name: MESSAGES.en['account.delete'], exact: true }).click();
    const asked = await leave(d.page);
    assert.equal(asked.get('prompt'), 'login');
    await back(d.page, answerTo(asked, ALONE));
    await shown(d.page).getByText(MESSAGES.en['account.deleteReauthDone']).waitFor();
    assert.equal(d.page.url(), `${BASE}/account`);
    assert.deepEqual(d.supabase.deletions, []);
    await shown(d.page).getByRole('button', { name: MESSAGES.en['account.deleteConfirm'] }).click();
    await d.page.locator('#account-email').waitFor();
    assert.deepEqual([d.supabase.deletions, d.supabase.deleted], [[204], [`admin/users/${ALONE.id}`]]);
    assert.deepEqual(d.errors, []);
    await d.context.close();
  },
  async 'a deletion given up at Google'(browser) {
    const d = await device(browser, { signedInAs: ALONE });
    await d.page.goto(`${BASE}/account`);
    await shown(d.page).getByRole('button', { name: MESSAGES.en['account.delete'], exact: true }).click();
    const asked = await leave(d.page);
    await back(d.page, `#error=access_denied&state=${asked.get('state')}`);
    await failed(d);
    await shown(d.page).getByText(ALONE.user.email).waitFor();
    assert.equal(await d.page.getByText(MESSAGES.en['account.deleteReauthDone']).count(), 0, 'nothing is confirmed');
    await d.context.close();
  },
  ...Object.fromEntries(Object.entries(FAILURES).map(([name, way]) => [`failed, nothing sent: ${name}`, failsBy(way)])),
  async 'the same answer again'(browser) {
    const d = await device(browser);
    const answer = answerTo(await leave(d.page), OLD);
    await back(d.page, answer);
    await signedIn(d, OLD);
    await shown(d.page).waitFor({ state: 'detached' });
    // Google's page come back to can send it once more.
    await d.page.goto(`${BASE}/auth/google${answer}`);
    await failed(d);
    await shown(d.page).getByText(OLD.user.email).waitFor();
    assert.equal(d.supabase.idTokens.length, 1, 'used once');
    await nothingKept(d);
    await d.context.close();
  },
  async 'loaded again while it works'(browser) {
    const d = await device(browser);
    const { tell } = d.supabase.holds = hold();
    await back(d.page, answerTo(await leave(d.page), OLD));
    // The Loader is in the page's HTML, there before any script runs: it does not tell that Supabase was asked.
    await d.page.locator('main [data-ui="Loader"]').waitFor();
    await until(d.page, () => d.supabase.idTokens.length === 1, 'the ID token never reached Supabase, so there was nothing to load again');
    await d.page.reload();
    tell();
    await failed(d);
    assert.equal(d.supabase.idTokens.length, 1);
    await d.context.close();
  },
  async 'Supabase refuses the token, or does not answer'(browser) {
    for (const trouble of ['refuse', 'down'] as const) {
      const d = await device(browser);
      const asked = await leave(d.page);
      d.supabase[trouble] = true;
      await back(d.page, answerTo(asked, OLD));
      await failed(d);
      await nothingKept(d);
      assert.deepEqual(d.errors, []);
      d.supabase[trouble] = false;
      // Tried again.
      await back(d.page, answerTo(await leave(d.page), OLD));
      await signedIn(d, OLD);
      await d.context.close();
    }
  },
  async 'without a connection on the return'(browser) {
    const d = await device(browser, { worker: true });
    await d.page.goto(`${BASE}/`);
    await d.page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    // Its files, for the page to be whole offline.
    await d.page.reload({ waitUntil: 'networkidle' });
    await d.page.goto(`${BASE}/account`);
    const asked = await leave(d.page);
    site.down = true;
    d.supabase.down = true;
    try {
      await back(d.page, answerTo(asked, OLD));
      await failed(d, FAILED, '/');
      await nothingKept(d);
      assert.equal(d.supabase.idTokens.length, 0);
    } finally { site.down = false; }
    // Loaded again, the message is gone.
    d.supabase.down = false;
    await d.page.reload();
    await d.page.locator('[data-ui="LandingPage"]').waitFor();
    assert.equal(await d.page.getByText(FAILED).count(), 0);
    await d.context.close();
  },
  async 'with the service worker, also an earlier one'(browser) {
    for (const earlier of [false, true]) {
      site.earlier = earlier;
      try {
        const d = await device(browser, { worker: true });
        await d.page.goto(`${BASE}/account`);
        await d.page.waitForFunction(() => navigator.serviceWorker.controller !== null);
        await back(d.page, answerTo(await leave(d.page), OLD));
        await signedIn(d, OLD);
        await shown(d.page).waitFor({ state: 'detached' });
        assert.equal(await d.page.evaluate(() => navigator.serviceWorker.controller !== null), true);
        await nothingKept(d);
        await d.context.close();
      } finally { site.earlier = false; }
    }
  },
  ...Object.fromEntries(LOCALES.map((locale) => [`in ${locale}, dark and light`, inLanguage(locale)])),
  async 'the ID token goes to Supabase alone, with analytics on'(browser) {
    const d = await device(browser, { seen: true });
    const bodies = await withAnalytics(d);
    const asked = await leave(d.page, LIVE);
    // Slow enough for anything that reads the address to do so meanwhile, and an error that quotes it.
    d.supabase.delay = 2500;
    await d.context.addInitScript(() => {
      if (location.pathname !== '/auth/google') return;
      addEventListener('load', () => setTimeout(() => { throw new Error(`quoting ${location.href} ${performance.getEntriesByType('resource').at(-1)?.name}`); }, 500));
      // Over and over: PostHog hears one once it is there.
      addEventListener('load', () => setInterval(() => { throw new Error(`quoting later ${location.href}`); }, 3000));
    });
    await back(d.page, answerTo(asked, OLD), LIVE);
    await signedIn(d, OLD);
    await d.page.waitForURL(`${LIVE}/`);
    // Session replay begins some seconds later, once the page is idle.
    const reached = (test: (one: { url: string; body: Buffer }) => boolean) => [...d.sent, ...bodies.map(({ url, body }) => ({ url, body: Buffer.from(body, 'base64') }))].some(test);
    const says = (words: string) => reached(({ url, body }) => url.includes('posthog.com') && readings(body).some((text) => text.includes(words)));
    for (const [what, words] of [['a page view', '$pageview'], ['an error', '$exception_list'], ['a recording', '$snapshot']] as const) {
      for (const end = Date.now() + 25_000; !says(words);) {
        assert.ok(Date.now() < end, `PostHog's stand-in never got ${what}, so this proves nothing`);
        // A recording is sent once the person does something.
        await d.page.mouse.move(100 + Date.now() % 90, 300);
        await d.page.waitForTimeout(250);
      }
    }
    // The contact form tells of the pages and errors before it.
    await d.page.locator('footer a[href="/contact"]').click();
    await d.page.waitForURL(`${LIVE}/contact`);
    // Not into a page that is not drawn yet: its move waits for a font, and as that comes React draws the form anew, over a text it has not heard of.
    await moved(d.page);
    await d.page.locator('textarea').fill('Hello');
    await d.page.locator('form button[type="submit"]').click();
    await d.page.locator('[data-ui="ContactForm.sent"]').waitFor();
    // Leaving sends what waits.
    await d.page.goto('about:blank');
    for (const [who, host] of [['Web Analytics', '/_vercel/insights/view'], ['the contact form', '/api/inquiry']]) await until(d.page, () => reached(({ url, body }) => url.includes(host) && body.length > 0), `${who} sent nothing, so this proves nothing`);
    // And whatever else leaving sends.
    await d.page.waitForTimeout(500);
    const all: Sent[] = [...d.sent, ...bodies.map(({ url, body }) => ({ url, headers: '', body: Buffer.from(body, 'base64') }))];
    const exchange = (url: string) => url === `${SUPABASE}/auth/v1/token?grant_type=id_token`;
    const secret = String(d.supabase.idTokens[0].nonce);
    for (const [what, words] of [['the ID token', SIGNATURE], ['the nonce', secret]] as const) {
      const carriers = all.filter((one) => carries(one, words));
      assert.ok(carriers.length > 0, `${what} is seen where it does go`);
      // Coming back from Google is the browser's own request, which leaves out what is after '#'; Playwright names it.
      const others = carriers.filter(({ url }) => !exchange(url) && url.split('#')[0] !== `${LIVE}/auth/google`);
      assert.deepEqual(others.map(({ url }) => url), [], `${what} went elsewhere`);
    }
    const returned = all.find(({ url }) => url.startsWith(`${LIVE}/auth/google`))!;
    assert.ok(!returned.headers.includes(SIGNATURE) && !site.asked.some((path) => path.includes('id_token')));
    // What tells of the return's address at all has no more than its path.
    for (const one of all) for (const text of readings(one.body)) assert.ok(!/auth\/google[?#]|id_token=/.test(text), `${one.url} has an address with more than the path`);
    assert.ok(!asked.get('state') || !all.some((one) => !one.url.startsWith(GOOGLE) && one.url.split('#')[0] !== `${LIVE}/auth/google` && !one.headers.includes(GOOGLE) && carries({ ...one, headers: '' }, asked.get('state')!)), 'state went elsewhere');
    assert.ok(!d.said.some((line) => line.includes(SIGNATURE) || line.includes(secret)), 'something of it was logged');
    assert.deepEqual(d.elsewhere, []);
    // One view for the return and /account together, and one for the top page, whose address it has once the dialog has closed.
    const views = d.sent.filter(({ url }) => url.endsWith('/_vercel/insights/view')).flatMap(({ body }) => (JSON.parse(body.toString()) as { view?: string }).view ?? []);
    assert.deepEqual(views, [`${LIVE}/account`, `${LIVE}/account`, `${LIVE}/`, `${LIVE}/contact`]);
    await d.context.close();
  },
  async 'the page is listed nowhere'() {
    const html = await (await fetch(`${BASE}/auth/google`)).text();
    assert.match(html, /<meta name="robots" content="noindex, follow"\/>/);
    const script = html.indexOf('/^\\/auth\\/google');
    assert.ok(script > 0 && script < html.indexOf('data-theme'), 'its script is the first of the head\'s');
    assert.ok(!(await (await fetch(`${BASE}/sitemap.xml`)).text()).includes('/auth/'));
    for (const folder of ['ja', 'de', 'zh-hans']) assert.equal((await fetch(`${BASE}/${folder}/auth/google`)).status, 404);
  },
  async 'Apple and another origin: through Supabase'(browser) {
    const d = await device(browser);
    await d.page.goto(`${BASE}/account`);
    await d.page.locator('button[data-provider="apple"]').click();
    await throughSupabase(d.page, 'apple', BASE, null);
    await d.page.goto('http://127.0.0.1:3000/account');
    await d.page.locator(GOOGLE_BUTTON).click();
    await throughSupabase(d.page, 'google', 'http://127.0.0.1:3000', 'select_account');
    await d.context.close();
  },
  async 'no sessionStorage: the message, and nobody is asked'(browser) {
    for (const [purpose, origin] of [['signIn', BASE], ['signIn', LIVE], ['delete', BASE]] as const) {
      const d = await device(browser, { signedInAs: purpose === 'delete' ? ALONE : null });
      await d.context.addInitScript(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (key, value) { if (this === sessionStorage && !('room' in window)) throw new DOMException('no', 'QuotaExceededError'); set.call(this, key, value); }; });
      await d.page.goto(`${origin}/account`);
      if (purpose === 'delete') await shown(d.page).getByRole('button', { name: MESSAGES.en['account.delete'], exact: true }).click();
      await d.page.locator(`${GOOGLE_BUTTON}:enabled`).waitFor();
      await d.page.evaluate(() => { Object.assign(window, { stayed: true }); });
      const before = d.sent.length;
      await d.page.locator(GOOGLE_BUTTON).click();
      await failed(d);
      await d.page.locator(`${GOOGLE_BUTTON}:enabled`).waitFor();
      // Time for a page to leave after all.
      await d.page.waitForTimeout(500);
      const asked = d.sent.slice(before).map(({ url }) => url).filter((url) => url.startsWith(GOOGLE) || url.startsWith(purpose === 'delete' ? `${SUPABASE}/auth/` : SUPABASE));
      assert.ok(await d.page.evaluate(() => 'stayed' in window), 'the page was never left');
      assert.deepEqual([asked, d.supabase.idTokens, d.supabase.deletions, d.errors, d.elsewhere], [[], [], [], [], []]);
      // The button is ready: with room to write, the next press leaves for Google.
      await d.page.evaluate(() => { Object.assign(window, { room: true }); });
      assert.equal((await leave(d.page, origin)).get('redirect_uri'), `${origin}/auth/google`);
      await d.context.close();
    }
  },
  async 'a return through Supabase still signs in'(browser) { await supabaseReturn(browser); },
};

async function throughSupabase(page: Page, provider: string, origin: string, prompt: string | null) {
  await page.waitForURL((url) => url.origin === SUPABASE);
  const url = new URL(page.url());
  assert.equal(url.pathname, '/auth/v1/authorize');
  assert.deepEqual(['provider', 'redirect_to', 'prompt'].map((name) => url.searchParams.get(name)), [provider, `${origin}/account`, prompt]);
}
/** As a tab opened before the switch comes back. */
async function supabaseReturn(browser: Browser) {
  for (const purpose of ['signIn', 'delete'] as const) {
    const d = await device(browser, { signedInAs: purpose === 'delete' ? ALONE : null });
    const who = purpose === 'delete' ? ALONE : OLD;
    const { access_token, refresh_token, expires_in, expires_at } = session(who);
    await d.page.goto(`${BASE}/app-config.json`); // Not a page of the app, which would take the intent.
    await d.page.evaluate(({ key, value }) => sessionStorage.setItem(key, value), { key: INTENT, value: JSON.stringify({ provider: 'google', purpose, userId: purpose === 'delete' ? who.id : null, at: Date.now() }) });
    await d.page.goto(`${BASE}/account#access_token=${access_token}&refresh_token=${refresh_token}&expires_in=${expires_in}&expires_at=${expires_at}&token_type=bearer`);
    await signedIn(d, who);
    if (purpose === 'delete') await shown(d.page).getByText(MESSAGES.en['account.deleteReauthDone']).waitFor();
    else await shown(d.page).waitFor({ state: 'detached' });
    await d.context.close();
  }
  const d = await device(browser);
  await d.page.goto(`${BASE}/app-config.json`); // Not a page of the app, which would take the intent.
  await d.page.evaluate(({ key, value }) => sessionStorage.setItem(key, value), { key: INTENT, value: JSON.stringify({ provider: 'google', purpose: 'signIn', userId: null, at: Date.now() }) });
  await d.page.goto(`${BASE}/account?error=access_denied#error=access_denied`);
  await failed(d);
  await d.context.close();
}
/** Built without the client ID: as it was. */
const offCases: Record<string, Case> = {
  async 'without the client ID Google goes through Supabase'(browser) {
    const d = await device(browser, { signedInAs: null });
    await d.page.goto(`${BASE}/account`);
    await d.page.locator(GOOGLE_BUTTON).click();
    await throughSupabase(d.page, 'google', BASE, 'select_account');
    await d.context.close();
    const e = await device(browser, { signedInAs: ALONE });
    await e.page.goto(`${BASE}/account`);
    await shown(e.page).getByRole('button', { name: MESSAGES.en['account.delete'], exact: true }).click();
    await e.page.locator(GOOGLE_BUTTON).click();
    await throughSupabase(e.page, 'google', BASE, 'login');
    await e.context.close();
  },
  async 'a return through Supabase signs in'(browser) { await supabaseReturn(browser); },
  'counted: a new account by Google, through Supabase': counted((d) => throughSupabaseTo(d, 'google', NEW), NEW, [['account_signed_in', 'google'], ['account_signed_up', 'google']]),
  // A tab that left before the value was taken away.
  async '/auth/google still answers'(browser) {
    const d = await device(browser);
    await d.page.goto(`${BASE}/auth/google`);
    await failed(d);
    await d.context.close();
  },
};

const AT_ONCE = 4;
const ALONE_CASES = new Set(['without a connection on the return', 'with the service worker, also an earlier one']);
let wrong = 0;
let ran = 0;
for (const engine of [chromium, webkit]) {
  if (process.env.ENGINE && process.env.ENGINE !== engine.name()) continue;
  const browser = await engine.launch();
  await expectWorkingBrowser(browser);
  const wanted = Object.entries(OFF ? offCases : cases).filter(([name]) => !ONLY || name.includes(ONLY));
  const turn = async ([name, run]: [string, Case]) => {
    ran++;
    try { await run(browser); console.log(`ok   ${engine.name()}: ${name}`); }
    catch (error) { wrong++; console.log(`FAIL ${engine.name()}: ${name}\n     ${error instanceof Error ? error.message.split('\n').slice(0, 8).join('\n     ') : String(error)}`); }
  };
  // Those that change what the app's server does have it to themselves.
  const together = wanted.filter(([name]) => !ALONE_CASES.has(name));
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (let next = together.shift(); next; next = together.shift()) await turn(next); }));
  for (const one of wanted) if (ALONE_CASES.has(one[0])) await turn(one);
  await browser.close();
}
server.close();
server.closeAllConnections();
if (wrong || !ran) { console.log(`${wrong} of ${ran} failed`); process.exit(1); }
console.log(`Verified Google's sign-in on the web${OFF ? ' with the switch off' : ''} (${ran} cases).`);
