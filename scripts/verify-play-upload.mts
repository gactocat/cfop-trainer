// Run with Node 24:
//   node --import ./scripts/register-src-alias.mjs scripts/verify-play-upload.mts
//
// The upload to Google Play's internal test (android-play-upload.mts) against
// a stand-in for GitHub and Google, which nothing here reaches: what it asks,
// in which order, that it can touch no other track, that a look leaves nothing
// behind, what it does when Google Play says no, and that a token is in no
// line of the log but the one that hides it. And the workflows around it: who
// may have a token, and when.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from './android-play-upload.mts';

const folder = mkdtempSync(join(tmpdir(), 'play-upload-'));
const file = join(folder, 'cfop-trainer-1.0-internal.901.aab');
writeFileSync(file, 'a bundle');
const sha256 = createHash('sha256').update('a bundle').digest('hex');
const UPLOAD = ['upload', file, '901', sha256];
const PROVIDER = 'projects/939541951899/locations/global/workloadIdentityPools/github/providers/cfop-trainer';
const ACCOUNT = 'play-internal@some-project.iam.gserviceaccount.com';
const TOKENS = ['asks-github', 'githubs-token', 'exchanged-token', 'accounts-token'];
const ENV = { GOOGLE_PLAY_PROVIDER: PROVIDER, GOOGLE_PLAY_SERVICE_ACCOUNT: ACCOUNT, ACTIONS_ID_TOKEN_REQUEST_URL: 'https://github.test/token?api-version=2.0', ACTIONS_ID_TOKEN_REQUEST_TOKEN: TOKENS[0], RELEASE_NOTES: 'The first result comes faster.' };
const APP = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/com.gactocat.cfoptrainer/edits';

type Release = { status: string; versionCodes?: string[]; [more: string]: unknown };
type Tracks = Record<string, Release[]>;
interface Case { args?: string[]; env?: Record<string, string>; tracks?: Tracks; refuse?: (request: string, body: string) => [status: number, body: unknown] | undefined; meddle?: boolean; code?: number }
const DRAFT_APP = { error: { code: 400, message: 'Only releases with status draft may be created on draft app.', errors: [{ reason: 'rolloutNotPermittedOnDraftApp' }] } };
const TRACKS: Tracks = { production: [], alpha: [{ status: 'draft', versionCodes: ['701'] }], internal: [{ name: '801', status: 'completed', versionCodes: ['801'] }] };

async function play({ args = UPLOAD, env = {}, tracks = TRACKS, refuse, meddle, code = 901 }: Case) {
  let live = structuredClone(tracks);
  const edits = new Map<string, Tracks>();
  const asked: string[] = [], log: string[] = [], summary: string[] = [];
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const stand = async (input: Parameters<typeof fetch>[0], init: RequestInit = {}) => {
    const url = String(input), method = init.method ?? 'GET', body = init.body instanceof Uint8Array ? Buffer.from(init.body).toString() : String(init.body ?? '');
    const request = `${method} ${url}`, bearer = new Headers(init.headers).get('authorization');
    asked.push(request);
    for (const token of TOKENS) assert.ok(!url.includes(token), 'a token in an address');
    const no = refuse?.(request, body);
    if (no) return answer(no[1], no[0]);
    if (url.startsWith('https://github.test/')) {
      assert.equal(bearer, `Bearer ${TOKENS[0]}`);
      assert.equal(new URL(url).searchParams.get('audience'), `https://iam.googleapis.com/${PROVIDER}`);
      return answer({ value: TOKENS[1] });
    }
    if (url === 'https://sts.googleapis.com/v1/token') {
      const { subjectToken, audience } = JSON.parse(body) as Record<string, string>;
      assert.deepEqual([bearer, subjectToken, audience], [null, TOKENS[1], `//iam.googleapis.com/${PROVIDER}`]);
      return answer({ access_token: TOKENS[2] });
    }
    if (url === `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${ACCOUNT}:generateAccessToken`) {
      assert.equal(bearer, `Bearer ${TOKENS[2]}`);
      assert.deepEqual(JSON.parse(body), { scope: ['https://www.googleapis.com/auth/androidpublisher'], lifetime: '600s' });
      return answer({ accessToken: TOKENS[3] });
    }
    assert.equal(bearer, `Bearer ${TOKENS[3]}`, request);
    if (request === `POST ${APP}`) { const id = `edit${edits.size + 1}`; edits.set(id, structuredClone(live)); return answer({ id }); }
    const [, id, rest] = /\/edits\/(\w+)(.*)$/.exec(url)!;
    const edit = edits.get(id) ?? assert.fail(`${request}: this edit is gone`);
    if (request === `DELETE ${APP}/${id}`) { edits.delete(id); return answer({}); }
    if (request === `GET ${APP}/${id}/tracks`) return answer({ tracks: Object.entries(edit).map(([track, releases]) => ({ track, ...(releases.length ? { releases } : {}) })) });
    if (request === `PUT ${APP}/${id}/tracks/internal`) {
      edit.internal = (JSON.parse(body) as { releases: Release[] }).releases;
      if (meddle) edit.production = [{ status: 'completed', versionCodes: ['901'] }];
      return answer({});
    }
    if (request === `POST ${APP}/${id}:validate`) return answer({ id });
    if (request === `POST ${APP}/${id}:commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW`) { live = edit; edits.delete(id); return answer({ id }); }
    if (request === `POST https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/com.gactocat.cfoptrainer/edits/${id}/bundles?uploadType=media`) return answer({ versionCode: code, sha256: createHash('sha256').update(body).digest('hex') });
    void rest;
    return assert.fail(`nothing answers ${request}`);
  };
  const failed = await run(args, { env: { ...ENV, ...env }, fetch: stand as typeof fetch, log: (line) => { log.push(line); }, summary: (text) => { summary.push(text); } }).then(() => null, (error: Error) => error.message);
  for (const line of [...log, ...summary, failed ?? '']) for (const token of TOKENS) assert.ok(!line.includes(token) || line === `::add-mask::${token}`, `a token in the log: ${line}`);
  assert.equal(edits.size, 0, 'an edit is left open');
  return { live, asked, log: log.join('\n'), summary: summary.join('\n'), failed, sent: asked.filter((request) => !request.startsWith('GET') && request.includes('androidpublisher.googleapis')) };
}
const untouched = (live: Tracks, what: string) => assert.deepEqual(live, TRACKS, `${what}: Google Play is as it was`);

// Published: the internal test has the new one alone, with its notes, and nothing else moved.
let one = await play({});
assert.equal(one.failed, null);
assert.deepEqual(one.live, { ...TRACKS, internal: [{ name: '1.0-internal.901', versionCodes: ['901'], status: 'completed', releaseNotes: [{ language: 'en-US', text: ENV.RELEASE_NOTES }] }] });
assert.equal(one.sent.filter((request) => request.includes(':commit')).length, 1);
assert.doesNotMatch(one.log, /::warning::/);
for (const token of TOKENS.slice(1)) assert.ok(one.log.includes(`::add-mask::${token}`), 'a token is not hidden');

// A look leaves nothing behind, and commits and uploads nothing.
one = await play({ args: ['look'] });
assert.equal(one.failed, null);
untouched(one.live, 'a look');
assert.ok(one.sent.every((request) => !/:commit|\/upload\//.test(request)), 'a look commits or uploads');
assert.match(one.log, /internal: 801 \(801, completed\)[\s\S]*We may release[\s\S]*thrown away/);
one = await play({ args: ['look'], tracks: { internal: [] } });
assert.equal(one.failed, null);

// An app never published: a draft, and it says that a press is left. Wherever Google Play says so.
for (const where of ['/tracks/internal', ':validate', ':commit']) {
  let status = '';
  one = await play({ refuse: (request, body) => {
    if (request.startsWith('PUT')) status = (JSON.parse(body) as { releases: Release[] }).releases[0].status;
    return request.includes(where) && !request.startsWith('GET') && status === 'completed' ? [400, DRAFT_APP] : undefined;
  } });
  assert.equal(one.failed, null, where);
  assert.equal(one.live.internal[0].status, 'draft', where);
  assert.match(one.log, /::warning::901 is a draft/);
  assert.match(one.summary, /One press/);
}
one = await play({ args: ['look'], refuse: (request) => request.includes(':validate') ? [400, DRAFT_APP] : undefined });
assert.equal(one.failed, null);
assert.match(one.log, /::warning::Google Play takes a draft alone/);

// Anything else stops it, with Google Play as it was and the edit thrown away.
const stops: [what: string, how: Case, says: RegExp][] = [
  ['another track would change', { meddle: true }, /another track/],
  ['no internal test', { tracks: { production: [], qa: [] } }, /names no track "internal", only production, qa/],
  ['a number Google Play has', { tracks: { ...TRACKS, internal: [{ status: 'completed', versionCodes: ['901'] }] } }, /901 is not above 901/],
  ['another bundle came there', { code: 902 }, /another bundle/],
  ['something is being reviewed', { refuse: (request) => request.includes(':commit') ? [400, { error: { message: 'You already have changes in review.', errors: [{ reason: 'CHANGES_ALREADY_IN_REVIEW' }] } }] : undefined }, /committing the edit: 400 You already have/],
  ['not permitted', { refuse: (request) => request === `POST ${APP}` ? [403, { error: { message: 'The caller does not have permission' } }] : undefined }, /opening an edit: 403 The caller/],
  ['Google does not know the job', { refuse: (request) => request.includes('sts.') ? [400, { error: 'unauthorized_client', error_description: 'The given credential is rejected by the attribute condition.' }] : undefined }, /exchange of it: 400 unauthorized_client: The given/],
  ['an answer that is no JSON', { refuse: (request) => request.includes('/bundles') ? [502, undefined] : undefined }, /uploading the bundle: 502/],
];
for (const [what, how, says] of stops) {
  one = await play(how);
  assert.match(one.failed ?? 'it went through', says, what);
  assert.deepEqual(one.live, how.tracks ?? TRACKS, `${what}: Google Play is as it was`);
}

// What is wrong from the start is said before anybody is asked for anything. No argument leads to another track.
// A release for the closed test has a name of its own, and is not taken.
const release = join(folder, 'cfop-trainer-1.0-release.901.aab');
writeFileSync(release, 'a bundle');
for (const [args, env] of [
  [['upload', file, '902', sha256], {}], [['upload', release, '901', sha256], {}], [['upload', file, '901', sha256.replace(/^./, 'x')], {}], [UPLOAD, { RELEASE_NOTES: ' ' }], [UPLOAD, { RELEASE_NOTES: 'x'.repeat(501) }],
  [['look', 'production'], {}], [['upload', '--track=production'], {}], [[], {}], [UPLOAD, { GOOGLE_PLAY_PROVIDER: '' }], [UPLOAD, { GOOGLE_PLAY_SERVICE_ACCOUNT: 'someone@example.test' }],
] as [string[], Record<string, string>][]) {
  one = await play({ args, env });
  assert.ok(one.failed, `${args.join(' ')} went through`);
  assert.deepEqual(one.asked, [], args.join(' '));
}
rmSync(folder, { recursive: true });

// The workflows: a token for the two jobs alone that call the script, by hand, in the environment Google knows.
const WORKFLOWS = '.github/workflows';
/** A workflow's jobs, each with its own lines. */
const jobsOf = (text: string) => new Map(text.slice(text.search(/^jobs:$/m)).split(/^ {2}(?=[\w-]+:$)/m).slice(1).map((job) => [/^[\w-]+/.exec(job)![0], job]));
const holders: string[] = [];
for (const name of readdirSync(WORKFLOWS)) {
  const text = readFileSync(join(WORKFLOWS, name), 'utf8').replace(/^\s*#.*$/gm, '');
  assert.doesNotMatch(text, /pull_request_target|write-all/, name);
  assert.doesNotMatch(text.slice(0, text.search(/^jobs:$/m)), /id-token/, `${name}: a token for every job`);
  for (const [job, lines] of jobsOf(text)) {
    if (!/id-token|android-play-upload/.test(lines)) continue;
    holders.push(`${name}: ${job}`);
    assert.match(lines, /^ {4}permissions: \{ contents: read, id-token: write \}$/m, `${name}: ${job}`);
    assert.match(lines, /^ {4}environment: google-play-upload$/m, `${name}: ${job}`);
    assert.match(lines, /^ {4}concurrency: \{ group: google-play, cancel-in-progress: false \}$/m, `${name}: ${job}: one edit at a time`);
    assert.doesNotMatch(lines, /secrets\.|npm |npx |upload-artifact|actions\/cache/, `${name}: ${job}: nothing else beside the token`);
    for (const [, used] of lines.matchAll(/uses: (\S+)/g)) assert.match(used, /^actions\/[\w-]+@[0-9a-f]{40}$/, `${name}: ${job}: ${used} is not named by its commit`);
    // What a person gives comes as a variable, never as a part of a command.
    for (const [, command] of lines.matchAll(/run: (.*)$/gm)) assert.doesNotMatch(command, /\$\{\{/, `${name}: ${job}`);
  }
}
assert.deepEqual(holders.sort(), ['android-internal.yml: upload', 'android-play-look.yml: look']);
const internal = readFileSync(join(WORKFLOWS, 'android-internal.yml'), 'utf8'), upload = jobsOf(internal).get('upload')!;
assert.match(upload, /^ {4}needs: \[bundle, try\]$/m);
assert.match(upload, /^ {4}if: \$\{\{ inputs\.upload && !inputs\.again && !inputs\.release \}\}$/m, 'a release is uploaded by no job');
assert.doesNotMatch(upload, /run-id|always\(\)|cancelled\(\)|continue-on-error/, 'only what this run has built and checked');
assert.match(internal, /^on:\n {2}workflow_dispatch:\n/m);
assert.doesNotMatch(internal, /^ {2}(?:push|schedule|pull_request|workflow_call|repository_dispatch)\b/m);
assert.match(jobsOf(readFileSync(join(WORKFLOWS, 'android-play-look.yml'), 'utf8')).get('look')!, /^ {4}if: \$\{\{ github\.event_name == 'workflow_dispatch' \}\}$/m);
console.log('ok: the upload reaches the internal test alone, and no token the log');
