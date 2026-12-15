// Run with Node 24: node --import ./scripts/register-src-alias.mjs scripts/verify-reports.mts
// The /api/reports handler against a fake Supabase and a fake GitHub
// (scripts/fakes/github-reports.mts): read only, version 2 data and older
// HTML, releases and their images.
import assert from 'node:assert/strict';
import { createReportsHandler, type ReleaseDetail, type ReleaseSummary, type ReportDay, type ReportSummary } from '@/lib/reports/reports-handler';
import type * as Fake from './fakes/github-reports.mts';

// Loaded by its URL, as Node runs it (the type checker allows only types from a .mts path).
const { fakeGitHub, SAMPLE_PNG, SAMPLE_REPORTS } = await import(new URL('./fakes/github-reports.mts', import.meta.url).href) as typeof Fake;

const REPO = 'gactocat/cfop-reports';
let developer = true;
let authStatus = 200;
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
  if (url.origin === 'https://gh.test') {
    assert.equal(request.method, 'GET', 'GitHub is only read');
    return github.handle(request);
  }
  throw new Error(`unexpected ${url}`);
};

const options = { supabaseUrl: 'https://db.test/', supabaseKey: 'public-key', githubToken: 'gh-token', githubApi: 'https://gh.test', fetcher };
const get = (query = '', token = 'user-token') => new Request(`https://cfop.app/api/reports${query}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
const silently = async <T,>(run: () => Promise<T>) => {
  const error = console.error;
  console.error = () => {};
  try { return await run(); } finally { console.error = error; }
};

const handler = createReportsHandler(options);

// Guests, other accounts and a bad token are refused before GitHub is asked; an image too.
assert.equal((await handler(get('', ''))).status, 401);
authStatus = 401;
assert.equal((await handler(get())).status, 401);
authStatus = 200;
developer = false;
for (const query of ['', '?date=2026-12-14', '?releases=1', '?release=stats-page', '?image=releases/pb-chip/chip.png']) {
  assert.equal((await handler(get(query))).status, 403, query);
}
assert.deepEqual(github.log, []);
developer = true;
assert.equal((await createReportsHandler({ ...options, supabaseUrl: undefined })(get())).status, 503);

// Nothing is written: a POST (the replies that were) is refused.
const posted = await handler(new Request('https://cfop.app/api/reports', {
  method: 'POST', headers: { Authorization: 'Bearer user-token', 'Content-Type': 'application/json' }, body: '{"target_id":"2026-12-14-p1","body":"x"}',
}));
assert.equal(posted.status, 405);

// Without the token: not set up yet, after the same check.
const unset = createReportsHandler({ ...options, githubToken: undefined });
assert.deepEqual(await (await unset(get())).json(), { ok: true, configured: false });
assert.deepEqual(await (await unset(get('?releases=1'))).json(), { ok: true, configured: false });
assert.deepEqual(await (await unset(get('?image=releases/pb-chip/chip.png'))).json(), { ok: true, configured: false });

// The list: newest first, with each day's summary; nothing of GitHub's in it.
let response = await handler(get());
assert.equal(response.status, 200);
assert.equal(response.headers.get('Cache-Control'), 'no-store');
const listed = await response.json() as { reports: ReportSummary[] };
assert.deepEqual(listed.reports.map((report) => report.date), ['2026-12-14', '2026-12-13']);
assert.match(listed.reports[0].summary, /^Full Solve sessions grew/);
assert.doesNotMatch(JSON.stringify(listed), /gh-token|gh\.test|api\.github\.com|cfop-reports/);

// A version 2 day: its data, read and checked, and no HTML.
const { report } = await (await handler(get('?date=2026-12-14'))).json() as { report: ReportDay };
assert.equal(report.date, '2026-12-14');
assert.equal(report.previous, '2026-12-13');
assert.equal(report.next, null);
assert.equal(report.html, null);
const content = report.content!;
assert.ok(content);
assert.deepEqual(content.tiles.map((tile) => [tile.label, tile.value, tile.unit, tile.prev, tile.avg]), [
  ['Visitors', 412, '', 380, 365.4], ['From search', 120, '', 101, 98.2], ['Timed or practised', 31, '%', 29, 28.7], ['Sign-ups', 9, '', 7, 6.1],
]);
// A series: oldest first, the day without data left out.
assert.equal(content.tiles[0].series.length, 13);
assert.deepEqual(content.tiles[0].series.at(-1), { date: '2026-12-14', value: 412 });
assert.ok(!content.tiles[0].series.some((point) => point.date === '2026-12-10'));
assert.deepEqual(content.metrics.map((metric) => [metric.label, metric.level, metric.series.length]), [
  ['Sessions', 0, 13], ['From search', 1, 13], ['Direct', 1, 0], ['Full Solves', 0, 0], ['Mobile share', 0, 0],
]);
assert.deepEqual(content.funnel.map((step) => step.value), [412, 280, 128]);
assert.deepEqual(content.breakdowns.map((breakdown) => [breakdown.title, breakdown.rows.length, breakdown.note]), [
  ['Browser language', 3, ''], ['Country', 2, 'Counted by Vercel, apart from the visitors above.'],
]);
assert.deepEqual(content.effects.map((effect) => [effect.slug, effect.verdict]), [['stats-page', 'measuring'], ['not-there', 'effective'], ['', 'working']]);
assert.equal(content.notes.length, 2);
// Only effects whose release has a page are linked.
assert.deepEqual(report.linked, ['stats-page']);
assert.deepEqual(report.proposals.map((proposal) => [proposal.id, proposal.text?.why.length !== 0, proposal.text?.note]), [
  ['2026-12-14-p1', true, ''], ['2026-12-14-p2', true, 'Waits for the 1.0 review.'],
]);
assert.ok(!(github.log as string[]).some((line) => line.includes('2026-12-14.html')));

// An older day: its HTML, and no data.
const older = (await (await handler(get('?date=2026-12-13'))).json() as { report: ReportDay }).report;
assert.equal(older.content, null);
assert.match(older.html ?? '', /Report for 2026-12-13/);
assert.deepEqual(older.proposals, [{ id: '2026-12-13-p1', title: 'Show the F2L list before the PLL list on the top page', text: null }]);
assert.equal(older.previous, null);
assert.equal(older.next, '2026-12-14');
assert.equal((await handler(get('?date=2026-12-01'))).status, 404);
assert.equal((await handler(get('?date=../../etc'))).status, 400);

// The releases: newest first, with an effect's status where there is one.
const { releases } = await (await handler(get('?releases=1'))).json() as { releases: ReleaseSummary[] };
assert.deepEqual(releases.map((release) => [release.slug, release.released, release.size, release.status]), [
  ['pb-chip', '2026-12-11', 'small', null], ['stats-page', '2026-12-08', 'large', 'measuring'], ['old-page', '2026-12-01', 'small', null],
]);
assert.doesNotMatch(JSON.stringify(releases), /gh-token|gh\.test|api\.github\.com|cfop-reports/);

// A larger release: its sections, own images only, commits, links within the app, and its effect.
const { release } = await (await handler(get('?release=stats-page'))).json() as { release: ReleaseDetail };
assert.equal(release.html, null);
const page = release.content!;
assert.deepEqual(page.sections, [{ heading: 'What changed', body: 'A page of its own for the figures.\n\nIt opens from the records and the top page.' }]);
assert.deepEqual(page.images.map((image) => image.path), ['releases/stats-page/stats.png']);
assert.deepEqual(page.commits, ['5c44f3a']);
assert.deepEqual(page.links, [{ label: 'Stats', path: '/stats' }]);
assert.equal(page.effect?.status, 'measuring');
assert.deepEqual(page.effect?.baseline, { label: '14 days before', value: 31 });
assert.equal(page.effect?.series.length, 4);
assert.equal(page.effect?.log.length, 1);
// A small one has no effect; an older one is its HTML.
const small = (await (await handler(get('?release=pb-chip'))).json() as { release: ReleaseDetail }).release;
assert.equal(small.content?.effect, null);
assert.equal(small.content?.images.length, 1);
const old = (await (await handler(get('?release=old-page'))).json() as { release: ReleaseDetail }).release;
assert.equal(old.content, null);
assert.match(old.html ?? '', /An older page/);
assert.equal((await handler(get('?release=nope'))).status, 404);
assert.equal((await handler(get('?release=../x'))).status, 400);

// A release's image: its bytes and type, kept privately; nothing outside releases/, and only images.
response = await handler(get('?image=releases/pb-chip/chip.png'));
assert.equal(response.status, 200);
assert.equal(response.headers.get('Content-Type'), 'image/png');
assert.equal(response.headers.get('Cache-Control'), 'private, max-age=3600');
assert.deepEqual(new Uint8Array(await response.arrayBuffer()), SAMPLE_PNG);
for (const path of ['reports/2026-12-14.json', 'releases/pb-chip/notes.txt', 'releases/pb-chip/../../reports/x.png', 'releases/pb-chip.json', '/releases/pb-chip/chip.png', 'releases/pb-chip/sub/chip.png']) {
  assert.equal((await handler(get(`?image=${encodeURIComponent(path)}`))).status, 400, path);
}
assert.equal((await handler(get('?image=releases/pb-chip/missing.png'))).status, 404);

// GitHub failing is a 502 that names only its status.
github = fakeGitHub(REPO, 'gh-token', SAMPLE_REPORTS);
github.failWith = 401;
response = await silently(() => handler(get()));
assert.equal(response.status, 502);
assert.deepEqual(await response.json(), { ok: false, reason: 'GitHub 401' });

console.log('reports: route checks passed');
