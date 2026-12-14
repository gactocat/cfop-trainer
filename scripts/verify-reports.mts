// Run with Node 24: node --import ./scripts/register-src-alias.mjs scripts/verify-reports.mts
// The /api/reports handler against a fake Supabase, a fake GitHub
// (scripts/fakes/github-reports.mts) and a fake webhook.
import assert from 'node:assert/strict';
import { createReportsHandler, REPLY_MAX, type FeatureDetail, type FeatureSummary, type ReportDay, type ReportReplyWebhookBody, type ReportSummary } from '@/lib/reports/reports-handler';
import type * as Fake from './fakes/github-reports.mts';

// Loaded by its URL, as Node runs it (the type checker allows only types from a .mts path).
const { fakeGitHub, SAMPLE_REPORTS } = await import(new URL('./fakes/github-reports.mts', import.meta.url).href) as typeof Fake;

const REPO = 'gactocat/cfop-reports';
let developer = true;
let authStatus = 200;
let webhookStatus = 200;
let webhookThrows = false;
let hooks: { body: ReportReplyWebhookBody; raw: string }[] = [];
let github = fakeGitHub(REPO, 'gh-token', SAMPLE_REPORTS);

const fetcher: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (url.origin === 'https://db.test') {
    assert.equal(request.headers.get('apikey'), 'public-key');
    if (request.headers.get('Authorization') !== 'Bearer user-token') return Response.json({}, { status: 401 });
    if (url.pathname === '/auth/v1/user') return Response.json({ id: 'user-1' }, { status: authStatus });
    if (url.pathname === '/rest/v1/rpc/is_developer') return Response.json(developer);
    throw new Error(`unexpected ${url}`);
  }
  if (url.origin === 'https://gh.test') return github.handle(request);
  if (url.origin === 'https://hook.test') {
    if (webhookThrows) throw new DOMException('timed out', 'TimeoutError');
    const raw = await request.text();
    hooks.push({ body: JSON.parse(raw), raw });
    return new Response('ok', { status: webhookStatus });
  }
  throw new Error(`unexpected ${url}`);
};

const options = {
  supabaseUrl: 'https://db.test/', supabaseKey: 'public-key', githubToken: 'gh-token', githubApi: 'https://gh.test',
  webhookUrl: 'https://hook.test/run', fetcher, now: () => new Date('2026-12-15T09:30:00.123Z'),
};
const get = (query = '', token = 'user-token') => new Request(`https://cfop.app/api/reports${query}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
const post = (body: unknown, token = 'user-token') => new Request('https://cfop.app/api/reports', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});
const reset = () => {
  developer = true; authStatus = 200; webhookStatus = 200; webhookThrows = false; hooks = [];
  github = fakeGitHub(REPO, 'gh-token', SAMPLE_REPORTS);
};
const silently = async <T,>(run: () => Promise<T>) => {
  const error = console.error;
  console.error = () => {};
  try { return await run(); } finally { console.error = error; }
};

let handler = createReportsHandler(options);

// Guests, other accounts and a bad token are refused before GitHub is asked.
assert.equal((await handler(get('', ''))).status, 401);
assert.equal((await handler(post({}, ''))).status, 401);
authStatus = 401;
assert.equal((await handler(get())).status, 401);
authStatus = 200;
developer = false;
assert.equal((await handler(get())).status, 403);
assert.equal((await handler(get('?date=2026-12-14'))).status, 403);
assert.equal((await handler(get('?features=1'))).status, 403);
assert.equal((await handler(get('?feature=stats-page'))).status, 403);
assert.equal((await handler(post({ target_id: '2026-12-14-p1', body: 'x' }))).status, 403);
assert.deepEqual(github.log, []);
assert.equal(github.files.size, Object.keys(SAMPLE_REPORTS).length);
reset();
assert.equal((await createReportsHandler({ ...options, supabaseUrl: undefined })(get())).status, 503);

// Without the token: not set up yet, after the same check.
const unset = createReportsHandler({ ...options, githubToken: undefined });
assert.deepEqual(await (await unset(get())).json(), { ok: true, configured: false });
assert.deepEqual(await (await unset(post({ target_id: '2026-12-14-p1', body: 'x' }))).json(), { ok: true, configured: false });
assert.deepEqual(await (await unset(get('?features=1'))).json(), { ok: true, configured: false });
developer = false;
assert.equal((await unset(get())).status, 403);
reset();

// The list: newest first, with each day's summary; nothing of GitHub's in it.
let response = await handler(get());
assert.equal(response.status, 200);
assert.equal(response.headers.get('Cache-Control'), 'no-store');
const listed = await response.json() as { reports: ReportSummary[] };
assert.deepEqual(listed.reports.map((report) => report.date), ['2026-12-14', '2026-12-13']);
assert.match(listed.reports[0].summary, /^Full Solve sessions grew/);
assert.doesNotMatch(JSON.stringify(listed), /gh-token|gh\.test|api\.github\.com|cfop-reports/);

// One day: its proposals with their replies, the HTML, and the days around it.
response = await handler(get('?date=2026-12-14'));
const { report } = await response.json() as { report: ReportDay };
assert.equal(report.date, '2026-12-14');
assert.equal(report.previous, '2026-12-13');
assert.equal(report.next, null);
assert.match(report.html ?? '', /Report for 2026-12-14/);
assert.deepEqual(report.proposals.map((proposal) => [proposal.id, proposal.replies.length]), [['2026-12-14-p1', 1], ['2026-12-14-p2', 0]]);
assert.equal(report.proposals[0].replies[0].body, 'Good idea. Try it under the Full Solve panel first.');
// The features it names that have a page, in its order.
assert.deepEqual(report.features, [{ slug: 'stats-page', title: 'Stats page', status: 'measuring' }, { slug: 'pb-chip', title: 'PB chip on results', status: 'effective' }]);
const older = (await (await handler(get('?date=2026-12-13'))).json() as { report: ReportDay }).report;
assert.equal(older.previous, null);
assert.equal(older.next, '2026-12-14');
assert.deepEqual(older.features, []);
assert.equal((await handler(get('?date=2026-12-01'))).status, 404);
assert.equal((await handler(get('?date=../../etc'))).status, 400);

// The features: open ones first, then closed.
response = await handler(get('?features=1'));
const { features } = await response.json() as { features: FeatureSummary[] };
assert.deepEqual(features.map((item) => [item.slug, item.status, item.closed, item.released]), [['stats-page', 'measuring', false, '2026-12-08'], ['pb-chip', 'effective', true, '2026-12-01']]);
assert.match(features[0].summary, /^Two weeks/);
assert.doesNotMatch(JSON.stringify(features), /gh-token|gh\.test|api\.github\.com|cfop-reports/);
// One feature: its page and replies.
const { feature } = await (await handler(get('?feature=stats-page'))).json() as { feature: FeatureDetail };
assert.match(feature.html ?? '', /<h1>Stats page<\/h1>/);
assert.deepEqual(feature.replies, [{ body: 'Measure until the 22nd.', created_at: '2026-12-15T02:00:00.000Z' }]);
assert.equal((await handler(get('?feature=nope'))).status, 404);
assert.equal((await handler(get('?feature=../x'))).status, 400);

// A reply to a proposal: written to replies/<id>/<time>.json, then the webhook told without the body.
github.log = [];
response = await handler(post({ target_id: '2026-12-14-p2', body: '  Not yet; after the 1.0 review.  ' }));
assert.equal(response.status, 200);
assert.deepEqual(await response.json(), {
  ok: true, configured: true, notified: true, reply: { body: 'Not yet; after the 1.0 review.', created_at: '2026-12-15T09:30:00.123Z' },
});
const path = 'replies/2026-12-14-p2/2026-12-15T09-30-00.123Z.json';
assert.deepEqual(JSON.parse(github.files.get(path)!), {
  target_id: '2026-12-14-p2', kind: 'proposal', body: 'Not yet; after the 1.0 review.', created_at: '2026-12-15T09:30:00.123Z',
});
assert.ok(github.log.includes(`PUT /contents/${path}`));
assert.deepEqual(hooks.map((hook) => hook.body), [{ type: 'report_reply', target_id: '2026-12-14-p2', kind: 'proposal', created_at: '2026-12-15T09:30:00.123Z' }]);
assert.doesNotMatch(hooks[0].raw, /review/);
// It is listed with the day from then on.
const again = (await (await handler(get('?date=2026-12-14'))).json() as { report: ReportDay }).report;
assert.deepEqual(again.proposals[1].replies, [{ body: 'Not yet; after the 1.0 review.', created_at: '2026-12-15T09:30:00.123Z' }]);

// A reply to a feature.
let tick = 0;
handler = createReportsHandler({ ...options, now: () => new Date(Date.UTC(2026, 11, 15, 10, 0, tick++)) });
response = await handler(post({ target_id: 'feature-pb-chip', body: 'Keep it.' }));
assert.equal(response.status, 200);
assert.deepEqual(JSON.parse(github.files.get('replies/feature-pb-chip/2026-12-15T10-00-00.000Z.json')!), {
  target_id: 'feature-pb-chip', kind: 'feature', body: 'Keep it.', created_at: '2026-12-15T10:00:00.000Z',
});
assert.deepEqual(hooks[1].body, { type: 'report_reply', target_id: 'feature-pb-chip', kind: 'feature', created_at: '2026-12-15T10:00:00.000Z' });
assert.equal(((await (await handler(get('?feature=pb-chip'))).json()) as { feature: FeatureDetail }).feature.replies.length, 1);

// A failing or missing webhook does not fail the reply.
webhookStatus = 500;
response = await silently(() => handler(post({ target_id: '2026-12-14-p1', body: 'Second' })));
assert.equal(response.status, 200);
assert.equal((await response.json() as { notified: boolean }).notified, false);
webhookThrows = true;
response = await silently(() => handler(post({ target_id: '2026-12-14-p1', body: 'Third' })));
assert.equal(response.status, 200);
response = await createReportsHandler({ ...options, webhookUrl: undefined })(post({ target_id: '2026-12-13-p1', body: 'Fourth' }));
assert.equal((await response.json() as { notified: boolean }).notified, false);
assert.equal([...github.files.keys()].filter((file) => file.startsWith('replies/2026-12-14-p1/')).length, 3);
reset();
handler = createReportsHandler(options);

// Refused replies write nothing.
const refused = async (body: unknown, status: number) => {
  const before = github.files.size;
  assert.equal((await handler(post(body))).status, status, JSON.stringify(body));
  assert.equal(github.files.size, before);
};
await refused({ target_id: '2026-12-14-p1', body: '   ' }, 400);
await refused({ target_id: '2026-12-14-p1', body: 'x'.repeat(REPLY_MAX + 1) }, 400);
await refused({ target_id: '2026-12-14-p9', body: 'x' }, 404);
await refused({ target_id: '2026-12-01-p1', body: 'x' }, 404);
await refused({ target_id: '2026-12-14-../../x', body: 'x' }, 400);
await refused({ target_id: 'feature-nope', body: 'x' }, 404);
await refused({ target_id: 'feature-../x', body: 'x' }, 400);
await refused({ target_id: 'pb-chip', body: 'x' }, 400);
await refused({ body: 'x' }, 400);
await refused('not json', 400);
assert.equal((await handler(post({ target_id: '2026-12-14-p1', body: 'x'.repeat(REPLY_MAX) }))).status, 200);
assert.deepEqual(hooks.length, 1);

// GitHub failing is a 502 that names only its status.
github.failWith = 401;
response = await silently(() => handler(get()));
assert.equal(response.status, 502);
assert.deepEqual(await response.json(), { ok: false, reason: 'GitHub 401' });

console.log('reports: route checks passed');
