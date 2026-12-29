// Run with Node 24, against a running app (npm run build && npm start):
// node scripts/verify-header-logo.mts [base URL, default http://localhost:3000]
//
// The header's logo (HeaderLogo) is placed the same way on a page opened
// directly and on one reached by a client-side move: a link from the top
// page (which has no header, so the row and the logo mount together; the
// logo once never showed there), back and forward, and a link between two
// pages with a header. Every frame is recorded from the move on: the logo
// shows in the first frame the header does, in its final kind and place,
// so it never comes late, goes, or jumps. A random practice dealing from a
// label has the logo it has with every case, in every language.
// In Chromium and WebKit, the logo goes from one kind to the other and back as
// the row's room changes, and the title's words change in the very turn in
// which the logo's observer is told of a size, and the page reports no error:
// it did each time ("ResizeObserver loop completed with undelivered
// notifications"), as what the observer watched was drawn anew in its turn.
import assert from 'node:assert/strict';
import { chromium, webkit, type Page } from 'playwright';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
/** A page and the page that links to it. */
const PAGES = [['/f2l', '/'], ['/oll', '/'], ['/pll', '/'], ['/pll/Ua', '/pll'], ['/solve/cfop', '/'], ['/stats', '/']] as const;
/** The lists' headers hold Random alone (ListHeaderActions), so the logo has room there at 320 px too. */
const LISTS: readonly string[] = ['/f2l', '/oll', '/pll'];
/** A page whose row leaves no room for the logo at 320 px (a long title): it never shows there. */
const NO_ROOM = ['/solve/cfop'];
/** Widths and the logo each shows on every page above (320 px: on the lists). */
const WIDTHS = [[1440, 'full'], [390, 'icon'], [320, 'icon']] as const;
/** The random practices, in every language, on a phone: a label chosen in their list takes no room from the logo. */
const RANDOM = ['en', 'ja', 'de', 'es', 'fr', 'vi', 'th', 'zh-Hans', 'zh-Hant'].flatMap((language) => LISTS.map((list) => ({ language, path: `${list}/random` })));
/** Whose titles there leave the logo room at 390 px in any machine's fonts; the others' ("OLL aleatorios") do or do not by a few pixels. */
const ROOMY = ['en', 'ja', 'th', 'zh-Hans'];

/** Per frame: the logo's kind (none with a header and no logo, - with no header) and its box. */
function recordFrames() {
  const w = window as unknown as { frames_: string[] };
  w.frames_ = [];
  const tick = () => {
    const logo = document.querySelector('[data-ui="AppHeader.logo"]');
    // The page's icons (a list's Random) are marked +: the logo is placed with them.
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
    for (const [path, from] of PAGES) {
      if (width === 320 && !LISTS.includes(path)) continue;
      const where = `${path} ${width}px`;
      await page.goto(BASE + path, { waitUntil: 'networkidle' });
      // Its logo comes once React has measured the row; one that never comes is said below.
      await page.waitForFunction((kind) => (window as unknown as { frames_: string[] }).frames_.at(-1)?.startsWith(`${kind}@`), kind, { timeout: 10_000 }).catch(() => {});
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
  const context = await browser.newContext({ viewport: { width: 320, height: 700 } });
  await context.addInitScript(recordFrames);
  const page = await context.newPage();
  for (const path of NO_ROOM) {
    await page.goto(BASE + path, { waitUntil: 'networkidle' });
    const loaded = await frames(page);
    assert.ok(loaded.every((frame) => frame.startsWith('none') || frame === '-'), `${path} 320px (opened directly): ${loaded.join(' > ')}`);
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
    await frames(page);
    await page.click(`a[href="${path}"]`);
    await page.waitForURL(BASE + path);
    const moved = await frames(page);
    assert.ok(moved.every((frame) => frame.startsWith('none') || frame === '-'), `${path} 320px (by a link): ${moved.join(' > ')}`);
    checked++;
  }
  await context.close();

  // Each language and practice apart, a few at a time: 390 px, where the logo is there with every case, and 320 px.
  const jobs = [390, 320].flatMap((width) => RANDOM.map((one) => ({ width, ...one })));
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { width, language, path } = job;
      const logos: string[] = [];
      const rows: string[] = [];
      for (const label of [null, 'learning']) {
        const context = await browser.newContext({ viewport: { width, height: 800 } });
        await context.addInitScript(recordFrames);
        await context.addInitScript(({ view, language }) => {
          localStorage.setItem('pll-app:locale:v1', language);
          for (const [list, ids] of [['f2l', ['F2L-1']], ['oll', ['OLL-1']], ['pll', ['T']]] as const) {
            localStorage.setItem(`pll-app:${list}-selection-presets:v1`, JSON.stringify([{ id: 'learning', name: 'Learning', ids, createdAt: '2026-12-01T00:00:00.000Z' }]));
          }
          if (view) localStorage.setItem('cfop:case-view:v1', JSON.stringify({ f2l: view, oll: view, pll: view }));
        }, { view: label, language });
        const page = await context.newPage();
        await page.goto(BASE + path, { waitUntil: 'networkidle' });
        // The practice is live, in the language, and deals from the label.
        await page.waitForFunction((lang) => document.documentElement.lang === lang, language);
        await page.locator('[data-ui="PracticeToolbar"]').waitFor();
        if (label) await page.locator('[data-ui="PractisedLabel"]').waitFor();
        logos.push(logoOf((await frames(page)).at(-1)!));
        // What the header holds and where: its title and the page's icons.
        rows.push(await page.evaluate(() => [document.querySelector('[data-ui="HeaderTitle"]')!, ...document.querySelector('#header-actions')!.children].map((part) => {
          const { left, width } = part.getBoundingClientRect();
          return `${part.textContent} ${left.toFixed(1)}+${width.toFixed(1)}`;
        }).join(' | ')));
        await context.close();
      }
      const where = `${path} ${language} ${width}px`;
      if (width === 390 && ROOMY.includes(language)) assert.ok(logos[0].startsWith('icon@'), `${where}: with every case the logo is ${logos[0]}`);
      assert.equal(logos[1], logos[0], `${where}: with a label chosen, the logo should be as with every case`);
      assert.equal(rows[1], rows[0], `${where}: with a label chosen, the header should hold what it does with every case`);
      checked++;
    }
  }));
} finally {
  await browser.close();
}

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
  // Heard in the page: Playwright tells of this one in WebKit alone.
  await page.addInitScript(() => {
    const told: string[] = [];
    Object.assign(window, { __errors: told });
    addEventListener('error', ({ message }) => { if (message) told.push(message); });
    // What comes to be drawn in the observers' own turn, once they were told.
    window.ResizeObserver = class extends ResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        super((entries, observer) => {
          callback(entries, observer);
          const w = window as unknown as { __inTurn?: () => void };
          const draw = w.__inTurn;
          delete w.__inTurn;
          if (draw) void Promise.resolve().then(draw);
        });
      }
    };
  });
  const quiet = async (how: string) => {
    // Two frames on, the notice of what was changed has come.
    await page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done))); }));
    assert.deepEqual(await page.evaluate(() => (window as unknown as { __errors: string[] }).__errors), [], `${engine.name()}, ${how}: the page reports an error`);
    checked++;
  };
  await page.goto(`${BASE}/pll`, { waitUntil: 'networkidle' });
  const becomes = (kind: string, how: string) => page.waitForSelector(`[data-ui="AppHeader.logo"][data-logo="${kind}"]`, { timeout: 5000 }).catch(() => { assert.fail(`${engine.name()}, ${how}: the logo is not ${kind}`); });
  await becomes('full', 'opened');
  const title = (width: string) => page.evaluate((width) => { document.querySelector<HTMLElement>('[data-ui="HeaderTitle"]')!.style.minWidth = width; }, width);
  for (let time = 0; time < 5; time++) {
    for (const [kind, how, change] of [
      ['icon', 'a long title', () => title('380px')],
      ['full', 'a short title', () => title('')],
      ['icon', 'a narrow window', () => page.setViewportSize({ width: 420, height: 800 })],
      ['full', 'a wide window', () => page.setViewportSize({ width: 1000, height: 800 })],
    ] as const) {
      await change();
      await becomes(kind, how);
      await quiet(how);
    }
    // The title's words come in the turn in which the logo's own width is told, as its font comes.
    for (const words of ['A title of some length', 'PLL']) {
      await page.evaluate((words) => {
        const w = window as unknown as { __inTurn?: () => void };
        w.__inTurn = () => { document.querySelector('[data-ui="HeaderTitle"] > span')!.firstChild!.nodeValue = words; };
        const measured = document.querySelector<HTMLElement>('[data-ui="AppHeader"] span.invisible')!;
        measured.style.width = measured.style.width ? '' : `${measured.offsetWidth - 7}px`;
      }, words);
      await page.waitForFunction((words) => document.querySelector('[data-ui="HeaderTitle"] > span')!.textContent === words, words, { timeout: 5000 });
      await quiet('a title drawn as the logo is measured');
    }
  }
  await browser.close();
}
console.log(`header logo: ${checked} moves and changes checked`);
