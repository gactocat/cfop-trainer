// Run with Node 24: node --import ./scripts/register-src-alias.mjs scripts/verify-dev-note-replies.mts
// Replies to developer notes: the app's grouping and scripts/reply-dev-note.mjs
// with fixtures. Nothing here reads the Keychain or reaches Supabase.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { groupReplies, type DevNoteReply } from '@/lib/dev-mode/note-replies';

type Script = typeof import('./reply-dev-note.mjs');
const script = await import(new URL('./reply-dev-note.mjs', import.meta.url).href) as Script;
const { checkBody, KEYCHAIN, MAX_BODY, parseEnvFile, readToken, replyToNote, supabaseConfig, UsageError } = script;

const NOTE = '33333333-3333-4333-8333-333333333333';
const OTHER = '44444444-4444-4444-8444-444444444444';
const TOKEN = 'k'.repeat(43);

// The app shows each note's replies oldest first.
const reply = (id: string, note: string, at: string): DevNoteReply => ({ id, note_id: note, body: id, author: 'Cube Coach', created_at: at });
const grouped = groupReplies([reply('c', NOTE, '2026-11-29T03:00:00Z'), reply('a', NOTE, '2026-11-29T01:00:00Z'), reply('b', OTHER, '2026-11-29T02:00:00Z'), reply('d', NOTE, '2026-11-29T01:00:00Z')]);
assert.deepEqual(grouped[NOTE].map((r) => r.id), ['a', 'd', 'c']);
assert.deepEqual(grouped[OTHER].map((r) => r.id), ['b']);
assert.deepEqual(groupReplies([]), {});

// The app's settings, as Next.js reads them: the environment, then .env.local, then .env.
assert.deepEqual(parseEnvFile('# comment\nexport A=1\nB="two words"\nC=\'3\'\nD=4 # note\n  E = 5  \nnot a line'), { A: '1', B: 'two words', C: '3', D: '4', E: '5' });
const root = mkdtempSync(join(tmpdir(), 'reply-dev-note-'));
try {
  await assert.rejects(supabaseConfig(root, {}), UsageError);
  writeFileSync(join(root, '.env'), 'NEXT_PUBLIC_SUPABASE_URL=https://from-env-file.test/\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_env\n');
  assert.deepEqual(await supabaseConfig(root, {}), { url: 'https://from-env-file.test', key: 'sb_publishable_env' });
  writeFileSync(join(root, '.env.local'), 'NEXT_PUBLIC_SUPABASE_URL=https://from-env-local.test\n');
  assert.deepEqual(await supabaseConfig(root, {}), { url: 'https://from-env-local.test', key: 'sb_publishable_env' });
  assert.deepEqual(await supabaseConfig(root, { NEXT_PUBLIC_SUPABASE_URL: 'https://from-process.test', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_process' }),
    { url: 'https://from-process.test', key: 'sb_publishable_process' });
} finally {
  rmSync(root, { recursive: true, force: true });
}

// The token comes from the Keychain item, trimmed; a missing one says where it was looked for.
type Run = Parameters<typeof readToken>[0];
const asked: string[][] = [];
const keychain = (stdout: string, failed = false): Run => ((command: string, args: string[], _options: unknown, done: (error: Error | null, stdout: string) => void) => {
  asked.push([command, ...args]);
  done(failed ? new Error('exit 44') : null, stdout);
}) as unknown as Run;
assert.equal(await readToken(keychain(`${TOKEN}\n`)), TOKEN);
assert.deepEqual(asked[0], ['security', 'find-generic-password', '-s', KEYCHAIN.service, '-a', KEYCHAIN.account, '-w']);
await assert.rejects(readToken(keychain('', true)), (error: Error) => error instanceof UsageError && error.message.includes(KEYCHAIN.service));
await assert.rejects(readToken(keychain('  \n')), UsageError);

// The reply as saved: trailing spaces dropped, not empty, at most 4000 characters.
assert.deepEqual(checkBody('直しました\n\n'), { body: '直しました' });
assert.ok(checkBody(' \n\t').error);
assert.ok(checkBody('😀'.repeat(MAX_BODY + 1)).error);
assert.deepEqual(checkBody('😀'.repeat(MAX_BODY)), { body: '😀'.repeat(MAX_BODY) }, 'characters, not UTF-16 units');

// The call: the RPC with the public key; the token only in the body.
let sent: { url: string; init: RequestInit } | null = null;
const answer = (status: number, body: unknown): typeof fetch => (async (url: string | URL | Request, init?: RequestInit) => {
  sent = { url: String(url), init: init! };
  return Response.json(body, { status });
}) as typeof fetch;
const call = (fetcher: typeof fetch, key = 'sb_publishable_x') => replyToNote({ url: 'https://db.test', key, token: TOKEN, noteId: NOTE, body: 'Fixed', fetcher });
const replyId = '55555555-5555-4555-8555-555555555555';
assert.deepEqual(await call(answer(200, replyId)), { ok: true, replyId });
const request = sent as unknown as { url: string; init: RequestInit };
assert.equal(request.url, 'https://db.test/rest/v1/rpc/reply_dev_note');
assert.equal(request.init.method, 'POST');
const headers = new Headers(request.init.headers);
assert.equal(headers.get('apikey'), 'sb_publishable_x');
assert.equal(headers.get('Authorization'), null, 'a publishable key is not a bearer token');
assert.deepEqual(JSON.parse(String(request.init.body)), { p_token: TOKEN, p_note_id: NOTE, p_body: 'Fixed' });
await call(answer(200, replyId), 'eyJhbGciOiJIUzI1NiJ9.e30.x');
assert.equal(new Headers((sent as unknown as { init: RequestInit }).init.headers).get('Authorization'), 'Bearer eyJhbGciOiJIUzI1NiJ9.e30.x');

// Refusals are told apart, and the token never appears in what is reported.
for (const [status, body, code] of [
  [403, { code: 'PT403', message: 'Invalid token' }, 'PT403'],
  [404, { code: 'PT404', message: 'No such note' }, 'PT404'],
  [429, { code: 'PT429', message: 'Too many replies; try again in a minute' }, 'PT429'],
  [400, { code: '22023', message: 'Invalid reply' }, '22023'],
  [404, { code: 'PGRST202', message: 'Could not find the function public.reply_dev_note' }, 'PGRST202'],
] as const) {
  const result = await call(answer(status, body));
  assert.equal(result.ok, false);
  if (result.ok) continue;
  assert.equal(result.status, status);
  assert.equal(result.code, code);
  assert.equal(result.message, body.message);
  assert.ok(result.hint, `a hint for ${code}`);
  assert.ok(!JSON.stringify(result).includes(TOKEN));
}
const odd = await call(answer(500, 'not json'));
assert.equal(odd.ok, false);
const offline = await call((async () => { throw new DOMException('timed out', 'TimeoutError'); }) as typeof fetch);
assert.deepEqual(offline, { ok: false, status: null, code: null, message: 'could not reach Supabase (TimeoutError)', hint: null });

// The command: wrong use is refused before the Keychain is read (exit 2), as JSON with --json.
const run = (...args: string[]) => spawnSync(process.execPath, [new URL('./reply-dev-note.mjs', import.meta.url).pathname, ...args], { encoding: 'utf8' });
let out = run();
assert.equal(out.status, 2);
assert.match(out.stderr, /usage: node scripts\/reply-dev-note\.mjs/);
out = run('--json', 'not-an-id', 'reply.txt');
assert.equal(out.status, 2);
assert.deepEqual(JSON.parse(out.stdout), { ok: false, status: null, code: 'usage', message: 'not a note id: not-an-id', hint: null });
const empty = join(tmpdir(), `reply-dev-note-empty-${process.pid}.txt`);
writeFileSync(empty, '  \n');
try {
  out = run(NOTE, empty);
  assert.equal(out.status, 2);
  assert.match(out.stderr, /the reply is empty/);
} finally {
  rmSync(empty, { force: true });
}
out = run(NOTE, '/nonexistent/reply.txt');
assert.equal(out.status, 2);
assert.match(out.stderr, /cannot read/);

console.log('dev note replies: all checks passed');
