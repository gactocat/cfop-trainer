// Run with Node 24, against a running app (npm run build && npm start):
// npx playwright install chromium webkit   # once
// node scripts/verify-case-labels.mts [base URL, default http://localhost:3000]
// ENGINE=webkit (or chromium) for one of the two.
//
// Labels on cases (docs/case-labels.md) as they are used, in Chromium and
// WebKit: a set saved before labels is one; a case given Learning and Learned,
// both there after a reload; a list showing one label, its button saying
// which, and Random keeping to it; a label's cases chosen in the list, all or
// none of them taken back, the list keeping its place; cases selected without
// a label, also those selected before there were labels, their row in the menu
// only while there are some (and not all), and none stored being every case; the
// menu's button marked while the list has less than every case; an empty label,
// which a list or Random just opened does not stay on; one made (its look drawn
// at random, or the newest colour and icon chosen), edited and deleted; and all
// of it from the keyboard, with what a screen reader is told. The lists'
// prerendered HTML has no label in it, and no card moves as the labels are read.
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { chromium, webkit, type BrowserType, type Locator, type Page } from 'playwright';
import { expectWorkingBrowser } from './browser-state.mts';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const KEY = 'pll-app:oll-selection-presets:v1';
const OLD = { id: 'old-1', name: 'Before', ids: ['OLL-1', 'OLL-2'], createdAt: '2026-12-01T00:00:00.000Z' };
const PHONE = { width: 390, height: 800 };

await Promise.all(['oll', 'pll', 'f2l', 'oll/OLL-33', 'ja/oll', 'de/pll'].map(async (path) => {
  const html = await (await fetch(`${BASE}/${path}`)).text();
  assert.ok(html.includes('data-ui="'), `/${path}: the page is there`);
  assert.ok(!/data-label=|data-ui="CaseLabelMarks"|2-Look/.test(html), `/${path}: no label in the prerendered HTML`);
  const all = { oll: ['All', 57], pll: ['All', 21], f2l: ['All', 41], 'ja/oll': ['すべて', 57], 'de/pll': ['Alle', 21] }[path];
  const button = html.match(/<button[^>]*data-ui="ShowLabelMenu.button".*?<\/button>/)?.[0].replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean);
  if (all) assert.deepEqual(button, all.map(String), `/${path}: the row above the list has every case and how many`);
}));

/** What a page just loaded shows once it is live: its prerendered HTML is there before, with nothing of this device in it. */
async function comesTo<T>(seen: () => Promise<T>, expected: T, name: string) {
  const end = Date.now() + 10_000;
  for (;;) {
    const now = await seen();
    if (isDeepStrictEqual(now, expected) || Date.now() > end) { assert.deepEqual(now, expected, name); return; }
    await new Promise((resolve) => { setTimeout(resolve, 50); });
  }
}

async function run(type: BrowserType) {
  const browser = await type.launch();
  const at = (what: string) => `${type.name()}: ${what}`;
  try {
    if (type === webkit) await expectWorkingBrowser(browser);
    const open = async (viewport: { width: number; height: number }, stored: Record<string, string>) => {
      const context = await browser.newContext({ viewport, locale: 'en-US', serviceWorkers: 'block' });
      await context.addInitScript((values) => { for (const [key, value] of Object.entries(values)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value); }, stored);
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      return page;
    };
    const page = await open(PHONE, { [KEY]: JSON.stringify([OLD]) });
    const errors: string[] = [];
    // WebKit reports a prefetch dropped by moving on as an error of the page.
    page.on('pageerror', (error) => { if (!/_rsc=.*access control checks/.test(error.message)) errors.push(error.message); });

    const show = page.locator('[data-ui="ShowLabelMenu.button"]');
    const menu = page.locator('[data-ui="ShowLabelMenu"]');
    const option = (name: string) => menu.getByRole('radio', { name: new RegExp(`^${name} \\d`) });
    const choose = async (name: string) => { await show.click(); await option(name).click(); await menu.waitFor({ state: 'detached' }); };
    const countOf = async (name: string) => { await show.click(); const text = await option(name).innerText(); await page.keyboard.press('Escape'); return Number(text.match(/\d+$/)![0]); };
    const showing = async () => (await show.getAttribute('title'))!.replace('Cases to show: ', '');
    const cards = async () => (await page.locator('[data-ui="OLLGrid.case"] a').evaluateAll((all) => all.map((a) => a.getAttribute('href')!.split('/').pop()!))).sort();
    const tick = (name: string) => page.locator('[data-ui="CaseLabelMenu"]').getByRole('checkbox', { name });
    /** The button is in the prerendered HTML, before this device's labels are read: until React has taken the page over and drawn once more. */
    const read = async (on = page) => {
      await on.waitForFunction(() => Object.keys(document.querySelector('[data-ui="ShowLabelMenu.button"], [data-ui="CaseLabelButton"]') ?? {}).some((key) => key.startsWith('__react')));
      await on.evaluate(() => new Promise<void>((resolve) => { requestAnimationFrame(() => requestAnimationFrame(() => resolve())); }));
    };
    const go = async (path: string) => { await page.goto(`${BASE}${path}`); await read(); };
    const button = page.locator('[data-ui="CaseLabelButton"]');
    const marksOf = (id: string) => page.locator(`[data-ui="OLLGrid.case"] a[href="/oll/${id}"] [data-ui="CaseLabelMarks"]`);

    // A set saved before labels.
    await go('/oll');
    assert.equal(await showing(), 'All', at('with none chosen the list shows every case'));
    assert.equal(await countOf('Before'), 2, at('an old set is a label, with its cases'));
    await comesTo(async () => [await marksOf('OLL-1').getAttribute('aria-label'), await marksOf('OLL-2').count(), await marksOf('OLL-3').count()], ['Before', 1, 0], at('and marks them'));

    // Learning and Learned on one case, the menu open all along.
    await go('/oll/OLL-33');
    assert.equal(await button.innerText(), 'Add label', at('a case without a label says Add label'));
    await button.click();
    await tick('Learning').click();
    await tick('Learned').click();
    assert.deepEqual([await tick('Learning').getAttribute('aria-checked'), await tick('Learned').getAttribute('aria-checked')], ['true', 'true'], at('a case can be both Learning and Learned'));
    await page.keyboard.press('Escape');
    await page.reload();
    await read();
    await comesTo(() => button.getAttribute('aria-label'), 'Labels of OLL 33: Learning, Learned', at('both there after a reload'));
    await go('/oll/OLL-34');
    await button.click();
    await tick('Learning').click();

    // The list shows a label, its button right above saying which and how many cases it has; also after a reload.
    await go('/oll');
    await choose('Learning');
    assert.deepEqual(await cards(), ['OLL-33', 'OLL-34'], at('the list shows Learning'));
    assert.deepEqual([await showing(), (await show.innerText()).split(/\s+/), await show.getAttribute('aria-label')], ['Learning', ['Learning', '2'], 'Cases to show: Learning, 2 of 57 cases'], at('its button says so'));
    await page.reload();
    await page.waitForFunction(() => document.querySelector('[data-ui="ShowLabelMenu.button"]')?.getAttribute('title')?.endsWith('Learning'));
    await comesTo(cards, ['OLL-33', 'OLL-34'], at('and after a reload'));
    await page.locator('#header-actions a[href="/oll/random"]').click();
    assert.equal((await page.locator('[data-ui="PractisedLabel"]').textContent())?.trim(), 'Learning', at('Random says what it draws from'));
    assert.equal(await page.locator('header [data-ui="PractisedLabel"], #header-actions [data-ui="PractisedLabel"]').count(), 0, at('and not in the header'));
    const solved = new Set<string>();
    for (let i = 0; i < 4; i++) solved.add(await attempt(page));
    assert.ok([...solved].every((name) => ['OLL 33', 'OLL 34'].includes(name)), at(`Random kept to Learning (${[...solved]})`));

    // Taken off while Learning is chosen: gone from the list at once; Learned stays.
    await page.locator('[data-ui="HeaderTitle"] a').click();
    await page.locator('[data-ui="OLLGrid.case"] a[href="/oll/OLL-33"]').click();
    await button.click();
    await tick('Learning').click();
    assert.equal(await tick('Learned').getAttribute('aria-checked'), 'true', at('Learning taken off leaves Learned'));
    await page.keyboard.press('Escape');
    await page.locator('[data-ui="HeaderTitle"] a').click();
    await page.waitForURL(`${BASE}/oll`);
    await show.waitFor();
    assert.deepEqual(await cards(), ['OLL-34'], at('and out of the list showing it'));

    // A label's cases chosen in the list: every case with a box, ticked for the label's, each press saved.
    const rows = page.locator('[data-ui="ListHeaderActions.picking"]');
    const pencil = (name: string) => page.getByRole('button', { name: `Choose cases: ${name}`, exact: true });
    const pick = async (name: string) => { await show.click(); await pencil(name).click(); await rows.waitFor(); };
    const box = (n: number) => page.getByRole('checkbox', { name: `OLL ${n}`, exact: true });
    const act = (name: string) => rows.getByRole('button', { name, exact: true }).click();
    const ticked = async () => (await page.locator('[data-case]:has([role="checkbox"][aria-checked="true"])').evaluateAll((all) => all.map((one) => Number((one as HTMLElement).dataset.case!.slice(4))))).sort((x, y) => x - y);
    const stored = (id: string) => page.evaluate(([key, label]) => (JSON.parse(localStorage.getItem(key) ?? '[]') as { id: string; ids: string[] }[]).find((one) => one.id === label)?.ids.length ?? 0, [KEY, id]);
    await pick('Learned');
    assert.deepEqual([await page.getByRole('checkbox').count(), await cards(), await ticked(), await showing()], [57, [], [33], 'Learned'], at('every case has a box in place of its link, ticked for the label\'s'));
    for (const n of [21, 22, 23, 24, 34]) await box(n).click();
    await box(24).click();
    assert.deepEqual([await stored('learned'), await stored('learning'), page.url()], [5, 1, `${BASE}/oll`], at('each press is saved, for this label alone, and opens no page'));
    assert.match(await rows.innerText(), /^Learned\s+5\/57/, at('with the label and how many over the list'));
    // One wrong press must not empty a label for good.
    await act('Deselect all');
    assert.deepEqual([await ticked(), await stored('learned')], [[], 0], at('Deselect all empties it'));
    await box(1).click();
    await act('Undo');
    assert.deepEqual([await ticked(), await stored('learned')], [[1, 21, 22, 23, 33, 34], 6], at('Undo gives them back, and leaves what was pressed since'));
    await box(1).click();
    await act('Select all');
    assert.equal(await stored('learned'), 57, at('Select all'));
    await act('Deselect all');
    await act('Undo');
    await act('Undo');
    assert.deepEqual([await stored('learned'), await rows.getByRole('button', { name: 'Undo' }).count()], [5, 0], at('both taken back, one press each; then there is nothing to undo'));
    await page.reload();
    await read();
    await comesTo(async () => [(await cards()).length, await showing()], [5, 'Learned'], at('loaded again, the list shows the label'));
    await pick('Learned');
    await act('Done');
    assert.deepEqual([(await cards()).length, await showing(), await rows.count()], [5, 'Learned', 0], at('as it does after Done'));

    // Selected without a label: set apart in the menu, no mark on the cards, for Random too. Only where there are some: here from the old Select button, in another tab.
    const select = async (ids: readonly string[]) => {
      const tab = await page.context().newPage();
      await tab.goto(`${BASE}/icon.svg`);
      await tab.evaluate((value) => localStorage.setItem('pll-app:oll-random-selection:v1', value), JSON.stringify(ids));
      await tab.close();
    };
    const rowsNow = async () => { await show.click(); const all = await menu.getByRole('radio').evaluateAll((every) => every.map((one) => one.getAttribute('data-label'))); await page.keyboard.press('Escape'); return all; };
    assert.deepEqual(await rowsNow(), ['all', 'learning', 'learned', '2look-oll', 'old-1'], at('without cases selected they have no row'));
    await select(['OLL-1', 'OLL-9']);
    await comesTo(rowsNow, ['all', 'learning', 'learned', '2look-oll', 'old-1', 'selected'], at('with some they have one, as soon as they come'));
    assert.equal(await showing(), 'Learned', at('and the list goes on showing the label'));
    await pick('Selected cases');
    assert.deepEqual(await ticked(), [1, 9], at('they are ticked'));
    await box(9).click();
    for (const n of [2, 3]) await box(n).click();
    await act('Done');
    assert.deepEqual([await cards(), await showing(), await stored('learned'), await stored('learning')], [['OLL-1', 'OLL-2', 'OLL-3'], 'Selected cases', 5, 1], at('the cases selected, no label changed'));
    await choose('All');
    assert.deepEqual([(await cards()).length, await showing()], [57, 'All'], at('every case'));
    await choose('Selected cases');
    await page.reload();
    await read();
    await comesTo(async () => (await cards()).length, 3, at('and back to those selected, also after a reload'));
    // Left with none, the list shows what it did before.
    await choose('All');
    await pick('Selected cases');
    assert.deepEqual(await ticked(), [1, 2, 3], at('they are ticked again'));
    await act('Deselect all');
    assert.deepEqual([await ticked(), await rowsNow(), await showing(), await countOf('Selected cases')], [[], ['all', 'learning', 'learned', '2look-oll', 'old-1', 'selected'], 'Selected cases', 0], at('while they are chosen their row stays, also at 0'));
    await act('Done');
    assert.deepEqual([(await cards()).length, await showing()], [57, 'All'], at('with none selected the list is as it was'));
    assert.deepEqual(await rowsNow(), ['all', 'learning', 'learned', '2look-oll', 'old-1'], at('and their row is gone'));
    // Random before Done deals what is ticked.
    await select(['OLL-9']);
    await comesTo(async () => (await rowsNow()).includes('selected'), true, at('some again, the row is back'));
    await pick('Selected cases');
    await box(9).click();
    for (const n of [1, 2, 3]) await box(n).click();
    await page.locator('#header-actions a[href="/oll/random"]').click();
    for (let i = 0; i < 3; i++) assert.match(await attempt(page), /^OLL [123]$/, at('Random deals the cases ticked'));
    await page.locator('[data-ui="HeaderTitle"] a').click();
    await page.waitForURL(`${BASE}/oll`);

    // The list keeps its place as choosing starts and ends, though the header grows and other cards come in above.
    const topOf = (id: string) => page.evaluate((one) => document.querySelector(`[data-case="${one}"]`)!.getBoundingClientRect().top, id);
    await choose('Learning');
    const started = await topOf('OLL-34');
    await pick('Learning');
    assert.ok(Math.abs(await topOf('OLL-34') - started) <= 1, at('the card shown stays where it was as choosing starts'));
    await act('Select all');
    await page.evaluate(() => { scrollTo(0, 1500); });
    const under = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-case]')].find((one) => one.getBoundingClientRect().top >= 250)!.dataset.case!);
    const ended = await topOf(under);
    await act('Done');
    await page.locator(`[data-case="${under}"] a`).waitFor();
    assert.ok(Math.abs(await topOf(under) - ended) <= 1, at(`${under} stays where it was as it ends`));
    await pick('Learning');
    await act('Deselect all');
    await box(34).click();
    await act('Done');
    await choose('Selected cases');

    // Made: its look is drawn at random, none another own label has, and stays while the dialog is open.
    const dialog = page.locator('[data-ui="CaseLabelDialog"]');
    const looks: string[] = [];
    const lookNow = async () => (await dialog.locator('[role="radio"][aria-checked="true"], input[type="radio"]:checked').evaluateAll((on) => on.map((o) => o.getAttribute('aria-label') ?? (o as HTMLInputElement).closest('label')?.textContent ?? ''))).join(' ');
    for (let i = 0; i < 6; i++) {
      await show.click();
      await page.locator('[data-ui="CaseLabelMenu.new"]').click();
      const look = await lookNow();
      assert.ok(look && !/Gray|Target/.test(look), at(`a new label's look (${look}) is not the old one's, gray and a target`));
      await dialog.locator('input:not([type="radio"])').first().fill(`Name ${i}`);
      assert.equal(await lookNow(), look, at('and stays while the name is typed'));
      looks.push(look);
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await dialog.waitFor({ state: 'detached' });
    }
    assert.ok(new Set(looks).size > 1, at(`and is not always the same (${looks.join(', ')})`));
    await show.click();
    await page.locator('[data-ui="CaseLabelMenu.new"]').click();
    await dialog.locator('input:not([type="radio"])').first().fill('Learned');
    assert.ok(await dialog.getByRole('button', { name: 'Create' }).isDisabled(), at('a name in use is refused'));
    await dialog.locator('input:not([type="radio"])').first().fill('Hard ones');
    await dialog.getByRole('radio', { name: 'Flame' }).click();
    await dialog.getByRole('button', { name: 'Create' }).click();
    // Its cases are chosen at once; left without any, the list says so, with a way back to choosing.
    await rows.waitFor();
    assert.deepEqual([await ticked(), await showing()], [[], 'Hard ones'], at('a new label goes on to its cases'));
    await act('Done');
    await page.locator('[data-ui="NoCases"]', { hasText: 'No case has “Hard ones” yet' }).getByRole('button', { name: 'Choose cases' }).click();
    await rows.waitFor();
    await box(5).click();
    await rows.getByRole('button', { name: 'Edit label: Hard ones' }).click();
    assert.match(await lookNow(), /Flame/, at('edited, it has the look it was given'));
    await dialog.locator('input:not([type="radio"])').first().fill('Harder');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await dialog.waitFor({ state: 'detached' });
    assert.deepEqual([await showing(), await ticked()], ['Harder', [5]], at('renamed, its cases are still being chosen'));
    await rows.getByRole('button', { name: 'Edit label: Harder' }).click();
    await page.locator('[data-ui="CaseLabelDialog.delete"]').click();
    await page.locator('[data-ui="CaseLabelDialog.deleteConfirm"]').click();
    await page.waitForFunction(() => document.querySelector('[data-ui="ShowLabelMenu.button"]')?.getAttribute('title')?.endsWith('All'));
    assert.deepEqual([(await cards()).length, await rows.count()], [57, 0], at('deleted, the list shows every case'));

    // The 2-look one: chosen only, never offered for a case nor marked on one.
    await choose('2-Look OLL');
    assert.equal((await cards()).length, 7, at('2-Look OLL has 7 cases'));
    assert.equal(await page.locator('[data-ui="CaseLabelMarks"][aria-label*="2-Look"]').count(), 0, at('and marks none'));

    // From the keyboard: it opens on the row that is on; arrows move, Enter chooses, and the button has the focus back.
    const focused = () => page.evaluate(() => { const a = document.activeElement; return a?.getAttribute('data-label') ?? a?.getAttribute('data-ui') ?? a?.tagName ?? ''; });
    await show.focus();
    await page.keyboard.press('Enter');
    await menu.waitFor();
    assert.equal(await focused(), '2look-oll', at('opened by Enter it is on what is chosen'));
    await page.keyboard.press('ArrowUp');
    assert.equal(await focused(), 'learned', at('up a row'));
    await page.keyboard.press('Enter');
    await menu.waitFor({ state: 'detached' });
    assert.deepEqual([await showing(), await focused()], ['Learned', 'ShowLabelMenu.button'], at('chosen, and back on the button'));
    await page.keyboard.press('Enter');
    await menu.waitFor();
    for (const [key, where] of [['ArrowDown', '2look-oll'], ['ArrowDown', 'old-1'], ['Tab', 'ShowLabelMenu.choose'], ['ArrowDown', 'selected'], ['ArrowDown', 'CaseLabelMenu.new'], ['Tab', 'all'], ['Shift+Tab', 'CaseLabelMenu.new'], ['ArrowUp', 'selected'], ['ArrowUp', 'old-1'], ['ArrowUp', '2look-oll'], ['ArrowUp', 'learned'], ['Tab', 'ShowLabelMenu.choose']] as const) {
      await page.keyboard.press(key);
      assert.equal(await focused(), where, at(`${key} inside the menu`));
    }
    // Its pencil starts choosing: the focus is on the rows over the list, which say for which label, and how many has it is told as it changes.
    await page.keyboard.press('Enter');
    await rows.waitFor();
    assert.deepEqual([await focused(), await rows.getAttribute('aria-label'), await rows.getAttribute('role')], ['ListHeaderActions.picking', 'Choose cases: Learned', 'group'], at('a pencil from the keyboard'));
    await box(21).focus();
    await page.keyboard.press('Space');
    assert.deepEqual([await box(21).getAttribute('aria-checked'), await rows.getByRole('status').textContent()], ['false', '4 of 57 cases'], at('Space unticks a case, and the count is told'));
    await page.keyboard.press('Enter');
    assert.equal(await rows.getByRole('status').textContent(), '5 of 57 cases', at('Enter ticks it'));
    await rows.getByRole('button', { name: 'Deselect all' }).focus();
    await page.keyboard.press('Enter');
    await rows.getByRole('button', { name: 'Undo' }).waitFor();
    // Safari's Tab stops at buttons with Option held.
    const tab = type === webkit ? 'Alt+Tab' : 'Tab';
    await page.keyboard.press(tab);
    assert.equal(await focused(), 'ListHeaderActions.undo', at('Undo is the next stop after Deselect all'));
    await page.keyboard.press('Enter');
    assert.deepEqual([await stored('learned'), await focused()], [5, 'ListHeaderActions.picking'], at('and the focus is not lost as it goes'));
    await page.keyboard.press(tab);
    assert.equal(await focused(), 'ListHeaderActions.done', at('Done is the next stop'));
    await page.keyboard.press('Enter');
    assert.deepEqual([await rows.count(), await focused(), await showing()], [0, 'ShowLabelMenu.button', 'Learned'], at('Done from the keyboard, back on the menu\'s button'));
    const display = page.getByRole('button', { name: 'Display settings' });
    await display.focus();
    await page.keyboard.press('Enter');
    assert.deepEqual([await display.getAttribute('aria-expanded'), await page.getByRole('group', { name: 'Display settings' }).getByText('AUF').count()], ['true', 1], at('the settings button opens the AUF and the colours'));
    await page.keyboard.press('Enter');
    await show.focus();
    await page.keyboard.press('Enter');
    await menu.waitFor();
    await page.keyboard.press('Escape');
    assert.deepEqual([await menu.count(), await focused()], [0, 'ShowLabelMenu.button'], at('Escape closes it'));
    assert.deepEqual(errors, [], at('no error on the pages'));
    await page.context().close();

    // The newest colour and one of the newest icons, chosen in the dialog, as they are on the card, in the menu and on the case's page, and after a reload.
    const look = await open(PHONE, {});
    await look.goto(`${BASE}/oll/OLL-7`);
    await read(look);
    await look.locator('[data-ui="CaseLabelButton"]').click();
    await look.locator('[data-ui="CaseLabelMenu.new"]').click();
    const form = look.locator('[data-ui="CaseLabelDialog"]');
    for (const width of [320, 390, 1280]) {
      await look.setViewportSize({ width, height: 800 });
      const [colors, icons] = await form.getByRole('radiogroup').evaluateAll((groups) => groups.map((group) => {
        const rows = new Map<number, number>();
        for (const one of group.querySelectorAll('[role="radio"]')) { const { top } = one.getBoundingClientRect(); rows.set(top, (rows.get(top) ?? 0) + 1); }
        return { rows: [...rows.values()], width: group.getBoundingClientRect().width, inside: group.getBoundingClientRect().right <= group.closest('form')!.getBoundingClientRect().right };
      }));
      assert.deepEqual([colors.rows, icons.rows, icons.width, colors.inside, icons.inside], [[6], [6, 6], colors.width, true, true], at(`${width} px: six colours in a row, the icons in two as wide`));
    }
    await look.setViewportSize(PHONE);
    await form.locator('input').first().fill('Look twice');
    await form.getByRole('radio', { name: 'Olive', exact: true }).click();
    await form.getByRole('radio', { name: 'Crown', exact: true }).click();
    const drawn = (mark: Locator) => mark.locator('svg').first().evaluate((svg) => [svg.innerHTML, getComputedStyle(svg).color]);
    const crown = await drawn(form.getByRole('radio', { name: 'Crown', exact: true }));
    assert.equal(crown[1], 'rgb(107, 122, 15)', at('the icons are drawn in the colour chosen'));
    await form.getByRole('button', { name: 'Create' }).click();
    await form.waitFor({ state: 'detached' });
    for (const when of ['made', 'after a reload']) {
      if (when !== 'made') await look.goto(`${BASE}/oll/OLL-7`);
      await look.getByRole('button', { name: 'Labels of OLL 7: Look twice' }).waitFor();
      assert.deepEqual(await drawn(look.locator('[data-ui="CaseLabelButton"]')), crown, at(`${when}: on the case's page`));
      await look.goto(`${BASE}/oll`);
      const onCard = look.locator('[data-ui="OLLGrid.case"] a[href="/oll/OLL-7"] [data-ui="CaseLabelMarks"]');
      await onCard.waitFor();
      assert.deepEqual([await onCard.getAttribute('aria-label'), await drawn(onCard)], ['Look twice', crown], at(`${when}: on its card`));
      await look.locator('[data-ui="ShowLabelMenu.button"]').click();
      assert.deepEqual(await drawn(look.locator('[data-ui="ShowLabelMenu"]').getByRole('radio', { name: /^Look twice 1/ })), crown, at(`${when}: in the list's menu`));
    }
    // Edited, it has three buttons: the longest words' too are inside it at the narrowest.
    await look.setViewportSize({ width: 320, height: 640 });
    for (const [path, save] of [['de', 'Speichern'], ['fr', 'Enregistrer']]) {
      await look.goto(`${BASE}/${path}/oll`);
      await look.locator('[data-ui="OLLGrid.case"] [data-ui="CaseLabelMarks"]').waitFor();
      await look.locator('[data-ui="ShowLabelMenu.button"]').click();
      await look.locator('[data-ui="ShowLabelMenu.choose"]').nth(2).click();
      await look.locator('[data-ui="ListHeaderActions.edit"]').click();
      await form.getByRole('button', { name: save }).waitFor();
      assert.deepEqual(await form.evaluate((one) => [...one.querySelectorAll('button')].filter((button) => button.getBoundingClientRect().right > one.getBoundingClientRect().right).map((button) => button.innerText)), [], at(`/${path}, 320 px: every button is inside the dialog`));
    }
    await look.context().close();

    // Cases selected before there were labels: shown and dealt as they were, and ticked under Selected cases.
    const before = await open(PHONE, { 'pll-app:oll-random-selection:v1': '["OLL-7","OLL-8"]' });
    await before.goto(`${BASE}/oll`);
    await before.getByRole('button', { name: 'Cases to show: Selected cases' }).waitFor();
    await comesTo(() => before.locator('[data-ui="OLLGrid.case"] a').count(), 2, at('the cases selected before the update'));
    await before.locator('#header-actions a[href="/oll/random"]').click();
    for (let i = 0; i < 3; i++) assert.match(await attempt(before), /^OLL [78]$/, at('Random goes on with them'));
    await before.context().close();

    // Their row, and the line over it, in each list: only with some of the cases stored. None stored (an old Deselect all) are every case, for Random too, and all of them as well; opening the pages writes nothing.
    const lists = {
      oll: { total: 57, part: ['OLL-7', 'OLL-8'], names: ['OLL 7', 'OLL 8'], fixed: ['2look-oll'], page: 'OLL-3' },
      pll: { total: 21, part: ['T', 'Ua'], names: ['T Perm', 'Ua Perm'], fixed: ['2look-pll'], page: 'H' },
      f2l: { total: 41, part: ['F2L-7', 'F2L-8'], names: ['F2L 7', 'F2L 8'], fixed: [], page: 'F2L-3' },
    } as const;
    for (const [practice, { total, part, names, fixed, page: other }] of Object.entries(lists)) {
      const key = `pll-app:${practice}-random-selection:v1`;
      const every = await (async () => { const ids = await open(PHONE, {}); await ids.goto(`${BASE}/${practice}`); const all = await ids.locator('[data-case]').evaluateAll((cards) => cards.map((card) => (card as HTMLElement).dataset.case!)); await ids.context().close(); return all; })();
      assert.equal(every.length, total, at(`${practice}: its cases`));
      await Promise.all(([['a new visitor', null], ['none stored', []], ['some stored', part], ['all stored', every]] as const).map(async ([what, stored]) => {
        const where = `${practice}, ${what}`, some = stored === part;
        const one = await open(PHONE, stored ? { [key]: JSON.stringify(stored) } : {});
        const opener = one.locator('[data-ui="ShowLabelMenu.button"]'), its = one.locator('[data-ui="ShowLabelMenu"]');
        await one.goto(`${BASE}/${practice}`);
        await read(one);
        await comesTo(async () => [await opener.getAttribute('aria-label'), await one.locator('[data-case] a').count()], [`Cases to show: ${some ? `Selected cases, 2 of ${total} cases` : `All, ${total}`}`, some ? 2 : total], at(`${where}: the list`));
        const seen = async () => {
          await opener.click();
          await its.waitFor();
          const now = await its.locator('[role="radiogroup"]').evaluate((group) => [...group.children].map((child) => child.querySelector('[role="radio"]')?.getAttribute('data-label') ?? '-'));
          await one.keyboard.press('Escape');
          return now;
        };
        await comesTo(seen, ['all', '-', 'learning', 'learned', ...fixed, ...(some ? ['-', 'selected'] : [])], at(`${where}: the menu`));
        await one.locator(`#header-actions a[href="/${practice}/random"]`).click();
        const dealt = await attempt(one, one.locator('[data-ui="PracticeResult.case"]'), /^.+$/);
        if (some) assert.ok((names as readonly string[]).includes(dealt), at(`${where}: Random dealt ${dealt}`));
        assert.equal(await one.locator('[data-ui="PractisedLabel"]').count(), some ? 1 : 0, at(`${where}: what Random says it deals from`));
        await one.goto(`${BASE}/${practice}/${other}`);
        await one.locator('[data-ui="CaseNeighbours"] a').first().waitFor();
        assert.equal(await one.evaluate((name) => localStorage.getItem(name), key), stored && JSON.stringify(stored), at(`${where}: what is stored is as it was`));
        await one.context().close();
      }));
    }

    // Less than every case is shown: the menu's button is filled and has a second line, also without colours, in the same place and as tall; it says how many of how many.
    for (const [practice, id, total] of [['oll', 'OLL-7', 57], ['pll', 'T', 21], ['f2l', 'F2L-7', 41]] as const) for (const colorScheme of ['light', 'dark'] as const) {
      const where = `${practice}, ${colorScheme}`;
      const one = await open(PHONE, { [`pll-app:${practice}-selection-presets:v1`]: JSON.stringify([{ ...OLD, id: 'learned', name: 'Learned', ids: [id] }]) });
      await one.emulateMedia({ colorScheme });
      await one.goto(`${BASE}/${practice}`);
      await read(one);
      const opener = one.locator('[data-ui="ShowLabelMenu.button"]');
      const look = async () => {
        await one.mouse.move(0, 0);
        // The list keeps a card's place as others come in above it, so the page may be scrolled.
        await one.evaluate(() => scrollTo(0, 0));
        await one.waitForTimeout(300);
        return opener.evaluate((button) => {
          const { backgroundColor, borderTopColor, boxShadow } = getComputedStyle(button), { left, top, height } = button.getBoundingClientRect();
          const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
          const grey = (color: string) => { canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1); const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
          return { fill: grey(backgroundColor), line: grey(borderTopColor), second: /inset/.test(boxShadow), place: [left, top, height], says: button.getAttribute('aria-label') };
        });
      };
      const plain = await look();
      const shows = async (label: string) => { await opener.click(); await one.locator(`[data-ui="ShowLabelMenu"] [data-label="${label}"]`).click(); return look(); };
      const marked = await shows('learned');
      assert.ok(Math.abs(marked.fill - plain.fill) > 20 && Math.abs(marked.line - plain.line) > 60 && marked.second && !plain.second, at(`${where}: the button of a list with less than every case stands out (${JSON.stringify([plain, marked])})`));
      assert.deepEqual([marked.place, marked.says, plain.says], [plain.place, `Cases to show: Learned, 1 of ${total} cases`, `Cases to show: All, ${total}`], at(`${where}: in its place, and says so`));
      await one.reload();
      await read(one);
      assert.deepEqual(await look(), marked, at(`${where}: also as the page is loaded`));
      assert.deepEqual(await shows('all'), plain, at(`${where}: with every case again, as before`));
      await one.context().close();
    }

    // A label without a case, chosen: as long as the list is open it says so; a list or Random opened shows every case, and goes on doing so.
    const VIEW = 'cfop:case-view:v1';
    const empty = await open(PHONE, {});
    const its = { button: empty.locator('[data-ui="ShowLabelMenu.button"]'), menu: empty.locator('[data-ui="ShowLabelMenu"]'), none: empty.locator('[data-ui="NoCases"]') };
    const listNow = async () => [(await its.button.getAttribute('title'))!.replace('Cases to show: ', ''), await empty.locator('[data-case] a').count(), await its.none.count()];
    const openList = async () => { await empty.goto(`${BASE}/oll`); await read(empty); };
    const chooseIn = async (label: string) => { await its.button.click(); await its.menu.locator(`[data-label="${label}"]`).click(); await its.menu.waitFor({ state: 'detached' }); };
    await openList();
    await chooseIn('learning');
    assert.deepEqual(await listNow(), ['Learning', 0, 1], at('an empty label chosen in the list stays'));
    await empty.locator('#header-actions a[href="/oll/random"]').click();
    assert.match(await attempt(empty), /^OLL \d+$/, at('Random opened from there deals'));
    assert.equal(await empty.locator('[data-ui="PractisedLabel"]').count(), 0, at('from every case'));
    await empty.goBack();
    await its.button.waitFor();
    await comesTo(listNow, ['All', 57, 0], at('and back in the list, it has every case'));
    await chooseIn('learning');
    await empty.reload();
    await read(empty);
    await comesTo(listNow, ['All', 57, 0], at('an empty label is not kept by a reload'));
    // A case given afterwards narrows nothing by itself.
    await empty.goto(`${BASE}/oll/OLL-33`);
    await read(empty);
    await empty.locator('[data-ui="CaseLabelButton"]').click();
    await empty.locator('[data-ui="CaseLabelMenu"]').getByRole('checkbox', { name: 'Learning' }).click();
    await openList();
    assert.deepEqual(await listNow(), ['All', 57, 0], at('a case given to it later does not narrow the list'));
    await chooseIn('learning');
    await empty.reload();
    await read(empty);
    await comesTo(listNow, ['Learning', 1, 0], at('a label with a case is kept'));
    // Emptied while the list is open: it stays until the list is opened again.
    await its.button.click();
    await its.menu.locator('[data-choose="learning"]').click();
    await empty.locator('[data-ui="ListHeaderActions.none"]').click();
    await empty.locator('[data-ui="ListHeaderActions.done"]').click();
    assert.deepEqual(await listNow(), ['Learning', 0, 1], at('a label emptied in the list stays'));
    await its.none.getByRole('button', { name: 'Choose cases' }).click();
    // Meanwhile the list is opened in another tab: here the choosing is over, and nothing goes to the selected cases.
    const beside = await empty.context().newPage();
    await beside.goto(`${BASE}/oll`);
    await read(beside);
    await comesTo(listNow, ['All', 57, 0], at('the list opened in another tab has every case, so this one too'));
    assert.deepEqual([await empty.locator('[data-ui="ListHeaderActions.picking"]').count(), await empty.evaluate(() => localStorage.getItem('pll-app:oll-random-selection:v1'))], [0, null], at('and no longer has its cases chosen'));
    await empty.context().close();
    // Opened directly, each list and its Random.
    for (const practice of ['oll', 'pll', 'f2l'] as const) await Promise.all(['', '/random'].map(async (page) => {
      const where = `/${practice}${page} opened on an empty label`;
      const one = await open(PHONE, { [VIEW]: JSON.stringify({ [practice]: 'learned' }) });
      await one.goto(`${BASE}/${practice}${page}`);
      if (page) {
        assert.ok(await attempt(one, one.locator('[data-ui="PracticeResult.case"]'), /^.+$/), at(`${where}: a case is dealt`));
        assert.equal(await one.locator('[data-ui="PractisedLabel"], [data-ui="EmptyLabel"]').count(), 0, at(`${where}: from every case`));
      } else {
        await read(one);
        await comesTo(async () => [await one.locator('[data-ui="NoCases"]').count(), await one.locator('[data-case] a').count()], [0, { oll: 57, pll: 21, f2l: 41 }[practice]], at(`${where}: every case`));
      }
      assert.deepEqual(await one.evaluate((key) => [JSON.parse(localStorage.getItem(key)!), Object.keys(localStorage).filter((name) => /selection/.test(name))], VIEW), [{ [practice]: 'all' }, []], at(`${where}: that is what is chosen from then on, and no label is written`));
      await one.context().close();
    }));

    // A long name is cut before the row wraps: its count and the gear are whole, at the narrowest too.
    const long = await open({ width: 320, height: 640 }, { [KEY]: JSON.stringify([{ ...OLD, name: 'Cases to turn without looking at the notation by the competition' }]), 'cfop:case-view:v1': '{"oll":"old-1"}' });
    await long.goto(`${BASE}/oll`);
    await long.getByRole('button', { name: 'Cases to show: Cases to turn' }).waitFor();
    assert.deepEqual(await long.evaluate(() => {
      const row = document.querySelector('[data-ui="ListTools"] > div')!, [name, count] = row.querySelectorAll<HTMLElement>('[data-ui="ShowLabelMenu.button"] > span:not([aria-hidden])');
      const inside = (one: Element) => { const { left, right } = one.getBoundingClientRect(); return left >= 0 && right <= innerWidth && one.scrollWidth <= one.clientWidth; };
      return { height: row.getBoundingClientRect().height, cut: name.scrollWidth > name.clientWidth, count: [count.textContent, count.getBoundingClientRect().right < row.querySelector('[data-ui="ListTools.display"]')!.getBoundingClientRect().left], gear: inside(row.querySelector('[data-ui="ListTools.display"]')!) };
    }), { height: 32, cut: true, count: ['2', true], gear: true }, at('a long name in the row'));
    await long.context().close();

    // A random practice says what it deals from in its gear's row: nothing in it or under it is elsewhere for that, and it goes with the gear as the timer runs.
    const NAME = 'Cases to turn without looking at the notation by the competition';
    // A setup is made at random, and one of 19 moves or more has a line more at 320 px: each is given the same, a short one and then the longest there is (PRACTICE_SETUP_MAX_MOVES).
    const LONGEST = "R2 U' F2 D' L2 B2 U2 R' F' D2 L' B' U' R2 F2 D' L2 B2 U2 R' F'";
    const SHORT = LONGEST.split(' ').slice(0, 12).join(' ');
    const deals = async (width: number, trainerMode: string, setup: string, view: string | null, picked: readonly string[] | null) => {
      const random = await open({ width, height: 800 }, {
        [KEY]: JSON.stringify([{ ...OLD, name: NAME }, { ...OLD, id: 'learning', name: 'Learning' }]),
        'pll-app:practice-settings:v1': JSON.stringify({ trainerMode }),
        ...(view && { 'cfop:case-view:v1': JSON.stringify({ oll: view }) }), ...(picked && { 'pll-app:oll-random-selection:v1': JSON.stringify(picked) }),
      });
      await random.addInitScript((result) => {
        const post = Worker.prototype.postMessage as (message: unknown, options?: StructuredSerializeOptions) => void;
        Worker.prototype.postMessage = function (this: Worker, message: { id: number; type?: string }, options?: StructuredSerializeOptions) {
          if (message?.type === 'practice-setup') setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data: { id: message.id, result } })));
          else post.call(this, message, options);
        } as Worker['postMessage'];
      }, setup);
      await random.goto(`${BASE}/oll/random`);
      await random.locator('[data-ui="PracticeToolbar"]').waitFor();
      if (trainerMode === 'inverse') await comesTo(async () => (await random.locator('[data-ui="ScrambleHead"] section').textContent())!.replace(/\s/g, '').includes(setup.replace(/\s/g, '')), true, at(`the setup shown is the one given (${setup})`));
      await random.locator('twisty-player').first().waitFor({ state: 'attached' });
      await random.waitForTimeout(300);
      const seen = await random.evaluate(() => {
        const box = (one: Element | null) => { const b = one!.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map((n) => Math.round(n * 10) / 10); };
        const label = document.querySelector('[data-ui="PractisedLabel"]'), tools = document.querySelector('[data-ui="PracticeToolbar"]')!, name = label?.querySelector('span:last-child');
        return {
          says: label && [label.textContent, label.getAttribute('aria-label')], cut: !!name && name.scrollWidth > name.clientWidth,
          apart: !label || label.getBoundingClientRect().right <= tools.getBoundingClientRect().left, pressed: !!label?.closest('a, button'),
          places: [tools.parentElement, tools, document.querySelector('[data-ui="TimerDigits"], [data-ui="ScrambleHead"] section'), document.querySelector('twisty-player')].map(box),
        };
      });
      if (view === 'learning') {
        await random.keyboard.down('Space');
        await random.locator('[data-ui="PractisedLabel"]').waitFor({ state: 'hidden' });
        assert.equal(await random.locator('[data-ui="PracticeToolbar"]').isVisible(), false, at('the label is away while the gear is'));
        await random.keyboard.up('Space');
      }
      await random.context().close();
      return seen;
    };
    for (const width of [320, 390, 1280]) for (const [mode, setup] of [['standard', SHORT], ['inverse', SHORT], ['inverse', LONGEST]]) {
      const where = `${width} px, ${mode}${mode === 'inverse' ? `, ${setup.split(' ').length} moves` : ''}`;
      const plain = await deals(width, mode, setup, 'all', null);
      assert.deepEqual([plain.says, plain.apart], [null, true], at(`${where}: with every case, nothing is said`));
      await Promise.all(([['learning', null, 'Learning'], ['2look-oll', null, '2-Look OLL'], [null, ['OLL-1', 'OLL-2'], 'Selected cases'], ['old-1', null, NAME]] as const).map(async ([view, picked, name]) => {
        const { says, cut, apart, pressed, places } = await deals(width, mode, setup, view, picked);
        assert.deepEqual([says, apart, pressed], [[name, `Random: ${name}`], true, false], at(`${where}: Random says it deals from ${name}`));
        assert.deepEqual(places, plain.places, at(`${where}: with ${name}, the row, its controls, the setup or digits, and the cube stay`));
        if (name === NAME && width < 1280) assert.ok(cut, at(`${where}: a long name is cut`));
      }));
    }

    // The row and the cards stand where they were drawn first, on a device with labels and no times (a card grows by its Best line). Until the page is live they are not drawn at all there: a Loader is.
    const moved = await open(PHONE, { [KEY]: JSON.stringify([OLD]) });
    await moved.addInitScript(() => {
      const seen: Record<string, number> = {};
      const w = window as unknown as { __moved: string[] };
      w.__moved = [];
      const look = () => {
        const row = document.querySelector('[data-ui="ListTools"]')?.getBoundingClientRect();
        if (row?.height && row.height !== 32) w.__moved.push(`the row above, ${row.height} px`);
        for (const card of document.querySelectorAll('[data-ui="OLLGrid.case"]')) {
          const { top, height } = card.getBoundingClientRect();
          const id = card.textContent!.slice(0, 6);
          const place = Math.round(top) * 10_000 + Math.round(height);
          if (height && seen[id] !== undefined && seen[id] !== place) w.__moved.push(id);
          if (height) seen[id] = place;
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await moved.goto(`${BASE}/oll`);
    await moved.locator('[data-ui="CaseLabelMarks"]').first().waitFor();
    await moved.waitForTimeout(500);
    assert.deepEqual(await moved.evaluate(() => (window as unknown as { __moved: string[] }).__moved), [], at('no card moves as the labels come'));
  } finally { await browser.close(); }
}

/** Times an attempt with the space bar and goes on; the name of its case. */
async function attempt(page: Page, name = page.locator('main').getByText(/OLL \d+/).first(), pattern = /OLL \d+/): Promise<string> {
  const start = page.locator('[data-ui="SolveFrame"]');
  await start.waitFor();
  await page.waitForTimeout(150);
  await page.keyboard.down(' '); await page.waitForTimeout(700); await page.keyboard.up(' ');
  await page.waitForTimeout(150);
  await page.keyboard.press(' ');
  const text = await name.innerText();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  return text.match(pattern)![0];
}

const engines = [chromium, webkit].filter((type) => !process.env.ENGINE || process.env.ENGINE === type.name());
for (const type of engines) await run(type);
console.log(`case labels: ok in ${engines.map((type) => type.name()).join(' and ')}`);
