// Run with Node 24, against a running app (npm run build && npm start):
// npx playwright install webkit   # once
// node scripts/verify-solve-header.mts [base URL, default http://localhost:3000]
//
// The records icon in a solve page's header (SolveRecordsButton), for each
// kind (Full, Cross, F2L, LL), as a guest at the iPhone app's size:
// - no solves: no icon, and no place kept for it once that is known;
// - a solve timed: the icon, opened directly, and again after going back to
//   the top page and in, twice, all moves in the app (the top page has no
//   header, so the header and the page mount together; with the solves
//   already loaded nothing drew the icon again, dev note e159aced);
// - the solves loading (IndexedDB not answering, as WebKit can after the
//   background): the icon from the first moment, from what this device
//   last found, and still there when the read gives up;
// - the read failing at once: the icon all the same.
// The account's side (a failed or unanswered load) is in verify-solve.mts.
// In WebKit, the iOS app's engine.
import assert from 'node:assert/strict';
import { webkit, type BrowserContext, type Page } from 'playwright';
import { expectWorkingBrowser } from './browser-state.mts';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const MODES = ['cfop', 'cross', 'f2l', 'll'] as const;
const VIEWPORT = { width: 466, height: 678 };
// The browser reads Japanese, so the solves and their records are their
// copies under /ja (lib/locale-path.ts).
const JA = '/ja';

const icon = (page: Page, mode: string) => page.locator(`#header-actions a[href="${JA}/solve/${mode}/records"]`);
const kept = (page: Page) => page.locator('#header-actions span[aria-hidden].invisible');

async function expectIcon(page: Page, mode: string, where: string) {
  await icon(page, mode).waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {
    throw new Error(`${where}: no records icon in the header`);
  });
  const box = await icon(page, mode).boundingBox();
  assert.ok(box && box.x >= 0 && box.x + box.width <= VIEWPORT.width + 0.5, `${where}: the icon is outside the window`);
}

/** Time a solve with the keyboard: inspection (when on), then the hold timer, then stop. */
async function timeSolve(page: Page, mode: string) {
  for (let attempt = 0; attempt < 3 && await icon(page, mode).count() === 0; attempt++) {
    await page.keyboard.press('Space');
    await page.waitForTimeout(600);
    await page.keyboard.down('Space');
    await page.waitForTimeout(800);
    await page.keyboard.up('Space');
    await page.waitForTimeout(800);
    await page.keyboard.press('Space');
    await page.waitForTimeout(1200);
  }
}

/** A page whose IndexedDB for the solves never answers (`hang`) or fails at once (`fail`). */
async function brokenPage(context: BrowserContext, how: 'hang' | 'fail') {
  const page = await context.newPage();
  await page.addInitScript((how) => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = ((name: string, version?: number) => {
      if (name !== 'cfop-solves') return open(name, version);
      const request = {} as IDBOpenDBRequest;
      if (how === 'fail') setTimeout(() => (request.onerror as ((event: Event) => void) | null)?.(new Event('error')), 0);
      return request;
    }) as typeof indexedDB.open;
  }, how);
  return page;
}

const browser = await webkit.launch();
await expectWorkingBrowser(browser);
let checked = 0;
try {
  for (const mode of MODES) {
    const context = await browser.newContext({ viewport: VIEWPORT, colorScheme: 'dark', locale: 'ja-JP' });
    const page = await context.newPage();
    const label = `/solve/${mode}`;

    await page.goto(`${BASE}${JA}/solve/${mode}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);
    assert.equal(await icon(page, mode).count(), 0, `${label}: no solves, yet an icon`);
    assert.equal(await kept(page).count(), 0, `${label}: no solves, yet a place kept for the icon`);
    checked++;

    await timeSolve(page, mode);
    await expectIcon(page, mode, `${label} after a solve`);
    await page.goto(`${BASE}${JA}/solve/${mode}`, { waitUntil: 'networkidle' });
    await expectIcon(page, mode, `${label} (opened directly)`);
    checked += 2;

    // Marked so a full page load fails the check instead of hiding it.
    await page.evaluate(() => { (window as unknown as { __clientMove: boolean }).__clientMove = true; });
    for (const round of [1, 2]) {
      await page.locator('[data-ui="HeaderTitle"] a').click();
      await page.waitForURL(`${BASE}${JA}`);
      // The top page's own link: stepping back, the URL changes a frame before
      // the page does (its view transition, page-motion.ts), so the solve's
      // header (its records icon) may still be there.
      await page.locator(`main a[href^="${JA}/solve/${mode}"]`).first().click();
      await page.waitForURL(new RegExp(`${JA}/solve/${mode}/?$`));
      assert.ok(await page.evaluate(() => (window as unknown as { __clientMove?: boolean }).__clientMove === true),
        `${label}: the top page's link loaded the page again instead of moving in the app`);
      await expectIcon(page, mode, `${label} (from the top page, ${round})`);
      checked++;
    }

    const hanging = await brokenPage(context, 'hang');
    await hanging.goto(`${BASE}${JA}/solve/${mode}`, { waitUntil: 'domcontentloaded' });
    await expectIcon(hanging, mode, `${label} while the solves load`);
    await hanging.waitForTimeout(6000);
    await expectIcon(hanging, mode, `${label} when the read gave up`);
    checked += 2;

    const failing = await brokenPage(context, 'fail');
    await failing.goto(`${BASE}${JA}/solve/${mode}`, { waitUntil: 'networkidle' });
    await expectIcon(failing, mode, `${label} when the read failed`);
    checked++;
    await context.close();
  }
} finally {
  await browser.close();
}
console.log(`solve header: ${checked} checks passed`);
