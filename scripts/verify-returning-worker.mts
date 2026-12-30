// Run with Node 24, against a running app built as Vercel builds it:
// NEXT_DEPLOYMENT_ID=dpl_check npm run build && NEXT_DEPLOYMENT_ID=dpl_check npm start
// node scripts/verify-returning-worker.mts [base URL, default http://localhost:3000]
//
// A device that was last here before 2026-12-13 still has the service worker
// of then (fixtures/sw-v11.js), which answers the router's RSC requests from
// its cache and stays in charge until the first page has been quiet. A page of
// the build out now must read no payload and load no script of that earlier
// build: both builds' modules would run in one tab (/f2l threw
// "createCaseSelectionHook is not a function" on 2026-12-29).
//
// The script in <head> that sees to it is lib/old-caches.ts. In Chromium and
// WebKit, each with a profile on disk (without one WebKit's caches do not last
// from page to page). The earlier build is this one under another deployment's id.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit, type BrowserType } from 'playwright';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const NOW = /\.js\?dpl=([\w-]+)/.exec(await (await fetch(`${BASE}/`)).text())?.[1] ?? '';
assert.ok(NOW, 'the app was built without NEXT_DEPLOYMENT_ID, which Vercel sets');
// As long as the other: the payload tells the length of its parts.
const EARLIER = `${NOW.slice(0, -3)}old`;
const WORKER = readFileSync(new URL('./fixtures/sw-v11.js', import.meta.url));
const PASSED = ['rsc', 'next-router-prefetch', 'next-router-segment-prefetch', 'next-router-state-tree', 'next-url', 'accept'];

async function returning(type: BrowserType): Promise<void> {
  let earlier = true;
  const server = createServer(async (request, response) => {
    try {
      if (earlier && request.url === '/sw.js') { response.writeHead(200, { 'content-type': 'text/javascript' }).end(WORKER); return; }
      const headers = Object.fromEntries(PASSED.flatMap((name) => (request.headers[name] ? [[name, String(request.headers[name])]] : [])));
      const found = await fetch(`${BASE}${request.url}`, { headers, redirect: 'manual' });
      let body = Buffer.from(await found.arrayBuffer());
      const kind = found.headers.get('content-type') ?? '';
      if (earlier && /html|x-component/.test(kind)) body = Buffer.from(body.toString('utf8').replaceAll(NOW, EARLIER));
      const kept: Record<string, string> = { 'content-type': kind, 'cache-control': 'public, max-age=0, must-revalidate' };
      if (found.headers.get('vary')) kept.vary = found.headers.get('vary')!;
      if (found.headers.has('x-nextjs-deployment-id')) kept['x-nextjs-deployment-id'] = earlier ? EARLIER : NOW;
      response.writeHead(found.status, kept).end(body);
    } catch { response.destroy(); }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const site = `http://localhost:${(server.address() as AddressInfo).port}`;

  const profile = mkdtempSync(join(tmpdir(), 'returning-worker-'));
  const context = await type.launchPersistentContext(profile, { viewport: { width: 360, height: 700 } });
  const before = await context.newPage();
  await before.goto(site);
  await before.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await before.reload();
  await before.waitForLoadState('networkidle');
  const kept = await before.evaluate(async () => (await (await caches.open('pll-manager-v11')).keys()).filter(({ url }) => url.includes('_rsc=')).length);
  assert.ok(kept > 0, `${type.name()}: the earlier worker kept no RSC answer; the check did not run`);
  await before.close();

  earlier = false;
  const page = await context.newPage();
  const mixed: string[] = [];
  let asked = 0;
  page.on('response', (response) => {
    const { pathname, search, searchParams } = new URL(response.url());
    if (searchParams.has('_rsc')) asked += 1;
    if (searchParams.has('_rsc') ? response.headers()['x-nextjs-deployment-id'] === EARLIER : pathname.endsWith('.js') && search.includes(EARLIER)) mixed.push(pathname);
  });
  await page.goto(site);
  await page.waitForLoadState('networkidle');
  await context.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  server.closeAllConnections();
  server.close();

  assert.ok(asked > 0, `${type.name()}: no RSC request was made; the check did not run`);
  assert.deepEqual([...new Set(mixed)], [], `${type.name()}: read from the earlier build, in a page of the one out now`);
  console.log(`ok (${type.name()}): ${asked} RSC answers in the first page after ${kept} kept by the earlier worker, all of the build out now`);
}

for (const type of [chromium, webkit]) await returning(type);
