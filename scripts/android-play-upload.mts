// A bundle of our own to Google Play's internal test, with no key file: this
// job's GitHub token is exchanged for one of Google's, good for ten minutes
// (docs/android.md, To Google Play). Run by the workflows alone:
//   node scripts/android-play-upload.mts look
//   node scripts/android-play-upload.mts upload <bundle.aab> <versionCode> <its SHA-256>   (RELEASE_NOTES: what is new, in English)
//
// `look` opens an edit, reads the tracks, puts the internal test's release in
// its place again to see whether we may, and throws the edit away. Nothing in
// an edit is there for anybody until it is committed.
//
// The track is a constant. No argument, variable or answer leads to another,
// and before the edit is committed every other track must read as it did.
// Tokens are in this process's memory alone, and hidden in the log besides.
//
// https://developers.google.com/android-publisher/edits
// https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const PACKAGE = 'com.gactocat.cfoptrainer';
const TRACK = 'internal';
const API = 'https://androidpublisher.googleapis.com';
const APP = `androidpublisher/v3/applications/${PACKAGE}/edits`;
/** Google Play's own limit for one language. */
const NOTES_LIMIT = 500;

interface Release { name?: string; versionCodes?: string[]; status?: string; releaseNotes?: { language: string; text: string }[] }
interface Track { track: string; releases?: Release[] }
interface Bundle { versionCode: number; sha256: string }
export interface Outside {
  env: Record<string, string | undefined>;
  fetch: typeof fetch;
  log: (line: string) => void;
  /** For the run's own page. */
  summary: (text: string) => void;
}

/** What an answer says went wrong; never what was asked, as that has the token. */
class Refused extends Error {
  readonly reasons: string[];
  constructor(what: string, status: number, body: unknown) {
    const { error, error_description: described } = (body ?? {}) as { error?: string | { message?: string; status?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] }; error_description?: string };
    const said = typeof error === 'object' ? error : { message: [error, described].filter(Boolean).join(': ') };
    super(`${what}: ${status} ${said.message || 'without a word'}`);
    this.reasons = [...said.errors ?? [], ...said.details ?? []].flatMap(({ reason }) => reason ?? []);
  }
  /** An app never published takes drafts alone. Google does not document it; the reason is what its answers say. */
  get draftOnly() { return this.reasons.includes('rolloutNotPermittedOnDraftApp') || /\bdraft app\b/i.test(this.message); }
}

async function ask<T>({ fetch }: Outside, what: string, url: string, init: RequestInit & { minutes?: number } = {}): Promise<T> {
  const { minutes = 1, ...rest } = init;
  const answer = await fetch(url, { ...rest, redirect: 'error', signal: AbortSignal.timeout(minutes * 60_000) });
  const body: unknown = await answer.json().catch(() => null);
  if (!answer.ok) throw new Refused(what, answer.status, body);
  return body as T;
}
const json = (value: unknown, headers: Record<string, string> = {}): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(value) });

/** GitHub's word for this job, exchanged at Google for ten minutes as the service account. */
async function signIn(outside: Outside): Promise<string> {
  const { env, log } = outside;
  const need = (name: string) => env[name] || assert.fail(`${name} is not set (docs/android.md, To Google Play)`);
  const hidden = (token: string | undefined, what: string) => { assert.ok(token, `${what} gave no token`); log(`::add-mask::${token}`); return token; };
  const provider = need('GOOGLE_PLAY_PROVIDER'), account = need('GOOGLE_PLAY_SERVICE_ACCOUNT');
  assert.match(provider, /^projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/, 'GOOGLE_PLAY_PROVIDER is no provider\'s name');
  assert.match(account, /^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/, 'GOOGLE_PLAY_SERVICE_ACCOUNT is no service account\'s address');
  const github = await ask<{ value?: string }>(outside, 'GitHub\'s token', `${need('ACTIONS_ID_TOKEN_REQUEST_URL')}&audience=${encodeURIComponent(`https://iam.googleapis.com/${provider}`)}`,
    { headers: { authorization: `Bearer ${need('ACTIONS_ID_TOKEN_REQUEST_TOKEN')}` } });
  const federated = await ask<{ access_token?: string }>(outside, 'Google\'s exchange of it', 'https://sts.googleapis.com/v1/token', json({
    grantType: 'urn:ietf:params:oauth:grant-type:token-exchange', audience: `//iam.googleapis.com/${provider}`, scope: 'https://www.googleapis.com/auth/cloud-platform',
    requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token', subjectTokenType: 'urn:ietf:params:oauth:token-type:jwt', subjectToken: hidden(github.value, 'GitHub'),
  }));
  const own = await ask<{ accessToken?: string }>(outside, 'the service account\'s token', `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${account}:generateAccessToken`,
    json({ scope: ['https://www.googleapis.com/auth/androidpublisher'], lifetime: '600s' }, { authorization: `Bearer ${hidden(federated.access_token, 'Google')}` }));
  return hidden(own.accessToken, 'The service account');
}

const told = ({ track, releases = [] }: Track) => `${track}: ${releases.map(({ name, status, versionCodes = [] }) => `${name ?? 'no name'} (${versionCodes.join(', ') || 'no version'}, ${status})`).join('; ') || 'empty'}`;
/** The same whatever order they come in. */
const others = (tracks: Track[]) => tracks.filter(({ track }) => track !== TRACK).sort((a, b) => a.track.localeCompare(b.track));

export async function run(args: string[], outside: Outside): Promise<void> {
  const { env, log, summary } = outside;
  const [task, ...rest] = args;
  // Everything that can be wrong here is looked at before Google is asked for anything.
  let bundle: { bytes: Buffer<ArrayBuffer>; name: string; code: string; sha256: string; notes: string } | null = null;
  if (task === 'upload') {
    const [path, code, sha256] = rest;
    // An internal test's alone: a release for others is named -release and stops here.
    const name = /^[1-9]\d*$/.test(code ?? '') ? path?.match(/(?:^|\/)cfop-trainer-(\d+(?:\.\d+){1,2}-internal\.(\d+))\.aab$/) : null;
    assert.ok(name && name[2] === code, 'the bundle of an internal test, its number in its name');
    const bytes = readFileSync(path), notes = (env.RELEASE_NOTES ?? '').trim();
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, 'the bundle is not the one that was checked');
    assert.ok(notes && [...notes].length <= NOTES_LIMIT, `release notes of 1 to ${NOTES_LIMIT} characters, not ${[...notes].length}`);
    bundle = { bytes, name: name[1], code, sha256, notes };
  } else assert.ok(task === 'look' && !rest.length, 'look, or upload <bundle> <versionCode> <SHA-256>');

  const authorization = `Bearer ${await signIn(outside)}`;
  const play = <T,>(what: string, path: string, init: RequestInit & { minutes?: number } = {}) =>
    ask<T>(outside, what, `${API}/${path}`, { ...init, headers: { ...init.headers as Record<string, string> | undefined, authorization } });
  const open = async () => `${APP}/${(await play<{ id: string }>('opening an edit', APP, json({}))).id}`;
  const tracksOf = async (edit: string) => (await play<{ tracks?: Track[] }>('reading the tracks', `${edit}/tracks`)).tracks ?? [];
  const drop = (edit: string) => play('throwing the edit away', edit, { method: 'DELETE' }).then(() => log('The edit is thrown away.'), (error: Error) => log(`The edit was not thrown away (${error.message}); uncommitted, it changes nothing.`));
  /** The internal test's releases as given, and what Google Play says of the edit then. */
  const put = async (edit: string, releases: Release[]) => {
    await play('giving the internal test its release', `${edit}/tracks/${TRACK}`, { ...json({ track: TRACK, releases }), method: 'PUT' });
    await play('Google Play\'s look at the edit', `${edit}:validate`, { method: 'POST' });
  };

  const edit = await open();
  let committed = false, draft = false;
  try {
    const before = await tracksOf(edit);
    for (const track of before) log(`  ${told(track)}`);
    const internal = before.find(({ track }) => track === TRACK);
    assert.ok(internal, `Google Play names no track "${TRACK}", only ${before.map(({ track }) => track).join(', ') || 'none'}: nothing is done`);

    if (!bundle) {
      if (!internal.releases?.length) log('The internal test has no release to put in its place again.');
      else {
        try { await put(edit, internal.releases); log('We may release to the internal test, as far as Google Play tells before a commit.'); }
        catch (error) {
          if (!(error instanceof Refused) || !error.draftOnly) throw error;
          log(`::warning::Google Play takes a draft alone while the app was never published: an upload will need one press in Play Console. (${error.message})`);
        }
      }
      return;
    }

    const newest = Math.max(0, ...before.flatMap(({ releases = [] }) => releases.flatMap(({ versionCodes = [] }) => versionCodes.map(Number))));
    assert.ok(Number(bundle.code) > newest, `${bundle.code} is not above ${newest}, which Google Play has`);
    const got = await play<Bundle>('uploading the bundle', `upload/${edit}/bundles?uploadType=media`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: bundle.bytes, minutes: 5 });
    assert.deepEqual([String(got.versionCode), got.sha256?.toLowerCase()], [bundle.code, bundle.sha256], 'Google Play has another bundle than was sent');
    log(`${bundle.code} is uploaded.`);

    const send = async (status: 'completed' | 'draft') => {
      assert.ok(bundle);
      await put(edit, [{ name: bundle.name, versionCodes: [bundle.code], status, releaseNotes: [{ language: 'en-US', text: bundle.notes }] }]);
      assert.deepEqual(others(await tracksOf(edit)), others(before), 'another track than the internal test would change');
      // Not the default, which takes back what is being reviewed.
      await play('committing the edit', `${edit}:commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW`, { method: 'POST' });
      committed = true;
    };
    // A refusal has no effect, and the edit goes on.
    await send('completed').catch((error: unknown) => {
      if (!(error instanceof Refused) || !error.draftOnly) throw error;
      draft = true;
      return send('draft');
    });
  } finally { if (!committed) await drop(edit); }

  // As Google Play has it now, from an edit of its own.
  const after = await open();
  try {
    const now = (await tracksOf(after)).find(({ track }) => track === TRACK);
    log(now ? told(now) : 'no internal test');
    assert.ok(now?.releases?.some(({ status, versionCodes }) => status === (draft ? 'draft' : 'completed') && versionCodes?.includes(bundle.code)), `${bundle.code} was committed, but the internal test does not show it: look in Play Console`);
  } finally { await drop(after); }
  if (draft) log(`::warning::${bundle.code} is a draft: Google Play lets an app never published have no more. Publish it in Play Console, Internal testing.`);
  summary(draft ? `**${bundle.code}** is in Google Play as a **draft** of the internal test. One press in Play Console publishes it.` : `**${bundle.code}** is in Google Play's internal test.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run(process.argv.slice(2), {
    env: process.env, fetch, log: console.log,
    summary: (text) => { if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`); },
  }).catch((error: Error) => { console.error(`::error::${error.message.split('\n')[0]}`); process.exit(1); });
}
