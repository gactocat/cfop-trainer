// Run with Node 24, against a running app (npm run build && npm start):
// npx playwright install chromium   # once
// node scripts/verify-list-header.mts [base URL, default http://localhost:3000]
//
// The header says where one is and where one can go; what changes a list is
// right above it. So a list's header (ListHeaderActions) holds the way back,
// the name with its (i), the logo and Random and nothing else, and the row
// above the list (ListTools) the label menu and the settings' gear. Both are
// whole, inside the window and clear of each other, at phone and desktop
// widths, in both themes and in English and Japanese. Each list is opened
// directly and from the top page by a client-side move: the top page has no
// header, so the header and the list mount together there, which once left the
// controls out (the header's slot was looked up before it was in the
// document). The gear then opens the settings in place, and with a label shown
// the button beside the menu opens the bar in the menu's place to choose its
// cases, with Done: nothing of it is in the header, which loses only Random.
import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright';
import { live } from './browser-state.mts';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const LISTS = ['oll', 'pll', 'f2l'] as const;
const WIDTHS = [320, 360, 382, 430, 1280];
const SCHEMES = ['light', 'dark'] as const;
const LOCALES = ['en-US', 'ja-JP'] as const;

const SETTINGS = '[data-ui="ListTools"] [data-ui="ListTools.display"]';
const LABELS = '[data-ui="ListTools"] [data-ui="ShowLabelMenu.button"]';

type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number };

async function checkHeader(page: Page, list: string, width: number, where: string) {
  const random = page.locator(`#header-actions a[href="/${list}/random"]`);
  const settings = page.locator(SETTINGS);
  await random.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {
    throw new Error(`${where}: no Random in the header`);
  });
  await settings.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {
    throw new Error(`${where}: no settings button above the list`);
  });
  await page.locator(LABELS).waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {
    throw new Error(`${where}: no label menu above the list`);
  });
  const boxes = await page.evaluate(([href, settings, labels]) => {
    const box = (element: Element | null): Box | null => {
      if (!element) return null;
      const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    const random = document.querySelector(`#header-actions a[href="${href}"]`);
    const title = document.querySelector('[data-ui="HeaderTitle"]');
    return {
      random: box(random),
      randomClipped: random ? random.scrollWidth > random.clientWidth : true,
      settings: box(document.querySelector(settings)),
      labels: box(document.querySelector(labels)),
      title: box(title),
      /** What can be pressed in the header, by its place there. */
      header: [...document.querySelectorAll('[data-ui="AppHeader"] :is(a, button)')].map((one) => (one.closest('[data-ui="HeaderTitle"]') ? 'back' : one.closest('[data-ui="AppHeader.logo"]') ? 'logo' : one === random ? 'Random' : one.matches('[data-ui^="InfoTip"], [data-ui^="InfoTip"] *') ? 'info' : one.outerHTML.slice(0, 120))),
      row: [...document.querySelectorAll('[data-ui="ListTools"] :is(a, button)')].map((one) => one.getAttribute('data-ui')),
      firstCard: box(document.querySelector('[data-case]')),
      under: box(document.querySelector('[data-ui="AppHeader"]')),
      scrollWidth: document.documentElement.scrollWidth,
    };
  }, [`/${list}/random`, SETTINGS, LABELS] as const);
  assert.deepEqual(boxes.header.filter((one) => one !== 'logo'), ['back', 'info', 'Random'], `${where}: the header holds something else`);
  assert.deepEqual(boxes.row, ['ShowLabelMenu.button', 'ListTools.display'], `${where}: the row above the list holds something else`);
  for (const [name, box] of [['Random', boxes.random], ['The settings button', boxes.settings], ['The label menu', boxes.labels]] as const) {
    assert.ok(box && box.width > 0 && box.height > 0, `${where}: ${name} has no size`);
    assert.ok(box.left >= 0 && box.right <= width + 0.5, `${where}: ${name} is outside the window (${box.left}–${box.right} of ${width})`);
  }
  assert.ok(boxes.title && boxes.random!.left >= boxes.title.right - 0.5, `${where}: Random overlaps the title`);
  assert.ok(!boxes.randomClipped, `${where}: Random's label is cut off`);
  assert.ok(boxes.labels!.right <= boxes.settings!.left, `${where}: the label menu is not before the settings`);
  assert.ok(boxes.labels!.top >= boxes.under!.bottom && Math.max(boxes.labels!.bottom, boxes.settings!.bottom) <= boxes.firstCard!.top, `${where}: the row is not between the header and the cards`);
  assert.ok(boxes.scrollWidth <= width + 0.5, `${where}: the page scrolls sideways (${boxes.scrollWidth} > ${width})`);
}

async function checkRows(page: Page, where: string) {
  const opens = async (what: string, selector: string) => {
    const rows = page.locator(selector);
    await rows.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => {
      throw new Error(`${where}: ${what}`);
    });
    return rows;
  };
  await page.locator(SETTINGS).click();
  const settings = await opens('the gear did not open the settings under it', '[data-ui="ListTools"] [data-ui="ListTools.settings"]');
  await page.locator(`${SETTINGS}[aria-expanded="true"]`).click();
  await settings.waitFor({ state: 'detached', timeout: 5_000 });
  await page.locator(LABELS).click();
  await page.locator('[data-ui="ShowLabelMenu"] [data-label="learning"]').click();
  await page.locator('[data-ui="ListTools"] [data-ui="ListTools.choose"]').click();
  const rows = await opens('the button beside the menu did not open the bar to choose cases', 'main [data-ui="LabelPickingBar"]');
  const pressed = await page.locator('[data-ui="AppHeader"] :is(a, button)').evaluateAll((all) => all.filter((one) => getComputedStyle(one).visibility !== 'hidden').map((one) => (one.closest('[data-ui="HeaderTitle"]') ? 'back' : one.closest('[data-ui="AppHeader.logo"]') ? 'logo' : one.matches('[data-ui^="InfoTip"], [data-ui^="InfoTip"] *') ? 'info' : one.outerHTML.slice(0, 120))));
  assert.deepEqual(pressed.filter((one) => one !== 'logo'), ['back', 'info'], `${where}: while cases are chosen the header holds something else`);
  await rows.locator('[data-ui="LabelPickingBar.done"]').click();
  await rows.waitFor({ state: 'detached', timeout: 5_000 });
  await opens('Random did not come back after Done', '#header-actions a[href$="/random"]');
  // As it was: every case.
  await page.locator(LABELS).click();
  await page.locator('[data-label="all"]').click();
}

const browser = await chromium.launch();
let checked = 0;
try {
  for (const locale of LOCALES) {
    for (const colorScheme of SCHEMES) {
      for (const width of WIDTHS) {
        const context = await browser.newContext({ viewport: { width, height: 700 }, locale, colorScheme });
        const page = await context.newPage();
        for (const list of LISTS) {
          const label = `/${list} ${width}px ${colorScheme} ${locale}`;
          // A Japanese browser reads the copies under /ja (lib/locale-path.ts).
          const ja = locale === 'ja-JP' ? '/ja' : '';
          await page.goto(`${BASE}${ja}/${list}`, { waitUntil: 'networkidle' });
          await checkHeader(page, list, width, `${label} (opened directly)`);
          await checkRows(page, `${label} (opened directly)`);

          await page.goto(`${BASE}${ja || '/'}`, { waitUntil: 'networkidle' });
          // Marked so a full page load fails the check instead of hiding it.
          await page.evaluate(() => { (window as unknown as { __clientMove: boolean }).__clientMove = true; });
          await live(page, `a[href="${ja}/${list}"]`);
          await page.locator(`a[href="${ja}/${list}"]`).first().click();
          await page.waitForURL(`${BASE}${ja}/${list}`);
          const clientMove = await page.evaluate(() => (window as unknown as { __clientMove?: boolean }).__clientMove === true);
          assert.ok(clientMove, `${label}: the top page's link loaded the page again instead of moving in the app`);
          await checkHeader(page, list, width, `${label} (from the top page)`);
          checked += 2;
        }
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}
console.log(`list header: ${checked} checks passed`);
