#!/usr/bin/env node
// Writes a reply to a developer note: what was done about it. For the
// developers' bot, which reads the notes but cannot write to the database;
// the reply shows under the note on the app's Developer notes page.
//
//   node scripts/reply-dev-note.mjs <note id> <file with the reply | ->
//   node scripts/reply-dev-note.mjs --json <note id> <file>    (one JSON line out)
//
// It calls reply_dev_note (supabase/migrations/20261129000000_dev_note_replies.sql)
// through Supabase's REST API with the app's public key. The only secret is
// the token, read from the macOS Keychain (service cfop-dev-note-reply,
// account cube-coach); it is never taken from a file or the command line,
// and never printed. The Supabase URL and public key are the app's own
// settings: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
// from the environment, else from .env.local or .env in this repository, as
// Next.js reads them. Exit status: 0 saved, 1 refused or failed, 2 wrong use.
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const KEYCHAIN = { service: 'cfop-dev-note-reply', account: 'cube-coach' };
export const MAX_BODY = 4000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** `KEY=value` lines (comments, `export` and quotes allowed). */
export function parseEnvFile(text) {
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match || line.trimStart().startsWith('#')) continue;
    let value = match[2];
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, '');
    values[match[1]] = value;
  }
  return values;
}

/**
 * The app's Supabase URL and public key: the environment first, then .env.local, then .env.
 * @param {string} [root]
 * @param {Record<string, string | undefined>} [env]
 */
export async function supabaseConfig(root = ROOT, env = process.env) {
  const names = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'];
  const found = Object.fromEntries(names.map((name) => [name, env[name] || '']));
  for (const file of ['.env.local', '.env']) {
    if (names.every((name) => found[name])) break;
    const text = await readFile(join(root, file), 'utf8').catch(() => null);
    if (text === null) continue;
    const values = parseEnvFile(text);
    for (const name of names) found[name] ||= values[name] || '';
  }
  const missing = names.filter((name) => !found[name]);
  if (missing.length) throw new UsageError(`${missing.join(' and ')} not set (in the environment, or in ${join(root, '.env.local')})`);
  return { url: found.NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, ''), key: found.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY };
}

/** The token from the Keychain; its value never leaves this process. */
export function readToken(run = execFile) {
  return new Promise((resolve, reject) => {
    run('security', ['find-generic-password', '-s', KEYCHAIN.service, '-a', KEYCHAIN.account, '-w'], { encoding: 'utf8' }, (error, stdout) => {
      const token = typeof stdout === 'string' ? stdout.trim() : '';
      if (error || !token) reject(new UsageError(`no token in the Keychain (service ${KEYCHAIN.service}, account ${KEYCHAIN.account})`));
      else resolve(token);
    });
  });
}

export class UsageError extends Error {}

/** The reply as it will be saved (trailing spaces dropped), or why it cannot be. */
export function checkBody(text) {
  const body = text.replace(/\s+$/u, '');
  if (!/\S/u.test(body)) return { error: 'the reply is empty' };
  const length = [...body].length;
  if (length > MAX_BODY) return { error: `the reply is ${length} characters; at most ${MAX_BODY}` };
  return { body };
}

const HINTS = {
  PGRST202: 'The database has no reply_dev_note yet: apply supabase/migrations/20261129000000_dev_note_replies.sql.',
  PT403: `The token was refused: its hash is not in dev_reply_tokens, or the Keychain item (${KEYCHAIN.service}) holds another token.`,
  PT404: 'There is no note with this id.',
  PT429: 'Too many replies: at most 10 a minute, and 100 per note.',
  22023: `The reply is empty or longer than ${MAX_BODY} characters.`,
};

/**
 * Calls reply_dev_note. Resolves to `{ ok: true, replyId }` or
 * `{ ok: false, status, code, message, hint }`; never includes the token.
 */
export async function replyToNote({ url, key, token, noteId, body, fetcher = fetch, timeoutMs = 20000 }) {
  const headers = { apikey: key, 'Content-Type': 'application/json', Accept: 'application/json' };
  // A legacy anon key is a JWT and goes in Authorization too; a publishable key does not.
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  let response;
  try {
    response = await fetcher(`${url}/rest/v1/rpc/reply_dev_note`, {
      method: 'POST', headers, body: JSON.stringify({ p_token: token, p_note_id: noteId, p_body: body }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    return { ok: false, status: null, code: null, message: `could not reach Supabase (${error?.name ?? 'error'})`, hint: null };
  }
  const payload = await response.json().catch(() => null);
  if (response.ok && typeof payload === 'string' && UUID.test(payload)) return { ok: true, replyId: payload };
  const code = payload && typeof payload === 'object' && typeof payload.code === 'string' ? payload.code : null;
  const message = payload && typeof payload === 'object' && typeof payload.message === 'string' ? payload.message : `unexpected answer (HTTP ${response.status})`;
  return { ok: false, status: response.status, code, message, hint: (code && HINTS[code]) ?? null };
}

async function main(argv) {
  const json = argv.includes('--json');
  const args = argv.filter((arg) => arg !== '--json');
  const say = (result, text) => {
    if (json) console.log(JSON.stringify(result));
    else (result.ok ? console.log : console.error)(text);
  };
  try {
    if (args.length !== 2 || args.includes('--help') || args.includes('-h')) {
      throw new UsageError('usage: node scripts/reply-dev-note.mjs [--json] <note id> <file with the reply | ->');
    }
    const [noteId, file] = args;
    if (!UUID.test(noteId)) throw new UsageError(`not a note id: ${noteId}`);
    const text = file === '-' ? await readStdin() : await readFile(file, 'utf8').catch(() => { throw new UsageError(`cannot read ${file}`); });
    const { body, error } = checkBody(text);
    if (error) throw new UsageError(error);
    const config = await supabaseConfig();
    const token = await readToken();
    const result = await replyToNote({ ...config, token, noteId, body });
    if (result.ok) {
      say({ ok: true, noteId, replyId: result.replyId }, `Replied to note ${noteId} (reply ${result.replyId}).`);
      return 0;
    }
    const where = [result.status && `HTTP ${result.status}`, result.code].filter(Boolean).join(', ');
    say({ ok: false, noteId, ...result }, `Reply not saved: ${result.message}${where ? ` (${where})` : ''}${result.hint ? `\n${result.hint}` : ''}`);
    return 1;
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    say({ ok: false, status: null, code: 'usage', message: error.message, hint: null }, `Reply not saved: ${error.message}`);
    return 2;
  }
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

// Run as a command (also through a link), not when imported by scripts/verify-dev-note-replies.mts.
const invoked = (() => { try { return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (invoked) {
  process.exitCode = await main(process.argv.slice(2));
}
