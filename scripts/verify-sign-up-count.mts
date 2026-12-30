// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-sign-up-count.mts
//
// Which returns from Google and Apple count as an account made
// (`account_signed_up`, docs/analytics.md), through the app's own session,
// sign-in and analytics code and supabase-js. Auth's answers, the page and
// PostHog are stand-ins: nothing leaves this script. The browser's part, and
// the sign-up by email, are in verify-google-sign-in.mts.
import assert from 'node:assert/strict';
import { register } from 'node:module';

const src = new URL('../src/', import.meta.url).href;
// Every load of the page has modules of its own: `?load=<n>` goes from the first one to all it imports.
register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, next) {
    if (specifier === 'posthog-js') return { url: 'fake:posthog', shortCircuit: true };
    const [path, query] = specifier.split('?');
    const load = query ?? (context.parentURL?.startsWith('${src}') ? new URL(context.parentURL).search.slice(1) : '');
    const file = path.startsWith('@/') ? '${src}' + path.slice(2) : /^\\.\\.?\\//.test(path) && load ? new URL(path, context.parentURL).href : null;
    if (!load || !file || file.endsWith('.json')) return next(specifier, context);
    return { url: (/\\.tsx?$/.test(file) ? file : file + '.ts') + '?' + load, shortCircuit: true };
  }
  export async function load(url, context, next) {
    if (url !== 'fake:posthog') return next(url, context);
    return { format: 'module', shortCircuit: true, source: \`export default {
      init(key, options) { this.options = options; options.loaded({ register() {} }); },
      capture(event, properties) { const sent = this.options.before_send({ event, properties: { ...properties } }); if (sent) globalThis.captured.push(sent); },
    };\` };
  }
`)}`);

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://stand-in.supabase.test';
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'stand-in';
process.env.NEXT_PUBLIC_POSTHOG_KEY = 'phc_stand_in';
process.env.NEXT_PUBLIC_AUTH_GOOGLE = '1';
process.env.NEXT_PUBLIC_AUTH_APPLE = '1';

type Provider = 'google' | 'apple';
interface Captured { event: string; properties: Record<string, unknown> }
const globals = globalThis as unknown as { captured: Captured[] };
const DAY = 86_400_000;
const INTENT = 'pll-app:oauth-intent:v1';
const DEVELOPER_DEVICE = 'cfop:analytics-developer-device:v1';
const ID = '00000000-0000-4000-8000-000000000001';
const EMAIL = 'someone@example.test';
const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const realNow = Date.now;
let loads = 0;
// Said of every load after the first, as they share this process.
for (const level of ['warn', 'error'] as const) {
  const say = console[level];
  console[level] = (...words: unknown[]) => { if (!/Multiple GoTrueClient instances|already registered/.test(String(words[0]))) say(...words); };
}

function storage() {
  const kept = new Map<string, string>();
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => { kept.set(key, value); },
    removeItem: (key: string) => { kept.delete(key); },
    key: (index: number) => [...kept.keys()][index] ?? null,
    get length() { return kept.size; },
  };
}

/** Auth's times, to the nanosecond as it writes them; `madeAgo` and `signedInAgo` in ms before now. */
interface Times { madeAgo: number; signedInAgo?: number | null; providers?: string[]; developer?: boolean }
const stamp = (at: number) => new Date(at).toISOString().replace('Z', '123456Z');

/** A browser: its storage, over several loads. The server's clock is this machine's; the device's may be off. */
function device({ host = 'cfop.app', clockOff = 0 } = {}) {
  const local = storage();
  const tab = storage();
  let account: Record<string, unknown> = {};
  let developer = false;
  globals.captured = [];
  Date.now = () => realNow() + clockOff;

  const user = ({ madeAgo, signedInAgo = 0, providers = ['google'] }: Times) => ({
    id: ID, aud: 'authenticated', role: 'authenticated', email: EMAIL, app_metadata: { provider: providers[0], providers }, user_metadata: { full_name: 'Some One' },
    created_at: stamp(realNow() - madeAgo), ...(signedInAgo === null ? {} : { last_sign_in_at: stamp(realNow() - signedInAgo) }),
  });
  const session = () => {
    const at = Math.floor(realNow() / 1000);
    return { access_token: `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: ID, exp: at + 3600 })}.c2ln`, token_type: 'bearer', expires_in: 3600, expires_at: at + 3600, refresh_token: 'refresh', user: account };
  };
  /** One load of `path`, until the app knows who is signed in and has sent what it had to. */
  async function load(path: string, google?: string) {
    const events = new EventTarget();
    const url = new URL(path, `https://${host}`);
    const location = { href: url.href, origin: url.origin, hostname: url.hostname, pathname: url.pathname, search: url.search, hash: url.hash };
    const page = Object.assign(new EventTarget(), { visibilityState: 'visible', hidden: false, querySelector: () => null, querySelectorAll: () => [], documentElement: { dataset: {}, hasAttribute: () => false } });
    for (const [name, value] of Object.entries({
      window: globalThis, document: page, location, localStorage: local, sessionStorage: tab, __googleAnswer: google,
      history: { state: null, replaceState: (_state: unknown, _title: string, to: string) => { const next = new URL(to, location.href); Object.assign(location, { href: next.href, pathname: next.pathname, search: next.search, hash: next.hash }); } },
      navigator: { onLine: true, userAgent: 'stand-in' },
      addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
      fetch: async (input: unknown, init?: RequestInit) => {
        const asked = new URL(input instanceof Request ? input.url : String(input));
        assert.equal(asked.origin, process.env.NEXT_PUBLIC_SUPABASE_URL, 'nothing else is asked');
        if (asked.pathname === '/auth/v1/token') return Response.json(session());
        if (asked.pathname === '/auth/v1/user') return Response.json(account);
        if (asked.pathname.endsWith('/is_developer')) return Response.json(developer);
        if (asked.pathname.endsWith('/save_account_data')) return Response.json(1);
        if (asked.pathname === '/rest/v1/account_data') {
          const row = { data: {}, revision: 1 };
          return Response.json(String(new Headers(init?.headers).get('accept')).includes('pgrst.object') ? row : [row]);
        }
        return Response.json([]);
      },
    })) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    const query = `?load=${++loads}`;
    const from = async <T,>(name: string) => await import(`@/lib/${name}${query}`) as T;
    const { startAccountSession } = await from<typeof import('@/lib/account-session')>('account-session');
    const { getPersistenceSnapshot } = await from<typeof import('@/lib/persistence')>('persistence');
    const { startAnalytics } = await from<typeof import('@/lib/analytics')>('analytics');
    const { getDeveloperSnapshot } = await from<typeof import('@/lib/dev-mode/developer-store')>('dev-mode/developer-store');
    (await from<typeof import('@/lib/google-return')>('google-return')).noteSignedInPage();
    startAnalytics();
    void startAccountSession();
    // Told by the app's own state: a guest, or an account the database has answered for.
    const known = () => {
      const { mode, userId } = getPersistenceSnapshot();
      return mode === 'guest' || (mode === 'account' && (process.env.NEXT_PUBLIC_NATIVE_APP === '1' || host !== 'cfop.app' || local.getItem(DEVELOPER_DEVICE) !== null || getDeveloperSnapshot().userId === userId));
    };
    for (const end = realNow() + 10_000; !known();) {
      assert.ok(realNow() < end, `the account was never known at ${path}: ${JSON.stringify(getPersistenceSnapshot())}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    // PostHog's library loads by a promise, and what waited goes then.
    await new Promise((resolve) => setTimeout(resolve, 60));
    return { mode: getPersistenceSnapshot().mode };
  }
  const intent = (provider: Provider, more: object = {}) => tab.setItem(INTENT, JSON.stringify({ provider, purpose: 'signIn', userId: null, at: Date.now(), ...more }));
  const address = (type = '') => {
    const { access_token, refresh_token, expires_in, expires_at } = session();
    return `/account#access_token=${access_token}&refresh_token=${refresh_token}&expires_in=${expires_in}&expires_at=${expires_at}&token_type=bearer${type && `&type=${type}`}`;
  };
  const arrive = (times: Times) => { account = user(times); developer = times.developer === true; };
  return {
    load, intent, address, arrive,
    /** Google's own return, on /auth/google. */
    async google(times: Times) {
      arrive(times);
      intent('google', { google: { state: 'state', nonce: 'nonce' } });
      assert.equal((await load('/auth/google', 'state=state&id_token=token')).mode, 'account');
    },
    /** A return through Supabase: Apple's, and Google's without a client ID. */
    async supabase(provider: Provider, times: Times, type = '') {
      arrive(times);
      intent(provider);
      assert.equal((await load(address(type))).mode, 'account');
    },
    signOut() { for (const key of Array.from({ length: local.length }, (_, index) => local.key(index)!)) if (key.startsWith('sb-')) local.removeItem(key); },
    developerDevice: () => local.getItem(DEVELOPER_DEVICE) !== null,
  };
}
const sent = () => globals.captured.map(({ event, properties }) => [event, properties]);
const signedIn = (method: Provider) => ['account_signed_in', { method }];
const signedUp = (method: Provider) => ['account_signed_up', { method }];

const cases: Record<string, () => Promise<void>> = {
  async 'Google, a new account, then loaded again and opened in another tab'() {
    const d = device();
    await d.google({ madeAgo: 40 });
    assert.deepEqual(sent(), [signedIn('google'), signedUp('google')]);
    for (const path of ['/account', '/auth/google', '/']) await d.load(path);
    assert.deepEqual(sent().length, 2, 'once');
  },
  async 'Apple, a new account, then loaded again'() {
    const d = device();
    await d.supabase('apple', { madeAgo: 40, providers: ['apple'] });
    assert.deepEqual(sent(), [signedIn('apple'), signedUp('apple')]);
    // Also with the session's address once more: what the sign-in was for is used up.
    for (const path of ['/account', d.address()]) await d.load(path);
    assert.deepEqual(sent().length, 2, 'once');
  },
  async 'Google through Supabase, a new account'() {
    await device().supabase('google', { madeAgo: 40 });
    assert.deepEqual(sent(), [signedIn('google'), signedUp('google')]);
  },
  async 'an account from before'() {
    for (const provider of ['google', 'apple'] as const) {
      const d = device();
      await (provider === 'google' ? d.google({ madeAgo: 30 * DAY }) : d.supabase('apple', { madeAgo: 30 * DAY, providers: ['apple'] }));
      assert.deepEqual(sent(), [signedIn(provider)]);
    }
  },
  async 'an account made by email, Google or Apple linked to it now'() {
    // Long ago and confirmed; or a moment ago and never confirmed, when Auth takes the email's identity away.
    for (const [madeAgo, providers] of [[30 * DAY, ['email', 'google']], [5000, ['google']]] as const) {
      await device().google({ madeAgo, providers: [...providers] });
      assert.deepEqual(sent(), [signedIn('google')]);
      await device().supabase('apple', { madeAgo, providers: ['email', 'apple'] });
      assert.deepEqual(sent(), [signedIn('apple')]);
    }
  },
  async 'signed out at once and in again'() {
    const d = device();
    await d.google({ madeAgo: 40 });
    d.signOut();
    await d.load('/');
    await d.google({ madeAgo: 6000 });
    assert.deepEqual(sent(), [signedIn('google'), signedUp('google'), signedIn('google')]);
  },
  async 'back from the confirmation email'() {
    const d = device();
    d.arrive({ madeAgo: 20_000, providers: ['email'] });
    await d.load(d.address('signup'));
    assert.deepEqual(sent(), []);
    // With a sign-in with Apple given up in this tab before: taken for its return, as ever, but no account made.
    await device().supabase('apple', { madeAgo: 20_000, providers: ['email'] }, 'signup');
    assert.deepEqual(sent(), [signedIn('apple')]);
  },
  async 'a deletion confirmed'() {
    const d = device();
    d.arrive({ madeAgo: 40 });
    d.intent('google', { purpose: 'delete', userId: ID });
    await d.load(d.address());
    assert.deepEqual(sent(), []);
  },
  async 'the device\'s clock is wrong'() {
    for (const clockOff of [-3 * DAY, -10_000, 10_000, 3 * DAY]) {
      await device({ clockOff }).google({ madeAgo: 40 });
      assert.deepEqual(sent(), [signedIn('google'), signedUp('google')], `new, ${clockOff} ms off`);
      await device({ clockOff }).google({ madeAgo: Math.abs(clockOff) });
      assert.deepEqual(sent(), [signedIn('google')], `from before, ${clockOff} ms off`);
    }
  },
  async 'Auth names no last sign-in'() {
    await device().google({ madeAgo: 0, signedInAgo: null });
    assert.deepEqual(sent(), [signedIn('google')]);
  },
  async 'a developer'() {
    const d = device();
    await d.google({ madeAgo: 40, developer: true });
    assert.deepEqual([sent(), d.developerDevice()], [[], true]);
    // Nor anyone on their device from then on.
    d.signOut();
    await d.google({ madeAgo: 40 });
    assert.deepEqual(sent(), []);
  },
  async 'not on cfop.app'() {
    await device({ host: 'preview.example.test' }).google({ madeAgo: 40 });
    assert.deepEqual(sent(), []);
  },
  // Last: the build's switch is read as the modules load.
  async 'the iOS app'() {
    const d = device();
    d.arrive({ madeAgo: 40 });
    process.env.NEXT_PUBLIC_NATIVE_APP = '1';
    const { track } = await import(`@/lib/analytics?load=${++loads}`) as typeof import('@/lib/analytics');
    track('account_signed_in', { method: 'apple' });
    track('account_signed_up', { method: 'apple' });
    d.intent('apple');
    await d.load(d.address());
    assert.deepEqual(sent(), []);
    delete process.env.NEXT_PUBLIC_NATIVE_APP;
  },
};

let wrong = 0;
for (const [name, run] of Object.entries(cases)) {
  try { await run(); console.log(`ok   ${name}`); }
  catch (error) { wrong++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.stack?.split('\n').slice(0, 14).join('\n     ') : String(error)}`); }
}
if (wrong) { console.log(`${wrong} of ${Object.keys(cases).length} failed`); process.exit(1); }
console.log(`Verified which sign-ins count as an account made (${Object.keys(cases).length} cases).`);
process.exit(0);
