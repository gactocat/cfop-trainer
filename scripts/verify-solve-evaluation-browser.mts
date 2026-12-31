// Run with Node 24, against the app with a stand-in Supabase:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake npm run dev -- -p 3100
//   npx playwright install chromium   # once
//   node --import ./scripts/register-src-alias.mjs scripts/verify-solve-evaluation-browser.mts [base URL] [--shots <dir>]
//
// A result judged against the solver's recent solves (SolveEvaluation.tsx),
// for everyone, on the fixtures of scripts/evaluation-solves.mjs served for
// an account by a stand-in Supabase (nothing reaches a real one), developer
// mode off but where a preview is chosen. Checked: a fresh personal best has
// no PB chip, the averages under the time; nothing judged is pressed (no
// button, no reason line, no dotted line); a preview left chosen does nothing
// outside developer mode; a practice attempt that beats its algorithm's
// best time has the Best tag and the confetti; the time keeps its colour, plays its moment (the
// whole time's glow, a personal best's confetti) as a result first shows or while a
// preview is chosen, and a record reopened has nothing beside the time but
// a best's Best tag, still; a personal best preview tags the
// time, ao5, ao12, Moves and TPS, inside a 320 px window in every language
// and over no other value; the stages two green and two amber figures and
// a green recognition share; nothing is
// judged with fewer than 20 solves; Reduce Motion has no moment; and the
// time stays where it was throughout. The stages' stickers: a stage's best
// so far tagged Best, Fast and Slow on the others, Fast on a low
// recognition share, still on a record reopened and popping in after the
// time's moment while previewed, each within its row and over no other
// text, the table no wider, in every language at 320 px. No tag touches the
// digits it is on, as they are drawn, at 320, 390, 768 and 1280: in the
// table, the panel's head, on the time and the small values, and on a
// practice result's time.
// `--only stages` checks the stickers alone. `--shots` saves the screens for the
// owner at 390 and 1440 px, light and dark, the moments frame by frame and
// as a video.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { evaluationFixtures } from './evaluation-solves.mjs';

const args = process.argv.slice(2);
const option = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const BASE = (args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--shots' && args[i - 1] !== '--only') ?? 'http://localhost:3100').replace(/\/$/, '');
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

async function standIn(context: BrowserContext, developer: boolean) {
  await context.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(request.url());
    const json = (body: unknown, status = 200) => route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const path = url.pathname;
    if (path === '/auth/v1/user') return json(user);
    if (path.startsWith('/auth/v1/token')) return json(session);
    if (path === '/rest/v1/rpc/is_developer') return json(developer);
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

/** A context signed in to the stand-in; developer mode on only where asked (a preview chosen asks for it). */
async function open(options: { scheme?: 'light' | 'dark'; locale?: string; devMode?: boolean; width?: number; height?: number; preview?: string; reduced?: boolean; video?: string } = {}) {
  const { scheme = 'light', locale = 'ja-JP', preview = 'none', devMode = preview !== 'none', width = 390, reduced = false, video } = options;
  const viewport = { width, height: options.height ?? (width >= 1000 ? 900 : 844) };
  const context = await browser.newContext({
    viewport, deviceScaleFactor: 2, colorScheme: scheme, serviceWorkers: 'block', locale,
    reducedMotion: reduced ? 'reduce' : 'no-preference',
    ...(video ? { recordVideo: { dir: video, size: viewport } } : {}),
  });
  await standIn(context, devMode);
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

/** A solve's page, once its averages or its time are in. */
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

/** Nothing judged is pressed: no button, no focus, no reason line, no dotted line, and a press opens nothing. */
async function notPressed(page: Page) {
  const judged = page.locator('[data-ui="ResultTime.judged"], [data-ui$="Best"], [data-ui="SolveStages.judged"], [data-ui="RecogShare.judged"]');
  const problems = await judged.evaluateAll((all) => all.flatMap((e) => {
    const own = [e, ...e.querySelectorAll('*')];
    return [
      ...own.filter((x) => x.getAttribute('role') === 'button' || x.hasAttribute('tabindex')).map(() => `${(e as HTMLElement).dataset.ui} is a button`),
      ...own.filter((x) => getComputedStyle(x, '::after').borderBottomStyle === 'dotted').map(() => `${(e as HTMLElement).dataset.ui} is underlined`),
    ];
  }));
  assert.deepEqual(problems, [], 'nothing judged is pressed');
  if (await judged.count()) await judged.first().click({ force: true });
  assert.equal(await page.locator('[data-ui="ReasonTip"], [role="tooltip"]').count(), 0, 'no reason line');
}

// --- The stages' stickers: Best, Fast and Slow on the judged figures, Fast on a low recognition share.

/** The stages panel in view, its stickers' animations done. */
async function toStages(page: Page) {
  await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
  await page.locator('[data-ui="SolveStages"]').evaluate((table) => {
    const panel = table.closest('section') ?? table;
    window.scrollTo(0, window.scrollY + panel.getBoundingClientRect().top - 70);
  });
  await page.waitForTimeout(200);
}

/** The panel's own screenshot. */
const panelShot = async (page: Page, name: string) => {
  if (SHOTS) await page.locator('[data-ui="SolveStages"]').locator('xpath=ancestor::section[1]').screenshot({ path: join(SHOTS, `${name}.png`) });
};

/** The stickers' kinds in the table, top to bottom, and the recognition share's. */
const stageTags = (page: Page) => page.evaluate(() => ({
  table: [...document.querySelectorAll('[data-ui="SolveStages"] [data-ui$="Tag"]')].map((t) => t.textContent),
  recog: [...document.querySelectorAll('[data-ui="RecogShare"] [data-ui$="Tag"]')].map((t) => t.textContent),
  popping: [...document.querySelectorAll('[data-ui="SolveStages"] [data-ui$="Tag"], [data-ui="RecogShare"] [data-ui$="Tag"]')]
    .filter((t) => t.classList.contains('eval-pop')).length,
}));

/**
 * Every sticker within its row (below the rule over it, the head's line for
 * the first) and over no other text (a glyph's box from about a quarter of
 * its size under its line's top), and the table no wider than its box.
 */
const stageClash = (page: Page) => page.evaluate(() => {
  const problems: string[] = [];
  const box = document.querySelector('[data-ui="SolveStages"]')!.parentElement!;
  if (box.scrollWidth > box.clientWidth) problems.push(`the table is wider than its box (${box.scrollWidth} > ${box.clientWidth})`);
  if (document.documentElement.scrollWidth > document.documentElement.clientWidth) problems.push('the page scrolls sideways');
  const texts: { rect: DOMRect; text: string; node: Node }[] = [];
  const walker = document.createTreeWalker(document.querySelector('[data-ui="SolveStages"]')!.closest('section')!, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim() || node.parentElement?.closest('[data-ui$="Tag"], .sr-only')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const size = parseFloat(getComputedStyle(node.parentElement!).fontSize);
    for (const rect of range.getClientRects()) {
      texts.push({ rect: new DOMRect(rect.x, rect.y + size * 0.25, rect.width, rect.height - size * 0.5), text: node.textContent, node });
    }
  }
  for (const tag of document.querySelectorAll('[data-ui="SolveStages"] [data-ui$="Tag"], [data-ui="RecogShare"] [data-ui$="Tag"]')) {
    const t = tag.getBoundingClientRect();
    const own = tag.closest('[data-ui="SolveStages.judged"], [data-ui="RecogShare"] .font-mono')!;
    const row = tag.closest('[role="row"]');
    if (row) {
      const previous = row.previousElementSibling ?? row.parentElement!.previousElementSibling;
      const top = row.previousElementSibling ? row.getBoundingClientRect().top + 1 : previous!.getBoundingClientRect().bottom;
      if (t.top < top - 0.01) problems.push(`${tag.textContent} on ${own.textContent} reaches above its row by ${(top - t.top).toFixed(2)}`);
    }
    for (const { rect, text, node } of texts) {
      if (own.contains(node)) continue;
      const overlap = Math.min(t.right, rect.right) - Math.max(t.left, rect.left) > 0.5 && Math.min(t.bottom, rect.bottom) - Math.max(t.top, rect.top) > 0.5;
      if (overlap) problems.push(`${tag.textContent} on ${own.textContent} over ${text}`);
    }
    const ownText = own.getBoundingClientRect();
    if (t.left < 0 || t.right > document.documentElement.clientWidth) problems.push(`${tag.textContent} outside the window`);
    if (t.bottom > ownText.top + parseFloat(getComputedStyle(own).fontSize) * 0.36) problems.push(`${tag.textContent} over its own digits`);
  }
  return problems;
});

/**
 * Tags on their own figure's digits: each has 1 px or more over the ink of every character under it (a character's
 * box is taller than what is drawn in it), or is beside it.
 */
const onDigits = (page: Page) => page.evaluate(() => {
  const problems: string[] = [];
  const context = document.createElement('canvas').getContext('2d')!;
  const tags = [...document.querySelectorAll('[data-ui="BestTag"], [data-ui="FastTag"], [data-ui="SlowTag"]')];
  for (const tag of tags) {
    const t = tag.getBoundingClientRect();
    const own = tag.closest('[data-ui="SolveStages.judged"], [data-ui="ResultTime.judged"], [data-ui$="Best"], [data-ui="RecogShare"] .font-mono')!;
    const walker = document.createTreeWalker(own, NodeFilter.SHOW_TEXT);
    let room = Infinity;
    let read = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const style = getComputedStyle(node.parentElement!);
      if (tag.contains(node) || style.visibility !== 'visible') continue;
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      for (let i = 0; i < node.textContent!.length; i++) {
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const box = range.getBoundingClientRect();
        const ink = context.measureText(node.textContent![i]);
        if (!/\d/.test(node.textContent![i]) || box.width === 0) continue;
        read++;
        // The box is the font's ascent and descent, in screen pixels (the screen may be zoomed).
        const scale = box.height / (ink.fontBoundingBoxAscent + ink.fontBoundingBoxDescent);
        const top = box.top + (ink.fontBoundingBoxAscent - ink.actualBoundingBoxAscent) * scale;
        const left = box.left - ink.actualBoundingBoxLeft * scale;
        const right = box.left + ink.actualBoundingBoxRight * scale;
        if (Math.min(t.right, right) - Math.max(t.left, left) > 0) room = Math.min(room, top - t.bottom);
      }
    }
    if (read === 0) problems.push(`${tag.textContent}: no digits read`);
    if (room < 1) problems.push(`${tag.textContent} on ${own.textContent}: ${room.toFixed(2)} px over its digits`);
  }
  return { tags: tags.length, problems };
});

// No tag touches its figure's digits: the stages' and the head's, then a personal best's on the time and the small values.
for (const width of [320, 390, 768, 1280]) {
  const context = await open({ width, height: width === 768 ? 1024 : undefined });
  const page = await context.newPage();
  await record(page, 'cfop', ids.stages);
  assert.deepEqual(await onDigits(page), { tags: 5, problems: [] }, `${width}: no sticker on its digits`);
  assert.deepEqual(await stageClash(page), [], `${width}: the stickers clear`);
  await context.close();
  const best = await open({ width, height: width === 768 ? 1024 : undefined, preview: 'best' });
  const time = await best.newPage();
  await record(time, 'cfop', ids.slow);
  await time.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
  const { tags, problems } = await onDigits(time);
  assert.ok(tags >= 5, `${width}: the time, ao5, ao12, Moves and TPS tagged (${tags})`);
  assert.deepEqual(problems, [], `${width}: no Best on its digits`);
  await best.close();
}

// A record reopened (no preview): its own marks, still, not pressed.
for (const width of [390, 1440]) {
  for (const scheme of ['light', 'dark'] as const) {
    const context = await open({ scheme, width });
    const page = await context.newPage();
    await record(page, 'cfop', ids.stages);
    // The fixture: Cross's TPS and F2L 1's time the stage's best so far, F2L 4's Recog and PLL's time slow.
    assert.deepEqual(await stageTags(page), { table: ['Best', 'Best', 'Slow', 'Slow'], recog: ['Fast'], popping: 0 }, 'the stickers, still');
    await toStages(page);
    assert.deepEqual(await stageClash(page), [], `${width} ${scheme}: the stickers clear`);
    await panelShot(page, `stages-record-${width}-${scheme}`);
    await notPressed(page);
    await context.close();
  }
}

// The Stage marks preview: every sticker at once (a Best, a Fast, two Slow, the recognition share's Fast), popping in.
for (const width of [390, 1440]) {
  for (const scheme of ['light', 'dark'] as const) {
    const context = await open({ scheme, width, preview: 'stages' });
    const page = await context.newPage();
    await record(page, 'cfop', ids.great);
    const tags = await stageTags(page);
    assert.deepEqual([tags.table.toSorted(), tags.recog], [['Best', 'Fast', 'Slow', 'Slow'], ['Fast']], 'every sticker');
    assert.equal(tags.popping, 5, 'they pop in on a record while previewed');
    // After the time's moment, one after another, top to bottom.
    const delays = await page.evaluate(() => [...document.querySelectorAll('[data-ui="RecogShare"] .eval-pop, [data-ui="SolveStages"] .eval-pop')]
      .map((t) => parseFloat((t as HTMLElement).style.animationDelay)));
    assert.ok(delays[0] >= 350 + 1150, 'after the time\'s moment');
    assert.ok(delays.every((d, i) => i === 0 || d > delays[i - 1]), `staggered: ${delays}`);
    await toStages(page);
    assert.deepEqual(await stageClash(page), [], `${width} ${scheme}: the stickers clear`);
    await panelShot(page, `stages-all-${width}-${scheme}`);
    await shot(page, `stages-all-page-${width}-${scheme}`);
    await context.close();
  }
}

// 320 wide, every language: the stickers inside their rows, over nothing else, the table not wider; English at 390.
for (const [locale, width] of [['ja-JP', 320], ['en-US', 320], ['de-DE', 320], ['es-ES', 320], ['zh-CN', 320], ['zh-TW', 320], ['vi-VN', 320], ['fr-FR', 320], ['th-TH', 320], ['en-US', 390], ['ja-JP', 360], ['ja-JP', 375]] as const) {
  const context = await open({ locale, width, preview: 'stages' });
  const page = await context.newPage();
  await record(page, 'cfop', ids.great);
  await toStages(page);
  assert.deepEqual(await stageClash(page), [], `${locale} ${width}: the stickers clear`);
  await panelShot(page, `stages-all-${width}-${locale}`);
  await context.close();
}

// Reduce Motion: the stickers, still.
for (const scheme of ['light', 'dark'] as const) {
  const context = await open({ scheme, preview: 'stages', reduced: true });
  const page = await context.newPage();
  await record(page, 'cfop', ids.great);
  assert.equal(await page.locator('[data-ui="SolveStages"] [data-ui$="Tag"]').count(), 4);
  assert.equal(await page.evaluate(() => document.getAnimations().filter((a) => (a as CSSAnimation).animationName?.startsWith('eval-')).length), 0, 'nothing moves');
  await toStages(page);
  await panelShot(page, `stages-reduced-390-${scheme}`);
  await context.close();
}

// Scrolled under the cube kept in view above (a short window), no sticker shows through it: the ao5's Best, the stages'.
{
  const context = await open({ preview: 'stages', height: 560 });
  const page = await context.newPage();
  await record(page, 'cfop', ids.great);
  await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
  // Scrolled under the cube kept in view above, no sticker shows through it.
  const through = await page.evaluate(async () => {
    const kept = [...document.querySelectorAll('main *')].find((e) => getComputedStyle(e).position === 'sticky')!;
    // As far down as the page goes, the averages and the stages' head under it.
    window.scrollTo(0, document.documentElement.scrollHeight);
    await new Promise((done) => setTimeout(done, 200));
    const k = kept.getBoundingClientRect();
    const under = [...document.querySelectorAll('[data-ui$="Tag"]')].filter((tag) => {
      const t = tag.getBoundingClientRect();
      return t.top + t.height / 2 > k.top && t.top + t.height / 2 < k.bottom;
    });
    return {
      under: under.length,
      through: under.filter((tag) => {
        const t = tag.getBoundingClientRect();
        const top = document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2);
        return top !== null && (tag === top || tag.contains(top));
      }).map((tag) => tag.textContent),
    };
  });
  assert.ok(through.under >= 2, 'stickers scrolled under the cube');
  assert.deepEqual(through.through, [], 'no sticker over the cube kept in view');
  await shot(page, 'stages-under-cube-390-light');
  await context.close();
}

// A preview left chosen does nothing with developer mode off: the solve's own marks only.
{
  const context = await open({ preview: 'stages', devMode: false });
  const page = await context.newPage();
  await record(page, 'cfop', ids.stages);
  assert.deepEqual(await stageTags(page), { table: ['Best', 'Best', 'Slow', 'Slow'], recog: ['Fast'], popping: 0 }, 'no preview outside developer mode');
  await context.close();
}

// The result appearing, as a video at 390 light: the time's moment, then the stickers. The window tall enough for
// the time and the stages together, as the cube kept in view above would cover the time scrolled up to it.
if (SHOTS) {
  const recorded = await open({ preview: 'stages', video: join(SHOTS, 'video-stages'), height: 1320 });
  const started = Date.now();
  const page = await recorded.newPage();
  await record(page, 'cfop', ids.great);
  await page.evaluate(() => document.getAnimations().forEach((a) => { a.currentTime = 0; }));
  // Where the video's loaded page starts, to trim the load before it.
  console.log(`video-stages: the moment from ${((Date.now() - started) / 1000).toFixed(2)} s`);
  await page.waitForTimeout(3200);
  await recorded.close();
}

if (option('--only') === 'stages') {
  await browser.close();
  console.log('solve evaluation in the browser (stages): ok');
  process.exit(0);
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
        assert.equal(await judged.locator('svg, [data-ui="ResultTime.glow"]').count(), 0, `${look}: no mark, no glow`);
        assert.equal(await judged.getAttribute('data-look'), look === 'top25' ? 'good' : look === 'top10' ? 'great' : 'best', `${look} look`);
        assert.equal(await judged.locator('[data-ui="BestTag"]').count(), look === 'best' ? 1 : 0, `${look} Best tag`);
      }
      assert.ok(await centred(page) < 1, `${look}: the time centred`);
      assert.match(await page.locator('[data-ui="ResultTime.averages"]').innerText(), /ao5\s+\d+\.\d{3}(\s+Best)?\s+ao12\s+\d+\.\d{3}(\s+Best)?/);
      await toTime(page);
      await shot(page, `record-${look}-${width}-${scheme}`);
    }
    // The stages: two green, two amber and the green share.
    await record(page, 'cfop', ids.stages);
    const marks = page.locator('[data-ui="SolveStages.judged"]');
    assert.equal(await marks.count(), 4, 'four stage figures marked');
    assert.equal(await page.locator('[data-ui="RecogShare.judged"]').count(), 1, 'the share judged');
    await page.locator('[data-ui="SolveStages"]').scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, 200));
    await page.waitForTimeout(200);
    await shot(page, `stages-${width}-${scheme}`);
    await notPressed(page);
    await record(page, 'cfop', ids.great);
    await notPressed(page);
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

/** The time's place in the layout (the glow only scales what is drawn), to see that nothing moves while the moment plays. */
const digitsBox = (page: Page) => page.locator('[data-ui="ResultTime.judged"]').boundingBox();

/** A record's page opened with a preview chosen: the moment plays; held mid-way and after it. */
async function previewMoment(page: Page, look: 'good' | 'great' | 'best', name: string, mid: number) {
  await record(page, 'cfop', ids.slow);
  await page.waitForSelector('[data-ui="ResultTime.glow"]', { state: 'attached' });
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
      assert.equal(await page.locator('[data-ui="ResultTime.judged"]').getAttribute('data-look'), look, `${look}: its look`);
      assert.equal(await page.locator('[data-ui="ResultTime.judged"] svg').count(), 0, `${look}: no icon by the time`);
      assert.equal(await page.locator('[data-ui="ResultTime.confetti"]').count(), look === 'best' ? 1 : 0, `${look}: confetti`);
      if (look === 'best') {
        assert.equal(await page.locator('[data-ui="BestTag"]').count(), 5, 'Best on the time, ao5, ao12, Moves and TPS');
        await notPressed(page);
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
  await page.waitForSelector('[data-ui="ResultTime.glow"]', { state: 'attached' });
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

// --- Reduce Motion: the tags only, still.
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
  await context.close();
}

// --- 320 wide, every language, a personal best: every tag inside the window and over no other value.
for (const locale of ['ja-JP', 'en-US', 'de-DE', 'es-ES', 'zh-CN', 'zh-TW', 'vi-VN', 'fr-FR', 'th-TH']) {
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
  // The scramble itself, not its empty place: Space does nothing before there is one to time.
  await page.waitForFunction(() => (document.querySelector('[data-ui="ScrambleMoves"]')?.textContent?.match(/[RLUDFB]/g)?.length ?? 0) >= 5);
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
    assert.equal(await page.locator('[data-ui="PbChip"]').count(), 0, 'no PB chip');
    // Mid-moment, held there, then after it.
    await page.waitForSelector('[data-ui="ResultTime.confetti"]', { state: 'attached' });
    await page.waitForFunction(() => document.getAnimations().some((a) => (a as CSSAnimation).animationName === 'eval-glow'));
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

// --- A practice attempt that beats its algorithm's best time (a guest's T Perm, one earlier time of 9.5 s): the Best
// tag and the confetti on its time, no PB chip, nothing pressed; one slower than the best has nothing.
for (const scheme of ['light', 'dark'] as const) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: scheme, serviceWorkers: 'block', locale: 'ja-JP' });
  await context.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    const at = new Date(Date.now() - 86_400_000).toISOString();
    localStorage.setItem('pll-app:algorithms:v1', JSON.stringify([{
      id: 'alg-t', pllId: 'T', auf: 'U0', algorithm: "R U R' U' R' F R2 U' R' U' R U R' F'",
      times: [{ id: 'time-1', seconds: 9.5, recordedAt: at, scope: 'case' }], isStarred: true, createdAt: at, updatedAt: at,
    }]));
  });
  const page = await context.newPage();
  const attempt = async (ms: number) => {
    await page.waitForSelector('[data-ui="ScrambleHead"]');
    await page.waitForTimeout(600);
    await page.keyboard.down('Space');
    await page.waitForTimeout(600);
    await page.keyboard.up('Space');
    await page.waitForTimeout(ms);
    await page.keyboard.press('Space');
    await page.waitForSelector(':is([data-ui="PracticeResult.time"], [data-practice] [data-ui="ResultTime"])');
  };
  await page.goto(`${BASE}/pll/T/practice?alg=alg-t`);
  await attempt(800);
  await page.waitForSelector('[data-ui="ResultTime.confetti"]', { state: 'attached' });
  await holdAt(page, 760);
  await shot(page, `practice-pb-mid-390-${scheme}`);
  await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
  await page.waitForTimeout(100);
  assert.equal(await page.locator(':is([data-ui="PracticeResult.time"], [data-practice] [data-ui="ResultTime"]) [data-ui="BestTag"]').count(), 1, 'a practice PB has its Best tag');
  assert.equal(await page.locator('[data-ui="PbChip"]').count(), 0, 'no PB chip on a practice');
  await notPressed(page);
  await shot(page, `practice-pb-after-390-${scheme}`);
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: width === 768 ? 1024 : 844 });
    await page.waitForTimeout(150);
    assert.deepEqual(await onDigits(page), { tags: 1, problems: [] }, `practice ${width}: Best not on its digits`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  // Next, and an attempt slower than the best: nothing.
  await page.keyboard.press('Space');
  await attempt(1800);
  await page.waitForTimeout(400);
  assert.equal(await page.locator('[data-ui="ResultTime.judged"], [data-ui="BestTag"]').count(), 0, 'not a PB: nothing');
  await context.close();
}

// --- The preview forces each look on a slow solve.
for (const [preview, selector] of [['good', '[data-ui="ResultTime.judged"][data-look="good"]'], ['great', '[data-ui="ResultTime.judged"][data-look="great"]'],
  ['best', '[data-ui="BestTag"]'], ['stages', '[data-ui="SolveStages.judged"]']] as const) {
  const context = await open({ preview });
  const page = await context.newPage();
  await record(page, 'cfop', ids.slow);
  assert.ok(await page.locator(selector).count() > 0, `preview ${preview}`);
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
