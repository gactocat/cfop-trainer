// A stand-in for the parts of GitHub's REST API the reports route uses
// (lib/reports/reports-handler.ts): the default branch's tree, a file's raw
// contents and writing a new file, over files kept in memory. Used by
// scripts/verify-reports.mts and scripts/fake-reports-server.mts; never the
// real repository.

export interface FakeGitHub {
  files: Map<string, string>;
  /** Requests as "<method> <path>", the API's base and repository left out. */
  log: string[];
  /** Answer every request with this status instead (an outage). */
  failWith: number | null;
  /** The token every request must carry. */
  token: string;
  handle(request: Request): Promise<Response>;
}

export function fakeGitHub(repository: string, token: string, files: Record<string, string> = {}): FakeGitHub {
  const fake: FakeGitHub = {
    files: new Map(Object.entries(files)),
    log: [],
    failWith: null,
    token,
    async handle(request) {
      const url = new URL(request.url);
      const prefix = `/repos/${repository}`;
      const path = url.pathname.replace(/^\/api\/v3/, '');
      fake.log.push(`${request.method} ${path.replace(prefix, '')}${url.search}`);
      if (request.headers.get('Authorization') !== `Bearer ${fake.token}`) return Response.json({ message: 'Bad credentials' }, { status: 401 });
      if (fake.failWith) return Response.json({ message: 'failed' }, { status: fake.failWith });
      if (!path.startsWith(`${prefix}/`)) return Response.json({ message: 'Not Found' }, { status: 404 });
      const rest = path.slice(prefix.length);
      if (request.method === 'GET' && rest === '/git/trees/HEAD') {
        const tree = [...fake.files.keys()].sort().map((file) => ({ path: file, type: 'blob' }));
        return Response.json({ sha: 'tree', tree, truncated: false });
      }
      if (rest.startsWith('/contents/')) {
        const file = rest.slice('/contents/'.length).split('/').map(decodeURIComponent).join('/');
        if (request.method === 'GET') {
          if (!request.headers.get('Accept')?.includes('raw')) return Response.json({ message: 'raw only here' }, { status: 400 });
          const content = fake.files.get(file);
          return content === undefined ? Response.json({ message: 'Not Found' }, { status: 404 }) : new Response(content);
        }
        if (request.method === 'PUT') {
          const body = (await request.json()) as { message?: string; content?: string; sha?: string };
          if (fake.files.has(file) && !body.sha) return Response.json({ message: '"sha" wasn\'t supplied.' }, { status: 422 });
          if (!body.message || !body.content) return Response.json({ message: 'Invalid request' }, { status: 422 });
          fake.files.set(file, Buffer.from(body.content, 'base64').toString('utf8'));
          return Response.json({ content: { path: file } }, { status: 201 });
        }
      }
      return Response.json({ message: 'Not Found' }, { status: 404 });
    },
  };
  return fake;
}

/** Two days of reports (the second with two proposals and a reply) and two features' effect pages. */
export const SAMPLE_REPORTS: Record<string, string> = {
  'README.md': '# Reports\n',
  'reports/2026-12-13.json': JSON.stringify({
    date: '2026-12-13', generated_at: '2026-12-13T21:00:00Z', summary: 'Random practice drew most new visitors; sign-ups flat.',
    proposals: [{ id: '2026-12-13-p1', title: 'Show the F2L list before the PLL list on the top page' }],
  }),
  'reports/2026-12-13.html': '<!doctype html><html><head><meta charset="utf-8"><style>body{font:15px/1.6 system-ui,sans-serif;margin:24px;color:#222}h1{font-size:20px}</style></head><body><h1>Report for 2026-12-13</h1><p>Random practice drew most new visitors.</p><ul><li>Visitors: 412</li><li>Sign-ups: 9</li></ul></body></html>',
  'reports/2026-12-14.json': JSON.stringify({
    date: '2026-12-14', generated_at: '2026-12-14T21:00:00Z', summary: 'Full Solve sessions grew 18 %; the Stats page is opened from records more than from the top page.',
    proposals: [
      { id: '2026-12-14-p1', title: 'Link the Stats page from the top page' },
      { id: '2026-12-14-p2', title: 'Ask for a smart cube after the third Full Solve' },
    ],
    features: ['stats-page', 'pb-chip', 'not-there'],
  }),
  'reports/2026-12-14.html': '<!doctype html><html><head><meta charset="utf-8"><style>body{font:15px/1.6 system-ui,sans-serif;margin:24px;color:#222}h1{font-size:20px}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}</style></head><body><h1>Report for 2026-12-14</h1><p>Full Solve sessions grew 18 % over the week before.</p><table><tr><th>Page</th><th>Views</th></tr><tr><td>/solve/cfop</td><td>1,204</td></tr><tr><td>/stats</td><td>388</td></tr><tr><td>/pll</td><td>951</td></tr></table><h2>Proposals</h2><ol><li>Link the Stats page from the top page</li><li>Ask for a smart cube after the third Full Solve</li></ol><p><a href="https://example.com/">Source</a></p></body></html>',
  'replies/2026-12-14-p1/2026-12-15T01-02-03.000Z.json': JSON.stringify({
    target_id: '2026-12-14-p1', kind: 'proposal', body: 'Good idea. Try it under the Full Solve panel first.', created_at: '2026-12-15T01:02:03.000Z',
  }),
  'features/pb-chip.json': JSON.stringify({
    slug: 'pb-chip', title: 'PB chip on results', released: '2026-12-01', status: 'effective', closed: true,
    summary: 'Solves a session rose from 6.1 to 7.4 after the chip; kept.', updated_at: '2026-12-14T21:00:00Z',
  }),
  'features/pb-chip.html': '<!doctype html><html><head><meta charset="utf-8"><style>body{font:15px/1.6 system-ui,sans-serif;margin:24px;color:#222}</style></head><body><h1>PB chip on results</h1><p>Released 2026-12-01. Watched: solves per session.</p><p>Before: 6.1. After: 7.4. Verdict: effective.</p></body></html>',
  'features/stats-page.json': JSON.stringify({
    slug: 'stats-page', title: 'Stats page', released: '2026-12-08', status: 'measuring', closed: false,
    summary: 'Two weeks of data so far; returning visitors open it twice a week.', updated_at: '2026-12-14T21:00:00Z',
  }),
  'features/stats-page.html': '<!doctype html><html><head><meta charset="utf-8"><style>body{font:15px/1.6 system-ui,sans-serif;margin:24px;color:#222}</style></head><body><h1>Stats page</h1><p>Released 2026-12-08. Aim: more returning visitors.</p><h2>Baseline</h2><p>Returning visitors: 31 %.</p><h2>Trend</h2><p>Week 1: 33 %. Week 2: 34 %.</p><h2>Next</h2><p>Measure one more week.</p></body></html>',
  'replies/feature-stats-page/2026-12-15T02-00-00.000Z.json': JSON.stringify({
    target_id: 'feature-stats-page', kind: 'feature', body: 'Measure until the 22nd.', created_at: '2026-12-15T02:00:00.000Z',
  }),
};
