// Run with Node 24:
//   node --import ./scripts/register-src-alias.mjs scripts/verify-account-deletion.mts
// Only in-memory fixtures are used; no account is deleted.
import assert from 'node:assert/strict';
import { MESSAGES } from '@/i18n/messages';
const { createDeleteAccountHandler } = await import(new URL('../supabase/functions/delete-account/handler.ts', import.meta.url).href) as typeof import('../supabase/functions/delete-account/handler');

const userId = '11111111-1111-4111-8111-111111111111';
const otherId = '22222222-2222-4222-8222-222222222222';
let calls: { path: string; method: string }[] = [];
let authStatus = 200;
let passwordStatus = 200;
let deletionStatus = 200;
let returnedId = userId;
const handler = createDeleteAccountHandler({
  url: 'https://example.test', anonKey: 'public-test-key', serviceKey: 'private-test-key',
  fetcher: async (input, init) => {
    const path = String(input).replace('https://example.test/auth/v1/', '');
    calls.push({ path, method: init?.method ?? 'GET' });
    const headers = new Headers(init?.headers);
    if (path === 'user') {
      assert.equal(headers.get('Authorization'), 'Bearer user-token');
      return Response.json({ id: userId, email: 'fixture@example.test' }, { status: authStatus });
    }
    if (path.startsWith('token?')) {
      assert.deepEqual(JSON.parse(String(init?.body)), { email: 'fixture@example.test', password: 'test-password' });
      return Response.json({ user: { id: returnedId } }, { status: passwordStatus });
    }
    assert.equal(path, `admin/users/${userId}`);
    assert.equal(headers.get('Authorization'), 'Bearer private-test-key');
    assert.equal(init?.method, 'DELETE');
    assert.deepEqual(JSON.parse(String(init?.body)), { should_soft_delete: false });
    return Response.json({}, { status: deletionStatus });
  },
});
const request = (body: unknown = { confirm: true, password: 'test-password' }, headers: Record<string, string> = {}) => new Request('https://example.test/delete-account', {
  method: 'POST', headers: { Authorization: 'Bearer user-token', 'Content-Type': 'application/json', Origin: 'capacitor://localhost', ...headers }, body: JSON.stringify(body),
});
let response = await handler(request());
assert.equal(response.status, 204);
assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'capacitor://localhost');
assert.equal(response.headers.get('Cache-Control'), 'no-store');
assert.equal(calls.length, 3);
for (const [body, headers, status] of [
  [{ confirm: false, password: 'test-password' }, {}, 400],
  [{ confirm: true, password: 'test-password', userId: otherId }, {}, 400],
  [{ confirm: true, password: '' }, {}, 400],
  [{ confirm: true, password: 'x'.repeat(9000) }, {}, 413],
  [null, {}, 400],
  [{}, { Authorization: '' }, 401],
  [{}, { Origin: 'https://attacker.test' }, 403],
] as const) {
  calls = [];
  response = await handler(request(body, headers));
  assert.equal(response.status, status);
  assert.equal(calls.length, 0, 'invalid requests never reach Auth or admin APIs');
}
for (const [auth, password, id, deletion, status, count] of [
  [401, 200, userId, 200, 401, 1],
  [200, 400, userId, 200, 403, 2],
  [200, 429, userId, 200, 429, 2],
  [200, 200, otherId, 200, 403, 2],
  [200, 200, userId, 500, 503, 3],
] as const) {
  calls = []; authStatus = auth; passwordStatus = password; returnedId = id; deletionStatus = deletion;
  response = await handler(request());
  assert.equal(response.status, status);
  assert.equal(calls.length, count);
  assert.ok(!(await response.text()).includes('private-test-key'));
}
for (const origin of ['https://cfop.app', 'https://cfop-trainer-ten.vercel.app', 'capacitor://localhost']) {
  response = await handler(new Request('https://example.test/delete-account', { method: 'OPTIONS', headers: { Origin: origin } }));
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
}
response = await handler(new Request('https://example.test/delete-account', { method: 'OPTIONS', headers: { Origin: 'https://cfop.app.attacker.test' } }));
assert.equal(response.status, 403);
assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
assert.equal((await handler(new Request('https://example.test/delete-account'))).status, 405);

// Google and Apple accounts: a recent sign-in instead of the password, and
// Apple's tokens revoked with a client secret signed by the .p8 key.
const { privateKey: appleKey, publicKey: applePublic } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey('pkcs8', appleKey)).toString('base64')}\n-----END PRIVATE KEY-----`;
const nowSeconds = 1_800_000_000;
const jwt = (amr: unknown) => `e30.${Buffer.from(JSON.stringify({ sub: userId, amr })).toString('base64url')}.sig`;
let providers = ['apple'];
let appleCalls: { path: string; form: URLSearchParams }[] = [];
let appleStatus = 200;
calls = [];
const oauthHandler = createDeleteAccountHandler({
  url: 'https://example.test', anonKey: 'public-test-key', serviceKey: 'private-test-key', now: () => nowSeconds,
  apple: { teamId: 'TEAMID1234', keyId: 'KEYID12345', privateKey: pem, servicesId: 'app.cfop.signin', bundleId: 'com.gactocat.cfoptrainer' },
  fetcher: async (input, init) => {
    const target = String(input);
    if (target.startsWith('https://appleid.apple.com/auth/')) {
      const form = new URLSearchParams(String(init?.body));
      appleCalls.push({ path: target.slice('https://appleid.apple.com/auth/'.length), form });
      const [header, payload, signature] = form.get('client_secret')!.split('.');
      assert.deepEqual(JSON.parse(Buffer.from(header, 'base64url').toString()), { alg: 'ES256', kid: 'KEYID12345' });
      const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
      assert.equal(claims.iss, 'TEAMID1234');
      assert.equal(claims.sub, form.get('client_id'));
      assert.equal(claims.aud, 'https://appleid.apple.com');
      assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, applePublic, Buffer.from(signature, 'base64url'), new TextEncoder().encode(`${header}.${payload}`)));
      if (target.endsWith('/token')) return Response.json({ refresh_token: 'apple-refresh', access_token: 'apple-access' }, { status: appleStatus });
      return new Response(null, { status: appleStatus });
    }
    const path = target.replace('https://example.test/auth/v1/', '');
    calls.push({ path, method: init?.method ?? 'GET' });
    if (path === 'user') return Response.json({ id: userId, email: 'relay@privaterelay.appleid.com', app_metadata: { providers } });
    assert.equal(path, `admin/users/${userId}`);
    return Response.json({});
  },
});
const oauthRequest = (body: unknown, token: string) => new Request('https://example.test/delete-account', {
  method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Origin: 'https://cfop.app' }, body: JSON.stringify(body),
});
const fresh = jwt([{ method: 'oauth', timestamp: nowSeconds - 60 }]);
const stale = jwt([{ method: 'oauth', timestamp: nowSeconds - 3600 }]);
// The app's authorization code: exchanged, then revoked as the bundle ID's.
response = await oauthHandler(oauthRequest({ confirm: true, apple: { code: 'apple-code' } }, fresh));
assert.equal(response.status, 204);
assert.deepEqual(appleCalls.map((item) => [item.path, item.form.get('client_id')]), [['token', 'com.gactocat.cfoptrainer'], ['revoke', 'com.gactocat.cfoptrainer']]);
assert.equal(appleCalls[1].form.get('token'), 'apple-refresh');
assert.equal(appleCalls[1].form.get('token_type_hint'), 'refresh_token');
assert.deepEqual(calls.map((item) => item.path), ['user', `admin/users/${userId}`]);
// The web's refresh token: revoked as the Services ID's.
appleCalls = []; calls = [];
response = await oauthHandler(oauthRequest({ confirm: true, apple: { refreshToken: 'web-refresh' } }, fresh));
assert.equal(response.status, 204);
assert.deepEqual(appleCalls.map((item) => [item.path, item.form.get('client_id'), item.form.get('token')]), [['revoke', 'app.cfop.signin', 'web-refresh']]);
// Apple failing does not keep the account.
appleCalls = []; calls = []; appleStatus = 400;
response = await oauthHandler(oauthRequest({ confirm: true, apple: { accessToken: 'web-access' } }, fresh));
assert.equal(response.status, 204);
assert.equal(calls.at(-1)?.method, 'DELETE');
appleStatus = 200;
for (const [body, token, status, reason] of [
  [{ confirm: true, apple: { code: 'apple-code' } }, stale, 403, 'a sign-in an hour ago'],
  [{ confirm: true, apple: { code: 'apple-code' } }, jwt([]), 403, 'no sign-in time'],
  [{ confirm: true }, fresh, 403, 'an Apple account without its token'],
  [{ confirm: true, apple: { code: 'a', refreshToken: 'b' } }, fresh, 400, 'two tokens'],
  [{ confirm: true, apple: { code: 1 } }, fresh, 400, 'a token that is not a string'],
] as const) {
  appleCalls = []; calls = [];
  response = await oauthHandler(oauthRequest(body, token));
  assert.equal(response.status, status, reason);
  assert.ok(!calls.some((item) => item.method === 'DELETE'), reason);
  assert.equal(appleCalls.length, 0, reason);
}
// A Google account: a recent sign-in is enough, and Apple is never called.
providers = ['google'];
appleCalls = []; calls = [];
response = await oauthHandler(oauthRequest({ confirm: true }, fresh));
assert.equal(response.status, 204);
assert.equal(appleCalls.length, 0);
response = await oauthHandler(oauthRequest({ confirm: true }, stale));
assert.equal(response.status, 403);
assert.equal((await response.json()).code, 'reauthentication_required');
// The support page leads to the buttons by the names they have, and tells of both confirmations.
for (const [locale, words] of Object.entries(MESSAGES)) {
  for (const key of ['landing.group.settings', 'account.title', 'account.delete', 'account.deleteConfirm'] as const) {
    assert.ok(words['support.delete.body'].includes(words[key]), `${locale}: the support page does not name "${words[key]}"`);
  }
  for (const provider of ['Google', 'Apple']) assert.ok(words['support.delete.body'].includes(provider), `${locale}: the support page does not tell of ${provider}`);
}
// The page for it (/delete-account) names the same buttons by their own words, in every language.
for (const [locale, words] of Object.entries(MESSAGES)) {
  for (const [step, name] of [['step.settings', 'settings'], ['step.settings', 'account'], ['step.delete', 'delete'], ['step.final', 'confirm'], ['help.body', 'reset'], ['help.body', 'email']] as const) {
    assert.ok(words[`deleteAccount.${step}`].includes(`{${name}}`), `${locale}: deleteAccount.${step} does not name {${name}}`);
  }
  for (const provider of ['Google', 'Apple']) assert.ok(words['deleteAccount.step.confirm'].includes(provider), `${locale}: the page for deleting an account does not tell of ${provider}`);
  assert.ok(words['privacy.intro'].includes('{date}'), `${locale}: the policy's first line has no {date}`);
}
console.log('Verified deletion authentication, password checks, account isolation, CORS, limits and failure handling.');
console.log('Verified Google and Apple deletion: recent sign-in, Apple token revocation and its client secret.');
