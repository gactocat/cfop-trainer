// Run with Node 24, against the app built with a stand-in Supabase:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake npm run build
//   npm start -- -p 3100
//   node --import ./scripts/register-src-alias.mjs scripts/verify-drills-ll-browser.mts [base URL] [--shots <dir>]
//
// The AUF and algorithm repeat drills (developer mode only for now,
// docs/drills.md) in the browser, a developer played by the browser as in
// verify-drills-browser.mts. Gates: a guest and an account that is not a
// developer are sent to the top page. AUF: the quiz answered right and
// wrong, then on the developer cube a clean attempt, one with U then U'
// back before the algorithm and one with a long stop before the AUF
// after. Algorithm repeat: the timer's time shared out, then on the
// developer cube three repetitions without a stop, with a stop before the
// same move each time, and with a wrong turn (gone on from). `--shots`
// saves each screen at 390 and 1440 px, light and dark, in Japanese, and
// one at 390 light in English.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { MESSAGES, type Locale } from '@/i18n/messages';

const args = process.argv.slice(2);
const option = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const BASE = (args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--shots') ?? 'http://localhost:3100').replace(/\/$/, '');
const SHOTS = option('--shots');
const SUPABASE = 'http://127.0.0.1:54321';
const USER_ID = '00000000-0000-4000-8000-000000000001';
const ja = MESSAGES.ja;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

// --- A stand-in Supabase (as verify-drills-browser.mts)

const now = Date.now();
const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const user = { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'developer@example.test', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date(now - 1e10).toISOString() };
const accessToken = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: USER_ID, aud: 'authenticated', role: 'authenticated', exp: Math.floor(now / 1000) + 86_400 })}.sig`;
const session = { access_token: accessToken, token_type: 'bearer', expires_in: 86_400, expires_at: Math.floor(now / 1000) + 86_400, refresh_token: 'refresh', user };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };

async function standIn(context: BrowserContext, developer: boolean, locale: Locale) {
  const accountDocument = {
    'pll-app:locale:v1': locale,
    // Two cases picked for PLL's Random: the AUF drill asks these.
    'pll-app:pll-random-selection:v1': JSON.stringify(['T', 'Ua']),
  };
  await context.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(request.url()).pathname;
    const json = (body: unknown) => route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (path === '/auth/v1/user') return json(user);
    if (path.startsWith('/auth/v1/token')) return json(session);
    if (path === '/rest/v1/rpc/is_developer') return json(developer);
    if (path === '/rest/v1/rpc/save_account_data') return json(2);
    if (path.startsWith('/rest/v1/rpc/')) return json(null);
    if (path === '/rest/v1/account_data') {
      const row = { data: accountDocument, revision: 1 };
      return json((request.headers().accept ?? '').includes('vnd.pgrst.object') ? row : [row]);
    }
    return json([]);
  });
}

type Who = 'guest' | 'account' | 'developer';
async function open(browser: Browser, who: Who, { width = 390, scheme = 'light' as 'light' | 'dark', drills = {} as object, locale = 'ja' as Locale } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width > 1000 ? 900 : 844 }, deviceScaleFactor: 2, colorScheme: scheme, serviceWorkers: 'block', locale: locale === 'ja' ? 'ja-JP' : 'en-US' });
  await standIn(context, who === 'developer', locale);
  await context.addInitScript(({ session, signedIn, drills, locale }) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    if (signedIn) localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
    localStorage.setItem('cfop:dev-mode:v1', JSON.stringify({ enabled: true }));
    localStorage.setItem('cfop:drills:v1', JSON.stringify({ settings: drills }));
    localStorage.setItem('pll-app:locale:v1', locale);
  }, { session, signedIn: who !== 'guest', drills, locale });
  const page = await context.newPage();
  page.on('pageerror', (error) => {
    if (/Transition was aborted/.test(error.message)) { console.log(`  (view transition aborted: ${error.message})`); return; }
    throw error;
  });
  return { context, page };
}

let shotCount = 0;
async function shot(page: Page, name: string) {
  console.log(`  at ${name}`);
  if (!SHOTS) return;
  const style = await page.addStyleTag({ content: `[data-ui="TestCubePanel"], [aria-label="${ja['smartCube.test.show']}"], [aria-label="${MESSAGES.en['smartCube.test.show']}"] { display: none !important; }` });
  await page.waitForTimeout(400);
  const { width } = page.viewportSize()!;
  const scheme = await page.evaluate(() => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  const lang = await page.evaluate(() => document.documentElement.lang);
  await page.screenshot({ path: join(SHOTS, `${name}-${width}-${scheme}${lang === 'en' ? '-en' : ''}.png`), fullPage: true });
  await style.evaluate((element) => (element as Element).remove());
  shotCount++;
}

async function connectDevCube(page: Page) {
  await page.waitForFunction(() => 'connect' in ((window as unknown as { __devCube?: object }).__devCube ?? {}), null, { timeout: 15_000 });
  await page.evaluate(() => (window as unknown as { __devCube: { connect(): Promise<void> } }).__devCube.connect());
  const show = page.locator(`[aria-label="${ja['smartCube.test.show']}"]`);
  if (await show.count()) await show.first().click();
}
const hint = (page: Page, key: 'setup' | 'solution') => page.getByRole('button', { name: ja[`smartCube.test.hint.${key}`], exact: true });

/** Turn `moves` on the developer cube one at a time, `gap` ms apart, with `pauses` (ms) before some of them. */
async function turnMoves(page: Page, moves: string[], gap: number, pauses: Record<number, number> = {}) {
  await page.evaluate(async ({ moves, gap, pauses }) => {
    const cube = (window as unknown as { __devCube: { turn(alg: string): boolean } }).__devCube;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    for (let i = 0; i < moves.length; i++) {
      await sleep(pauses[i] ?? gap);
      cube.turn(moves[i]);
    }
  }, { moves, gap, pauses });
}

async function figures(page: Page, scope: string) {
  return Object.fromEntries(await page.locator(`${scope} [data-ui="Figure"]`).evaluateAll((list) =>
    list.map((f) => [f.querySelector('dt')?.textContent?.trim(), f.querySelector('dd')?.textContent?.trim()])));
}

// --- Gates

async function gates(browser: Browser) {
  console.log('gates…');
  for (const who of ['guest', 'account'] as const) {
    const { context, page } = await open(browser, who);
    for (const path of ['/drills/auf', '/drills/alg-repeat']) {
      await page.goto(`${BASE}${path}`);
      await page.waitForURL((url) => ['/', '/ja'].includes(url.pathname), { timeout: 15_000 });
    }
    await page.waitForSelector('[data-ui="LandingPage"] #solve');
    await page.waitForTimeout(2000);
    assert.equal(await page.locator('#drills').count(), 0, `${who}: no Drills`);
    console.log(`  ${who}: sent to the top page, no Drills`);
    await context.close();
  }
  const { context, page } = await open(browser, 'developer');
  await page.goto(`${BASE}/`);
  await page.waitForSelector('#drills', { timeout: 15_000 });
  const hrefs = await page.locator('#drills a').evaluateAll((links) => links.map((a) => a.getAttribute('href')));
  for (const href of ['/drills/f2l-lookahead', '/drills/pll-2side', '/drills/auf', '/drills/alg-repeat']) assert.ok(hrefs.includes(href), `${href}: ${hrefs}`);
  await shot(page, 'home');
  await context.close();
  for (const path of ['/drills/auf', '/drills/alg-repeat']) {
    const html = await (await fetch(`${BASE}${path}`)).text();
    assert.ok(html.includes('noindex'), `${path}: noindex`);
  }
  const sitemap = await (await fetch(`${BASE}/sitemap.xml`)).text();
  assert.ok(!sitemap.includes('drills'), 'not in the sitemap');
  console.log('gates: ok');
}

// --- AUF: the quiz

async function aufQuiz(browser: Browser, width: number, scheme: 'light' | 'dark', locale: Locale = 'ja') {
  const { context, page } = await open(browser, 'developer', { width, scheme, locale, drills: { aufWay: 'quiz', aufAsk: 'post', aufSelected: true } });
  const m = MESSAGES[locale];
  await page.goto(`${BASE}/drills/auf`);
  await page.waitForSelector('[data-ui="AufDrill.intro"]', { timeout: 20_000 });
  await page.getByText(m['drills.twoSide.selected'].replace('{count}', '2')).waitFor();
  await shot(page, 'auf-intro');
  if (locale !== 'ja') { await context.close(); return; }
  await page.click('[data-ui="AufDrill.start"]');
  let right = 0;
  let wrong = 0;
  for (let i = 0; i < 10; i++) {
    const answers = page.locator('[data-ui="AufDrill.answers"]');
    await answers.locator('button:not([disabled])').first().waitFor();
    const correct = (await answers.getAttribute('data-answers'))!.split(' ').map(Number);
    const choices = [0, 1, 3, 2];
    // The first two wrong, the rest right.
    const pick = i < 2 ? choices.find((c) => !correct.includes(c))! : correct[0];
    if (i === 0) { await page.waitForTimeout(700); await shot(page, 'auf-question'); }
    await answers.locator('button').nth(choices.indexOf(pick)).click();
    if (i < 2) {
      const text = (await page.locator('[data-ui="AufDrill.feedback"]').innerText()).replace(/\s+/g, ' ');
      const names = correct.map((c) => (c === 0 ? ja['drills.auf.none'] : ['', 'U', 'U2', "U'"][c])).join(' / ');
      assert.ok(text.includes(ja['drills.auf.wrong'].replace('{auf}', names)), `the right AUF shown: ${text}`);
      if (i === 0) await shot(page, 'auf-wrong');
      await page.click('[data-ui="AufDrill.next"]');
      wrong++;
    } else {
      await page.locator('[data-ui="AufDrill.feedback"]').getByText(ja['drills.twoSide.correct']).waitFor();
      right++;
    }
  }
  await page.waitForSelector('[data-ui="AufDrill.summary"]', { timeout: 5000 });
  const summary = await page.locator('[data-ui="AufDrill.summary"]').innerText();
  assert.ok(summary.includes('80%'), `8 of 10: ${summary}`);
  assert.equal(await page.locator('[data-ui="AufDrill.summary"] [data-ui="DrillBars.place"]').count(), 10, 'ten places');
  await shot(page, 'auf-summary');
  console.log(`AUF quiz: ${right} right, ${wrong} wrong`);
  await context.close();
}

// --- AUF: on the developer cube

/** The clean turns split into the AUF before, the algorithm and the AUF after. */
function splitClean(clean: string) {
  const tokens = clean.split(' ');
  const auf = (t: string | undefined) => !!t && /^U2?'?$/.test(t);
  const pre = auf(tokens[0]) && tokens[1] && !auf(tokens[1]) ? [tokens.shift()!] : [];
  const post = auf(tokens[tokens.length - 1]) ? [tokens.pop()!] : [];
  return { pre, alg: tokens, post };
}

async function aufCubeAttempt(page: Page, how: 'clean' | 'hesitate' | 'stop') {
  await hint(page, 'setup').waitFor({ timeout: 30_000 });
  await page.waitForTimeout(300);
  await hint(page, 'setup').click();
  await page.getByText(ja['drills.auf.ready']).waitFor({ timeout: 30_000 });
  await page.waitForTimeout(600);
  const { pre, alg, post } = splitClean((await hint(page, 'solution').getAttribute('title'))!);
  const moves = [...(how === 'hesitate' ? ['U', "U'"] : []), ...pre, ...alg, ...post];
  const postAt = moves.length - post.length;
  await turnMoves(page, moves, 180, how === 'stop' && post.length ? { [postAt]: 1500 } : {});
  await page.waitForSelector('[data-ui="AufDrill.result"]', { timeout: 15_000 });
  const read = await figures(page, '[data-ui="AufDrill.result"]');
  const verdict = await page.locator('[data-ui="AufDrill.verdict"]').innerText();
  console.log(`  ${how}: ${JSON.stringify(read)} ${verdict}`);
  return { read, verdict, post: post.length > 0 };
}

async function aufCube(browser: Browser, width: number, scheme: 'light' | 'dark') {
  const { context, page } = await open(browser, 'developer', { width, scheme, drills: { aufWay: 'cube', aufSelected: true } });
  await page.goto(`${BASE}/drills/auf`);
  await page.waitForSelector('[data-ui="AufDrill.intro"]', { timeout: 20_000 });
  await shot(page, 'auf-cube-connect');
  await connectDevCube(page);
  await page.click('[data-ui="AufDrill.start"]');
  await hint(page, 'setup').waitFor({ timeout: 30_000 });
  await page.waitForTimeout(500);
  await shot(page, 'auf-cube-setup');

  let r = await aufCubeAttempt(page, 'clean');
  assert.equal(r.read['Pre-AUF'], 'OK');
  assert.ok(r.verdict.includes(ja['drills.auf.clean']), r.verdict);
  await shot(page, 'auf-cube-clean');
  await page.keyboard.press('Space');

  r = await aufCubeAttempt(page, 'hesitate');
  assert.equal(r.read['Pre-AUF'], '+2', 'U then U\' back: two extra');
  assert.ok(r.verdict.includes(ja['drills.auf.extraPre']), r.verdict);
  await shot(page, 'auf-cube-hesitate');
  await page.keyboard.press('Space');

  // A long stop needs an AUF after: up to five tries for a case with one.
  for (let i = 0; i < 5; i++) {
    r = await aufCubeAttempt(page, 'stop');
    if (r.post) break;
    await page.keyboard.press('Space');
  }
  assert.ok(r.post, 'a case with an AUF after');
  assert.ok(Number(r.read.Gap) >= 1.4, `the stop: ${r.read.Gap}`);
  assert.ok(r.verdict.includes(ja['drills.auf.longGap']), r.verdict);
  await shot(page, 'auf-cube-stop');
  // The rest of the session skipped, to its results.
  for (let guard = 0; guard < 12 && !(await page.locator('[data-ui="AufDrill.summary"]').count()); guard++) {
    await page.keyboard.press('Space');
    const skip = page.getByRole('button', { name: ja['drills.twoSide.skip'], exact: true });
    await Promise.race([skip.waitFor({ timeout: 10_000 }), page.waitForSelector('[data-ui="AufDrill.summary"]', { timeout: 10_000 })]).catch(() => {});
    if (await page.locator('[data-ui="AufDrill.summary"]').count()) break;
    await skip.click();
    await page.waitForSelector('[data-ui="AufDrill.result"]');
  }
  await page.waitForSelector('[data-ui="AufDrill.summary"]', { timeout: 10_000 });
  await shot(page, 'auf-cube-summary');
  await context.close();
  console.log('AUF cube: clean, U U\' before, a stop before the AUF after');
}

// --- Algorithm repeat

const T = "R U R' U' R' F R2 U' R' U' R U R' F'";

async function repTimer(browser: Browser, width: number, scheme: 'light' | 'dark', locale: Locale = 'ja') {
  const { context, page } = await open(browser, 'developer', { width, scheme, locale, drills: { repWay: 'timer', repSet: 'pll', repPick: 'case', repCase: 'T', repCount: 5 } });
  await page.goto(`${BASE}/drills/alg-repeat`);
  await page.waitForSelector('[data-ui="RepeatDrill.timer"]', { timeout: 20_000 });
  await page.waitForTimeout(500);
  await shot(page, 'reps-timer');
  if (locale !== 'ja') { await context.close(); return; }
  await page.keyboard.down('Space');
  await page.waitForTimeout(700);
  await page.keyboard.up('Space');
  await page.waitForTimeout(2500);
  await page.keyboard.press('Space');
  await page.waitForSelector('[data-ui="RepeatDrill.result"]', { timeout: 5000 });
  const read = await figures(page, '[data-ui="RepeatDrill.result"]');
  console.log('timer:', read);
  assert.ok(Math.abs(Number(read['Per rep']) * 5 - Number(read.Time)) < 0.01, 'the time shared out over five');
  await shot(page, 'reps-timer-result');
  await context.close();
}

async function repCube(browser: Browser, width: number, scheme: 'light' | 'dark') {
  const { context, page } = await open(browser, 'developer', { width, scheme, drills: { repWay: 'cube', repSet: 'pll', repPick: 'case', repCase: 'T', repCount: 3 } });
  await page.goto(`${BASE}/drills/alg-repeat`);
  await page.waitForSelector('[data-ui="RepeatDrill"]', { timeout: 20_000 });
  await shot(page, 'reps-cube-connect');
  await connectDevCube(page);
  await page.waitForSelector('[data-ui="RepeatDrill.progress"]');
  await page.waitForTimeout(500);
  await shot(page, 'reps-cube-ready');
  const moves = T.split(' ');

  // Three without a stop.
  await turnMoves(page, [...moves, ...moves, ...moves], 150);
  await page.waitForSelector('[data-ui="RepeatDrill.result"]', { timeout: 10_000 });
  let read = await figures(page, '[data-ui="RepeatDrill.result"]');
  console.log('  steady:', read);
  assert.equal(read.Stops, '0');
  await shot(page, 'reps-cube-steady');
  // Space goes on once the result has been up a moment (the press that brought it does not).
  await page.waitForTimeout(500);
  await page.keyboard.press('Space');

  // A stop of 900 ms before the seventh move (R2) each time.
  await page.waitForSelector('[data-ui="RepeatDrill.progress"]');
  const all = [...moves, ...moves, ...moves];
  await turnMoves(page, all, 150, { 6: 900, 20: 900, 34: 900 });
  await page.waitForSelector('[data-ui="RepeatDrill.result"]', { timeout: 10_000 });
  read = await figures(page, '[data-ui="RepeatDrill.result"]');
  console.log('  stops:', read);
  assert.equal(read.Stops, '3');
  const counts = await page.locator('[data-ui="RepeatDrill.byMove"] span > span:last-child').allInnerTexts();
  assert.equal(counts[6], '3', `three stops before the seventh move: ${counts}`);
  assert.equal(counts.filter((c) => c !== '0').length, 1, 'and nowhere else');
  assert.ok((await page.locator('[data-ui="RepeatDrill.verdict"]').innerText()).includes('R2'), 'the longest named by its move');
  await shot(page, 'reps-cube-stops');
  await page.waitForTimeout(500);
  await page.keyboard.press('Space');

  // A wrong turn in the second (F for R' at its third move): gone on from, the third clean.
  await page.waitForSelector('[data-ui="RepeatDrill.progress"]');
  await turnMoves(page, [...moves, 'R', 'U', 'F'], 150);
  await page.waitForSelector('[data-ui="RepeatDrill.goOn"]', { timeout: 5000 });
  await shot(page, 'reps-cube-mistake');
  await page.click('[data-ui="RepeatDrill.goOn"]');
  await turnMoves(page, moves, 150);
  await page.waitForSelector('[data-ui="RepeatDrill.result"]', { timeout: 10_000 });
  const rows = await page.locator('[data-ui="RepeatDrill.row"]').allInnerTexts();
  console.log('  mistake:', rows.map((r) => r.replace(/\s+/g, ' ')));
  assert.ok(rows[1].includes('×'), 'the second marked');
  await shot(page, 'reps-cube-broken');
  const bars = await page.locator('[data-ui="RepeatDrill.result"] [data-ui="Panel"] [data-ui="DrillBars"]').count();
  assert.equal(bars, 2, 'time and stops, two charts');
  await context.close();
  console.log('reps cube: steady, a stop before R2 each time, a wrong turn');
}

const browser = await chromium.launch();
try {
  await gates(browser);
  await aufQuiz(browser, 390, 'light');
  await aufCube(browser, 390, 'light');
  await repTimer(browser, 390, 'light');
  await repCube(browser, 390, 'light');
  if (SHOTS) {
    await aufQuiz(browser, 390, 'light', 'en');
    await repTimer(browser, 390, 'light', 'en');
    for (const [width, scheme] of [[390, 'dark'], [1440, 'light'], [1440, 'dark']] as const) {
      await aufQuiz(browser, width, scheme);
      await aufCube(browser, width, scheme);
      await repTimer(browser, width, scheme);
      await repCube(browser, width, scheme);
    }
  }
} finally {
  await browser.close();
}
console.log(`verify-drills-ll-browser: ok${SHOTS ? `, ${shotCount} shots in ${SHOTS}` : ''}`);
