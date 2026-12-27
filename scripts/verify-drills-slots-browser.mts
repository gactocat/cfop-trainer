// Run with Node 24, against the app built with a stand-in Supabase:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake npm run build
//   npm start -- -p 3100
//   node --import ./scripts/register-src-alias.mjs scripts/verify-drills-slots-browser.mts [base URL] [--shots <dir>]
//
// The F2L four-slot drill and the Drills advice in the browser, as
// verify-drills-browser.mts plays a developer (its session and the
// database's yes to is_developer answered here; the account's solves and
// practice times too).
//
// Gates: a guest and an account that is not a developer see no Drills and
// are sent to the top page from the drill. The Drills group's tiles, a row
// per stage. Advice: no records (five solves to go), three solves (two to
// go), solves with F2L stops (the lookahead, its figures as worked out
// here from the pauses put in), solves with a slow PLL recognition (two-side),
// practice times only (two-side with the slow cases passed on, opened).
// Four slots on the developer cube: a session of twelve, the pair put in its
// slot by the setup's inverse and twice into another slot (read as a wrong
// slot), each attempt's figures, and the session's; with the timer, a
// session timed by Space. `--shots` saves the screens at 390 and 1440 px,
// light and dark, in Japanese, and some at 390 light in English.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { F2L_DEFINITIONS } from '@/data/f2l-definitions';
import { MESSAGES } from '@/i18n/messages';
import { wrongSlotOf } from '@/lib/drills/f2l-slots';
import { quarter } from '@/lib/drills/weakness';
import { algorithmInPlace, type F2LSlotPlace } from '@/lib/f2l-slot';
import { invertAlg } from '@/lib/invert-alg';
import { SOLVED, type CubeState } from '@/lib/smart-cube/cube-state';
import { holdingFrame } from '@/lib/smart-cube/holding';
import { applyPlan, planSetup } from '@/lib/smart-cube/setup-guide';
import { formatSolveTime } from '@/lib/solve/solve-stats';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { makeSolve, seeded } from './drill-solves.mjs';

const args = process.argv.slice(2);
const option = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const BASE = (args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--shots') ?? 'http://localhost:3100').replace(/\/$/, '');
const SHOTS = option('--shots');
const SUPABASE = 'http://127.0.0.1:54321';
const USER_ID = '00000000-0000-4000-8000-000000000001';
const ja = MESSAGES.ja;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const fill = (text: string, params: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k]));

// --- The records

const random = seeded(20261215);
const day = (n: number) => new Date(Date.now() - n * 86_400_000 - 3_600_000);
const pausesOf = [[1500, 1200, 2000], [1300, 1100, 1800], [1600, 1400, 1250], [1200], [1700], [1100], [], []];
const STOPS = pausesOf.map((p, i) => makeSolve(random, day(i + 1), { f2lPauses: p, pllRecogMs: 600 }));
const recogs = [3200, 2800, 3500, 3000, 2600, 3100, 700, 800];
const RECOG = recogs.map((r, i) => makeSolve(random, day(i + 1), { pllRecogMs: r }));
const FEW = RECOG.slice(0, 3);
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
// Worked out here from what was put in.
const expectStops = {
  count: (Math.round(mean(pausesOf.map((p) => p.length)) * 10) / 10).toFixed(1),
  seconds: formatSolveTime(mean(pausesOf.map((p) => p.reduce((a, b) => a + b, 0))), { average: true }),
};
const expectRecog = { seconds: formatSolveTime(mean(recogs), { average: true }), best: formatSolveTime(quarter(recogs), { average: true }) };
const times = (seconds: number[]) => seconds.map((s, i) => ({ id: `t${i}${s}`, seconds: s, recordedAt: day(10 - i).toISOString(), scope: 'random' }));
const PRACTICE: Record<string, number[]> = {
  T: [1.5, 1.6, 1.4], Ua: [1.2, 1.3, 1.1], Ub: [1.4, 1.2, 1.3], H: [1.6, 1.5, 1.7], Z: [1.8, 1.7, 1.6], Aa: [1.9, 1.7, 1.8], Gb: [2.6, 2.4, 2.5], Ga: [2.2, 2.3, 2.4],
};
const practiceAlgorithms = Object.entries(PRACTICE).map(([pllId, s], i) => ({
  id: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`, pllId, auf: 'U0', algorithm: "R U R'", times: times(s), isStarred: true,
  createdAt: day(20).toISOString(), updatedAt: day(1).toISOString(), v: 1,
}));

// --- A stand-in Supabase

const now = Date.now();
const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const user = { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'developer@example.test', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date(now - 1e10).toISOString() };
const accessToken = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: USER_ID, aud: 'authenticated', role: 'authenticated', exp: Math.floor(now / 1000) + 86_400 })}.sig`;
const session = { access_token: accessToken, token_type: 'bearer', expires_in: 86_400, expires_at: Math.floor(now / 1000) + 86_400, refresh_token: 'refresh', user };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };

interface Records { solves?: SolveRecord[]; practice?: boolean; locale?: 'ja' | 'en' }

async function standIn(context: BrowserContext, developer: boolean, records: Records) {
  const document: Record<string, string> = { 'pll-app:locale:v1': records.locale ?? 'ja' };
  if (records.practice) document['pll-app:algorithms:v1'] = JSON.stringify(practiceAlgorithms);
  await context.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(request.url());
    const path = url.pathname;
    const json = (body: unknown) => route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (path === '/auth/v1/user') return json(user);
    if (path.startsWith('/auth/v1/token')) return json(session);
    if (path === '/rest/v1/rpc/is_developer') return json(developer);
    if (path === '/rest/v1/rpc/save_account_data') return json(2);
    if (path.startsWith('/rest/v1/rpc/')) return json(null);
    if (path === '/rest/v1/account_data') {
      const row = { data: document, revision: 1 };
      return json((request.headers().accept ?? '').includes('vnd.pgrst.object') ? row : [row]);
    }
    if (path === '/rest/v1/solves' && url.searchParams.get('event') === 'eq.cfop' && url.searchParams.get('select') === 'record') {
      return json((records.solves ?? []).map((record) => ({ record })));
    }
    return json([]);
  });
}

type Who = 'guest' | 'account' | 'developer';
async function open(browser: Browser, who: Who, { width = 390, scheme = 'light' as 'light' | 'dark', drills = {} as object, records = {} as Records } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width > 1000 ? 900 : 844 }, deviceScaleFactor: 2, colorScheme: scheme, serviceWorkers: 'block', locale: 'ja-JP' });
  await standIn(context, who === 'developer', records);
  await context.addInitScript(({ session, signedIn, drills, locale }) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    if (signedIn) localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
    localStorage.setItem('cfop:dev-mode:v1', JSON.stringify({ enabled: true }));
    localStorage.setItem('cfop:drills:v1', JSON.stringify({ settings: drills }));
    localStorage.setItem('pll-app:locale:v1', locale);
  }, { session, signedIn: who !== 'guest', drills, locale: records.locale ?? 'ja' });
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

// --- Gates and the group

async function gates(browser: Browser) {
  console.log('gates…');
  for (const who of ['guest', 'account'] as const) {
    const { context, page } = await open(browser, who);
    await page.goto(`${BASE}/`);
    await page.waitForSelector('[data-ui="LandingPage"] #solve');
    await page.waitForTimeout(2500);
    assert.equal(await page.locator('#drills').count(), 0, `${who}: no Drills on the top page`);
    await page.goto(`${BASE}/drills/f2l-slots`);
    await page.waitForURL((url) => ['/', '/ja'].includes(url.pathname), { timeout: 15_000 });
    await context.close();
  }
  const html = await (await fetch(`${BASE}/drills/f2l-slots`)).text();
  assert.ok(html.includes('noindex'), 'noindex');
  assert.ok(!(await (await fetch(`${BASE}/sitemap.xml`)).text()).includes('drills'), 'not in the sitemap');
  console.log('gates: ok');
}

/** The top page's Drills group with these records: its advice items and the note under them. */
async function advice(browser: Browser, records: Records, name: string, { width = 390, scheme = 'light' as 'light' | 'dark' } = {}) {
  const { context, page } = await open(browser, 'developer', { width, scheme, records });
  await page.goto(`${BASE}/`);
  await page.waitForSelector('[data-ui="DrillAdvice.note"]', { timeout: 20_000 });
  // The solves come in after the account: wait for the note to settle.
  await page.waitForTimeout(1500);
  const tiles = await page.locator('#drills [data-ui="LandingPage.entry"]').evaluateAll((links) => links.map((a) => a.getAttribute('href')));
  assert.deepEqual(tiles, [
    '/drills/cross-plan', '/drills/color-neutral', '/drills/f2l-lookahead', '/drills/f2l-slots', '/drills/pll-2side', '/drills/auf', '/drills/alg-repeat',
  ], 'tiles: the Cross row, F2L, then LL');
  // A row a stage: two, two and three tiles.
  const rows = await page.locator('#drills [data-ui="LandingPage.entry"]').evaluateAll((links) => links.map((a) => Math.round(a.getBoundingClientRect().top)));
  assert.deepEqual([...new Set(rows)].map((top) => rows.filter((r) => r === top).length), [2, 2, 3], 'rows of 2, 2 and 3');
  const items = await page.locator('[data-ui="DrillAdvice.item"]').evaluateAll((links) => links.map((a) => ({
    drill: a.getAttribute('data-drill'), href: a.getAttribute('href'), reason: a.querySelector('[data-ui="DrillAdvice.reason"]')?.textContent ?? '',
  })));
  const note = await page.locator('[data-ui="DrillAdvice.note"]').innerText();
  await page.locator('#drills').scrollIntoViewIfNeeded();
  await shot(page, `advice-${name}`);
  return { context, page, items, note };
}

async function adviceChecks(browser: Browser) {
  console.log('advice…');
  let r = await advice(browser, {}, 'empty');
  assert.equal(r.items.length, 0);
  assert.equal(r.note, fill(ja['drills.advice.more'], { count: 5 }), 'nothing yet: five to go');
  await r.context.close();

  r = await advice(browser, { solves: FEW.map((m) => m.record) }, 'few');
  assert.equal(r.items.length, 0);
  assert.equal(r.note, fill(ja['drills.advice.more'], { count: 2 }), 'three solves: two to go');
  await r.context.close();

  r = await advice(browser, { solves: STOPS.map((m) => m.record) }, 'stops');
  console.log('  stops:', r.items);
  assert.equal(r.items[0]?.drill, 'f2l-lookahead');
  assert.equal(r.items[0].reason, fill(ja['drills.advice.lookahead'], expectStops), 'the figures worked out here');
  assert.equal(r.note, fill(ja['drills.advice.from'], { solves: 8 }));
  await r.context.close();

  r = await advice(browser, { solves: RECOG.map((m) => m.record) }, 'recog');
  console.log('  recognition:', r.items);
  assert.equal(r.items[0]?.drill, 'pll-2side');
  assert.equal(r.items[0].reason, fill(ja['drills.advice.pllRecog'], expectRecog), 'the figures worked out here');
  await r.context.close();

  r = await advice(browser, { practice: true }, 'practice');
  console.log('  practice:', r.items);
  const twoSide = r.items.find((item) => item.drill === 'pll-2side')!;
  assert.equal(twoSide.href, '/drills/pll-2side?cases=Gb,Ga');
  // Gb, the slowest to repeat too, is not named a second time.
  assert.equal(r.items.length, 1, `one line for Gb: ${r.items.map((i) => i.drill)}`);
  assert.equal(twoSide.reason, fill(ja['drills.advice.pllPractice'], {
    cases: `${fill(ja['drills.advice.caseTime'], { name: 'Gb', seconds: '2.500' })}、${fill(ja['drills.advice.caseTime'], { name: 'Ga', seconds: '2.300' })}`, median: '1.650',
  }));
  assert.equal(r.note, fill(ja['drills.advice.more'], { count: 5 }), 'and the solves still to come');
  // Opened: the two-side drill with the two cases.
  await r.page.click('[data-ui="DrillAdvice.item"][data-drill="pll-2side"]');
  await r.page.waitForSelector('[data-ui="TwoSideDrill.intro"]', { timeout: 20_000 });
  await r.page.getByRole('radio', { name: fill(ja['drills.twoSide.named'], { count: 2 }) }).waitFor();
  assert.equal(await r.page.getByRole('radio', { name: fill(ja['drills.twoSide.named'], { count: 2 }) }).getAttribute('aria-checked'), 'true');
  await r.page.click('[data-ui="TwoSideDrill.start"]');
  await r.page.waitForSelector('[data-ui="TwoSideDrill.progress"]');
  assert.equal((await r.page.locator('[data-ui="TwoSideDrill.progress"]').innerText()).replace(/\s/g, ''), '1/2', 'a session of the two');
  await r.context.close();
  console.log('advice: ok');
}

// --- Four slots on the developer cube

const IDENTITY = holdingFrame('white-green');
const turnHeld = (state: CubeState, alg: string) => applyPlan(state, planSetup(alg, IDENTITY)!);

async function connectDevCube(page: Page) {
  await page.waitForFunction(() => 'connect' in ((window as unknown as { __devCube?: object }).__devCube ?? {}), null, { timeout: 15_000 });
  await page.evaluate(() => (window as unknown as { __devCube: { connect(): Promise<void> } }).__devCube.connect());
  const show = page.locator(`[aria-label="${ja['smartCube.test.show']}"]`);
  if (await show.count()) await show.first().click();
}
const hint = (page: Page, key: 'setup' | 'solution') => page.getByRole('button', { name: ja[`smartCube.test.hint.${key}`], exact: true });

async function readFigures(page: Page, scope: string) {
  return Object.fromEntries(await page.locator(`${scope} [data-ui="Figure"]`).evaluateAll((figures) =>
    figures.map((f) => [f.querySelector('dt')?.textContent?.trim(), f.querySelector('dd')?.textContent?.trim()])));
}

/** The moves that put this case's pair (set up for `place`) into another slot instead, in the grip the setup left. */
function intoAnotherSlot(setup: string, place: F2LSlotPlace, algorithm: string): { alg: string; into: F2LSlotPlace } {
  const state = turnHeld(SOLVED, setup);
  for (const into of (['FR', 'FL', 'BR', 'BL'] as const).filter((p) => p !== place)) {
    for (const u of ['', 'U', 'U2', "U'"]) {
      const alg = `${u} ${algorithmInPlace(algorithm, into)}`.trim();
      if (wrongSlotOf(turnHeld(state, alg), IDENTITY, place) === into) return { alg, into };
    }
  }
  throw new Error(`no other slot for ${setup}`);
}

async function slotsCube(browser: Browser, width: number, scheme: 'light' | 'dark', full: boolean) {
  const { context, page } = await open(browser, 'developer', { width, scheme, drills: { slotsWay: 'cube', slotsSet: 'one', slotsCase: 'F2L-1' } });
  await page.goto(`${BASE}/drills/f2l-slots`);
  await page.waitForSelector('[data-ui="SlotsDrill.intro"]', { timeout: 20_000 });
  await shot(page, 'slots-intro-cube');
  await connectDevCube(page);
  await page.click('[data-ui="SlotsDrill.start"]');
  const wrongAt = new Set([1, 6]);
  const attempts = full ? 12 : 2;
  const places: string[] = [];
  for (let i = 0; i < attempts; i++) {
    await hint(page, 'setup').waitFor({ timeout: 30_000 });
    const place = (await page.locator('[data-ui="SlotsDrill.target"]').getAttribute('data-place')) as F2LSlotPlace;
    places.push(place);
    if (i === 0) {
      await page.waitForTimeout(500);
      await shot(page, 'slots-setup');
    }
    // The setup: from solved the first time, then from wherever the last attempt left the cube.
    const solution = (await hint(page, 'solution').getAttribute('title'))!;
    await hint(page, 'setup').click();
    await page.getByText(fill(ja['drills.slots.ready'], { place: ja[`drills.slots.place.${place}`] })).waitFor({ timeout: 30_000 });
    if (i === 0) await shot(page, 'slots-ready');
    await page.waitForTimeout(800);
    if (wrongAt.has(i)) {
      const wrong = intoAnotherSlot(invertAlg(solution), place, F2L_DEFINITIONS['F2L-1'].primaryAlg);
      // A move every 300 ms, as a hand turns them.
      await page.evaluate(async (moves) => {
        const cube = (window as unknown as { __devCube: { turn(alg: string): boolean } }).__devCube;
        for (const move of moves) {
          cube.turn(move);
          await new Promise((r) => setTimeout(r, 300));
        }
      }, wrong.alg.split(' ').filter(Boolean));
      await page.waitForSelector('[data-ui="SlotsDrill.result"]', { timeout: 10_000 });
      const verdict = await page.locator('[data-ui="SlotsDrill.verdict"]').innerText();
      assert.ok(verdict.includes(fill(ja['drills.slots.wrong'], { place: ja[`drills.slots.place.${wrong.into}`], meant: ja[`drills.slots.place.${place}`] })), `wrong slot read: ${verdict}`);
      console.log(`  ${i + 1}: ${place}, put into ${wrong.into} (${wrong.alg}): wrong`);
      if (i === 1) await shot(page, 'slots-result-wrong');
    } else {
      await hint(page, 'solution').click();
      await page.waitForSelector('[data-ui="SlotsDrill.result"]', { timeout: 15_000 });
      const figures = await readFigures(page, '[data-ui="SlotsDrill.result"]');
      assert.equal(figures.Slot, place);
      assert.equal(figures.Stops, '0');
      assert.equal(figures.Regrips, '0', 'the developer cube sends one orientation: no regrips');
      assert.ok(Number(figures.Moves) > 0);
      assert.ok((await page.locator('[data-ui="SlotsDrill.verdict"]').innerText()).includes(fill(ja['drills.slots.right'], { place: ja[`drills.slots.place.${place}`] })));
      console.log(`  ${i + 1}: ${place}, right in ${figures.Time} s, ${figures.Moves} moves`);
      if (i === 0) await shot(page, 'slots-result-right');
    }
    // The session's bars: one per attempt so far.
    const bars = await page.locator('[data-ui="SlotsDrill.result"] [data-ui="SlotTrend.place"] .items-end > div').count();
    assert.equal(bars, i + 1, 'a bar per attempt');
    if (i === 4) await shot(page, 'slots-result-session');
    await page.locator('[data-ui="SlotsDrill.next"], [data-ui="SideStrip"] button').first().dispatchEvent('click');
  }
  if (full) {
    // Every round puts the case in every slot once.
    for (let r = 0; r < 3; r++) assert.deepEqual(places.slice(r * 4, r * 4 + 4).sort(), ['BL', 'BR', 'FL', 'FR'], `round ${r + 1}`);
    await page.waitForSelector('[data-ui="SlotsDrill.summary"]', { timeout: 10_000 });
    const figures = await readFigures(page, '[data-ui="SlotsDrill.summary"]');
    assert.equal(figures['Wrong slot'], '2');
    assert.equal(figures.Regrips, '0');
    assert.equal(await page.locator('[data-ui="SlotTrend.place"] .bg-rose-500').count(), 2, 'two red bars');
    assert.equal(await page.locator('[data-ui="SlotCompare.row"]').count(), 4);
    await shot(page, 'slots-summary-cube');
    await page.getByRole('radio', { name: 'Moves' }).click();
    await shot(page, 'slots-summary-moves');
  }
  await context.close();
}

// --- Four slots by the timer

async function slotsTimer(browser: Browser, width: number, scheme: 'light' | 'dark', locale: 'ja' | 'en' = 'ja', attempts = 12) {
  const { context, page } = await open(browser, 'developer', { width, scheme, drills: { slotsWay: 'timer', slotsSet: 'one', slotsCase: 'F2L-5' }, records: { locale } });
  await page.goto(`${BASE}/drills/f2l-slots`);
  await page.waitForSelector('[data-ui="SlotsDrill.intro"]', { timeout: 20_000 });
  await shot(page, 'slots-intro-timer');
  await page.click('[data-ui="SlotsDrill.start"]');
  for (let i = 0; i < attempts; i++) {
    await page.waitForSelector('[data-ui="SlotsDrill.target"]');
    // The setup made (the timer waits for it).
    await page.waitForSelector('[data-ui="ScrambleMoves"]', { timeout: 20_000 });
    await page.waitForTimeout(300);
    if (i === 0) await shot(page, 'slots-timer-setup');
    const place = (await page.locator('[data-ui="SlotsDrill.target"]').getAttribute('data-place'))!;
    await page.keyboard.down('Space');
    await page.waitForTimeout(700);
    await page.keyboard.up('Space');
    // The back slots 0.4 s slower.
    await page.waitForTimeout(isBack(place) ? 1200 : 800);
    await page.keyboard.press('Space');
    await page.waitForSelector('[data-ui="SlotsDrill.result"]', { timeout: 10_000 }).catch(async (error) => {
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `failed-timer-${i}.png`) });
      throw error;
    });
    const figures = await readFigures(page, '[data-ui="SlotsDrill.result"]');
    assert.ok(Number(figures.Time) >= 0.7 && Number(figures.Time) < 2, `timed by hand: ${figures.Time}`);
    if (i === 0) await shot(page, 'slots-timer-result');
    await page.waitForTimeout(350);
    await page.keyboard.press('Space');
  }
  if (attempts === 12) {
    await page.waitForSelector('[data-ui="SlotsDrill.summary"]', { timeout: 10_000 });
    const back = await page.locator('[data-ui="SlotsDrill.back"]').innerText();
    assert.ok(/0\.[3-5]\d/.test(back), `the back slots about 0.4 s longer: ${back}`);
    await shot(page, 'slots-summary-timer');
  }
  await context.close();
}
const isBack = (place: string) => place === 'BR' || place === 'BL';

const browser = await chromium.launch();
try {
  await gates(browser);
  await adviceChecks(browser);
  await slotsCube(browser, 390, 'light', true);
  await slotsTimer(browser, 390, 'light');
  if (SHOTS) {
    for (const [width, scheme] of [[390, 'dark'], [1440, 'light'], [1440, 'dark']] as const) {
      await advice(browser, { solves: STOPS.map((m) => m.record) }, 'stops', { width, scheme }).then((r) => r.context.close());
      await slotsCube(browser, width, scheme, true);
      await slotsTimer(browser, width, scheme);
    }
    await advice(browser, { solves: RECOG.map((m) => m.record), locale: 'en' }, 'recog-en').then((r) => r.context.close());
    await slotsTimer(browser, 390, 'light', 'en', 4);
  }
} finally {
  await browser.close();
}
console.log(`verify-drills-slots-browser: ok${SHOTS ? `, ${shotCount} shots in ${SHOTS}` : ''}`);
