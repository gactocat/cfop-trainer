// Run with Node 24, against the built app with a stand-in Supabase:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake npm run build
//   npm start -- -p 3100
//   npx playwright install chromium   # once
//   node --import ./scripts/register-src-alias.mjs scripts/verify-video-records.mts [base URL] [--before] [--shots <dir>]
//
// An account with a solve read from a video among its solves (`cfop-video`,
// docs/video-solve.md), the fastest of all and recorded in the middle of
// them. In developer mode it is in the list with its mark, opens, can be
// starred and deleted under its own kind, and is counted nowhere; with
// developer mode off, and for anyone else, there is no sign of it and
// nothing writes it; "Reset everything" deletes it like the rest. `--before`
// is for a build from before there were any (main's): no sign of it, with
// developer mode on too, and the reset deletes it. The solves are made up
// (scripts/evaluation-solves.mjs); nothing reaches a real Supabase.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';
import { copySolve, evaluationFixtures } from './evaluation-solves.mjs';

const args = process.argv.slice(2);
const before = args.includes('--before');
const shotsAt = args.indexOf('--shots');
const SHOTS = shotsAt >= 0 ? args[shotsAt + 1] : undefined;
const BASE = (args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--shots') ?? 'http://localhost:3100').replace(/\/$/, '');
const SUPABASE = 'http://127.0.0.1:54321';
const USER_ID = '00000000-0000-4000-8000-000000000001';
const VIDEO_ID = '00000000-0000-4000-8000-00000000f11d';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

type Row = { id: string; event: string; recordedAt: string };
const real = evaluationFixtures().cfop.slice(0, 12) as Row[];
const middle = new Date(Date.parse(real[2].recordedAt) + 1000);
const video = { ...copySolve(real[4] as never, VIDEO_ID, middle, 5000), event: 'cfop-video', videoFit: -0.4 } as unknown as Row;

const now = Date.now();
const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const user = {
  id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'developer@example.test',
  app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date(now - 100 * 86_400_000).toISOString(),
};
const accessToken = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: USER_ID, aud: 'authenticated', role: 'authenticated', exp: Math.floor(now / 1000) + 86_400 })}.sig`;
const session = { access_token: accessToken, token_type: 'bearer', expires_in: 86_400, expires_at: Math.floor(now / 1000) + 86_400, refresh_token: 'refresh', user };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };

const browser = await chromium.launch();

async function open({ developer = true, devMode = true, withVideo = true, scheme = 'light' as 'light' | 'dark', width = 390 } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: 844 }, deviceScaleFactor: 2, colorScheme: scheme, locale: 'ja-JP', serviceWorkers: 'block',
  });
  const solves = withVideo ? [...real, video] : [...real];
  const writes: { path: string; body: string }[] = [];
  await context.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(request.url());
    const path = url.pathname;
    const body = request.postData() ?? '';
    if (request.method() !== 'GET') writes.push({ path, body });
    const json = (value: unknown) => route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(value) });
    if (path === '/auth/v1/user') return json(user);
    if (path.startsWith('/auth/v1/token')) return json(session);
    if (path === '/rest/v1/rpc/is_developer') return json(developer);
    if (path === '/rest/v1/rpc/save_account_data') return json(2);
    if (path === '/rest/v1/rpc/save_solves') {
      for (const solve of (JSON.parse(body) as { p_solves: Row[] }).p_solves) {
        const at = solves.findIndex((s) => s.id === solve.id);
        solves.splice(at < 0 ? solves.length : at, at < 0 ? 0 : 1, solve);
      }
    }
    if (path === '/rest/v1/rpc/delete_solves') {
      const { p_ids } = JSON.parse(body) as { p_ids: string[] };
      solves.splice(0, solves.length, ...solves.filter((s) => !p_ids.includes(s.id)));
    }
    if (path.startsWith('/rest/v1/rpc/')) return json(null);
    if (path === '/rest/v1/account_data') {
      const row = { data: {}, revision: 1 };
      return json((request.headers().accept ?? '').includes('vnd.pgrst.object') ? row : [row]);
    }
    if (path === '/rest/v1/solves' && request.method() === 'GET') {
      const event = url.searchParams.get('event')?.replace(/^eq\./, '');
      return json(solves.filter((s) => !event || s.event === event).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)).map((record) => ({ id: record.id, record })));
    }
    return json([]);
  });
  await context.addInitScript(({ session, devMode }) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
    localStorage.setItem('cfop:dev-mode:v1', JSON.stringify({ enabled: devMode }));
  }, { session, devMode });
  return { page: await context.newPage(), writes, solves, close: () => context.close() };
}

const ROW = '[data-ui="SolveRow"]';
const MARK = '動画';
const records = async (page: Page) => {
  await page.goto(`${BASE}/solve/cfop/records`);
  await page.waitForSelector(ROW);
  // Developer mode is known a moment after the solves are.
  await page.waitForTimeout(1200);
  const rows = await page.locator(ROW).allTextContents();
  return { rows: rows.length, marks: await page.locator(ROW).getByText(MARK, { exact: true }).count(), text: rows };
};
/** The words above the list (averages, bests, the chart) and Stats' figures: what a counted solve would change. */
const figures = async (page: Page) => {
  const list = await page.evaluate((row) => {
    const section = document.querySelector('[data-ui="SolveRecords"]')!.cloneNode(true) as HTMLElement;
    section.querySelectorAll(row).forEach((each) => each.remove());
    return section.textContent;
  }, ROW);
  await page.goto(`${BASE}/stats`);
  await page.waitForSelector('[data-ui="StatsPage.grid"]');
  await page.waitForTimeout(1500);
  const stats = await page.locator('[data-ui="StatsPage.grid"]').textContent();
  await page.goto(BASE);
  await page.waitForTimeout(1000);
  return { list, stats, top: await page.locator('main').first().textContent() };
};
const detail = (id: string) => `${BASE}/solve/cfop/records/detail?id=${id}`;
const touched = (writes: { path: string; body: string }[]) => writes.filter((w) => w.body.includes(VIDEO_ID));
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
};

/** No sign of it: the list, its page, the figures as without it, and nothing written. */
async function unseen(name: string, options: { developer?: boolean; devMode?: boolean }) {
  const [visit, without] = await Promise.all([open(options), open({ ...options, withVideo: false })]);
  const [seen, plain] = await Promise.all([records(visit.page), records(without.page)]);
  assert.deepEqual(seen, plain, `${name}: the list is as without it`);
  assert.deepEqual([seen.rows, seen.marks], [real.length, 0], name);
  const [a, b] = await Promise.all([figures(visit.page), figures(without.page)]);
  assert.deepEqual(a, b, `${name}: the figures are as without it`);
  await visit.page.goto(detail(VIDEO_ID));
  await visit.page.waitForTimeout(1500);
  assert.equal(await visit.page.locator('[data-ui="ResultHead"]').count(), 0, `${name}: it has no page`);
  assert.deepEqual(touched(visit.writes), [], `${name}: nothing writes it`);
  assert.deepEqual(visit.solves.find((s) => s.id === VIDEO_ID), video, `${name}: it is as it was`);
  await Promise.all([visit.close(), without.close()]);
  console.log(`ok: ${name}: not shown, not counted, not written`);
}

async function reset() {
  const { page, solves, writes, close } = await open();
  await page.goto(`${BASE}/console`);
  await page.locator('[data-ui="DevModeSettings.reset"]').click();
  await page.locator('[data-ui="DevModeSettings.resetConfirm"]').click();
  await page.waitForTimeout(2500);
  assert.ok(touched(writes).some((w) => w.path.endsWith('/delete_solves')), 'the reset deletes it');
  assert.deepEqual(solves, [], 'the reset leaves no solve');
  await close();
  console.log('ok: "Reset everything" deletes it like the rest');
}

async function shown() {
  const [visit, without] = await Promise.all([open(), open({ withVideo: false })]);
  const { page, writes, solves } = visit;
  const [seen, plain] = await Promise.all([records(page), records(without.page)]);
  assert.deepEqual([seen.rows, seen.marks], [real.length + 1, 1], 'it is listed, marked');
  assert.ok(seen.text[2].includes(MARK), 'in its place by date');
  assert.deepEqual(seen.text.filter((row) => !row.includes(MARK)), plain.text, 'the other rows are as without it');
  await shot(page, 'records');
  const [a, b] = await Promise.all([figures(page), figures(without.page)]);
  assert.deepEqual(a, b, 'the figures are as without it');
  assert.deepEqual(touched(writes), [], 'looking writes nothing');
  await page.goto(detail(VIDEO_ID));
  await page.waitForSelector('[data-ui="ResultHead"]');
  await shot(page, 'record');
  await page.locator('[data-ui="RecordLead"] button').click();
  await page.waitForTimeout(800);
  const kept = solves.find((s) => s.id === VIDEO_ID) as Row & { videoFit?: number };
  assert.deepEqual([kept.event, kept.videoFit, kept.recordedAt], ['cfop-video', -0.4, video.recordedAt], 'starred, it keeps its kind, fit and date');
  assert.notDeepEqual(kept, video, 'the star is kept');
  await page.locator('[data-ui="SolveRecordPage.delete"]').click();
  await page.locator('[data-ui="SolveRecordPage.deleteConfirm"]').click();
  await page.waitForTimeout(1200);
  assert.equal(solves.length, real.length, 'deleted, only it is gone');
  await Promise.all([visit.close(), without.close()]);
  console.log('ok: developer mode: listed by its date with its mark, counted nowhere, starred and deleted as its own kind');
}

await Promise.all([
  before ? unseen('developer mode on, a build from before', {}) : shown(),
  unseen('developer mode off', { devMode: false }),
  unseen('not a developer', { developer: false }),
  reset(),
]);
await browser.close();
console.log('video records: ok');
