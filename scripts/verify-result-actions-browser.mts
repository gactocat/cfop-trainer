// Run with Node 24, against the built app:
//   npm run build && npm start -- -p 3100
//   node scripts/verify-result-actions-browser.mts [base URL] [--only chromium|webkit]
//
// What is done with a result just made, in Chromium and WebKit:
//
// - The penalty's switch (PenaltySwitch) on a solve timed by hand: +2 and DNF
//   are never both on, a second press takes the one off again and brings the
//   time and the averages back, and the switch stands where it stood, whichever
//   is on. Space on one that has the focus presses it and stays on the result;
//   after a press by mouse or touch Space goes on to the next scramble.
// - Nothing in the time's part covers another thing there, at a phone's width,
//   the narrowest one, an iPhone Duo's inner screen both ways and a desktop
//   window, in the languages with the longest words.
// - Delete (RecordLine) asks first; then the solve is gone from the records and
//   from the averages of the next one, and a practice's attempt from its
//   session, its algorithm's times and the average or mean.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { averageOf, countedMs, formatSolveTime } from '@/lib/solve/solve-stats';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { expectWorkingBrowser } from './browser-state.mts';
import { scrambleComes, timeAttempt, timeSolve } from './timer-keys.mts';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const BASE = (args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'http://localhost:3100').replace(/\/$/, '');
const LONG = 20_000;
const RESULT = 'main [data-ui="SolveFrame"][data-stage="result"]';
const SWITCH = `${RESULT} [data-ui="PenaltySwitch"]`;
const PLACES = [[320, 568, 'en'], [390, 844, 'de'], [669, 870, 'vi'], [951, 669, 'th'], [1280, 800, 'fr']] as const;

/** Of the days before, enough to judge a best by, of different times, so each average tells which solves it is of. */
const BEFORE = Array.from({ length: 24 }, (_, i) => ({
  id: `before-${i}`, version: 1, event: 'cfop', timer: 'hand', ms: 20_000 + i * i * 137, inspectionMs: 9000,
  recordedAt: new Date(Date.UTC(2026, 0, 30 - i)).toISOString(), scramble: "R U R' U' F2 D L2 B' R2 U2 F D' L B2 U R' F' D2 L' U",
}));

/** The device's solves, newest first. */
const kept = (page: Page) => page.evaluate(async () => {
  const db = await new Promise<IDBDatabase>((done, fail) => {
    const asked = indexedDB.open('cfop-solves');
    asked.onsuccess = () => done(asked.result);
    asked.onerror = () => fail(asked.error);
  });
  const all = db.transaction('solves').objectStore('solves').getAll();
  await new Promise((done, fail) => { all.onsuccess = done; all.onerror = fail; });
  db.close();
  return (all.result as { event: string; recordedAt: string }[]).filter((solve) => solve.event === 'cfop').sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
}) as Promise<unknown> as Promise<SolveRecord[]>;

async function keep(page: Page) {
  await page.evaluate(async (solves) => {
    const db = await new Promise<IDBDatabase>((done, fail) => {
      const asked = indexedDB.open('cfop-solves');
      asked.onsuccess = () => done(asked.result);
      asked.onerror = () => fail(asked.error);
    });
    const change = db.transaction('solves', 'readwrite');
    for (const solve of solves) change.objectStore('solves').put(solve);
    await new Promise((done, fail) => { change.oncomplete = done; change.onerror = fail; });
    db.close();
  }, BEFORE);
  await page.reload();
}

async function open(browser: Browser, path: string, width = 390, height = 844, locale = 'en'): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: 'block' });
  await context.addInitScript((locale) => { localStorage.setItem('pll-app:locale:v1', locale); }, locale);
  const page = await context.newPage();
  page.setDefaultTimeout(LONG);
  await page.goto(`${BASE}${path}`);
  return page;
}

/** What the result says: its digits, its averages, and which penalties are on. */
const said = (page: Page) => page.evaluate((root) => {
  const part = document.querySelector(root)!;
  // The last: a time recorded is also laid under the clock, unseen (ReplayClock).
  const words = (selector: string) => [...part.querySelectorAll<HTMLElement>(selector)].at(-1)?.innerText.replace(/\s+/g, ' ').trim() ?? '';
  return {
    time: words('[data-ui="TimerDigits"]'),
    ao5: words('[data-ui="ResultTime.averages"]').match(/ao5 (\S+)/)?.[1] ?? null,
    ao12: words('[data-ui="ResultTime.averages"]').match(/ao12 (\S+)/)?.[1] ?? null,
    on: [...part.querySelectorAll('[data-ui="PenaltySwitch"] button')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent),
  };
}, RESULT);
const box = (page: Page) => page.locator(SWITCH).evaluate((element) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return [left, top, width, height].map((n) => Math.round(n * 100) / 100);
});
const press = (page: Page, text: string) => page.locator(`${SWITCH} button`).filter({ hasText: text });
const turnsOn = (page: Page, text: string | null) => page.waitForFunction(([root, text]) => {
  const on = [...document.querySelectorAll(`${root} button`)].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent);
  return text === null ? on.length === 0 : on.includes(text);
}, [SWITCH, text] as const, { timeout: LONG });

/** The averages on the screen are those of the solves the device keeps. */
async function rightAverages(page: Page, what: string): Promise<SolveRecord[]> {
  const solves = await kept(page);
  const times = solves.map(countedMs);
  const of = (n: number) => { const average = averageOf(times, n); return average === null ? null : formatSolveTime(average, { average: true }); };
  await page.waitForFunction(([root, ao5]) => document.querySelector<HTMLElement>(`${root} [data-ui="ResultTime.averages"]`)?.innerText.replace(/\s+/g, ' ').includes(`ao5 ${ao5}`), [RESULT, of(5)] as const, { timeout: LONG })
    .catch(async () => { throw new Error(`${what}: ao5 is not ${of(5)}: ${JSON.stringify(await said(page))}`); });
  assert.equal((await said(page)).ao12, of(12), `${what}: ao12`);
  return solves;
}

async function penalties(browser: Browser) {
  const page = await open(browser, '/solve/cfop');
  await scrambleComes(page);
  await keep(page);
  await timeSolve(page);
  await rightAverages(page, 'just made');
  const plain = await said(page);
  const place = await box(page);
  assert.deepEqual(plain.on, [], 'no penalty is on');
  const expect = async (pressed: string, on: string | null, what: string) => {
    await press(page, pressed).click();
    await turnsOn(page, on);
    const now = await said(page);
    assert.deepEqual(now.on, on === null ? [] : [on], `${what}: what is on`);
    assert.deepEqual(await box(page), place, `${what}: the switch has moved`);
    await rightAverages(page, what);
    assert.ok(!now.time.includes('+'), `${what}: a + after the digits`);
    return now;
  };
  const two = await expect('+2', '+2', '+2');
  assert.equal(Number(two.time).toFixed(3), (Number(plain.time) + 2).toFixed(3), '+2 adds two seconds');
  assert.equal((await expect('DNF', 'DNF', 'DNF after +2')).time, 'DNF');
  assert.deepEqual(await expect('+2', '+2', '+2 after DNF'), two);
  assert.deepEqual(await expect('+2', null, '+2 again'), plain, 'the time and the averages are back');
  await expect('DNF', 'DNF', 'DNF');
  assert.deepEqual(await expect('DNF', null, 'DNF again'), plain, 'the time and the averages are back');

  // By keyboard: Space is the button's own.
  const { length } = await kept(page);
  for (const text of ['+2', 'DNF']) {
    await press(page, text).focus();
    await page.keyboard.press('Space');
    await turnsOn(page, text);
    await page.keyboard.press('Space');
    await turnsOn(page, null);
    assert.equal(await page.locator(RESULT).count(), 1, `Space on ${text} stays on the result`);
  }
  // A press by mouse, also on one that had the focus, leaves Space to Next.
  await press(page, '+2').click();
  await turnsOn(page, '+2');
  await page.keyboard.press('Space');
  await page.locator(RESULT).waitFor({ state: 'detached' });
  const after = await kept(page);
  assert.deepEqual([after.length, after[0].penalty], [length, 'plus2'], 'Space went on, and the penalty stayed');
  // And one by touch.
  await timeSolve(page);
  await press(page, 'DNF').tap();
  await turnsOn(page, 'DNF');
  await page.keyboard.press('Space');
  await page.locator(RESULT).waitFor({ state: 'detached' });
  assert.equal((await kept(page))[0].penalty, 'dnf');
  await page.context().close();
}

/** The things of the time's part, none of them over another, and the switch within the column. */
async function clear(browser: Browser, [width, height, locale]: typeof PLACES[number]) {
  const page = await open(browser, '/solve/cfop', width, height, locale);
  await scrambleComes(page);
  await keep(page);
  await timeSolve(page);
  await rightAverages(page, `${width}x${height}`);
  // The best's tag has come in.
  await page.waitForFunction((root) => { const tag = document.querySelector(`${root} [data-ui="ResultTime.digits"] [data-ui="BestTag"]`); return tag && tag.getBoundingClientRect().width > 0 && tag.getAnimations().every((a) => a.playState === 'finished'); }, RESULT);
  for (const text of [null, '+2', 'DNF'] as const) {
    const what = `${width}x${height} in ${locale}, ${text ?? 'no penalty'}`;
    if (text) await press(page, text).click();
    await turnsOn(page, text);
    const found = await page.evaluate((root) => {
      const part = document.querySelector(root)!;
      const of = (selector: string) => {
        const element = part.querySelector(selector);
        if (!element) return null;
        const { left, top, right, bottom } = element.getBoundingClientRect();
        return right > left ? [left, top, right, bottom] : null;
      };
      const all = {
        sticker: of('[data-ui="ResultTime.digits"] [data-ui="BestTag"]'), 'the time measured': of('[data-ui="ResultTime.over"]'), penalty: of('[data-ui="PenaltySwitch"]'),
        digits: of('[data-ui="TimerDigits"]'), averages: of('[data-ui="ResultTime.averages"]'), next: of('.td-next button'), panel: of('.tc-head [data-ui="Panel"]'), line: of('[data-ui="RecordLine"]'),
      };
      return { all: Object.entries(all).filter((entry): entry is [string, number[]] => entry[1] !== null), wide: document.documentElement.scrollWidth - innerWidth, frame: of('.tc-timer')! };
    }, RESULT);
    for (const [i, [name, a]] of found.all.entries()) for (const [other, b] of found.all.slice(i + 1)) {
      assert.ok(Math.min(a[2], b[2]) - Math.max(a[0], b[0]) < 1 || Math.min(a[3], b[3]) - Math.max(a[1], b[1]) < 1, `${what}: ${name} is over ${other}: ${a.map(Math.round)}, ${b.map(Math.round)}`);
    }
    const names = found.all.map(([name]) => name);
    assert.ok(names.includes('penalty') && names.includes('next') && names.includes(text === 'DNF' ? 'the time measured' : 'sticker'), `${what}: ${names}`);
    const [, penalty] = found.all.find(([name]) => name === 'penalty')!;
    assert.ok(penalty[2] <= found.frame[2] + 0.5 && found.wide <= 0, `${what}: within the column`);
  }
  await page.context().close();
}

const remove = async (page: Page) => {
  await page.locator(`${RESULT} [data-ui="RecordLine.delete"]`).click();
  await page.locator('[data-ui="RecordLine.deleteConfirm"]').waitFor();
};

async function solveDeleted(browser: Browser) {
  const page = await open(browser, '/solve/cfop');
  await scrambleComes(page);
  await keep(page);
  await timeSolve(page);
  const [made] = await rightAverages(page, 'before it is deleted');
  // Asked, and taken back.
  await remove(page);
  await page.keyboard.press('Space');
  await page.keyboard.press('Escape');
  await page.locator('[data-ui="RecordLine.deleteConfirm"]').waitFor({ state: 'detached' });
  assert.equal(await page.locator(RESULT).count(), 1, 'the result stays as Delete is taken back');
  assert.ok((await kept(page)).some((solve) => solve.id === made.id), 'and so does the solve');
  await remove(page);
  await page.locator('[data-ui="RecordLine.deleteConfirm"]').click();
  await page.locator('main [data-ui="SolveFrame"][data-stage="rest"]').waitFor();
  for (const end = Date.now() + LONG; (await kept(page)).length !== BEFORE.length; await page.waitForTimeout(50)) assert.ok(Date.now() < end, 'the solve is deleted');
  assert.ok(!(await kept(page)).some((solve) => solve.id === made.id));
  await timeSolve(page);
  const now = await rightAverages(page, 'the next one, without the one deleted');
  assert.equal(now.length, BEFORE.length + 1);
  await page.goto(`${BASE}/solve/cfop/records`);
  await page.locator('[data-ui="SolveRow"]').first().waitFor();
  assert.equal(await page.locator('[data-ui="SolveRow"]').count(), BEFORE.length + 1, 'the records');
  await page.context().close();
}

/** `kept` attempts and one deleted among them: the average of those left is the last result's, and the session has no other. */
async function attemptDeleted(browser: Browser, random: boolean) {
  const page = await open(browser, random ? '/pll/random' : '/pll/T');
  if (!random) await page.goto(`${BASE}${await page.locator('a[href*="/pll/T/practice?alg="]').first().getAttribute('href')}`);
  const left = random ? 2 : 5;
  const times: number[] = [];
  const waits = () => page.locator('main [data-ui="SolveFrame"][data-stage="rest"]').waitFor();
  for (let i = 0; i <= left; i++) {
    await timeAttempt(page);
    if (i === 1) {
      await remove(page);
      await page.locator('[data-ui="RecordLine.deleteConfirm"]').click();
      await waits();
      continue;
    }
    times.push(Number((await said(page)).time));
    if (i === left) break;
    await page.locator('.td-next button:visible').click();
    await waits();
  }
  // Case practice says the algorithm's ao5, random practice the session's mean.
  const wanted = random ? times.reduce((sum, t) => sum + t) / left : averageOf(times, 5)!;
  const line = (await page.locator(`${RESULT} [data-ui="ResultTime.averages"]`).innerText()).replace(/\s+/g, ' ');
  assert.ok(Math.abs(Number(line.match(/[\d.]+$/)?.[0]) - wanted) < 0.0015, `the average of ${times}, ${wanted}: ${line}`);
  await page.locator('header a[href*="/session"]').click();
  await page.locator('[data-ui="SessionAttempts.row"]').first().waitFor();
  assert.equal(await page.locator('[data-ui="SessionAttempts.row"]').count(), left, "the session's attempts");
  if (!random) {
    await page.goto(`${BASE}/pll/T/times`);
    await page.locator('[data-ui="TimeRow"]').first().waitFor();
    assert.equal(await page.locator('[data-ui="TimeRow"]').count(), left, "the algorithm's times");
  }
  await page.context().close();
}

const failures: string[] = [];
for (const type of [chromium, webkit].filter((type) => !only || type.name() === only)) {
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  const cases: [string, () => Promise<void>][] = [
    ['the penalties', () => penalties(browser)], ['a solve deleted', () => solveDeleted(browser)], 
    ['an attempt at a case deleted', () => attemptDeleted(browser, false)], ['one in random practice deleted', () => attemptDeleted(browser, true)],
    ...PLACES.map((place): [string, () => Promise<void>] => [`the time's part at ${place.join(' ')}`, () => clear(browser, place)]),
  ];
  // Three at a time: each waits most of its time for the timer.
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let next = cases.shift(); next; next = cases.shift()) {
      const [name, run] = next;
      await run().catch((error) => { failures.push(`${type.name()}, ${name}: ${error instanceof Error ? error.message : error}`); });
    }
  }));
  await browser.close();
}
if (failures.length) {
  console.error(failures.join('\n\n'));
  process.exit(1);
}
console.log("A result's penalty switch and Delete: one penalty at a time, taken back with the time and averages it had, in one place; Space its own by keyboard alone; nothing over another; a solve and an attempt deleted are in no list and no average.");
