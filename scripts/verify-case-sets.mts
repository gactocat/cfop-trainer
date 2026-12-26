// Run with Node 24, against a running app (npm run build && npm start):
// npx playwright install chromium webkit   # once
// node scripts/verify-case-sets.mts [base URL, default http://localhost:3000]
//
// Sets of cases (docs/case-sets.md) as they are used, in Chromium and WebKit:
// a set saved before they had looks, a case put in two sets and there after a
// reload, a list showing one set, Random keeping to it, a case marked Learned
// leaving Learning at once, a set made, edited and deleted, and many cases
// filed at once. The lists' prerendered HTML has no set in it, and no card
// moves as the sets are read.
import assert from 'node:assert/strict';
import { chromium, webkit, type BrowserType, type Page } from 'playwright';
import { expectWorkingBrowser } from './browser-state.mts';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const KEY = 'pll-app:oll-selection-presets:v1';
const OLD = { id: 'old-1', name: 'Before', ids: ['OLL-1', 'OLL-2'], createdAt: '2026-12-01T00:00:00.000Z' };

for (const list of ['oll', 'pll', 'f2l', 'ja/oll']) {
  const html = await (await fetch(`${BASE}/${list}`)).text();
  assert.ok(html.includes('data-ui="CaseSetBar"'), `/${list}: the chips' place is kept`);
  assert.ok(!/data-set=|data-ui="CaseSetMarks"|2-Look/.test(html), `/${list}: no set in the prerendered HTML`);
}

async function run(type: BrowserType) {
  const browser = await type.launch();
  const at = (what: string) => `${type.name()}: ${what}`;
  try {
    if (type === webkit) await expectWorkingBrowser(browser);
    const context = await browser.newContext({ viewport: { width: 390, height: 800 }, locale: 'en-US', serviceWorkers: 'block' });
    await context.addInitScript(([key, old]) => { if (localStorage.getItem(key) === null) localStorage.setItem(key, old); }, [KEY, JSON.stringify([OLD])]);
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const errors: string[] = [];
    // WebKit reports a prefetch dropped by moving on as an error of the page.
    page.on('pageerror', (error) => { if (!/_rsc=.*access control checks/.test(error.message)) errors.push(error.message); });

    const chip = (name: string) => page.locator('[data-ui="CaseSetBar"] [role="radio"]', { hasText: name });
    const cards = async () => (await page.locator('[data-ui="OLLGrid.case"] a').evaluateAll((all) => all.map((a) => a.getAttribute('href')!.split('/').pop()!))).sort();
    const row = (name: string) => page.locator('[data-ui="CaseSetMenu"] [role="checkbox"], [data-ui="PutInSetMenu"] [role="checkbox"]', { hasText: name });
    const open = async (path: string) => { await page.goto(`${BASE}${path}`); await page.locator('[data-ui="CaseSetsPrototype"]').waitFor(); };
    const button = page.locator('[data-ui="CaseSetButton"]');

    // Saved before sets had looks.
    await open('/oll');
    assert.match(await chip('Before').innerText(), /2$/, at('an old set is there, with its count'));
    assert.equal(await page.locator('[data-ui="OLLGrid.case"] [data-ui="CaseSetMarks"][aria-label="Before"]').count(), 2, at('and marks its cases'));

    // A case in two sets, the menu open all along.
    await open('/oll/OLL-33');
    assert.equal(await button.innerText(), 'Add to set', at('a case in no set says Add'));
    await button.click();
    await row('Learning').click();
    await row('Before').click();
    assert.equal(await row('Learning').getAttribute('aria-checked'), 'true', at('ticked, the menu still open'));
    await page.keyboard.press('Escape');
    await page.reload();
    await page.locator('[data-ui="CaseSetsPrototype"]').waitFor();
    assert.match((await button.getAttribute('aria-label'))!, /Learning, Before/, at('both there after a reload'));
    await open('/oll/OLL-34');
    await button.click();
    await row('Learning').click();

    // The list shows it, also after a reload, and Random keeps to it.
    await open('/oll');
    await chip('Learning').click();
    assert.deepEqual(await cards(), ['OLL-33', 'OLL-34'], at('the list shows Learning'));
    await page.reload();
    await chip('Learning').waitFor();
    assert.deepEqual(await cards(), ['OLL-33', 'OLL-34'], at('and after a reload'));
    await page.locator('#header-actions a[href="/oll/random"]').click();
    await page.locator('[data-ui="PractisedSet"]').waitFor();
    const solved = new Set<string>();
    for (let i = 0; i < 5; i++) solved.add(await attempt(page));
    assert.ok([...solved].every((name) => ['OLL 33', 'OLL 34'].includes(name)), at(`Random kept to Learning (${[...solved]})`));

    // Learned while Learning is chosen: gone from the list, on its card in the whole list.
    await page.locator('[data-ui="HeaderTitle"] a').click();
    await page.locator('[data-ui="OLLGrid.case"] a[href="/oll/OLL-33"]').click();
    await button.click();
    await row('Learned').click();
    assert.equal(await row('Learning').getAttribute('aria-checked'), 'false', at('Learned takes it out of Learning'));
    await page.keyboard.press('Escape');
    await page.locator('[data-ui="HeaderTitle"] a').click();
    await page.waitForURL(`${BASE}/oll`);
    await chip('Learning').waitFor();
    assert.deepEqual(await cards(), ['OLL-34'], at('and out of the list showing it'));

    // Many at once: the list then shows what it did before.
    await page.locator('#header-actions button[aria-pressed]').click();
    const toolbar = page.locator('[data-ui="ListHeaderActions.selection"]');
    await toolbar.getByRole('button', { name: 'None', exact: true }).click();
    for (const n of [21, 22, 23, 24, 25]) await page.getByRole('checkbox', { name: new RegExp(`OLL ${n}\\b`) }).click();
    await page.locator('[data-ui="PutInSetButton"]').click();
    await row('Learned').click();
    await page.keyboard.press('Escape');
    await toolbar.getByRole('button', { name: 'Done' }).click();
    assert.match(await chip('Learned').innerText(), /6$/, at('five more learned at once'));
    assert.deepEqual(await cards(), ['OLL-34'], at('the list is back on Learning'));

    // Made, edited, deleted.
    await page.locator('[data-ui="ShowSetMenu.button"]').click();
    await page.locator('[data-ui="CaseSetMenu.new"]').click();
    const dialog = page.locator('[data-ui="CaseSetDialog"]');
    await dialog.locator('input').fill('Learned');
    assert.ok(await dialog.getByRole('button', { name: 'Create' }).isDisabled(), at('a name in use is refused'));
    await dialog.locator('input').fill('Hard ones');
    await dialog.getByRole('radio', { name: 'Flame' }).click();
    await dialog.getByRole('button', { name: 'Create' }).click();
    await chip('Hard ones').waitFor();
    await page.locator('[data-ui="ShowSetMenu.button"]').click();
    await page.getByRole('button', { name: 'Edit “Hard ones”' }).click();
    await dialog.locator('input').fill('Harder');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await chip('Harder').click();
    await page.locator('[data-ui="EmptySet"]').waitFor();
    await page.locator('[data-ui="ShowSetMenu.button"]').click();
    await page.getByRole('button', { name: 'Edit “Harder”' }).click();
    await page.locator('[data-ui="CaseSetDialog.delete"]').click();
    await page.locator('[data-ui="CaseSetDialog.deleteConfirm"]').click();
    await chip('Harder').waitFor({ state: 'detached' });
    assert.equal((await cards()).length, 57, at('its set deleted, the list shows every case'));

    // The 2-look set: chosen only, never offered for a case nor marked on one.
    await chip('2-Look OLL').click();
    assert.equal((await cards()).length, 7, at('2-Look OLL has 7 cases'));
    assert.equal(await page.locator('[data-ui="CaseSetMarks"][aria-label*="2-Look"]').count(), 0, at('and marks none'));

    // Cards stand where they were drawn first, on a device with sets and no times (a card grows by its Best line).
    const setsOnly = await browser.newContext({ viewport: { width: 390, height: 800 }, locale: 'en-US', serviceWorkers: 'block' });
    await setsOnly.addInitScript(([key, old]) => localStorage.setItem(key, old), [KEY, JSON.stringify([OLD])]);
    const moved = await setsOnly.newPage();
    await moved.addInitScript(() => {
      const seen: Record<string, number> = {};
      (window as unknown as { __moved: string[] }).__moved = [];
      const look = () => {
        for (const card of document.querySelectorAll('[data-ui="OLLGrid.case"]')) {
          const { top, height } = card.getBoundingClientRect();
          const id = card.textContent!.slice(0, 6);
          const place = Math.round(top) * 10_000 + Math.round(height);
          if (height && seen[id] !== undefined && seen[id] !== place) (window as unknown as { __moved: string[] }).__moved.push(id);
          if (height) seen[id] = place;
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await moved.goto(`${BASE}/oll`);
    await moved.locator('[data-ui="CaseSetMarks"]').first().waitFor();
    await moved.waitForTimeout(500);
    assert.deepEqual(await moved.evaluate(() => (window as unknown as { __moved: string[] }).__moved), [], at('no card moves as the sets come'));
    assert.deepEqual(errors, [], at('no error on the pages'));
  } finally { await browser.close(); }
}

/** Times an attempt with the space bar and goes on; the name of its case. */
async function attempt(page: Page): Promise<string> {
  const start = page.locator('[data-ui="SolveFrame"]');
  await start.waitFor();
  await page.waitForTimeout(150);
  await page.keyboard.down(' '); await page.waitForTimeout(700); await page.keyboard.up(' ');
  await page.waitForTimeout(150);
  await page.keyboard.press(' ');
  const text = await page.locator('main').getByText(/OLL \d+/).first().innerText();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  return text.match(/OLL \d+/)![0];
}

for (const type of [chromium, webkit]) await run(type);
console.log('case sets: ok in Chromium and WebKit');
