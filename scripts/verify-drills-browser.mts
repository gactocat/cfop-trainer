// Run with Node 24, against the app built with a stand-in Supabase:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake npm run build
//   npm start -- -p 3100
//   node --import ./scripts/register-src-alias.mjs scripts/verify-drills-browser.mts [base URL] [--shots <dir>]
//
// The drills (developer mode only for now, docs/drills.md) in the browser.
// A developer account is played by the browser (its session and the
// database's yes to is_developer answered here, as verify-shown-time-browser
// does); a guest and an account that is not a developer see no Drills on the
// top page and are sent there from the drills' pages.
//
// F2L lookahead, on the developer cube (window.__devCube): the scramble is
// run, then turned back move by move at the metronome's beats as the page
// lights them (on the beat: passed), with two beats left out (missed beats,
// not passed), and without a metronome, steadily with one long pause (one
// stop). A stop pressed shows its cube under the moves, which stay where they
// are; pressed again it closes, another one changes it, and Space still goes on.
// PLL two-side, with two cases picked: a quiz answered wrong (the
// case it was is shown, Next goes on) and then right, and the session's
// summary; then on the developer cube, a wrong PLL turned (read as that
// case) and the case's own solution (right), each after its setup.
// First, words that come after the page is drawn: a drill's guide has each row
// once, none left empty from before them.
// `--shots` saves each screen at 390 and 1440 px, light and dark, in Japanese.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { MESSAGES } from '@/i18n/messages';
import { invertAlg } from '@/lib/invert-alg';

const args = process.argv.slice(2);
const option = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const BASE = (args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--shots') ?? 'http://localhost:3100').replace(/\/$/, '');
const SHOTS = option('--shots');
const SUPABASE = 'http://127.0.0.1:54321';
const USER_ID = '00000000-0000-4000-8000-000000000001';
const ja = MESSAGES.ja;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

// --- A stand-in Supabase

const now = Date.now();
const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const user = { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'developer@example.test', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date(now - 1e10).toISOString() };
const accessToken = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: USER_ID, aud: 'authenticated', role: 'authenticated', exp: Math.floor(now / 1000) + 86_400 })}.sig`;
const session = { access_token: accessToken, token_type: 'bearer', expires_in: 86_400, expires_at: Math.floor(now / 1000) + 86_400, refresh_token: 'refresh', user };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
const accountDocument = {
  'pll-app:locale:v1': 'ja',
  // Two cases picked for PLL's Random: the quiz's session asks these.
  'pll-app:pll-random-selection:v1': JSON.stringify(['T', 'Ua']),
};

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
      const row = { data: accountDocument, revision: 1 };
      return json((request.headers().accept ?? '').includes('vnd.pgrst.object') ? row : [row]);
    }
    return json([]);
  });
}

type Who = 'guest' | 'account' | 'developer';
async function open(browser: Browser, who: Who, { width = 390, scheme = 'light' as 'light' | 'dark', drills = {} as object } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width > 1000 ? 900 : width > 600 ? 951 : 844 }, deviceScaleFactor: 2, colorScheme: scheme, serviceWorkers: 'block', locale: 'ja-JP' });
  await standIn(context, who === 'developer');
  await context.addInitScript(({ session, signedIn, drills }) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    if (signedIn) localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
    localStorage.setItem('cfop:dev-mode:v1', JSON.stringify({ enabled: true }));
    localStorage.setItem('cfop:drills:v1', JSON.stringify({ settings: drills }));
    localStorage.setItem('pll-app:locale:v1', 'ja');
  }, { session, signedIn: who !== 'guest', drills });
  const page = await context.newPage();
  page.on('pageerror', (error) => {
    // A view transition cut short on a busy machine is the browser's, not the page's.
    if (/Transition was aborted/.test(error.message)) { console.log(`  (view transition aborted: ${error.message})`); return; }
    throw error;
  });
  return { context, page };
}

let shotCount = 0;
async function shot(page: Page, name: string) {
  console.log(`  at ${name}`);
  if (!SHOTS) return;
  const style = await page.addStyleTag({ content: `[data-ui="TestCubePanel"], [aria-label="${ja['smartCube.test.show']}"] { display: none !important; }` });
  await page.waitForTimeout(400);
  const { width } = page.viewportSize()!;
  const scheme = await page.evaluate(() => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  await page.screenshot({ path: join(SHOTS, `${name}-${width}-${scheme}.png`), fullPage: true });
  await style.evaluate((element) => (element as Element).remove());
  shotCount++;
}

// --- Gates

async function gates(browser: Browser) {
  console.log('gates…');
  for (const who of ['guest', 'account'] as const) {
    const { context, page } = await open(browser, who);
    console.log(`  ${who}`);
    await page.goto(`${BASE}/`);
    await page.waitForSelector('[data-ui="LandingPage"] #solve');
    await page.waitForTimeout(2500);
    assert.equal(await page.locator('#drills').count(), 0, `${who}: no Drills on the top page`);
    for (const path of ['/drills/f2l-lookahead', '/drills/pll-2side']) {
      await page.goto(`${BASE}${path}`);
      // The top page in the reader's language (docs/i18n.md).
      await page.waitForURL((url) => ['/', '/ja'].includes(url.pathname), { timeout: 15_000 });
    }
    await context.close();
  }
  const { context, page } = await open(browser, 'developer');
  await page.goto(`${BASE}/`);
  await page.waitForSelector('#drills', { timeout: 15_000 });
  await shot(page, 'home');
  const hrefs = await page.locator('#drills a').evaluateAll((links) => links.map((a) => a.getAttribute('href')));
  for (const href of ['/drills/f2l-lookahead', '/drills/pll-2side']) assert.ok(hrefs.includes(href), `${href} on the top page: ${hrefs}`);
  await context.close();
  const sitemap = await (await fetch(`${BASE}/sitemap.xml`)).text();
  assert.ok(!sitemap.includes('drills'), 'not in the sitemap');
  const html = await (await fetch(`${BASE}/drills/pll-2side`)).text();
  assert.ok(html.includes('noindex'), 'noindex');
  console.log('gates: ok');
}

// --- The developer cube

async function connectDevCube(page: Page) {
  await page.waitForFunction(() => 'connect' in ((window as unknown as { __devCube?: object }).__devCube ?? {}), null, { timeout: 15_000 });
  await page.evaluate(() => (window as unknown as { __devCube: { connect(): Promise<void> } }).__devCube.connect());
  // The panel open, for its hint buttons.
  const show = page.locator(`[aria-label="${ja['smartCube.test.show']}"]`);
  if (await show.count()) await show.first().click();
}
const hint = (page: Page, key: 'setup' | 'solution' | 'scramble') => page.getByRole('button', { name: ja[`smartCube.test.hint.${key}`], exact: true });

// --- F2L lookahead

/** Turn `moves` (in the grip the scramble left) on the developer cube, one a beat as the page lights them, leaving out the beats in `skip`. */
async function turnOnBeats(page: Page, moves: string[], skip: number[] = []) {
  await page.evaluate(async ({ moves, skip }) => {
    const cube = (window as unknown as { __devCube: { turn(alg: string): boolean } }).__devCube;
    const lit = () => [...document.querySelectorAll('[data-ui="LookaheadDrill.beat"] span')].some((s) => s.className.includes('bg-emerald'));
    const nextBeat = () => new Promise<void>((resolve) => {
      let was = lit();
      const tick = () => {
        const now = lit();
        if ((now && !was) || !document.querySelector('[data-ui="LookaheadDrill.beat"]')) resolve();
        else { was = now; requestAnimationFrame(tick); }
      };
      requestAnimationFrame(tick);
    });
    let beat = 0;
    for (const move of moves) {
      while (skip.includes(beat)) { await nextBeat(); beat++; }
      await nextBeat();
      beat++;
      // F2L done before the scramble is all turned back: the lights are gone.
      if (!document.querySelector('[data-ui="LookaheadDrill.beat"]')) return;
      cube.turn(move);
    }
  }, { moves, skip });
}

async function steadyTurns(page: Page, moves: string[], gapMs: number, pauseAt: number, pauseMs: number) {
  await page.evaluate(async ({ moves, gapMs, pauseAt, pauseMs }) => {
    const cube = (window as unknown as { __devCube: { turn(alg: string): boolean } }).__devCube;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    for (let i = 0; i < moves.length; i++) {
      if (!document.querySelector('[data-ui="SolveFrame"]')) return;
      cube.turn(moves[i]);
      await sleep(i === pauseAt ? pauseMs : gapMs);
    }
  }, { moves, gapMs, pauseAt, pauseMs });
}

async function scrambleAndReady(page: Page, ready: string) {
  await hint(page, 'scramble').waitFor({ timeout: 30_000 });
  const scramble = (await hint(page, 'scramble').getAttribute('title'))!;
  await hint(page, 'scramble').click();
  await page.locator(`[data-ui="DrillGuide"][data-phase="ready"]`).waitFor({ state: 'attached', timeout: 30_000 });
  await page.getByRole('button', { name: new RegExp(ready) }).waitFor({ timeout: 30_000 });
  return scramble;
}

/** The result's figures by name, with a metronome's On beat, the big figure over the row. */
async function readFigures(page: Page) {
  const figures: Record<string, string> = Object.fromEntries(await page.locator('[data-ui="LookaheadDrill.result"] [data-ui="Figure"]').evaluateAll((figures) =>
    figures.map((f) => [f.querySelector('dt')?.textContent?.trim(), f.querySelector('dd')?.textContent?.trim()])));
  const onBeat = page.locator('[data-ui="LookaheadDrill.onBeat"]');
  if (await onBeat.count()) figures['On beat'] = (await onBeat.innerText()).replace(/\s/g, '');
  return figures;
}

/** The moves in notation under the line: four pairs in order, a move for each dot on the line, judged and stopped as the figures say. */
async function movesByPair(page: Page, figures: Record<string, string>) {
  const read = await page.locator('[data-ui="LookaheadDrill.result"]').evaluate((result) => {
    const all = (ui: string) => [...result.querySelectorAll(`[data-ui="${ui}"]`)];
    return {
      stages: all('DrillMoves.pair').map((pair) => (pair as HTMLElement).dataset.stage),
      moves: all('DrillMoves.move').map((move) => (move as HTMLElement).dataset.beat ?? null),
      stops: all('DrillMoves.stop').map((stop) => stop.textContent?.match(/[\d.:]+/)?.[0]),
      dots: result.querySelectorAll('[data-ui="DrillTimeline"] [aria-hidden].relative > span.-translate-y-1\\/2').length,
      wide: all('DrillMoves').some((list) => list.scrollWidth > list.clientWidth),
    };
  });
  assert.ok(read.stages.join() === 'f2l1,f2l2,f2l3,f2l4' || /^layer[12],layer[12]$/.test(read.stages.join()), `by pair: ${read.stages}`);
  assert.ok(read.moves.length > 0 && read.moves.length === read.dots, `a move for each dot: ${read.moves.length}, ${read.dots}`);
  assert.equal(read.wide, false, 'the moves wrap within the card');
  if (figures['On beat']) {
    assert.equal(`${Math.round((read.moves.filter((beat) => beat === 'on').length / read.moves.length) * 100)}%`, figures['On beat'], 'as many on the beat as the figure says');
  } else {
    assert.ok(read.moves.every((beat) => beat === null), 'no beat to be on');
    assert.equal(String(read.stops.length), figures.Stops, 'every stop among the moves');
  }
  if (read.stops.length) assert.ok(read.stops.includes(figures['Longest gap']), `the longest gap among the stops: ${read.stops}`);
}

/** The stops pressed: the cube opens, changes and closes under the moves, by pointer and by key, with nothing above it moved. */
async function stopsPressed(page: Page) {
  const stops = page.locator('button[data-ui="DrillMoves.stop"]');
  const scene = page.locator('[data-ui="DrillMoves.scene"]');
  const list = page.locator('[data-ui="DrillMoves"]');
  // The rows, moves, bars and stops themselves; the pressed one's chevron turns in its place.
  const places = () => list.evaluate((el) => [el, ...el.querySelectorAll('[data-ui]')].map((x) => { const r = x.getBoundingClientRect(); return [r.x, r.y + scrollY, r.width, r.height].map((v) => Math.round(v)).join(); }).join(' '));
  const count = await stops.count();
  assert.ok(count >= 2, `two stops to press: ${count}`);
  assert.equal(await scene.count(), 0, 'no cube before a press');
  const before = await places();
  const expanded = () => stops.evaluateAll((all) => all.map((x) => x.getAttribute('aria-expanded')));
  const only = (open: number) => Array.from({ length: count }, (_, i) => String(i === open));
  const heads: string[] = [];
  for (const i of [0, 1]) {
    // Dispatched where the developer cube's panel lies over the page; a pointer's press carries a click count.
    await stops.nth(i).dispatchEvent('click', { detail: 1 });
    await scene.waitFor();
    assert.deepEqual(await expanded(), only(i), 'one stop open');
    heads.push((await scene.locator('p').innerText()).replace(/\s+/g, ' '));
    assert.ok(heads[i].includes((await stops.nth(i).innerText()).match(/[\d.:]+s/)![0]), `the stop named: ${heads[i]}`);
    assert.equal(await scene.locator('svg[role="img"]').count(), 2, 'both views');
    const marked = (await scene.locator('figure').evaluateAll((all) => all.map((x) => (x as HTMLElement).dataset.marked ?? ''))).join(' ').split(' ').filter(Boolean);
    assert.deepEqual([...new Set(marked)].map((place) => place.length).sort(), [2, 3], `a corner and an edge, each in a view: ${marked}`);
    assert.equal(await places(), before, 'the moves stay where they are');
  }
  assert.ok(await scene.evaluate((el) => el.scrollWidth <= el.clientWidth), 'the cubes fit');
  await page.waitForFunction(() => { const r = document.querySelector('[data-ui="DrillMoves.scene"]')!.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }, null, { timeout: 5000 });
  await shot(page, 'f2l-result-stop');
  await stops.nth(1).dispatchEvent('click', { detail: 1 });
  assert.equal(await scene.count(), 0, 'pressed again: closed');
  assert.equal(await places(), before, 'and the moves where they were');
  // By key: Enter and Space press the stop, not Next.
  await stops.first().focus();
  await page.keyboard.press('Space');
  await scene.waitFor();
  await page.keyboard.press('Enter');
  assert.equal(await scene.count(), 0, 'opened by Space, closed by Enter');
  // After a pointer's press Space is Next's again.
  await stops.first().dispatchEvent('click', { detail: 1 });
  await scene.waitFor();
  await page.keyboard.press('Space');
  await page.waitForSelector('[data-ui="LookaheadDrill.result"]', { state: 'detached', timeout: 10_000 });
}

async function lookahead(browser: Browser, width: number, scheme: 'light' | 'dark', full: boolean) {
  const { context, page } = await open(browser, 'developer', { width, scheme, drills: { lookaheadMode: 'metronome', bpm: 90 } });
  await page.goto(`${BASE}/drills/f2l-lookahead`);
  await page.waitForSelector('[data-ui="LookaheadDrill.connect"]', { timeout: 20_000 });
  await shot(page, 'f2l-connect');
  await connectDevCube(page);
  await page.waitForSelector('[data-ui="SolveFrame"]');

  // On the beat: passed.
  let scramble = await scrambleAndReady(page, ja['drillGuide.lookahead.metronome.summary']);
  await page.waitForTimeout(600);
  await shot(page, 'f2l-ready');
  await turnOnBeats(page, invertAlg(scramble).split(' '));
  await page.waitForSelector('[data-ui="LookaheadDrill.result"]', { timeout: 60_000 });
  let figures = await readFigures(page);
  console.log('on the beat:', figures);
  // The page's lights are drawn a frame at a time; a busy frame may put one move off (the tolerance at 120 BPM is 100 ms).
  await movesByPair(page, figures);
  assert.ok(parseInt(figures['On beat']) >= 90, 'on the beat');
  assert.equal(figures.Missed, '0');
  assert.ok(await page.getByText(ja['drills.lookahead.passed'].replace('{bpm}', '95')).count(), 'passed: 95 BPM next');
  await shot(page, 'f2l-result-passed');
  if (!full) { await context.close(); return; }

  await sessionPanel(page, `${ja['drills.session']} · 90 BPM`, 1, []);

  // At 95 BPM (the tempo offered), two beats left out: missed, not passed.
  // Under the developer cube's panel on a phone: pressed as a tap would.
  await page.getByRole('button', { name: ja['drills.lookahead.useTempo'].replace('{bpm}', '95') }).dispatchEvent('click');
  await page.getByRole('button', { name: ja['trainer.noScramble.next'] }).first().dispatchEvent('click');
  scramble = await scrambleAndReady(page, ja['drillGuide.lookahead.metronome.summary']);
  await turnOnBeats(page, invertAlg(scramble).split(' '), [5, 6, 12, 13]);
  await page.waitForSelector('[data-ui="LookaheadDrill.result"]', { timeout: 60_000 });
  figures = await readFigures(page);
  console.log('two beats left out:', figures);
  await movesByPair(page, figures);
  assert.ok(Number(figures.Missed) >= 2, 'the two beats left out');
  assert.ok(Number(figures['Longest gap']) >= 1.2, 'two beats and more at 90 BPM');
  assert.ok(await page.getByText(ja['drills.lookahead.notPassed']).count(), 'not passed');
  // The session keeps its first tempo in its name; the attempt at 95 names its own.
  await sessionPanel(page, `${ja['drills.session']} · 90 BPM`, 2, ['', '95']);
  await shot(page, 'f2l-result-missed');
  await stopsPressed(page);

  // No metronome: steady, with one pause of 1.6 s.
  await page.getByRole('radio', { name: ja['drills.lookahead.flow'] }).click();
  scramble = await scrambleAndReady(page, ja['drillGuide.lookahead.flow.summary']);
  await steadyTurns(page, invertAlg(scramble).split(' '), 350, 4, 1600);
  await page.waitForSelector('[data-ui="LookaheadDrill.result"]', { timeout: 60_000 });
  figures = await readFigures(page);
  console.log('no stops, one pause:', figures);
  await movesByPair(page, figures);
  assert.equal(figures.Stops, '1');
  assert.ok(Number(figures['Longest gap']) >= 1.5 && Number(figures['Longest gap']) < 1.8, 'the pause');
  assert.ok(await page.getByText(ja['drills.lookahead.stopped']).count());
  // Another way of drilling is another session: one attempt, one bar.
  await sessionPanel(page, ja['drills.session'], 1, []);
  assert.ok(await page.getByText(ja['drills.trend.stops']).count(), 'the measure named');
  await shot(page, 'f2l-result-flow');
  await context.close();
}

/** The session panel: its name, its count, as many bars as attempts, the places numbered 1 to 10, and the tempos named under them. */
async function sessionPanel(page: Page, title: string, count: number, tempos: string[]) {
  const panel = page.locator('[data-ui="LookaheadDrill.result"] [data-ui="Panel"]');
  const text = (await panel.innerText()).replace(/\s+/g, ' ');
  assert.ok(text.includes(title), `named "${title}": ${text}`);
  assert.ok(text.includes(`${count} / 10`), `${count} / 10: ${text}`);
  const places = panel.locator('[data-ui="DrillTrend.place"]');
  assert.equal(await places.count(), 10, 'ten places');
  const read = await places.evaluateAll((els) => els.map((el) => ({
    bar: el.querySelector('.items-end > div') !== null,
    texts: [...el.querySelectorAll(':scope > span')].map((x) => x.textContent?.trim() ?? ''),
  })));
  assert.equal(read.filter((r) => r.bar).length, count, 'a bar per attempt');
  assert.deepEqual(read.map((r) => r.texts[1]), ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'], 'numbered 1 to 10');
  assert.deepEqual(read.slice(0, tempos.length).map((r) => r.texts[2] ?? ''), tempos, 'tempos under the bars');
}

// --- PLL two-side

const feedback = (page: Page) => page.locator('[data-ui="TwoSideDrill.feedback"]');
/** The case named in "正解は X Perm". */
async function revealed(page: Page): Promise<string> {
  const text = (await feedback(page).first().innerText()).replace(/\s+/g, ' ');
  const m = text.match(/正解は (\w+) Perm/);
  assert.ok(m, `the case shown: ${text}`);
  return m[1];
}

async function twoSideQuiz(browser: Browser, width: number, scheme: 'light' | 'dark') {
  const { context, page } = await open(browser, 'developer', { width, scheme, drills: { twoSideWay: 'quiz', twoSideSelected: true } });
  await page.goto(`${BASE}/drills/pll-2side`);
  await page.waitForSelector('[data-ui="TwoSideDrill.intro"]', { timeout: 20_000 });
  await page.getByText('選択中 (2)').waitFor();
  await shot(page, 'pll-intro');
  await page.click('[data-ui="TwoSideDrill.start"]');
  await page.waitForSelector('[data-ui="TwoSideDrill.answers"]');
  await page.waitForTimeout(800);
  await shot(page, 'pll-question');
  // Wrong: H is not among the two.
  await page.locator('[data-ui="TwoSideDrill.answers"] button', { hasText: /^H$/ }).click();
  const first = await revealed(page);
  assert.ok(['T', 'Ua'].includes(first));
  await shot(page, 'pll-wrong');
  await page.click('[data-ui="TwoSideDrill.next"]');
  // Right: the other one.
  const second = first === 'T' ? 'Ua' : 'T';
  await page.locator('[data-ui="TwoSideDrill.answers"] button:not([disabled])', { hasText: new RegExp(`^${second}$`) }).click();
  await page.getByText(ja['drills.twoSide.correct']).waitFor();
  await page.waitForSelector('[data-ui="TwoSideDrill.summary"]', { timeout: 5000 });
  const summary = await page.locator('[data-ui="TwoSideDrill.summary"]').innerText();
  assert.ok(/50%/.test(summary), 'half right');
  assert.ok(summary.includes(first), `the missed case listed: ${summary}`);
  await shot(page, 'pll-summary');
  await context.close();
  console.log(`quiz: ${first} missed, ${second} right`);
}

async function twoSideCube(browser: Browser, width: number, scheme: 'light' | 'dark') {
  const { context, page } = await open(browser, 'developer', { width, scheme, drills: { twoSideWay: 'cube', twoSideSelected: true } });
  await page.goto(`${BASE}/drills/pll-2side`);
  await page.waitForSelector('[data-ui="TwoSideDrill.intro"]', { timeout: 20_000 });
  await connectDevCube(page);
  await page.click('[data-ui="TwoSideDrill.start"]');
  // The setup, then a Jb perm turned: wrong, read as Jb.
  await hint(page, 'setup').waitFor({ timeout: 30_000 });
  await page.waitForTimeout(400);
  await shot(page, 'pll-cube-setup');
  await hint(page, 'setup').click();
  await page.getByText(ja['drills.twoSide.ready']).waitFor({ timeout: 30_000 });
  await page.waitForTimeout(700);
  await page.evaluate(() => (window as unknown as { __devCube: { turn(alg: string): boolean } }).__devCube.turn("R U R' F' R U R' U' R' F R2 U' R'"));
  await feedback(page).getByText('回したのは Jb Perm').waitFor({ timeout: 10_000 });
  const first = await revealed(page);
  await shot(page, 'pll-cube-wrong');
  await page.click('[data-ui="TwoSideDrill.next"]');
  // The next case's setup from where the cube is, then its own solution: right.
  await hint(page, 'setup').waitFor({ timeout: 30_000 });
  await hint(page, 'setup').click();
  await page.getByText(ja['drills.twoSide.ready']).waitFor({ timeout: 30_000 });
  await page.waitForTimeout(900);
  await hint(page, 'solution').click();
  await feedback(page).getByText(ja['drills.twoSide.correct']).waitFor({ timeout: 15_000 });
  const ms = Number((await feedback(page).innerText()).match(/(\d+\.\d+)/)?.[1]);
  assert.ok(ms >= 0.8 && ms < 3, `recognition from the setup done to the first turn: ${ms}`);
  await page.waitForSelector('[data-ui="TwoSideDrill.summary"]', { timeout: 5000 });
  const summary = await page.locator('[data-ui="TwoSideDrill.summary"]').innerText();
  assert.ok(/50%/.test(summary) && summary.includes(first));
  await context.close();
  console.log(`cube: ${first} turned as Jb (wrong), then right in ${ms} s`);
}

/** The guide's rows are drawn before developer mode's words are in, all with an empty name, and none may stay when the named ones come. */
async function guideRows(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale: 'ja-JP' });
  await standIn(context, true);
  await context.addInitScript((entries) => { for (const [key, value] of entries) localStorage.setItem(key, value); }, [['sb-127-auth-token', JSON.stringify(session)], ['cfop:dev-mode:v1', '{"enabled":true}'], ['pll-app:locale:v1', 'ja']]);
  let held = false;
  await context.route(/\/_next\/static\/media\/dev\.ja\.\w+\.json/, async (route) => { held = true; await new Promise((resolve) => setTimeout(resolve, 1500)); await route.continue(); });
  const page = await context.newPage();
  await page.goto(`${BASE}/drills/f2l-lookahead`);
  const guide = page.locator('[data-ui="DrillGuide"]');
  await guide.locator('dt', { hasText: /\S/ }).first().waitFor({ state: 'attached', timeout: 15_000 });
  assert.ok(held, 'no words were held back');
  const names = await guide.locator('dl > div > dt').allTextContents();
  assert.ok(names.length > 0 && names.every((name) => name.trim() !== ''), `the guide's rows: ${JSON.stringify(names)}`);
  assert.equal(new Set(names).size, names.length, `the guide's rows: ${JSON.stringify(names)}`);
  await context.close();
  console.log(`guide: ${names.length} rows once its words are in, each named`);
}

const browser = await chromium.launch();
try {
  await guideRows(browser);
  await gates(browser);
  await lookahead(browser, 390, 'light', true);
  await twoSideQuiz(browser, 390, 'light');
  await twoSideCube(browser, 390, 'light');
  if (SHOTS) {
    for (const [width, scheme] of [[390, 'dark'], [1440, 'light'], [1440, 'dark']] as const) {
      await lookahead(browser, width, scheme, true);
      await twoSideQuiz(browser, width, scheme);
      await twoSideCube(browser, width, scheme);
    }
  }
} finally {
  await browser.close();
}
console.log(`verify-drills-browser: ok${SHOTS ? `, ${shotCount} shots in ${SHOTS}` : ''}`);
