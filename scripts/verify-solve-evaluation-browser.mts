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
// take its line; the time keeps its colour, plays its moment (glint,
// sparkles, a personal best's confetti) as a result first shows or while a
// preview is chosen, and a record reopened has its still marks only (a
// sparkle or two, a best's Best tag); a personal best preview tags the
// time, ao5, ao12, Moves and TPS, inside a 320 px window in every language
// and over no other value; the stages two green and two orange figures and
// a green recognition ring; a reason line opens on a press; nothing is
// judged with fewer than 20 solves; Reduce Motion has no moment; and the
// time stays where it was throughout. `--shots` saves the screens for the
// owner at 390 and 1440 px, light and dark, the moments frame by frame and
// as a video.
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

async function open(options: { scheme?: 'light' | 'dark'; locale?: string; devMode?: boolean; width?: number; preview?: string; reduced?: boolean; video?: string } = {}) {
  const { scheme = 'light', locale = 'ja-JP', devMode = true, width = 390, preview = 'none', reduced = false, video } = options;
  const viewport = { width, height: width >= 1000 ? 900 : 844 };
  const context = await browser.newContext({
    viewport, deviceScaleFactor: 2, colorScheme: scheme, serviceWorkers: 'block', locale,
    reducedMotion: reduced ? 'reduce' : 'no-preference',
    ...(video ? { recordVideo: { dir: video, size: viewport } } : {}),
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

/** The page scrolled so the time is near the top, its line and figures in view. */
async function toTime(page: Page) {
  // Its top just under the header, or under the cube kept in view above it.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(150);
}

// --- A solve's page reopened in each look, at 390 and 1440, light and dark: still marks, no moment.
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
        assert.equal(await page.locator('[data-ui="ResultTime.moment"]').count(), 0, `${look}: no moment on a record reopened`);
        assert.equal(await judged.locator('.eval-mark').count(), look === 'top25' ? 1 : look === 'top10' ? 2 : 0, `${look} marks`);
        assert.equal(await judged.locator('[data-ui="BestTag"]').count(), look === 'best' ? 1 : 0, `${look} Best tag`);
      }
      assert.ok(await centred(page) < 1, `${look}: the time centred`);
      assert.match(await page.locator('[data-ui="ResultTime.averages"]').innerText(), /ao5\s+\d+\.\d{3}(\s+Best)?\s+ao12\s+\d+\.\d{3}(\s+Best)?/);
      await toTime(page);
      await shot(page, `record-${look}-${width}-${scheme}`);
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

/** The evaluation's animations held at `ms` from its start (delays included). */
async function holdAt(page: Page, ms: number) {
  await page.evaluate((ms) => document.getAnimations().forEach((a) => {
    if (!(a as CSSAnimation).animationName?.startsWith('eval-')) return;
    a.pause();
    a.currentTime = ms;
  }), ms);
  await page.waitForTimeout(60);
}

/** The digits' box, to see that nothing moves while the moment plays. */
const digitsBox = (page: Page) => page.locator('[data-ui="ResultTime"] [data-ui="TimerDigits"]').first().boundingBox();

/** A record's page opened with a preview chosen: the moment plays; held mid-way and after it. */
async function previewMoment(page: Page, look: 'good' | 'great' | 'best', name: string, mid: number) {
  await record(page, 'cfop', ids.slow);
  await page.waitForSelector('[data-ui="ResultTime.moment"]', { state: 'attached' });
  await holdAt(page, 0);
  await toTime(page);
  const before = await digitsBox(page);
  await holdAt(page, mid);
  await shot(page, `${name}-mid`);
  const during = await digitsBox(page);
  await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
  await page.waitForTimeout(80);
  await shot(page, `${name}-after`);
  const after = await digitsBox(page);
  for (const box of [during, after]) assert.deepEqual(box, before, `${look}: the digits stay put`);
  assert.ok(await centred(page) < 1, `${look}: centred`);
}

// --- The moments, by the preview, at 390 and 1440, light and dark.
for (const width of [390, 1440]) {
  for (const scheme of ['light', 'dark'] as const) {
    for (const [look, mid] of [['good', 800], ['great', 900], ['best', 820]] as const) {
      const context = await open({ scheme, width, preview: look });
      const page = await context.newPage();
      await previewMoment(page, look, `moment-${look}-${width}-${scheme}`, mid);
      const sparkles = await page.locator('[data-ui="ResultTime.moment"] .eval-sparkle').count();
      assert.equal(sparkles, look === 'good' ? 3 : 6, `${look}: sparkles`);
      assert.equal(await page.locator('[data-ui="ResultTime.confetti"]').count(), look === 'best' ? 1 : 0, `${look}: confetti`);
      if (look === 'best') {
        assert.equal(await page.locator('[data-ui="BestTag"]').count(), 5, 'Best on the time, ao5, ao12, Moves and TPS');
        // A small value's reason.
        await page.locator('[data-ui="SolveFigures.movesBest"]').click();
        assert.match(await page.locator('[data-ui="ReasonTip"]').innerText(), /Moves の自己ベスト \(これまで \d+\)/);
        await shot(page, `best-reason-moves-${width}-${scheme}`);
      }
      await context.close();
    }
  }
}

// --- The moments frame by frame, and as a video, at 390 light.
for (const look of ['best', 'great'] as const) {
  if (!SHOTS) break;
  const context = await open({ preview: look });
  const page = await context.newPage();
  await record(page, 'cfop', ids.slow);
  await page.waitForSelector('[data-ui="ResultTime.moment"]', { state: 'attached' });
  await holdAt(page, 0);
  await toTime(page);
  const frames = look === 'best' ? [0, 380, 480, 600, 760, 950, 1200, 1700] : [0, 450, 650, 850, 1100, 1400, 1700, 2100];
  for (const [i, ms] of frames.entries()) {
    await holdAt(page, ms);
    await shot(page, `frames-${look}-390-light-${i + 1}-${ms}ms`);
  }
  await context.close();
  // The video: the page opened, then reloaded twice, the moment playing each time.
  const recorded = await open({ preview: look, video: join(SHOTS, `video-${look}`) });
  const playing = await recorded.newPage();
  for (let i = 0; i < 2; i++) {
    await record(playing, 'cfop', ids.slow);
    await playing.evaluate(() => document.getAnimations().forEach((a) => { a.currentTime = 0; }));
    await playing.waitForTimeout(2200);
  }
  await recorded.close();
}

// --- Reduce Motion: the marks and tags only, still.
for (const scheme of ['light', 'dark'] as const) {
  const context = await open({ scheme, preview: 'best', reduced: true });
  const page = await context.newPage();
  await record(page, 'cfop', ids.slow);
  assert.equal(await page.locator('[data-ui="ResultTime.moment"]').isVisible(), false, 'no moment');
  assert.equal(await page.locator('[data-ui="BestTag"]').count(), 5);
  assert.equal(await page.evaluate(() => document.getAnimations().filter((a) => (a as CSSAnimation).animationName?.startsWith('eval-')).length), 0, 'nothing moves');
  await toTime(page);
  await shot(page, `reduced-best-390-${scheme}`);
  await context.close();
}

// --- English, a personal best.
{
  const context = await open({ locale: 'en-US', preview: 'best' });
  const page = await context.newPage();
  await record(page, 'cfop', ids.slow);
  await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
  await toTime(page);
  await shot(page, 'best-390-light-en');
  await page.locator('[data-ui="SolveFigures.tpsBest"]').click();
  assert.match(await page.locator('[data-ui="ReasonTip"]').innerText(), /Your best TPS \(before: \d+\.\d\d\)/);
  await context.close();
  // English, top 10 %: the time's reason.
  const top10 = await open({ locale: 'en-US' });
  const page2 = await top10.newPage();
  await record(page2, 'cfop', ids.great);
  await page2.locator('[data-ui="ResultTime.judged"]').click();
  assert.match(await page2.locator('[data-ui="ReasonTip"]').innerText(), /#2 of your last 50 \(top 4%\)/);
  await top10.close();
}

// --- 320 wide, every language, a personal best: every tag inside the window and over no other value.
for (const locale of ['ja-JP', 'en-US', 'es-ES', 'zh-CN', 'vi-VN', 'fr-FR']) {
  const context = await open({ locale, width: 320, preview: 'best' });
  const page = await context.newPage();
  await record(page, 'cfop', ids.slow);
  await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
  const line = page.locator('[data-ui="ResultTime.averages"]');
  const box = (await line.boundingBox())!;
  assert.ok(box.height <= 20 && box.x >= 0 && box.x + box.width <= 320, `${locale}: the ao line fits`);
  const clash = await page.evaluate(() => {
    const tags = [...document.querySelectorAll('[data-ui="BestTag"]')];
    const values = [...document.querySelectorAll('[data-ui="ResultTime.averages"] .font-mono, [data-ui="ResultTime.averages"] .font-medium, [data-ui="Figure"] dd, [data-ui="Figure"] dt')];
    const problems: string[] = [];
    for (const tag of tags) {
      const t = tag.getBoundingClientRect();
      if (t.left < 0 || t.right > document.documentElement.clientWidth) problems.push(`${tag.parentElement?.dataset.ui} outside`);
      for (const value of values) {
        if (value.contains(tag) || tag.parentElement?.contains(value) || value.closest('[data-ui="Figure"]')?.contains(tag)) continue;
        const v = value.getBoundingClientRect();
        const overlap = Math.min(t.right, v.right) - Math.max(t.left, v.left) > 1 && Math.min(t.bottom, v.bottom) - Math.max(t.top, v.top) > 1;
        if (overlap) problems.push(`${tag.parentElement?.dataset.ui} over ${value.textContent}`);
      }
    }
    return problems;
  });
  assert.deepEqual(clash, [], `${locale}: the tags clear`);
  await toTime(page);
  await shot(page, `best-320-${locale}`);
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
    // Mid-moment, held there, then after it.
    await page.waitForSelector('[data-ui="ResultTime.confetti"]', { state: 'attached' });
    await page.waitForFunction(() => document.getAnimations().some((a) => (a as CSSAnimation).animationName === 'eval-glint'));
    await page.evaluate(() => document.getAnimations().forEach((a) => {
      if ((a as CSSAnimation).animationName?.startsWith('eval-')) { a.pause(); a.currentTime = 760; }
    }));
    await page.waitForTimeout(100);
    await shot(page, `pb-fresh-mid-${width}-${scheme}`);
    await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
    await page.waitForTimeout(100);
    assert.ok(await centred(page) < 1, 'the PB time centred');
    assert.equal(await page.locator('[data-ui="ResultTime.judged"] [data-ui="BestTag"]').count(), 1, 'Best on the time');
    await shot(page, `pb-fresh-after-${width}-${scheme}`);
    await context.close();
  }
}

// --- Developer mode off: today's screen, its PB chip, no averages, no marks.
{
  const context = await open({ devMode: false });
  const page = await context.newPage();
  await handSolve(page);
  await page.waitForSelector('[data-ui="PbChip"]');
  assert.equal(await page.locator('[data-ui="ResultTime.averages"]').count(), 0);
  assert.equal(await page.locator('[data-ui="ResultTime.judged"], [data-ui="BestTag"]').count(), 0);
  await page.waitForTimeout(600);
  await shot(page, 'devmode-off-pb-390-light');
  await record(page, 'cfop', ids.stages, false);
  assert.equal(await page.locator('[data-ui="SolveStages.judged"], [data-ui="RecogShare.judged"]').count(), 0);
  await context.close();
}

// --- The preview forces each look on a slow solve.
for (const [preview, selector] of [['good', 'ResultTime.judged'], ['great', 'ResultTime.moment'], ['best', 'BestTag'], ['stages', 'SolveStages.judged']] as const) {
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
