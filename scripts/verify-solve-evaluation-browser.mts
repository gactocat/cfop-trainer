// Run with Node 24, against the app with a stand-in Supabase:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake npm run dev -- -p 3100
//   npx playwright install chromium   # once
//   node --import ./scripts/register-src-alias.mjs scripts/verify-solve-evaluation-browser.mts [base URL] [--shots <dir>]
//
// A result judged against the solver's recent solves (SolveEvaluation.tsx),
// developer mode only, on the fixtures of scripts/evaluation-solves.mjs
// served for a developer account by a stand-in Supabase (nothing reaches a
// real one). Checked: with developer mode off, a fresh personal best has its
// PB chip and no averages, as before; on, the chip is gone and the averages
// take its line, a solve's page has its time green (and its glow in the best
// tenth), the stages two green and two orange figures and a green
// recognition ring, a reason line opens on a press, nothing is judged with
// fewer than 20 solves, and the time stays where it was. `--shots` saves the
// screens for the owner at 390 and 1440 px, light and dark.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { evaluationFixtures } from './evaluation-solves.mjs';

const args = process.argv.slice(2);
const option = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const BASE = (args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--shots') ?? 'http://localhost:3100').replace(/\/$/, '');
const SHOTS = option('--shots');
const SUPABASE = 'http://127.0.0.1:54321';
const USER_ID = '00000000-0000-4000-8000-000000000001';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const { cfop, cross, ids } = evaluationFixtures();
const solves = [...cfop, ...cross];
const now = Date.now();

// --- A stand-in Supabase, a developer's account

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const user = {
  id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'developer@example.test',
  app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date(now - 100 * 86_400_000).toISOString(),
};
const accessToken = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: USER_ID, aud: 'authenticated', role: 'authenticated', exp: Math.floor(now / 1000) + 86_400 })}.sig`;
const session = { access_token: accessToken, token_type: 'bearer', expires_in: 86_400, expires_at: Math.floor(now / 1000) + 86_400, refresh_token: 'refresh', user };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };

async function standIn(context: BrowserContext) {
  await context.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(request.url());
    const json = (body: unknown, status = 200) => route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const path = url.pathname;
    if (path === '/auth/v1/user') return json(user);
    if (path.startsWith('/auth/v1/token')) return json(session);
    if (path === '/rest/v1/rpc/is_developer') return json(true);
    if (path === '/rest/v1/rpc/save_account_data') return json(2);
    if (path.startsWith('/rest/v1/rpc/')) return json(null);
    if (path === '/rest/v1/account_data') {
      const row = { data: {}, revision: 1 };
      return json((request.headers().accept ?? '').includes('vnd.pgrst.object') ? row : [row]);
    }
    if (path === '/rest/v1/solves' && request.method() === 'GET') {
      const event = url.searchParams.get('event')?.replace(/^eq\./, '');
      const rows = solves.filter((s) => s.event === event).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
      return json(url.searchParams.get('select') === 'id' ? rows.map((r) => ({ id: r.id })) : rows.map((record) => ({ record })));
    }
    return json([]);
  });
}

const browser = await chromium.launch();

async function open(options: { scheme?: 'light' | 'dark'; locale?: string; devMode?: boolean; width?: number; preview?: string; reduced?: boolean } = {}) {
  const { scheme = 'light', locale = 'ja-JP', devMode = true, width = 390, preview = 'none', reduced = false } = options;
  const context = await browser.newContext({
    viewport: { width, height: width >= 1000 ? 900 : 844 }, deviceScaleFactor: 2, colorScheme: scheme, serviceWorkers: 'block', locale,
    reducedMotion: reduced ? 'reduce' : 'no-preference',
  });
  await standIn(context);
  await context.addInitScript(({ session, devMode, preview }) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
    localStorage.setItem('cfop:dev-mode:v1', JSON.stringify({ enabled: devMode }));
    localStorage.setItem('cfop:dev-eval-preview:v1', JSON.stringify(preview));
  }, { session, devMode, preview });
  return context;
}

const shot = async (page: Page, name: string, fullPage = false) => {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage });
};

/** A solve's page, once its averages (developer mode) or its time are in. */
async function record(page: Page, event: string, id: string, judged = true) {
  await page.goto(`${BASE}/solve/${event}/records/detail?id=${id}`);
  await page.waitForSelector('[data-ui="ResultTime"]');
  if (judged) await page.waitForSelector('[data-ui="ResultTime.averages"]');
  await page.waitForTimeout(600);
}

/** The result's time's centre, against its column's. */
async function centred(page: Page) {
  return page.evaluate(() => {
    const time = document.querySelector('[data-ui="ResultTime"]')!.getBoundingClientRect();
    const digits = document.querySelector('[data-ui="ResultTime"] [data-ui="TimerDigits"]')!.getBoundingClientRect();
    return Math.abs(time.left + time.width / 2 - (digits.left + digits.width / 2));
  });
}

// --- Fewer than 20 solves of the kind: nothing judged, ao5 only.
for (const scheme of ['light', 'dark'] as const) {
  const context = await open({ scheme });
  const page = await context.newPage();
  await record(page, 'cross', cross[0].id);
  assert.equal(await page.locator('[data-ui="ResultTime.judged"]').count(), 0, 'nothing judged under 20');
  const line = await page.locator('[data-ui="ResultTime.averages"]').innerText();
  assert.match(line, /ao5\s+\d+\.\d{3}/);
  assert.doesNotMatch(line, /ao12/);
  await shot(page, `few-ao5-only-390-${scheme}`);
  await context.close();
}

// --- A solve's page in each look, at 390 and 1440, light and dark.
for (const width of [390, 1440]) {
  for (const scheme of ['light', 'dark'] as const) {
    const context = await open({ scheme, width });
    const page = await context.newPage();
    for (const [look, id] of [['top25', ids.good], ['top10', ids.great], ['best', ids.best], ['slow', ids.slow]] as const) {
      await record(page, 'cfop', id);
      const judged = page.locator('[data-ui="ResultTime.judged"]');
      if (look === 'slow') assert.equal(await judged.count(), 0, 'a slow solve has nothing');
      else {
        assert.equal(await judged.count(), 1, `${look} judged`);
        assert.equal(await page.locator('[data-ui="ResultTime.glow"]').count(), look === 'top25' ? 0 : 1, `${look} glow`);
      }
      assert.ok(await centred(page) < 1, `${look}: the time centred`);
      assert.match(await page.locator('[data-ui="ResultTime.averages"]').innerText(), /ao5\s+\d+\.\d{3}\s+ao12\s+\d+\.\d{3}/);
      await page.evaluate(() => window.scrollTo(0, document.querySelector('[data-ui="ResultTime"]')!.getBoundingClientRect().top + window.scrollY - 360));
      await page.waitForTimeout(200);
      await shot(page, `${look}-${width}-${scheme}`);
    }
    // The stages: two green, two orange and the green ring.
    await record(page, 'cfop', ids.stages);
    const marks = page.locator('[data-ui="SolveStages.judged"]');
    assert.equal(await marks.count(), 4, 'four stage figures marked');
    assert.equal(await page.locator('[data-ui="RecogShare.judged"]').count(), 1, 'the ring judged');
    await page.locator('[data-ui="SolveStages"]').scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, 200));
    await page.waitForTimeout(200);
    await shot(page, `stages-${width}-${scheme}`);
    // A reason, on a press.
    await marks.nth(2).click();
    const tip = page.locator('[data-ui="ReasonTip"]');
    await tip.waitFor();
    assert.match(await tip.innerText(), /直近 50 回で(遅い|速い|高い)方から \d+ 番目/);
    await shot(page, `stages-reason-${width}-${scheme}`);
    await page.mouse.click(5, 300);
    assert.equal(await tip.count(), 0, 'closed by a press elsewhere');
    // The time's reason.
    await record(page, 'cfop', ids.great);
    await page.locator('[data-ui="ResultTime.judged"]').click();
    assert.match(await tip.innerText(), /直近 50 回で 2 番目 \(上位 4%\)/);
    await shot(page, `top10-reason-${width}-${scheme}`);
    await context.close();
  }
}

// --- English, top 10 %.
{
  const context = await open({ locale: 'en-US' });
  const page = await context.newPage();
  await record(page, 'cfop', ids.great);
  await page.evaluate(() => window.scrollTo(0, document.querySelector('[data-ui="ResultTime"]')!.getBoundingClientRect().top + window.scrollY - 360));
  await page.locator('[data-ui="ResultTime.judged"]').click();
  assert.match(await page.locator('[data-ui="ReasonTip"]').innerText(), /#2 of your last 50 \(top 4%\)/);
  await shot(page, 'top10-390-light-en');
  await context.close();
}

// --- 320 wide, every language: the ao line fits on one line.
for (const locale of ['ja-JP', 'en-US', 'es-ES', 'zh-CN', 'vi-VN', 'fr-FR']) {
  const context = await open({ locale, width: 320 });
  const page = await context.newPage();
  await record(page, 'cfop', ids.great);
  const line = page.locator('[data-ui="ResultTime.averages"]');
  const box = (await line.boundingBox())!;
  assert.ok(box.height <= 20 && box.x >= 0 && box.x + box.width <= 320, `${locale}: the ao line fits`);
  await page.evaluate(() => window.scrollTo(0, document.querySelector('[data-ui="ResultTime"]')!.getBoundingClientRect().top + window.scrollY - 300));
  await page.locator('[data-ui="ResultTime.judged"]').click();
  const tip = (await page.locator('[data-ui="ReasonTip"]').boundingBox())!;
  assert.ok(tip.x >= 0 && tip.x + tip.width <= 320, `${locale}: the reason inside the window`);
  await shot(page, `ao-320-${locale}`);
  await context.close();
}

// --- A fresh personal best: hand-timed on the solve screen.
async function handSolve(page: Page) {
  await page.goto(`${BASE}/solve/cfop`);
  await page.waitForSelector('[data-ui="ScrambleHead"]');
  await page.waitForTimeout(800);
  // The inspection (on at first) starts with a tap; then the press held starts the timer.
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  await page.keyboard.down('Space');
  await page.waitForTimeout(500);
  await page.keyboard.up('Space');
  await page.waitForTimeout(700);
  await page.keyboard.press('Space');
  await page.waitForSelector('[data-ui="ResultTime"]');
}

for (const scheme of ['light', 'dark'] as const) {
  for (const width of [390, 1440]) {
    const context = await open({ scheme, width });
    const page = await context.newPage();
    await handSolve(page);
    await page.waitForSelector('[data-ui="ResultTime.judged"]');
    assert.equal(await page.locator('[data-ui="PbChip"]').count(), 0, 'no PB chip in developer mode');
    // Mid-sweep, held there, then after it.
    await page.waitForFunction(() => document.getAnimations().some((a) => (a as CSSAnimation).animationName === 'eval-sweep'));
    await page.evaluate(() => {
      const sweep = document.getAnimations().find((a) => (a as CSSAnimation).animationName === 'eval-sweep')!;
      sweep.pause();
      sweep.currentTime = 350 + 330;
    });
    await page.waitForTimeout(100);
    await shot(page, `pb-sweep-mid-${width}-${scheme}`);
    await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
    await page.waitForTimeout(100);
    assert.ok(await centred(page) < 1, 'the PB time centred');
    await shot(page, `pb-after-${width}-${scheme}`);
    await context.close();
  }
}

// --- Developer mode off: today's screen, its PB chip, no averages, no colour.
{
  const context = await open({ devMode: false });
  const page = await context.newPage();
  await handSolve(page);
  await page.waitForSelector('[data-ui="PbChip"]');
  assert.equal(await page.locator('[data-ui="ResultTime.averages"]').count(), 0);
  assert.equal(await page.locator('[data-ui="ResultTime.judged"]').count(), 0);
  await page.waitForTimeout(600);
  await shot(page, 'devmode-off-pb-390-light');
  await record(page, 'cfop', ids.stages, false);
  assert.equal(await page.locator('[data-ui="SolveStages.judged"], [data-ui="RecogShare.judged"]').count(), 0);
  await context.close();
}

// --- The preview forces each look on a slow solve.
for (const [preview, selector] of [['good', 'ResultTime.judged'], ['great', 'ResultTime.glow'], ['best', 'ResultTime.glow'], ['stages', 'SolveStages.judged']] as const) {
  const context = await open({ preview });
  const page = await context.newPage();
  await record(page, 'cfop', ids.slow);
  assert.ok(await page.locator(`[data-ui="${selector}"]`).count() > 0, `preview ${preview}`);
  await context.close();
}

// --- A shared solve's page has no history: nothing judged, no averages.
{
  const { encodeSolveLink } = await import('@/lib/solve/solve-link');
  const data = encodeSolveLink(cfop.find((s) => s.id === ids.great)!);
  const context = await open();
  const page = await context.newPage();
  await page.goto(`${BASE}/s?d=${data}`);
  await page.waitForSelector('[data-ui="ResultTime"]');
  await page.waitForTimeout(800);
  assert.equal(await page.locator('[data-ui="ResultTime.averages"], [data-ui="ResultTime.judged"]').count(), 0, 'a shared page is never judged');
  await context.close();
}

await browser.close();
console.log('solve evaluation in the browser: ok');
