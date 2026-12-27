// Run with Node 24, against a running app (npm run build && npm start):
// npx playwright install chromium   # once
// node scripts/verify-list-header.mts [base URL, default http://localhost:3000]
//
// The list pages' header controls (ListHeaderActions): the display settings,
// the label menu and Random are in the app header, whole, inside the window and clear of the title, at
// phone and desktop widths, in both themes and in English and Japanese. Each
// list is opened directly and from the top page by a client-side move: the
// top page has no header, so the header and the list mount together there,
// which once left the controls out (the header's slot was looked up before
// it was in the document). The settings then open their row, and a pencil in
// the label menu the rows to choose a label's cases, with Done.
import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const LISTS = ['oll', 'pll', 'f2l'] as const;
const WIDTHS = [320, 360, 382, 430, 1280];
const SCHEMES = ['light', 'dark'] as const;
const LOCALES = ['en-US', 'ja-JP'] as const;

const SETTINGS = '#header-actions [data-ui="ListHeaderActions.display"]';
const LABELS = '#header-actions [data-ui="ShowLabelMenu.button"]';

type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number };

async function checkHeader(page: Page, list: string, width: number, where: string) {
  const random = page.locator(`#header-actions a[href="/${list}/random"]`);
  const settings = page.locator(SETTINGS);
  await random.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {
    throw new Error(`${where}: no Random in the header`);
  });
  await settings.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {
    throw new Error(`${where}: no settings button in the header`);
  });
  await page.locator(LABELS).waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {
    throw new Error(`${where}: no label menu in the header`);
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
      scrollWidth: document.documentElement.scrollWidth,
    };
  }, [`/${list}/random`, SETTINGS, LABELS] as const);
  for (const [name, box] of [['Random', boxes.random], ['The settings button', boxes.settings], ['The label menu', boxes.labels]] as const) {
    assert.ok(box && box.width > 0 && box.height > 0, `${where}: ${name} has no size`);
    assert.ok(box.left >= 0 && box.right <= width + 0.5, `${where}: ${name} is outside the window (${box.left}–${box.right} of ${width})`);
    assert.ok(boxes.title && box.left >= boxes.title.right - 0.5, `${where}: ${name} overlaps the title`);
  }
  assert.ok(!boxes.randomClipped, `${where}: Random's label is cut off`);
  assert.ok(boxes.settings!.right <= boxes.labels!.left && boxes.labels!.right <= boxes.random!.left, `${where}: the settings, the label menu and Random are not in this order`);
  assert.ok(boxes.scrollWidth <= width + 0.5, `${where}: the page scrolls sideways (${boxes.scrollWidth} > ${width})`);
}

async function checkRows(page: Page, where: string) {
  const opens = async (row: string, what: string) => {
    const rows = page.locator(`#header-toolbar [data-ui="ListHeaderActions.${row}"]`);
    await rows.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => {
      throw new Error(`${where}: ${what}`);
    });
    return rows;
  };
  await page.locator(SETTINGS).click();
  const settings = await opens('settings', 'the settings button did not open its row');
  await page.locator(`${SETTINGS}[aria-expanded="true"]`).click();
  await settings.waitFor({ state: 'detached', timeout: 5_000 });
  await page.locator(LABELS).click();
  await page.locator('[data-choose="learning"]').click();
  const rows = await opens('picking', 'a pencil did not open the rows to choose cases');
  await rows.locator('[data-ui="ListHeaderActions.done"]').click();
  await rows.waitFor({ state: 'detached', timeout: 5_000 });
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
          // Marked so a full page load (the top page not yet hydrated) fails the check instead of hiding it.
          await page.evaluate(() => { (window as unknown as { __clientMove: boolean }).__clientMove = true; });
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
