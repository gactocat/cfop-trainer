// Run with Node 24, against the app built with a stand-in Supabase:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake npm run build
//   npm start -- -p 3100
//   node --import ./scripts/register-src-alias.mjs scripts/verify-cross-drills-browser.mts [base URL] [--shots <dir>] [--en]
//
// The cross drills (developer mode only for now, docs/drills.md) in the
// browser, as verify-drills-browser checks the others: the gates, then on
// the developer cube (window.__devCube):
//
// - Cross planning: the fewest shown in the inspection; the cross turned in
//   its fewest (the cube and scramble hidden from the first turn, two
//   seconds still ends it: solved, +0); part of it (not solved); all of it
//   and an R after (made, then broken); an X-cross in its fewest; and by
//   hand, the timer held, stopped and said solved, then not.
// - Colour neutral, choosing among six: a colour with more moves than the
//   easiest turned (read as that colour, the easiest named), the six
//   colours' fewest as the cross tables have them; a colour given, its
//   cross turned (solved in it); and by hand.
//
// `--shots` saves the screens at 390 and 1440 px, light and dark, in
// Japanese; `--en` one set in English at 390 px, light.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { MESSAGES } from '@/i18n/messages';
import { invertAlg } from '@/lib/invert-alg';
import { FACES, type Amount, type Face } from '@/lib/smart-cube/cube-state';
import { FACE_COLOUR, holdingFrame, userNotation, type CubeColour } from '@/lib/smart-cube/holding';
import { scrambleState } from '@/lib/solve/scramble';
import { crossDistances } from '@/lib/solver/optimal-cross';
import { stageOptimal } from '@/lib/solver/stage-optimal';

const args = process.argv.slice(2);
const option = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const BASE = (args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--shots') ?? 'http://localhost:3100').replace(/\/$/, '');
const SHOTS = option('--shots');
const SUPABASE = 'http://127.0.0.1:54321';
const USER_ID = '00000000-0000-4000-8000-000000000001';
let lang: 'ja' | 'en' = 'ja';
const m = () => MESSAGES[lang];
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const FRAME = holdingFrame('white-green');
/** The inspection's count. */
const INSPECTION = '[data-ui="SolveFrame"][data-stage="inspection"]';

// --- A stand-in Supabase (as verify-drills-browser)

const now = Date.now();
const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const user = { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'developer@example.test', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date(now - 1e10).toISOString() };
const accessToken = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: USER_ID, aud: 'authenticated', role: 'authenticated', exp: Math.floor(now / 1000) + 86_400 })}.sig`;
const session = { access_token: accessToken, token_type: 'bearer', expires_in: 86_400, expires_at: Math.floor(now / 1000) + 86_400, refresh_token: 'refresh', user };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };

async function standIn(context: BrowserContext, developer: boolean) {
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
      const row = { data: { 'pll-app:locale:v1': lang }, revision: 1 };
      return json((request.headers().accept ?? '').includes('vnd.pgrst.object') ? row : [row]);
    }
    return json([]);
  });
}

type Who = 'guest' | 'account' | 'developer';
async function open(browser: Browser, who: Who, { width = 390, scheme = 'light' as 'light' | 'dark', drills = {} as object } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width > 1000 ? 900 : 844 }, deviceScaleFactor: 2, colorScheme: scheme, serviceWorkers: 'block', locale: lang === 'ja' ? 'ja-JP' : 'en-US' });
  await standIn(context, who === 'developer');
  await context.addInitScript(({ session, signedIn, drills, lang }) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    if (signedIn) localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
    localStorage.setItem('cfop:dev-mode:v1', JSON.stringify({ enabled: true }));
    localStorage.setItem('cfop:drills:v1', JSON.stringify({ settings: drills }));
    localStorage.setItem('pll-app:locale:v1', lang);
  }, { session, signedIn: who !== 'guest', drills, lang });
  const page = await context.newPage();
  pages.push(page);
  page.on('pageerror', (error) => {
    if (/Transition was aborted/.test(error.message)) { console.log(`  (view transition aborted: ${error.message})`); return; }
    throw error;
  });
  return { context, page };
}

let shotCount = 0;
const pages: Page[] = [];
async function shot(page: Page, name: string) {
  console.log(`  at ${name}`);
  // Every drill screen's header names the drill beside back, as the other drills' do.
  if (name !== 'home') {
    const title = m()[name.startsWith('neutral') ? 'drills.neutral.title' : 'drills.cross.title'];
    const header = (await page.locator('[data-ui="AppHeader"]').innerText()).replace(/\s+/g, ' ');
    assert.ok(header.includes(title), `${name}: "${title}" in the header: ${header}`);
  }
  if (!SHOTS) return;
  const style = await page.addStyleTag({ content: `[data-ui="TestCubePanel"], [aria-label="${m()['smartCube.test.show']}"] { display: none !important; }` });
  await page.waitForTimeout(500);
  const { width } = page.viewportSize()!;
  const scheme = await page.evaluate(() => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  await page.screenshot({ path: join(SHOTS, `${name}-${width}-${scheme}${lang === 'en' ? '-en' : ''}.png`), fullPage: true });
  await style.evaluate((element) => (element as Element).remove());
  shotCount++;
}

// --- Gates

const PATHS = ['/drills/cross-plan', '/drills/color-neutral'];

async function gates(browser: Browser) {
  console.log('gates…');
  for (const who of ['guest', 'account'] as const) {
    const { context, page } = await open(browser, who);
    console.log(`  ${who}`);
    await page.goto(`${BASE}/`);
    await page.waitForSelector('[data-ui="LandingPage"] #solve');
    await page.waitForTimeout(2500);
    assert.equal(await page.locator('#drills').count(), 0, `${who}: no Drills on the top page`);
    for (const path of PATHS) {
      await page.goto(`${BASE}${path}`);
      await page.waitForURL((url) => ['/', '/ja'].includes(url.pathname), { timeout: 15_000 });
    }
    await context.close();
  }
  const { context, page } = await open(browser, 'developer');
  await page.goto(`${BASE}/`);
  await page.waitForSelector('#drills', { timeout: 15_000 });
  const links = await page.locator('#drills a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  for (const path of [...PATHS, '/drills/f2l-lookahead', '/drills/pll-2side']) assert.ok(links.includes(path), `${path} on the top page: ${links.join(' ')}`);
  await shot(page, 'home');
  await context.close();
  const sitemap = await (await fetch(`${BASE}/sitemap.xml`)).text();
  assert.ok(!sitemap.includes('drills'), 'not in the sitemap');
  for (const path of PATHS) assert.ok((await (await fetch(`${BASE}${path}`)).text()).includes('noindex'), `${path}: noindex`);
  console.log('gates: ok');
}

// --- The developer cube

async function connectDevCube(page: Page) {
  await page.waitForFunction(() => 'connect' in ((window as unknown as { __devCube?: object }).__devCube ?? {}), null, { timeout: 15_000 });
  await page.evaluate(() => (window as unknown as { __devCube: { connect(): Promise<void> } }).__devCube.connect());
  const show = page.locator(`[aria-label="${m()['smartCube.test.show']}"]`);
  if (await show.count()) await show.first().click();
}
const hint = (page: Page, key: 'solution' | 'scramble') => page.getByRole('button', { name: m()[`smartCube.test.hint.${key}`], exact: true });

/** The scramble run on the cube, and the cube ready: the inspection's screen. */
async function scrambleAndReady(page: Page): Promise<string> {
  await hint(page, 'scramble').waitFor({ timeout: 30_000 });
  // The scramble itself (the hint to run is a route to it from a cube that is not solved): the one offered backwards, undone.
  const back = page.getByRole('button', { name: m()['smartCube.test.hint.unscramble'], exact: true });
  const scramble = invertAlg((await back.getAttribute('title'))!);
  await hint(page, 'scramble').click();
  await page.waitForSelector(INSPECTION, { timeout: 30_000 });
  await page.locator('[data-ui="TimerFace.next"]').getByText(m()['timer.turn'], { exact: true }).filter({ visible: true }).waitFor({ timeout: 5_000 });
  return scramble;
}

/** Turn `moves` one at a time, `gapMs` apart, in the grip the scramble left. */
async function turnSlowly(page: Page, moves: string[], gapMs = 250) {
  await page.evaluate(async ({ moves, gapMs }) => {
    const cube = (window as unknown as { __devCube: { turn(alg: string): boolean } }).__devCube;
    for (const move of moves) {
      cube.turn(move);
      await new Promise((r) => setTimeout(r, gapMs));
    }
  }, { moves, gapMs });
}

async function figures(page: Page) {
  return Object.fromEntries(await page.locator('[data-ui="CrossDrill.attempt"] [data-ui="Figure"]').evaluateAll((figures) =>
    figures.map((f) => [f.querySelector('dt')?.textContent?.trim(), f.querySelector('dd')?.textContent?.trim()])));
}
const verdict = async (page: Page) => (await page.locator('[data-ui="CrossDrill.verdict"]').innerText()).trim();
const result = (page: Page) => page.waitForSelector('[data-ui="CrossDrill.result"]', { timeout: 30_000 });
async function next(page: Page) {
  await page.getByRole('button', { name: m()['trainer.noScramble.next'] }).first().dispatchEvent('click');
  await page.waitForSelector('[data-ui="ScrambleHead"]');
}
/** Each colour's fewest, from the cross tables, for the scramble as held. */
function fewestOf(scramble: string): Record<CubeColour, number> {
  const d = crossDistances(scrambleState(scramble, FRAME));
  return Object.fromEntries(FACES.map((f, i) => [FACE_COLOUR[f], d[i]])) as Record<CubeColour, number>;
}
const optimal = (scramble: string, colour: CubeColour) =>
  stageOptimal({ stage: 'cross', state: scrambleState(scramble, FRAME), frame: FRAME, colour, ends: true }).solutions;
/** A way as turns in the scramble's grip (no rotation, so the developer cube's grip stays as the scramble left it). */
const writeWay = (way: { turns: { face: Face; amount: Amount }[] }) => way.turns.map((turn) => userNotation(FRAME, turn.face, turn.amount));

async function sessionCount(page: Page, count: number) {
  const text = (await page.locator('[data-ui="CrossDrill.result"] [data-ui="Panel"]').innerText()).replace(/\s+/g, ' ');
  assert.ok(text.includes(`${count} / 10`), `${count} / 10: ${text}`);
  const places = page.locator('[data-ui="CrossDrill.timeTrend.place"]');
  assert.equal(await places.count(), 10, 'ten places');
  assert.equal(await page.locator('[data-ui="CrossDrill.timeTrend.bar"]').count(), count, 'a bar per attempt');
}

// --- Cross planning, on the cube

async function planCube(browser: Browser, width: number, scheme: 'light' | 'dark', full: boolean) {
  const { context, page } = await open(browser, 'developer', { width, scheme, drills: { crossTarget: true } });
  await page.goto(`${BASE}/drills/cross-plan`);
  await page.waitForSelector('[data-ui="CrossDrill.controls"]', { timeout: 20_000 });
  await page.waitForTimeout(800);
  await shot(page, 'plan-scramble');
  await connectDevCube(page);

  // Solved in the fewest: hidden from the first turn, two seconds still ends it.
  let scramble = await scrambleAndReady(page);
  const fewest = fewestOf(scramble).white;
  await page.getByText(m()['drills.cross.target'].replace('{count}', String(fewest))).waitFor({ timeout: 10_000 });
  await shot(page, 'plan-inspect');
  await hint(page, 'solution').click();
  await page.waitForSelector('[data-ui="CrossDrill.blind"]', { timeout: 5000 });
  // Both keep their places, out of sight (the scramble once it has faded).
  await page.waitForTimeout(300);
  assert.equal(await page.locator('[data-ui="ScrambleMoves"], [data-ui="VirtualCube"], [data-ui="VirtualCube"] twisty-player').evaluateAll((parts) => parts.filter((part) => part.checkVisibility({ visibilityProperty: true, opacityProperty: true })).length), 0, 'nothing of the cube or scramble while solving blind');
  await shot(page, 'plan-blind');
  await result(page);
  let f = await figures(page);
  console.log('solved:', f);
  assert.equal(await verdict(page), m()['drills.cross.verdict.solved']);
  assert.deepEqual([f.Moves, f.Fewest, f.Over], [String(fewest), String(fewest), '+0']);
  await shot(page, 'plan-result-solved');
  if (!full) { await context.close(); return; }
  await sessionCount(page, 1);

  // Part of it: not solved.
  await next(page);
  scramble = await scrambleAndReady(page);
  let way = writeWay(optimal(scramble, 'white')[0]);
  await turnSlowly(page, way.slice(0, -1));
  await result(page);
  f = await figures(page);
  console.log('not solved:', f);
  assert.equal(await verdict(page), m()['drills.cross.verdict.missed']);
  assert.equal(f.Over, '–');
  await shot(page, 'plan-result-missed');

  // All of it, then an R: made, then broken.
  await next(page);
  scramble = await scrambleAndReady(page);
  way = writeWay(optimal(scramble, 'white')[0]);
  await turnSlowly(page, [...way, 'R']);
  await result(page);
  const moves = way.length;
  assert.equal(await verdict(page), m()['drills.cross.verdict.broke'].replace('{moves}', String(moves)), 'broken, made at its fewest');
  await sessionCount(page, 3);
  const over = await page.locator('[data-ui="CrossDrill.overTrend.place"]').evaluateAll((els) => els.map((el) => el.querySelector('span')?.textContent?.trim() ?? ''));
  assert.deepEqual(over.slice(0, 4), ['+0', '×', '×', ''], 'over the fewest: +0, then two not solved');
  await shot(page, 'plan-result-broke');

  // An X-cross in its fewest.
  await page.getByRole('button', { name: m()['trainer.noScramble.next'] }).first().dispatchEvent('click');
  await page.getByRole('radio', { name: 'XCross' }).click();
  scramble = await scrambleAndReady(page);
  const x = stageOptimal({ stage: 'xcross', state: scrambleState(scramble, FRAME), frame: FRAME, colour: 'white' });
  await page.getByText(m()['drills.cross.target'].replace('{count}', String(x.fewest))).waitFor({ timeout: 15_000 });
  await hint(page, 'solution').click();
  await result(page);
  f = await figures(page);
  console.log('X-cross:', f, 'fewest', x.fewest);
  assert.deepEqual([f.Moves, f.Fewest, f.Over], [String(x.fewest), String(x.fewest), '+0']);
  await sessionCount(page, 1);
  await shot(page, 'plan-result-xcross');
  await context.close();
}

// --- By hand

/** Where the timer is pressed (docs/drills.md). */
const TIMER = '[data-ui="TimerFace"]';
/** The tap that starts the inspection. */
async function inspect(page: Page) {
  await page.locator(TIMER).click();
  await page.waitForSelector(INSPECTION);
}
async function holdAndGo(page: Page) {
  const box = (await page.locator(TIMER).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(500);
  await page.mouse.up();
}

async function planHand(browser: Browser, width: number, scheme: 'light' | 'dark', full: boolean) {
  const { context, page } = await open(browser, 'developer', { width, scheme });
  await page.goto(`${BASE}/drills/cross-plan`);
  await page.waitForSelector('[data-ui="ScrambleMoves"]', { timeout: 30_000 });
  await inspect(page);
  await page.waitForTimeout(1200);
  await shot(page, 'plan-hand-inspect');
  await holdAndGo(page);
  await page.waitForSelector('[data-ui="CrossDrill.blind"]');
  await page.waitForTimeout(1500);
  await page.mouse.click(10, 300);
  await page.waitForSelector('[data-ui="CrossDrill.report"]');
  await page.waitForTimeout(600); // A press sooner is taken for one of the stop's.
  await shot(page, 'plan-hand-report');
  await page.click('[data-ui="CrossDrill.solved"]');
  await result(page);
  let f = await figures(page);
  console.log('by hand, solved:', f);
  assert.ok(Number(f.Exec) >= 1.4 && Number(f.Exec) < 3, 'the time held');
  assert.ok(Number(f.Plan) >= 1, 'the inspection');
  assert.equal(await verdict(page), m()['drills.cross.verdict.solved']);
  await shot(page, 'plan-hand-result');
  if (!full) { await context.close(); return; }
  await next(page);
  await inspect(page);
  await holdAndGo(page);
  await page.waitForTimeout(800);
  await page.keyboard.press('Space');
  await page.waitForTimeout(600);
  await page.click('[data-ui="CrossDrill.notSolved"]');
  await result(page);
  f = await figures(page);
  assert.equal(await verdict(page), m()['drills.cross.verdict.missed']);
  const text = (await page.locator('[data-ui="CrossDrill.session"]').innerText()).replace(/\s+/g, ' ');
  assert.ok(text.includes('50%'), `half solved: ${text}`);
  await context.close();
}

// --- Colour neutral

async function neutralCube(browser: Browser, width: number, scheme: 'light' | 'dark', full: boolean) {
  const { context, page } = await open(browser, 'developer', { width, scheme, drills: { neutralSet: 'all', neutralWay: 'choose' } });
  await page.goto(`${BASE}/drills/color-neutral`);
  await page.waitForSelector('[data-ui="CrossDrill.controls"]', { timeout: 20_000 });
  await connectDevCube(page);
  let scramble = await scrambleAndReady(page);
  // A colour with more moves than the easiest.
  const fewest = fewestOf(scramble);
  const least = Math.min(...Object.values(fewest));
  const longer = (Object.keys(fewest) as CubeColour[]).find((c) => fewest[c] > least)!;
  await turnSlowly(page, writeWay(optimal(scramble, longer).find((w) => w.colour === longer)!), 200);
  await result(page);
  const f = await figures(page);
  console.log(`chose ${longer} (${fewest[longer]}), the easiest ${least}:`, f);
  assert.deepEqual([f.Moves, f.Fewest, f.Over], [String(fewest[longer]), String(fewest[longer]), '+0']);
  const easier = await page.locator('[data-ui="CrossDrill.easier"]').innerText();
  assert.ok(easier.includes(String(least)), `the easiest named: ${easier}`);
  // The six colours' fewest as the tables have them.
  const rows = await page.locator('[data-ui="CrossDrill.moves.row"]').evaluateAll((els) => els.map((el) => [el.querySelector('[role="img"]')?.getAttribute('aria-label'), el.lastElementChild?.textContent?.trim()]));
  const shown = Object.fromEntries(rows.filter(([name]) => name).map(([name, n]) => [name!.toLowerCase(), Number(n)]));
  assert.deepEqual(shown, fewest, 'six colours\' fewest');
  await shot(page, 'neutral-result-choose');
  if (!full) { await context.close(); return; }

  // A colour given: its badge at the top, its cross turned.
  await page.getByRole('button', { name: m()['trainer.noScramble.next'] }).first().dispatchEvent('click');
  await page.getByRole('radio', { name: m()['drills.neutral.given'] }).click();
  await page.waitForTimeout(500);
  await shot(page, 'neutral-scramble-given');
  scramble = await scrambleAndReady(page);
  const label = await page.locator('[data-ui="CrossDrill.colour"] [role="img"]').first().getAttribute('aria-label');
  const given = label!.toLowerCase() as CubeColour;
  await shot(page, 'neutral-inspect-given');
  await turnSlowly(page, writeWay(optimal(scramble, given).find((w) => w.colour === given)!), 200);
  await result(page);
  assert.equal(await verdict(page), m()['drills.cross.verdict.solved']);
  const badge = await page.locator('[data-ui="CrossDrill.result"] [data-ui="CrossDrill.colour"] [role="img"]').getAttribute('aria-label');
  assert.equal(badge!.toLowerCase(), given, 'solved in the colour given');
  await sessionCount(page, 1);
  await shot(page, 'neutral-result-given');
  await context.close();
}

async function neutralHand(browser: Browser) {
  const { context, page } = await open(browser, 'developer', { drills: { neutralSet: 'pair', neutralWay: 'choose' } });
  await page.goto(`${BASE}/drills/color-neutral`);
  await page.waitForSelector('[data-ui="ScrambleMoves"]', { timeout: 30_000 });
  await inspect(page);
  await holdAndGo(page);
  await page.waitForTimeout(700);
  await page.keyboard.press('Space');
  await page.waitForSelector('[data-ui="CrossDrill.report"]');
  await page.waitForTimeout(600); // A press sooner is taken for one of the stop's.
  // Choosing between two: the colour solved in.
  assert.equal(await page.locator('[data-ui="CrossDrill.report"] [role="img"]').count(), 2, 'the two colours to say');
  await page.locator('[data-ui="CrossDrill.report"] button').first().click();
  await result(page);
  assert.equal(await verdict(page), m()['drills.cross.verdict.solved']);
  assert.ok(await page.locator('[data-ui="CrossDrill.moves.row"]').count() === 6, 'six colours\' fewest by hand too');
  await context.close();
  console.log('neutral by hand: ok');
}

const browser = await chromium.launch();
try {
  if (args.includes('--en')) {
    lang = 'en';
    await planCube(browser, 390, 'light', false);
    await neutralCube(browser, 390, 'light', false);
  } else {
    await gates(browser);
    await planCube(browser, 390, 'light', true);
    await planHand(browser, 390, 'light', true);
    await neutralCube(browser, 390, 'light', true);
    await neutralHand(browser);
    if (SHOTS) {
      for (const [width, scheme] of [[390, 'dark'], [1440, 'light'], [1440, 'dark']] as const) {
        await planCube(browser, width, scheme, true);
        await planHand(browser, width, scheme, false);
        await neutralCube(browser, width, scheme, true);
      }
    }
  }
} catch (error) {
  // The screen it failed on, for a look.
  const last = pages[pages.length - 1];
  if (last && !last.isClosed()) await last.screenshot({ path: join(SHOTS ?? '.', 'failed.png'), fullPage: true }).catch(() => {});
  throw error;
} finally {
  await browser.close();
}
console.log(`verify-cross-drills-browser: ok${SHOTS ? `, ${shotCount} shots in ${SHOTS}` : ''}`);
