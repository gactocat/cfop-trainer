// Run with Node 24, against a running app (npm run build && npm start):
// node scripts/verify-header-logo.mts [base URL, default http://localhost:3000]
//
// The header's logo (HeaderLogo) is placed the same way on a page opened
// directly and on one reached by a client-side move: a link from the top
// page (which has no header, so the row and the logo mount together; the
// logo once never showed there), back and forward, and a link between two
// pages with a header. Every frame is recorded from the move on: the logo
// shows in the first frame the header does, in its final kind and place,
// so it never comes late, goes, or jumps.
import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
/** A page and the page that links to it. */
const PAGES = [['/f2l', '/'], ['/oll', '/'], ['/pll', '/'], ['/pll/Ua', '/pll'], ['/solve/cfop', '/'], ['/stats', '/']] as const;
/** The lists: Select, the labels' pull-down and Random leave no room for the logo on a phone, so its icon is checked from a wider window. */
const LISTS: readonly string[] = ['/f2l', '/oll', '/pll'];
/** Widths at which the row leaves no room for the logo (a list's three buttons, or a long title): it never shows there. */
const NO_ROOM = [[390, LISTS], [320, ['/pll', '/solve/cfop']]] as const;
/** Widths and the logo each shows, on every page above. */
const WIDTHS = [[1440, 'full'], [500, 'icon'], [390, 'icon']] as const;
const pagesAt = (width: number) => PAGES.filter(([path]) => width === 1440 || LISTS.includes(path) === (width === 500));

/** Per frame: the logo's kind (none with a header and no logo, - with no header) and its box. */
function recordFrames() {
  const w = window as unknown as { frames_: string[] };
  w.frames_ = [];
  const tick = () => {
    const logo = document.querySelector('[data-ui="AppHeader.logo"]');
    // The page's icons (a list's Select and Random) are marked +: the logo is placed with them.
    const icons = document.querySelector('#header-actions')?.children.length ? '+' : '';
    let frame = document.querySelector('[data-ui="AppHeader"]') ? `none${icons}` : '-';
    if (logo) {
      const box = logo.getBoundingClientRect();
      frame = `${logo.getAttribute('data-logo')}@${Math.round(box.left)},${Math.round(box.top)}${icons}`;
    }
    if (w.frames_.at(-1) !== frame) w.frames_.push(frame);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

async function frames(page: Page): Promise<string[]> {
  await page.waitForTimeout(1500);
  return page.evaluate(() => {
    const w = window as unknown as { frames_: string[] };
    const seen = w.frames_;
    w.frames_ = [];
    return seen;
  });
}

/** The logo's part of a frame, without the page's icons' mark. */
const logoOf = (frame: string) => frame.replace(/\+$/, '');

/** After a move, the frames with the header show one logo, `at`, in one place: the same as when the page is opened directly. */
function check(seen: string[], at: string, where: string) {
  const header = seen.slice(seen.findIndex((frame) => frame !== '-')).map(logoOf);
  assert.ok(header.length > 0 && !header.includes('-'), `${where}: header frames ${seen.join(' > ')}`);
  assert.ok(header.every((frame) => frame === at), `${where}: the logo should be ${at} throughout, was ${seen.join(' > ')}`);
}

const browser = await chromium.launch();
let checked = 0;
try {
  for (const [width, kind] of WIDTHS) {
    const context = await browser.newContext({ viewport: { width, height: 800 } });
    await context.addInitScript(recordFrames);
    const page = await context.newPage();
    for (const [path, from] of pagesAt(width)) {
      const where = `${path} ${width}px`;
      await page.goto(BASE + path, { waitUntil: 'networkidle' });
      const loaded = await frames(page);
      const at = logoOf(loaded.at(-1)!);
      assert.ok(at.startsWith(`${kind}@`), `${where} (opened directly): the logo is ${at}, not ${kind}`);
      // Prerendered without it (the row is measured in the browser), the
      // logo comes as the page starts and then stays as it is.
      const first = loaded.findIndex((frame) => logoOf(frame) === at);
      assert.ok(loaded.slice(first).every((frame) => logoOf(frame) === at), `${where} (opened directly): ${loaded.join(' > ')}`);

      await page.goto(BASE + from, { waitUntil: 'networkidle' });
      await frames(page);
      for (const move of ['a link', 'a link again', 'forward']) {
        if (move === 'forward') {
          await page.goBack();
          await page.waitForURL(BASE + from);
          await frames(page);
          await page.goForward();
        } else {
          if (move === 'a link again') {
            await page.goBack();
            await page.waitForURL(BASE + from);
            await frames(page);
          }
          await page.click(`a[href="${path}"]`);
        }
        await page.waitForURL(BASE + path);
        check(await frames(page), at, `${where} (by ${move} from ${from})`);
        checked++;
      }
      // The logo itself leads to the top page; and on again from there.
      await page.click('[data-ui="AppHeader.logo"]');
      await page.waitForURL(`${BASE}/`);
      await frames(page);
      if (from !== '/') {
        await page.click(`a[href="${from}"]`);
        await page.waitForURL(BASE + from);
        await frames(page);
      }
      await page.click(`a[href="${path}"]`);
      await page.waitForURL(BASE + path);
      check(await frames(page), at, `${where} (after the logo led to the top page)`);
      checked++;
    }
    await context.close();
  }
  for (const [width, paths] of NO_ROOM) {
    const context = await browser.newContext({ viewport: { width, height: 700 } });
    await context.addInitScript(recordFrames);
    const page = await context.newPage();
    for (const path of paths) {
      await page.goto(BASE + path, { waitUntil: 'networkidle' });
      const loaded = await frames(page);
      assert.ok(loaded.every((frame) => frame.startsWith('none') || frame === '-'), `${path} ${width}px (opened directly): ${loaded.join(' > ')}`);
      await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
      await frames(page);
      await page.click(`a[href="${path}"]`);
      await page.waitForURL(BASE + path);
      const moved = await frames(page);
      assert.ok(moved.every((frame) => frame.startsWith('none') || frame === '-'), `${path} ${width}px (by a link): ${moved.join(' > ')}`);
      checked++;
    }
    await context.close();
  }
} finally {
  await browser.close();
}
console.log(`header logo: ${checked} moves checked`);
