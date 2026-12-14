// Run with Node 24: node scripts/fake-reports-server.mts [port]
// Stand-ins for trying the admin console's reports locally (docs/reports.md):
// a fake Supabase that takes any token as a developer's account (or, after
// `curl -X POST localhost:<port>/__developer?on=0`, as another account's),
// a fake GitHub holding two days of reports (scripts/fakes/github-reports.mts)
// and a webhook that prints what it receives. Nothing real is read or written.
import { createServer } from 'node:http';
import type * as Fake from './fakes/github-reports.mts';

const { fakeGitHub, SAMPLE_REPORTS } = await import(new URL('./fakes/github-reports.mts', import.meta.url).href) as typeof Fake;

const port = Number(process.argv[2] ?? 54399);
const github = fakeGitHub('gactocat/cfop-reports', 'gh-token', SAMPLE_REPORTS);
const USER = { id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', role: 'authenticated', email: 'developer@example.test', app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
let developer = true;
const hooks: unknown[] = [];

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': '*' };

async function answer(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (url.pathname === '/__developer') { developer = url.searchParams.get('on') !== '0'; return Response.json({ developer }); }
  if (url.pathname === '/__hooks') return Response.json(hooks);
  if (url.pathname === '/__files') return Response.json(Object.fromEntries(github.files));
  if (url.pathname.startsWith('/gh/')) {
    return github.handle(new Request(new URL(url.pathname.slice(3) + url.search, url.origin), { method: request.method, headers: request.headers, body: request.method === 'PUT' ? await request.text() : undefined }));
  }
  if (url.pathname === '/hook') {
    const body = await request.json();
    hooks.push(body);
    console.log('webhook', JSON.stringify(body));
    return new Response('ok');
  }
  // Supabase: every token is the one account's.
  if (url.pathname === '/auth/v1/user') return Response.json(USER);
  if (url.pathname === '/auth/v1/token') {
    return Response.json({ access_token: 'user-token', refresh_token: 'refresh', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER });
  }
  if (url.pathname === '/rest/v1/rpc/is_developer') return Response.json(developer);
  if (url.pathname === '/rest/v1/rpc/save_account_data') return Response.json(1);
  if (url.pathname.startsWith('/rest/v1/rpc/')) return Response.json(null);
  if (url.pathname === '/rest/v1/account_data') return Response.json([{ data: {}, revision: 1 }]);
  if (url.pathname.startsWith('/rest/v1/')) return Response.json([]);
  return Response.json({ message: 'not here' }, { status: 404 });
}

createServer(async (incoming, outgoing) => {
  const chunks: Buffer[] = [];
  for await (const chunk of incoming) chunks.push(chunk as Buffer);
  const body = chunks.length && incoming.method !== 'GET' && incoming.method !== 'HEAD' ? Buffer.concat(chunks) : undefined;
  const request = new Request(`http://localhost:${port}${incoming.url}`, { method: incoming.method, headers: incoming.headers as Record<string, string>, body });
  const response = await answer(request);
  outgoing.writeHead(response.status, { ...Object.fromEntries(response.headers), ...cors });
  outgoing.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, () => console.log(`fake Supabase, GitHub and webhook on http://localhost:${port}`));
