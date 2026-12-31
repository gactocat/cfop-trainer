// Run with Node 24, against the built app with a stand-in Supabase:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fake npm run build
//   npm start -- -p 3100
//   node --import ./scripts/register-src-alias.mjs scripts/verify-dev-note-picture.mts [base URL] [--engine chromium|webkit] [--keep <folder for the pictures>]
//
// A developer note's picture shows the part chosen, in Chromium and WebKit at
// the size of an iPhone Duo's outer display, and nothing reaches a real
// Supabase. For parts of a short page, a long one scrolled down, the header
// and a dialog, a 3D cube and an area dragged: the picture saved is compared
// with the browser's own of the same place, taken before the choice. Between
// the choice and the saving the keyboard comes and goes as Safari's does on
// an iPhone (seen in the simulator): the page is scrolled as the comment's box
// gets the focus, the visual viewport shrinks, at the end of a page the window
// too, and the page is left there when the keyboard goes. Checked as well: the outline stays on its
// part, the comment's box off it, the page is back in its place, the note says where the part was
// when chosen, and the box is drawn before the page is copied.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit, type Browser, type BrowserType, type Page } from 'playwright';
import { expectWorkingBrowser, live } from './browser-state.mts';

const args = process.argv.slice(2);
const engineAt = args.indexOf('--engine');
const ENGINE = engineAt >= 0 ? args[engineAt + 1] : undefined;
const keepAt = args.indexOf('--keep');
const KEEP = keepAt >= 0 ? args[keepAt + 1] : undefined;
const BASE = (args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--engine' && args[i - 1] !== '--keep') ?? 'http://localhost:3100').replace(/\/$/, '');
const SUPABASE = 'http://127.0.0.1:54321';
const USER_ID = '00000000-0000-4000-8000-000000000001';
const SIZE = { width: 382, height: 580 };
/** How far Safari scrolled the page for the box. */
const PUSHED = 84;
/** How alike the picture and the page are, 1 the same: words elsewhere, or none, are near 0. */
const ALIKE = 0.8;

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const user = { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'developer@example.test', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const session = {
  access_token: `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: USER_ID, aud: 'authenticated', role: 'authenticated', exp: now + 86_400 })}.sig`,
  token_type: 'bearer', expires_in: 86_400, expires_at: now + 86_400, refresh_token: 'refresh', user,
};
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };

interface Rect { x: number; y: number; width: number; height: number }
interface Note { screenshot: string | null; viewport: { width: number; height: number }; target: { kind: string; rect: Rect; scroll: { y: number }; shot: { result: string; drawn: Rect } } }
interface Keyboard { up: boolean; styles: number; before: number | null }
type Held = typeof globalThis & { keyboard: Keyboard };

/** In the page: the keyboard as Safari's, and how much of the page was copied before the choice's next frame. */
function phone({ kept, pushed }: { kept: object; pushed: number }) {
  localStorage.setItem('sb-127-auth-token', JSON.stringify(kept));
  localStorage.setItem('cfop:dev-mode:v1', JSON.stringify({ enabled: true }));
  localStorage.setItem('cfop:dev-sample-data:v1', JSON.stringify('no-cube'));
  const keyboard: Keyboard = { up: false, styles: 0, before: null };
  (window as unknown as Held).keyboard = keyboard;
  Object.defineProperty(visualViewport!, 'height', { get: () => keyboard.up ? 272 : innerHeight });
  const inNote = (event: Event) => (event.target as Element).matches?.('[data-dev-layer] textarea');
  addEventListener('focusin', (event) => {
    if (!inNote(event)) return;
    keyboard.up = true;
    window.scrollBy({ top: pushed, behavior: 'instant' });
    visualViewport!.dispatchEvent(new Event('resize'));
  });
  addEventListener('focusout', (event) => {
    if (!inNote(event)) return;
    keyboard.up = false;
    visualViewport!.dispatchEvent(new Event('resize'));
  });
  const read = window.getComputedStyle;
  window.getComputedStyle = (...asked) => { keyboard.styles++; return read.apply(window, asked); };
  addEventListener('pointerup', () => {
    keyboard.styles = 0;
    keyboard.before = null;
    requestAnimationFrame(() => { keyboard.before = keyboard.styles; });
  }, true);
}

interface Part { what: string; path: string; find: string; /** Scrolled to this far from the window's top. */ top?: number; /** Dragged across, not pressed. */ area?: boolean; /** The window shrinks too. */ shrinks?: boolean; before?: (page: Page) => Promise<void> }
const PARTS: Part[] = [
  { what: 'a button of a short page', path: '/ja/f2l/F2L-1', find: '[data-ui="CaseLabelButton"]' },
  { what: 'a 3D cube', path: '/ja/f2l/F2L-1', find: 'twisty-player' },
  { what: 'a list’s menu', path: '/ja/oll', find: '[data-ui="ShowLabelMenu.button"]' },
  { what: 'the header’s button', path: '/stats', find: '[data-ui="SampleSwitch"] button, button[data-ui="SampleSwitch"]', top: 700 },
  { what: 'a choice far down', path: '/stats', find: '[data-ui="Panel"] [role="radiogroup"] [role="radio"][aria-checked="false"] >> nth=-1', top: 150 },
  // At the end of the page: the row could not be as near the window's top as this.
  { what: 'a row far down, as the window shrinks', path: '/solve/cfop/records', find: '[data-ui="SolveRow"] a >> nth=-2', top: 200, shrinks: true },
  { what: 'an area far down', path: '/solve/cfop/records', find: '[data-ui="SolveRow"] a >> nth=-8', top: 200, area: true },
  {
    what: 'a dialog’s button', path: '/ja/f2l/F2L-1', find: 'dialog[open] button:not([data-dev-layer] *) >> nth=-2',
    before: async (page) => {
      await live(page, '[data-ui="CaseLabelButton"]');
      await page.locator('[data-ui="CaseLabelButton"]').click();
      await page.locator('[data-ui="CaseLabelMenu.new"]').click();
      await page.waitForSelector('dialog[open]');
    },
  },
];

const rectOf = async (page: Page, find: string): Promise<Rect> => page.locator(find).evaluate((part) => { const { x, y, width, height } = part.getBoundingClientRect(); return { x, y, width, height }; });
const near = (a: Rect, b: Rect) => (['x', 'y', 'width', 'height'] as const).every((side) => Math.abs(a[side] - b[side]) <= 1.5);
const frames = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => { requestAnimationFrame(() => requestAnimationFrame(() => resolve())); }));

/** The correlation of both pictures' light within `part`, off its outline: `drawn` is what the note's shows of the window. */
async function likeness(browser: Browser, note: string, screen: Buffer, drawn: Rect, part: Rect, inset: number): Promise<number> {
  const page = await browser.newPage();
  const value = await page.evaluate(async ({ note, screen, drawn, part, inset, width }) => {
    const x = Math.max(part.x, drawn.x) + inset, y = Math.max(part.y, drawn.y) + inset;
    const w = Math.floor(Math.min(part.x + part.width, drawn.x + drawn.width) - inset - x), h = Math.floor(Math.min(part.y + part.height, drawn.y + drawn.height) - inset - y);
    const light = async (src: string, across: number, left: number, top: number) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const scale = image.naturalWidth / across;
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, (x - left) * scale, (y - top) * scale, w * scale, h * scale, 0, 0, w, h);
      const { data } = context.getImageData(0, 0, w, h);
      return Array.from({ length: w * h }, (_, i) => data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]);
    };
    const a = await light(note, drawn.width, drawn.x, drawn.y), b = await light(screen, width, 0, 0);
    const mean = (of: number[]) => of.reduce((sum, one) => sum + one, 0) / of.length;
    const ma = mean(a), mb = mean(b);
    let both = 0, aa = 0, bb = 0;
    for (let i = 0; i < a.length; i++) { both += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
    return aa && bb ? both / Math.sqrt(aa * bb) : 0;
  }, { note, screen: `data:image/png;base64,${screen.toString('base64')}`, drawn, part, inset, width: SIZE.width });
  await page.close();
  return value;
}

async function run(type: BrowserType) {
  const name = type.name();
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  const faults: string[] = [];

  for (const { what, path, find, top, area, shrinks, before } of PARTS) {
    const at = (words: string) => `${name}, ${what}: ${words}`;
    const expect = (ok: boolean, words: string) => { if (!ok) faults.push(at(words)); };
    const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 2, locale: path.startsWith('/ja') ? 'ja-JP' : 'en-US', colorScheme: 'dark', reducedMotion: 'reduce', serviceWorkers: 'block' });
    context.setDefaultTimeout(15_000);
    const saved = Promise.withResolvers<Note>();
    await context.route('**/api/dev-note', (route) => route.fulfill({ status: 204 }));
    await context.route(`${SUPABASE}/**`, (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const { pathname } = new URL(request.url());
      const json = (body: unknown) => route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (pathname.endsWith('/save_dev_note')) saved.resolve((JSON.parse(request.postData()!) as { p_note: Note }).p_note);
      if (pathname === '/auth/v1/user') return json(user);
      if (pathname.startsWith('/auth/v1/token')) return json(session);
      if (pathname.endsWith('/rpc/is_developer')) return json(true);
      if (pathname === '/rest/v1/account_data') {
        const row = { data: {}, revision: 1 };
        return json((request.headers().accept ?? '').includes('vnd.pgrst.object') ? row : [row]);
      }
      return json(pathname.startsWith('/rest/v1/rpc/') ? null : []);
    });
    await context.addInitScript(phone, { kept: session, pushed: PUSHED });
    const page = await context.newPage();
    await page.goto(`${BASE}${path}`);
    const pen = page.locator('[data-dev-layer] > div > button');
    await pen.waitFor();
    await before?.(page);
    await page.locator(find).waitFor();
    if (find === 'twisty-player') await page.waitForFunction(() => {
      const player = document.querySelector('twisty-player')!, place = player.parentElement!;
      // The 3D cube has taken the drawing's place.
      return getComputedStyle(player).opacity === '1' && !place.className.includes('animate-pulse') && !place.getAnimations({ subtree: true }).some(({ playState }) => playState === 'running');
    });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    if (top !== undefined) await page.locator(find).evaluate((part, to) => window.scrollTo({ top: scrollY + part.getBoundingClientRect().top - to, behavior: 'instant' }), top);
    if (what.startsWith('the header')) await page.evaluate(() => window.scrollTo({ top: 700, behavior: 'instant' }));
    await pen.click();
    await frames(page);
    const screen = await page.screenshot({ scale: 'device' });
    const part = await rectOf(page, find), scroll = await page.evaluate(() => scrollY);
    assert.ok(top === undefined || scroll > 300, at(`the page is scrolled (${scroll})`));

    // Chosen: the keyboard comes as the box gets the focus.
    if (area) {
      await page.mouse.move(part.x + 2, part.y + 2);
      await page.mouse.down();
      await page.mouse.move(part.x + part.width - 2, part.y + part.height * 2);
      await page.mouse.up();
    } else {
      await page.mouse.click(part.x + Math.min(12, part.width / 2), part.y + Math.min(part.height / 2, 60));
    }
    const box = page.locator('[data-dev-layer] textarea');
    await box.waitFor();
    assert.equal(await page.evaluate(() => (window as unknown as Held).keyboard.up), true, at('the box has the focus'));
    if (shrinks) await page.setViewportSize({ ...SIZE, height: 450 });
    await box.pressSequentially('abc');
    const outline = () => rectOf(page, '[data-dev-layer] .border-sky-500');
    const target = area ? { x: part.x + 2, y: part.y + 2, width: part.width - 4, height: part.height * 2 - 2 } : part;
    /** Where what was chosen is now. */
    const live_ = async (): Promise<Rect> => { const is = await rectOf(page, find); return { ...target, x: target.x + is.x - part.x, y: target.y + is.y - part.y }; };
    await frames(page);
    expect(near(await outline(), await live_()), `the outline left its part with the keyboard: ${JSON.stringify(await outline())}, the part ${JSON.stringify(await live_())}`);
    await page.waitForFunction(() => (window as unknown as Held).keyboard.before !== null);
    const copied = await page.evaluate(() => (window as unknown as Held).keyboard.before!);
    expect(copied < 100, `the page was copied before the box was drawn (${copied} styles read)`);

    // The text is confirmed: the keyboard goes.
    if (shrinks) await page.setViewportSize(SIZE);
    await box.evaluate((one: HTMLElement) => one.blur());
    await frames(page);
    expect(near(await outline(), await live_()), `the outline left its part as the keyboard went: ${JSON.stringify(await outline())}, the part ${JSON.stringify(await live_())}`);
    expect(await page.evaluate(() => scrollY) === scroll, `the page stayed scrolled to ${await page.evaluate(() => scrollY)}, not ${scroll}`);
    const form = await rectOf(page, '[data-dev-layer] form'), framed = await outline();
    expect(what.includes('3D') || form.y >= framed.y + framed.height || form.y + form.height <= framed.y, `the box lies over the part: ${JSON.stringify({ form, framed })}`);

    // Saved with the keyboard up again.
    await box.focus();
    await page.locator('[data-dev-layer] button[type="submit"]').evaluate((one: HTMLElement) => one.click());
    const note = await saved.promise;
    await page.locator('[data-dev-layer] form').waitFor({ state: 'detached' });
    await page.evaluate(() => { const { keyboard } = window as unknown as Held; keyboard.up = false; visualViewport!.dispatchEvent(new Event('resize')); });
    expect(await page.evaluate(() => scrollY) === scroll, 'the page did not go back after the saving');
    expect(near(note.target.rect, target) && Math.abs(note.target.scroll.y - scroll) <= 1 && note.viewport.height === SIZE.height, `the note says it was elsewhere: ${JSON.stringify({ ...note.target, viewport: note.viewport })}`);
    if (KEEP && note.screenshot) {
      const file = join(KEEP, `${name}-${what.replace(/\W+/g, '-')}`);
      writeFileSync(`${file}.jpg`, Buffer.from(note.screenshot.split(',')[1], 'base64'));
      writeFileSync(`${file}-screen.png`, screen);
    }
    if (note.screenshot) {
      const alike = await likeness(browser, note.screenshot, screen, note.target.shot.drawn, target, area ? 0 : 4);
      console.log(at(`alike ${alike.toFixed(3)}`));
      expect(alike >= ALIKE, `the picture does not show the part (alike ${alike.toFixed(3)}, wanted ${ALIKE})`);
    } else faults.push(at(`no picture: ${JSON.stringify(note.target.shot)}`));
    await context.close();
  }
  await browser.close();
  assert.deepEqual(faults, []);
}

for (const type of [chromium, webkit]) if (!ENGINE || ENGINE === type.name()) await run(type);
console.log('dev note picture: the part chosen, whatever the keyboard does');
