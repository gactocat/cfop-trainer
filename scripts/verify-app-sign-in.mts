// Run with Node 24, on the apps' web files built with every sign-in on and a stand-in Supabase (scripts/ci-jobs.mts, 'app, accounts'):
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=stand-in NEXT_PUBLIC_AUTH_GOOGLE=1 NEXT_PUBLIC_AUTH_APPLE=1 \
//   NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID=web.apps.googleusercontent.com NEXT_PUBLIC_GOOGLE_IOS_CLIENT_ID=ios.apps.googleusercontent.com npm run build:ios:web
//   node --import ./scripts/register-src-alias.mjs scripts/verify-app-sign-in.mts out [words of a case's name]
//   ... scripts/verify-app-sign-in.mts out --off     # on files built without those: no sign-in is offered
//
// Signing in in the Android app (docs/android.md, Signing in), in Chromium,
// with stand-ins for its native side and for Supabase (fakes/supabase.mts):
// by email with the links in the emails, by Google's sheet and everything it
// can answer, the account's data, a new password, deleting the account, and
// what somebody whose account is Apple's is told. And in WebKit that the iOS
// app offers and does what it did. What only Android itself does with them
// is in android-sign-in-check.mts.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { FakeSupabase, googleToken } from './fakes/supabase.mts';

const args = process.argv.slice(2);
const [FOLDER = 'out', only = ''] = args.filter((one) => !one.startsWith('--'));
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain' };
const files = createServer((request, response) => {
  let file = join(FOLDER, decodeURIComponent(request.url!.split('?')[0]));
  try {
    if (statSync(file).isDirectory()) file = join(file, 'index.html');
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  } catch { response.writeHead(404).end(); }
});
await new Promise<void>((resolve) => { files.listen(0, '127.0.0.1', resolve); });
const BASE = `http://127.0.0.1:${(files.address() as AddressInfo).port}`;
const SUPABASE = 'http://127.0.0.1:54321';
/** What every app asks as it opens (lib/app-update.ts). */
const UPDATES = 'https://cfop.app/app-config.json';
const CALLBACK = 'cfoptrainer://auth/callback';
const PANEL = '[data-ui="AccountPanel"]';
const GOOGLE = `${PANEL} button[data-provider="google"]`;
const PLL = 'pll-app:algorithms:v1';

type Platform = 'android' | 'ios';
/** The app's native side: stored values, the network, links that open the app and the sheets for signing in. */
function native({ platform, launch, oldWebView }: { platform: Platform; launch: string | null; oldWebView: boolean }) {
  const w = window as unknown as Record<string, unknown>;
  type Ask = { key: string; value: string; eventName?: string };
  const NATIVE = 'native:';
  const opened: ((event: { url: string }) => void)[] = [];
  w.openLink = (url: string) => { opened.forEach((call) => call({ url })); };
  const answers: Record<string, (o: Ask) => unknown> = {
    'NativeBridge.get': ({ key }) => ({ value: localStorage.getItem(key) }), 'NativeBridge.set': ({ key, value }) => { localStorage.setItem(key, value); }, 'NativeBridge.remove': ({ key }) => { localStorage.removeItem(key); }, 'NativeBridge.sideStrip': () => ({ strip: null }),
    'NativeBridge.appInfo': () => ({ version: '1.0', build: '1', osVersion: '12', model: 'stand-in', debug: false }),
    'NativeBridge.signInWithGoogle': (o) => (w.sheet as (kind: string, o: Ask) => unknown)('google', o), 'NativeBridge.signInWithApple': (o) => (w.sheet as (kind: string, o: Ask) => unknown)('apple', o),
    'NativeBridge.forgetGoogle': () => { w.forgotten = Number(w.forgotten ?? 0) + 1; },
    'Preferences.get': ({ key }) => ({ value: localStorage.getItem(NATIVE + key) }), 'Preferences.set': ({ key, value }) => { localStorage.setItem(NATIVE + key, value); }, 'Preferences.remove': ({ key }) => { localStorage.removeItem(NATIVE + key); },
    'Preferences.keys': () => ({ keys: Object.keys(localStorage).filter((k) => k.startsWith(NATIVE)).map((k) => k.slice(NATIVE.length)) }),
    'Network.getStatus': () => ({ connected: true, connectionType: 'wifi' }), 'App.getState': () => ({ isActive: true }), 'App.getLaunchUrl': () => (launch ? { url: launch } : undefined),
  };
  const plugin = (name: string, methods: string[]) => ({ name, methods: [...methods.map((m) => ({ name: m, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'callback' }] });
  if (platform === 'android') w.androidBridge = { postMessage() {} };
  else w.webkit = { messageHandlers: { bridge: { postMessage() {} } } };
  w.Capacitor = {
    PluginHeaders: [plugin('NativeBridge', ['get', 'set', 'remove', 'keepAwake', 'setAppearance', 'ready', 'sideStrip', 'debugLog', 'appInfo', 'signInWithGoogle', 'signInWithApple', 'forgetGoogle']), plugin('Preferences', ['get', 'set', 'remove', 'keys', 'clear']), plugin('Network', ['getStatus']), plugin('App', ['getLaunchUrl', 'getState', 'getInfo'])],
    nativePromise: async (name: string, method: string, options: Ask) => {
      await new Promise((r) => setTimeout(r, 10));
      const answer = await answers[`${name}.${method}`]?.(options) as { refused?: boolean; code?: string | null; said?: string } | undefined;
      if (answer?.refused) throw Object.assign(new Error('refused'), { ...(answer.code ? { code: answer.code } : {}), data: { said: answer.said } });
      return answer ?? (name === 'App' ? undefined : {});
    },
    nativeCallback: (name: string, _: string, options: Ask, call: (v: object) => void) => {
      if (name === 'App' && options?.eventName === 'appUrlOpen') opened.push(call as (event: { url: string }) => void);
      return '0';
    },
  };
  if (!oldWebView) return;
  // Before Chromium 130 an address of a scheme it does not know had no host: all after the colon was its path.
  const { URL: Real } = window;
  w.URL = class extends Real {
    constructor(url: string | URL, base?: string | URL) {
      super(url, base);
      if (this.protocol === 'cfoptrainer:') Object.defineProperties(this, { host: { value: '' }, pathname: { value: `//${super.host}${super.pathname}` } });
    }
  };
}

type Sheet = { token: string } | { refused: true; code: string | null; said?: string };
let browser: Browser;
/** An app newly installed on a device of its own, on one server. */
async function device(server: FakeSupabase, { platform = 'android' as Platform, launch = null as string | null, oldWebView = false, guest = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', serviceWorkers: 'block' });
  context.setDefaultTimeout(10_000);
  const errors: string[] = [], elsewhere: string[] = [];
  const sheets: { kind: string; clientId?: string; nonce: string }[] = [];
  /** What the sheet answers next, from the nonce it was given. */
  const next = { sheet: null as ((nonce: string) => Sheet) | null };
  await context.exposeFunction('sheet', (kind: string, options: { clientId?: string; nonce: string }) => {
    sheets.push({ kind, ...options });
    const answer = next.sheet?.(options.nonce) ?? { refused: true, code: 'canceled' };
    return 'token' in answer ? { idToken: answer.token } : answer;
  });
  await context.route((url) => !url.href.startsWith(BASE), async (route) => {
    const request = route.request();
    if (request.url() === UPDATES) return route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' });
    if (!request.url().startsWith(SUPABASE)) { elsewhere.push(request.url()); return route.abort(); }
    const answer = await server.answer({ method: request.method(), url: request.url(), headers: { ...request.headers(), origin: 'https://localhost' }, body: request.postData() ?? '' });
    return route.fulfill(answer);
  });
  await context.addInitScript(native, { platform, launch, oldWebView });
  if (guest) await context.addInitScript(({ key, list }) => { if (!localStorage.getItem('native:cfop:guest:v1')) localStorage.setItem('native:cfop:guest:v1', JSON.stringify({ [key]: list })); }, { key: PLL, list: OWN });
  const page = await context.newPage();
  page.on('pageerror', (error) => { errors.push(error.message); });
  await page.goto(`${BASE}/account/`);
  await page.locator(PANEL).waitFor();
  if (!args.includes('--off')) await page.locator('#account-email').waitFor();
  return {
    context, page, errors, elsewhere, sheets, next,
    says: (words: string | RegExp) => page.locator(PANEL).getByText(words).first().waitFor(),
    press: (name: string | RegExp) => page.locator(PANEL).getByRole('button', { name, exact: typeof name === 'string' }).click(),
    open: (url: string) => page.evaluate((to) => { (window as unknown as { openLink(to: string): void }).openLink(to); }, url),
    dialogGone: () => page.locator(PANEL).waitFor({ state: 'detached' }),
    forgotten: () => page.evaluate(() => (window as unknown as { forgotten?: number }).forgotten ?? 0),
  };
}
type Device = Awaited<ReturnType<typeof device>>;

/** A guest's own algorithm, so the device has something of its own. */
const OWN = JSON.stringify([{ id: 'own', pllId: 'T', auf: 'U0', algorithm: "R U R' U' R' F R2 U' R' U' R U R' F' U2", isStarred: true, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z', v: 2, times: [{ id: 't1', seconds: 1.22, recordedAt: '2026-12-02T00:00:00Z' }] }]);
const hasOwn = (data: Record<string, string> | undefined) => (data?.[PLL] ?? '').includes('1.22');
async function until(what: string, done: () => unknown, ms = 8000) {
  for (const end = Date.now() + ms; !(await done()); await new Promise((r) => setTimeout(r, 50))) if (Date.now() > end) throw new Error(`Not within ${ms / 1000} s: ${what}`);
}
const fill = async (page: Page, email: string | null, password?: string, again?: string) => {
  if (email !== null) await page.locator('#account-email').fill(email);
  if (password !== undefined) await page.locator('#account-password').fill(password);
  if (again !== undefined) await page.locator('#account-confirm-password').fill(again);
};
/** The link of the latest email, followed as the mail app and the browser do: where it leads. */
async function follow(server: FakeSupabase, link = server.mails.at(-1)!.link) {
  const answer = await server.answer({ method: 'GET', url: link, headers: {}, body: '' });
  assert.equal(answer.status, 303);
  return answer.headers.location;
}
const submit = (page: Page) => page.locator(`${PANEL} form button[type="submit"], ${PANEL} form button:not([type])`).last().click();
/** Opens the account's dialog again, signed in. */
async function account(at: Device, email: string) {
  await at.page.goto(`${BASE}/account/`);
  await at.says(email);
}
async function signInByEmail(at: Device, email: string, password: string) {
  await fill(at.page, email, password);
  await submit(at.page);
}
const world = () => { const server = new FakeSupabase(SUPABASE); server.googleClients = ['web.apps.googleusercontent.com', 'ios.apps.googleusercontent.com']; return server; };

const CASES: [name: string, platform: Platform, run: () => Promise<Device[]>][] = [
  ['email: signed up, the link opens the app, the device\'s data taken along, and on a second device', 'android', async () => {
    const server = world();
    const at = await device(server, { guest: true });
    await at.press('Create account');
    await fill(at.page, 'new@example.test', 'long enough', 'long enough');
    await submit(at.page);
    await at.says('new@example.test');
    assert.equal(server.mails.length, 1);
    const url = await follow(server);
    assert.match(url, /^cfoptrainer:\/\/auth\/callback\?code=/, 'the link leads to the app');
    await at.open(url);
    await at.press(/^Import/);
    await until('the device\'s data in the account', () => hasOwn(server.find('new@example.test')!.row?.data));
    await at.dialogGone();
    const second = await device(server);
    await signInByEmail(second, 'new@example.test', 'long enough');
    await second.dialogGone();
    await second.page.goto(`${BASE}/pll/T/`);
    await until('the times on the second device', async () => (await second.page.locator('main').innerText()).includes('1.22'));
    return [at, second];
  }],
  ['email: an account and its data, signed out, and the guest\'s own there again', 'android', async () => {
    const server = world();
    server.add('old@example.test', { password: 'long enough', data: { [PLL]: OWN } });
    const at = await device(server);
    await signInByEmail(at, 'old@example.test', 'wrong');
    await at.page.locator(`${PANEL} [role="alert"]`).waitFor();
    await signInByEmail(at, 'old@example.test', 'long enough');
    await at.dialogGone();
    await at.page.goto(`${BASE}/pll/T/`);
    await until('the account\'s times', async () => (await at.page.locator('main').innerText()).includes('1.22'));
    await account(at, 'old@example.test');
    await at.press('Sign out');
    await at.page.locator('#account-email').waitFor();
    // Signing out does not wait for it.
    await until('Google\'s choice forgotten with it', async () => await at.forgotten() === 1);
    assert.equal(await at.page.evaluate(() => localStorage.getItem('sb-127-auth-token')), null);
    await at.page.goto(`${BASE}/pll/T/`);
    await at.page.locator('main').waitFor();
    await new Promise((r) => setTimeout(r, 800));
    assert.ok(!(await at.page.locator('main').innerText()).includes('1.22'), 'nothing of the account stays');
    return [at];
  }],
  ['email: a new password by the link, in a WebView that reads no host in it', 'android', async () => {
    const server = world();
    server.add('old@example.test', { password: 'forgotten one', data: {} });
    const at = await device(server, { oldWebView: true });
    await at.press('Reset password');
    await fill(at.page, 'old@example.test');
    await submit(at.page);
    await at.says(/a password reset link will arrive/);
    await at.open(await follow(server));
    await at.page.locator('#account-confirm-password').waitFor();
    await fill(at.page, null, 'a new password', 'a new password');
    await submit(at.page);
    await until('the new password', () => server.find('old@example.test')!.password === 'a new password');
    return [at];
  }],
  ['email: links used before, too old, of another app, and no link of ours', 'android', async () => {
    const server = world();
    server.add('old@example.test', { password: 'long enough' });
    const at = await device(server);
    const asks = async () => { await at.press('Reset password'); await fill(at.page, 'old@example.test'); await submit(at.page); await at.says(/a password reset link will arrive/); };
    await asks();
    const { link } = server.mails.at(-1)!;
    await follow(server, link);
    await at.page.goto(`${BASE}/`);
    await at.page.locator('main').waitFor();
    // Somebody else's page or app opens ours: nothing happens.
    for (const other of ['cfoptrainer://auth/callback/more?code=x', 'cfoptrainer://other?code=x', 'cfoptrainer://a:b@auth/callback?code=x', 'https://cfop.app/account?code=x']) await at.open(other);
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(await at.page.locator(PANEL).count(), 0, 'another address opens nothing');
    assert.ok(!server.asked.some((line) => line.includes('?pkce')), 'and no code of it is tried');
    await at.open(await follow(server, link));
    await at.says(/The email link could not sign you in/);
    // Asked for on another device: its code is of no use here.
    const other = await device(server);
    await other.press('Reset password'); await fill(other.page, 'old@example.test'); await submit(other.page); await other.says(/a password reset link will arrive/);
    await at.page.goto(`${BASE}/`); await at.page.locator('main').waitFor(); await new Promise((r) => setTimeout(r, 300));
    await at.open(await follow(server));
    await at.says(/The email link could not sign you in/);
    assert.equal(await at.page.evaluate(() => localStorage.getItem('sb-127-auth-token')), null, 'nobody is signed in');
    return [at, other];
  }],
  ['email: deleted with the password, and not with a wrong one', 'android', async () => {
    const server = world();
    server.add('old@example.test', { password: 'long enough', data: {} });
    const at = await device(server);
    await signInByEmail(at, 'old@example.test', 'long enough');
    await at.dialogGone();
    await account(at, 'old@example.test');
    await at.press('Delete account');
    await at.page.locator('#account-delete-password').fill('wrong');
    await at.press('Permanently delete account');
    await at.says('The password is incorrect. Try again.');
    assert.ok(server.find('old@example.test'));
    await at.page.locator('#account-delete-password').fill('long enough');
    await at.press('Permanently delete account');
    await at.page.locator('#account-email').waitFor();
    assert.equal(server.find('old@example.test'), undefined);
    return [at];
  }],
  ['Google: signed in by the sheet, for the website\'s client and with a nonce of its own', 'android', async () => {
    const server = world();
    server.add('both@example.test', { password: 'long enough', data: { [PLL]: OWN } });
    const at = await device(server);
    assert.equal(await at.page.locator(`${PANEL} button[data-provider]`).count(), 1, 'Google alone');
    at.next.sheet = (nonce) => ({ token: googleToken('both@example.test', 'web.apps.googleusercontent.com', nonce) });
    await at.page.locator(GOOGLE).click();
    await at.dialogGone();
    assert.deepEqual(server.find('both@example.test')!.providers, ['email', 'google'], 'the same account');
    assert.equal(at.sheets[0].clientId, 'web.apps.googleusercontent.com');
    assert.match(at.sheets[0].nonce, /^[0-9a-f]{64}$/);
    await at.page.goto(`${BASE}/pll/T/`);
    await until('the account\'s times', async () => (await at.page.locator('main').innerText()).includes('1.22'));
    return [at];
  }],
  ['Google: closed, no account, no Play services, an app Google does not know: said so, and email goes on', 'android', async () => {
    const server = world();
    server.add('old@example.test', { password: 'long enough', data: {} });
    const at = await device(server);
    const tries: [Sheet, string][] = [
      [{ refused: true, code: 'canceled' }, 'Google’s sign-in was closed before it was finished.'],
      [{ refused: true, code: 'no-account' }, 'This device has no Google account that can be used.'],
      [{ refused: true, code: 'unavailable' }, 'Google’s sign-in needs Google Play services'],
      [{ refused: true, code: null, said: 'GetCredentialCancellationException: [16] Account reauth failed.' }, 'Could not sign in with Google or Apple.'],
      // Made for a client Supabase does not know, or with another nonce.
      [{ token: googleToken('old@example.test', 'stranger.apps.googleusercontent.com', 'x') }, 'Could not sign in with Google or Apple.'],
      [{ token: googleToken('old@example.test', 'web.apps.googleusercontent.com', createHash('sha256').update('another').digest('hex')) }, 'Could not sign in with Google or Apple.'],
    ];
    for (const [answer, words] of tries) {
      at.next.sheet = () => answer;
      await at.page.locator(GOOGLE).click();
      await at.says(words);
      const said = (await at.page.locator(`${PANEL} [role="alert"], ${PANEL} [role="status"]`).allInnerTexts()).filter((text) => text.trim());
      assert.ok(said.length === 1 && said[0].startsWith(words), `one thing is said, ${JSON.stringify(said)}`);
    }
    assert.equal(server.asked.filter((line) => line.includes('?id_token')).length, 2, 'nothing goes to Supabase without a token');
    await signInByEmail(at, 'old@example.test', 'long enough');
    await at.dialogGone();
    return [at];
  }],
  ['Google: an account of its own is deleted after its sheet once more, not without', 'android', async () => {
    const server = world();
    server.add('g@example.test', { providers: ['google'], data: {} });
    server.add('other@example.test', { providers: ['google'], data: {} });
    const at = await device(server);
    const as = (email: string) => (nonce: string): Sheet => ({ token: googleToken(email, 'web.apps.googleusercontent.com', nonce) });
    at.next.sheet = as('g@example.test');
    await at.page.locator(GOOGLE).click();
    await at.dialogGone();
    await account(at, 'g@example.test');
    await at.press('Delete account');
    await at.says('To confirm, sign in again with Google.');
    assert.ok(await at.page.getByRole('button', { name: 'Permanently delete account' }).isDisabled());
    at.next.sheet = null;
    await at.page.locator(GOOGLE).click();
    await at.says('Google’s sign-in was closed before it was finished.');
    assert.ok(await at.page.getByRole('button', { name: 'Permanently delete account' }).isDisabled(), 'closed: not confirmed');
    at.next.sheet = as('g@example.test');
    await at.page.locator(GOOGLE).click();
    await at.says('Confirmed. You can delete your account now.');
    await at.press('Permanently delete account');
    await at.page.locator('#account-email').waitFor();
    assert.equal(server.find('g@example.test'), undefined);
    assert.ok(server.find('other@example.test'));
    return [at];
  }],
  ['Apple: told what to do, a password set by email signs in, and deleting leads to the website', 'android', async () => {
    const server = world();
    server.add('a@example.test', { providers: ['apple'], data: { [PLL]: OWN } });
    const at = await device(server);
    assert.equal(await at.page.locator(`${PANEL} button[data-provider="apple"]`).count(), 0, 'no button that fails');
    await at.says(/Did you make your account with Apple\?.*“Reset password”/);
    await at.press('Reset password');
    await fill(at.page, 'a@example.test');
    await submit(at.page);
    await at.says(/a password reset link will arrive/);
    await at.open(await follow(server));
    await at.page.locator('#account-confirm-password').waitFor();
    await fill(at.page, null, 'a new password', 'a new password');
    await submit(at.page);
    await until('the password', () => server.find('a@example.test')!.password === 'a new password');
    await account(at, 'a@example.test');
    await at.press('Sign out');
    await at.page.locator('#account-email').waitFor();
    await signInByEmail(at, 'a@example.test', 'a new password');
    await at.dialogGone();
    await account(at, 'a@example.test');
    await at.press('Delete account');
    await at.says(/deleting it needs Apple’s sign-in/);
    assert.equal(await at.page.getByRole('link', { name: 'Open cfop.app' }).getAttribute('href'), 'https://cfop.app/account');
    assert.equal(await at.page.getByRole('button', { name: 'Permanently delete account' }).count(), 0, 'no button that fails');
    return [at];
  }],
  ['a link that starts the app', 'android', async () => {
    const server = world();
    server.add('old@example.test', { password: 'long enough', data: {} });
    // Without the half of the code this app would have kept: said once, with the dialog open.
    const at = await device(server, { launch: `${CALLBACK}?error=access_denied&error_code=otp_expired` });
    await at.says(/The email link could not sign you in/);
    return [at];
  }],
  ['iOS: both providers, its own client, and a closed sheet without a word, as before', 'ios', async () => {
    const server = world();
    server.add('both@example.test', { password: 'long enough', data: {} });
    const at = await device(server, { platform: 'ios' });
    assert.deepEqual(await at.page.locator(`${PANEL} button[data-provider]`).evaluateAll((all) => all.map((one) => (one as HTMLElement).dataset.provider)), ['google', 'apple']);
    assert.equal(await at.page.locator('[data-ui="AccountPanel.appleElsewhere"]').count(), 0);
    await at.page.locator(GOOGLE).click();
    await until('the sheet closed', () => at.sheets.length === 1);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal((await at.page.locator(`${PANEL} [role="alert"], ${PANEL} [role="status"]`).allInnerTexts()).join('').trim(), '');
    assert.equal(at.sheets[0].clientId, 'ios.apps.googleusercontent.com');
    at.next.sheet = (nonce) => ({ token: googleToken('both@example.test', 'ios.apps.googleusercontent.com', nonce) });
    await at.page.locator(GOOGLE).click();
    await at.dialogGone();
    await account(at, 'both@example.test');
    await at.press('Sign out');
    await at.page.locator('#account-email').waitFor();
    assert.equal(await at.forgotten(), 0);
    // The link of an email, as on Android.
    await at.press('Reset password');
    await fill(at.page, 'both@example.test');
    await submit(at.page);
    await at.says(/a password reset link will arrive/);
    await at.open(await follow(server));
    await at.page.locator('#account-confirm-password').waitFor();
    return [at];
  }],
];

if (args.includes('--off')) {
  browser = await chromium.launch();
  const at = await device(world());
  await new Promise((r) => setTimeout(r, 800));
  assert.equal(await at.page.locator(`${PANEL} form, ${PANEL} button[data-provider], [data-ui="AccountPanel.appleElsewhere"]`).count(), 0, 'without the settings no sign-in is offered');
  assert.deepEqual([at.errors, at.elsewhere], [[], []]);
  await browser.close(); files.close();
  console.log('without Supabase\'s settings the Android app offers no sign-in: ok');
  process.exit(0);
}

let failed = 0, ran = 0;
for (const [engine, platform] of [[chromium, 'android'], [webkit, 'ios']] as const) {
  const cases = CASES.filter(([name, on]) => on === platform && name.includes(only));
  if (!cases.length) continue;
  browser = await engine.launch();
  for (const [name, , run] of cases) {
    const from = Date.now();
    ran++;
    try {
      const devices = await run();
      for (const { errors, elsewhere } of devices) assert.deepEqual([errors, elsewhere], [[], []], 'no error of the page, and nothing asked of anybody else');
      console.log(`ok   ${name} (${((Date.now() - from) / 1000).toFixed(1)} s)`);
    } catch (error) {
      failed++;
      console.log(`FAIL ${name}: ${String(error).slice(0, 700)}`);
      const open = browser.contexts().flatMap((context) => context.pages());
      for (const page of open) console.log('     on the screen:', (await page.locator(PANEL).allInnerTexts().catch(() => [])).join(' ').replace(/\s+/g, ' ').slice(0, 400));
    }
    for (const context of browser.contexts()) await context.close();
  }
  await browser.close();
}
files.close();
assert.equal(failed, 0, `${failed} of ${ran} cases`);
console.log(`signing in in the apps: ${ran} cases ok`);
