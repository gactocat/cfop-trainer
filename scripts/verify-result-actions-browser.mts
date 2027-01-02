// Run with Node 24, against the built app:
//   npm run build && npm start -- -p 3100
//   node scripts/verify-result-actions-browser.mts [base URL] [--only chromium|webkit]   # ONLY=<part of a case's name> for some of them
//
// What is done with a result just made, in Chromium and WebKit:
//
// - The penalty (PenaltySwitch) of a solve timed by hand, opened by pressing its
//   time: +2 and DNF are never both on, a second press takes the one off again and
//   brings the time and the averages back, and what is set stands where the flag
//   stood. By keyboard the focus goes into the choices and back to the time; after
//   a press by mouse or touch Space goes on to the next scramble.
// - It closes without a change on a press anywhere else, which does nothing more
//   but on Next and the record's line, on Escape and as the page is scrolled, and
//   is not opened by a drag, nor by a second press right after the one that stopped.
// - The motion between the timer's states (lib/timer-motion.ts): over within 300 ms,
//   none of it a movement with reduced motion, and ended at once by a press, which
//   does what it always does.
// - The best's tag is clear of the ground a smart cube's result has under its cube.
// - Nothing in the time's part covers another thing there, at a phone's width,
//   the narrowest one, an iPhone Duo's inner screen both ways and a desktop
//   window, in the languages with the longest words, and nothing that comes in or flies
//   (a best's confetti) makes the page taller than it is, not for a moment.
// - DNF is drawn by the digits' font and in their seven segments, on the page and
//   in the share image's copy of the font, and is the text "DNF" in the page.
// - Delete (RecordLine) asks first; then the solve is gone from the records and
//   from the averages of the next one, and a practice's attempt from its
//   session, its algorithm's times and the average or mean.
// - A saved solve timed by hand has the same switch on its page: what is set there is
//   in the digits, the averages, the list, the records beside it and Stats' records at
//   once and after a reload, and nothing else of the record changes, its date and its
//   place in the list least of all. A smart cube's record, a shared solve, a sample's
//   and a practice's time have none.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { CUBE_SOLVE } from '@/components/catalog/sample';
import { recordRows } from '@/lib/solve/solve-analysis';
import { encodeSolveLink } from '@/lib/solve/solve-link';
import { withPenalty, type Penalty } from '@/lib/solve/solve-record';
import { averageOf, countedMs, formatSolveTime } from '@/lib/solve/solve-stats';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { expectWorkingBrowser } from './browser-state.mts';
import { beginInspection, scrambleComes, startTimer, timeAttempt, timeSolve } from './timer-keys.mts';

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

async function keep(page: Page, records: readonly object[] = BEFORE) {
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
  }, records);
  await page.reload();
}

async function open(browser: Browser, path: string, width = 390, height = 844, locale = 'en'): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: 'block' });
  await context.addInitScript((locale) => {
    localStorage.setItem('pll-app:locale:v1', locale);
    // What may close the penalties, for a failure's words.
    const came: string[] = [];
    Object.assign(window, { __came: came });
    for (const type of ['pointerdown', 'click', 'keydown', 'scroll', 'focusout', 'resize']) {
      window.addEventListener(type, ({ target }) => { came.push(`${type} on ${target instanceof Element ? target.getAttribute('data-ui') ?? target.textContent?.slice(0, 20) ?? target.tagName : 'the page'} at ${Math.round(performance.now())}, scrolled ${window.scrollY}`); }, true);
    }
  }, locale);
  const page = await context.newPage();
  page.setDefaultTimeout(LONG);
  await page.goto(`${BASE}${path}`);
  return page;
}

const TIME = `${RESULT} [data-ui="PenaltySwitch.time"]`;
const SET = `${RESULT} [data-ui="PenaltySwitch.set"]`;
const isOpen = (page: Page) => page.locator(TIME).getAttribute('aria-expanded').then((open) => open === 'true');
const opens = (page: Page) => page.locator(`${TIME}[aria-expanded="true"]`).waitFor();
const closes = (page: Page, what: string) => page.locator(`${TIME}[aria-expanded="false"]`).waitFor({ timeout: 5000 }).catch(() => { throw new Error(`${what}: the penalties stay open`); });
/** Everything in its place: the motion between two states, and a best's glow, at their end. */
const still = (page: Page) => page.waitForFunction((root) => !document.querySelector('.tc-ghosts > *') && document.querySelector(root)!.getAnimations({ subtree: true }).every((a) => a.playState !== 'running'), RESULT, { timeout: LONG });
/** Chooses `text`, as by mouse. */
const choose = async (page: Page, text: string) => {
  await page.locator(TIME).click();
  await opens(page);
  await press(page, text).click().catch(async (error) => {
    throw new Error(`${text} cannot be pressed, after ${(await page.evaluate(() => (window as unknown as { __came: string[] }).__came.slice(-8))).join('; ')}: ${error.message}`);
  });
  await closes(page, `${text} chosen`);
};

/** What the result says: its digits, its averages, and which penalties are on. */
const said = (page: Page) => page.evaluate((root) => {
  const part = document.querySelector(root)!;
  // The last: a time recorded is also laid under the clock, unseen (ReplayClock).
  // Nor what is on its way out (TimerMotion).
  const words = (selector: string) => [...part.querySelectorAll<HTMLElement>(selector)].filter((e) => !e.closest('.tc-ghosts')).at(-1)?.innerText.replace(/\s+/g, ' ').trim() ?? '';
  return {
    time: words('[data-ui="TimerDigits"]'),
    ao5: words('[data-ui="ResultTime.averages"]').match(/ao5 (\S+)/)?.[1] ?? null,
    ao12: words('[data-ui="ResultTime.averages"]').match(/ao12 (\S+)/)?.[1] ?? null,
    on: [...part.querySelectorAll('[data-ui="PenaltySwitch"] button')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent),
  };
}, RESULT);
/** Where what is set ends, and its middle's height: the flag's too. */
const box = (page: Page) => page.locator(SET).evaluate((element) => {
  for (const motion of element.getAnimations({ subtree: true })) motion.finish();
  const { right, top, height } = element.getBoundingClientRect();
  return [right, top + height / 2].map((n) => Math.round(n * 10) / 10);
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
    await choose(page, pressed);
    await turnsOn(page, on);
    const now = await said(page);
    assert.deepEqual(now.on, on === null ? [] : [on], `${what}: what is on`);
    assert.deepEqual(await box(page), place, `${what}: what is set has moved`);
    await rightAverages(page, what);
    assert.ok(!now.time.includes('+'), `${what}: a + after the digits`);
    assert.equal((await page.locator(SET).innerText()).trim(), on ?? '', `${what}: what stands in the flag's place`);
    return now;
  };
  const two = await expect('+2', '+2', '+2');
  assert.equal(Number(two.time).toFixed(3), (Number(plain.time) + 2).toFixed(3), '+2 adds two seconds');
  assert.equal((await expect('DNF', 'DNF', 'DNF after +2')).time, 'DNF');
  assert.deepEqual(await expect('+2', '+2', '+2 after DNF'), two);
  assert.deepEqual(await expect('+2', null, '+2 again'), plain, 'the time and the averages are back');
  await expect('DNF', 'DNF', 'DNF');
  assert.deepEqual(await expect('DNF', null, 'DNF again'), plain, 'the time and the averages are back');

  // By keyboard: into the choices, to the one that is on, and back to the time.
  const { length } = await kept(page);
  const focus = () => page.evaluate(() => { const at = document.activeElement as HTMLElement | null; return at?.dataset.ui ?? at?.textContent ?? null; });
  for (const [key, text] of [['Enter', '+2'], ['Space', 'DNF']] as const) {
    for (const on of [text, null]) {
      await page.locator(TIME).focus();
      await page.keyboard.press(key);
      await opens(page);
      assert.equal(await focus(), on === null ? text : '+2', `${key} on the time: the focus`);
      await press(page, text).focus();
      await page.keyboard.press(key);
      await turnsOn(page, on);
      await closes(page, `${key} on ${text}`);
      assert.equal(await focus(), 'PenaltySwitch.time', `${key} on ${text}: the focus after it`);
    }
    await page.keyboard.press(key);
    await opens(page);
    await page.keyboard.press('Escape');
    await closes(page, 'Escape');
    assert.equal(await focus(), 'PenaltySwitch.time', 'Escape: the focus after it');
    assert.equal(await page.locator(RESULT).count(), 1, `${key} stays on the result`);
  }
  // A press by mouse, also on one that had the focus, leaves Space to Next.
  await choose(page, '+2');
  await turnsOn(page, '+2');
  await page.keyboard.press('Space');
  await page.locator(RESULT).waitFor({ state: 'detached' });
  const after = await kept(page);
  assert.deepEqual([after.length, after[0].penalty], [length, 'plus2'], 'Space went on, and the penalty stayed');
  // And one by touch.
  await timeSolve(page);
  await page.locator(TIME).tap();
  await opens(page);
  await press(page, 'DNF').tap();
  await turnsOn(page, 'DNF');
  await page.keyboard.press('Space');
  await page.locator(RESULT).waitFor({ state: 'detached' });
  assert.equal((await kept(page))[0].penalty, 'dnf');
  await page.context().close();
}

/** Opened, closed without a change, and not opened. */
async function opening(browser: Browser) {
  const page = await open(browser, '/solve/cfop', 390, 660);
  await scrambleComes(page);
  await keep(page);
  await timeSolve(page);
  await still(page);
  const plain = await said(page);
  const time = async () => (await page.locator(TIME).boundingBox())!;
  const same = async (what: string) => {
    await closes(page, what);
    assert.deepEqual(await said(page), plain, `${what}: nothing is changed`);
  };
  const box = await time();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  // Opened, it moves nothing.
  const places = () => page.evaluate((root) => [...document.querySelectorAll(`${root} :is([data-ui="TimerDigits"], [data-ui="ResultTime.averages"], .tc-next, .tc-cube, [data-ui="RecordLine"])`)].map((e) => { const { left, top } = e.getBoundingClientRect(); return [left, top]; }), RESULT);
  const were = await places();
  await page.locator(TIME).click();
  await opens(page);
  assert.deepEqual(await places(), were, 'open, and everything where it was');
  await page.keyboard.press('Escape');
  await same('Escape');
  // On the time again, on the cube, on a button under the first view's other parts.
  for (const [what, selector] of [['the time', TIME], ['the cube', `${RESULT} .tc-cube-box`], ['Try again', `${RESULT} [data-ui="SolveResult.tryAgain"]`]] as const) {
    await page.locator(TIME).click();
    await opens(page);
    const at = (await page.locator(selector).boundingBox())!;
    await page.mouse.click(what === 'the time' ? at.x + 12 : at.x + at.width / 2, at.y + at.height / 2);
    await same(`a press on ${what}`);
    assert.equal(await page.locator(RESULT).count(), 1, `a press on ${what} only closes`);
  }
  // Scrolled: the window is made low enough for it.
  await page.setViewportSize({ width: 390, height: 440 });
  await page.locator(TIME).click();
  await opens(page);
  const room = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  if (room > 4) {
    await page.evaluate(() => scrollBy(0, 4));
    await same('scrolled');
  } else await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 660 });
  await page.evaluate(() => scrollTo(0, 0));
  // A drag begun on it.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 40, y, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  await same('a drag');
  // The star and Next are pressed at once.
  await page.locator(TIME).click();
  await opens(page);
  await page.locator(`${RESULT} [data-ui="FavoriteButton"]`).click();
  await page.locator(`${RESULT} [data-ui="FavoriteButton"][aria-pressed="true"]`).waitFor();
  await same('the star');
  await page.locator(TIME).click();
  await opens(page);
  await page.locator(`${RESULT} .tc-next button`).click();
  await page.locator(RESULT).waitFor({ state: 'detached' });
  // The press that stops on the time, and a second one by accident after it.
  await scrambleComes(page);
  await beginInspection(page);
  await startTimer(page);
  await page.waitForTimeout(300);
  await page.mouse.click(x, y);
  await page.locator(RESULT).waitFor();
  const stoppedAt = Date.now();
  for (let presses = 0; Date.now() - stoppedAt < 350; presses++) {
    await page.mouse.click(x, y);
    // Judged by the page's own clock only where the press was in time.
    if (Date.now() - stoppedAt < 450) assert.ok(!await isOpen(page), `press ${presses + 2} right after the stop opens nothing`);
    await page.waitForTimeout(80);
  }
  await page.waitForTimeout(600);
  assert.ok(!await isOpen(page), 'nor later by itself');
  await page.mouse.click(x, y);
  await opens(page);
  await page.context().close();
}

/** The timer's own animations as a state changes, by their target's transform or opacity. */
async function motion(browser: Browser, calm: boolean) {
  const page = await open(browser, '/solve/cfop');
  await page.emulateMedia({ reducedMotion: calm ? 'reduce' : 'no-preference' });
  await page.addInitScript(() => {
    const made: { end: number; moves: boolean; element: Animation }[] = [];
    Object.assign(window, { __made: made });
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      const animation = animate.call(this, frames, options);
      if (this.closest('.tc')) made.push({ end: Number(animation.effect!.getComputedTiming().endTime), moves: JSON.stringify(frames).replaceAll('"transform":"none"', '').includes('"transform"'), element: animation });
      return animation;
    };
  });
  await page.goto(`${BASE}/solve/cfop`);
  await scrambleComes(page);
  await keep(page);
  const made = async (what: string) => {
    const all = await page.evaluate(() => (window as unknown as { __made: { end: number; moves: boolean }[] }).__made.splice(0).map(({ end, moves }) => ({ end, moves })));
    assert.ok(all.length > 0, `${what}: nothing fades or moves`);
    assert.ok(all.every(({ end }) => end <= 300), `${what}: over within 300 ms: ${all.map(({ end }) => end)}`);
    assert.equal(all.some(({ moves }) => moves), !calm, `${what}: ${calm ? 'something moves with reduced motion' : 'nothing moves'}`);
  };
  await timeSolve(page);
  await made('the result');
  await choose(page, '+2');
  await turnsOn(page, '+2');
  await page.waitForFunction(() => (window as unknown as { __made: unknown[] }).__made.length > 0);
  await page.evaluate(() => { (window as unknown as { __made: unknown[] }).__made.length = 0; });
  // Next, and the scramble's own press in the middle of the motion: it is held for from then on. That a motion
  // is under way is seen as it is made: a frame of a slow machine is longer than all of it.
  const held = await page.evaluate(async (root) => {
    const frame = () => new Promise((done) => { requestAnimationFrame(done); });
    const made = (window as unknown as { __made: { element: Animation }[] }).__made;
    const running = () => made.filter(({ element }) => element.playState === 'running').length;
    const waits = () => document.querySelector('main [data-ui="SolveFrame"][data-stage="rest"]') && document.querySelector('main [data-ui="ScrambleMoves"]:not(.tc-ghosts *, :empty)');
    const moving = new Promise<number>((done) => {
      const watch = new MutationObserver(() => { if (waits()) { watch.disconnect(); done(running()); } });
      watch.observe(document.querySelector('main')!, { subtree: true, childList: true, attributes: true, characterData: true });
      setTimeout(() => done(running()), 20_000);
    });
    document.querySelector<HTMLElement>(`${root} .tc-next button`)!.click();
    const before = await moving;
    await frame();
    const area = document.querySelector<HTMLElement>('main [data-ui="TimerFace.area"]')!;
    const { left, top, width, height } = area.getBoundingClientRect();
    const at = { clientX: left + width / 2, clientY: top + height / 2, pointerId: 5, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1, bubbles: true, cancelable: true };
    area.dispatchEvent(new PointerEvent('pointerdown', at));
    const after = running();
    for (let i = 0; i < 3; i++) await frame();
    const stage = document.querySelector<HTMLElement>('main [data-ui="SolveFrame"]')!.dataset.stage;
    area.dispatchEvent(new PointerEvent('pointerup', { ...at, buttons: 0 }));
    // What the press itself changes is the guiding words alone, and the digits where the inspection's count takes their place.
    return { made: made.length, before, after, stage, ghosts: [...document.querySelectorAll<HTMLElement>('.tc-ghosts [data-goes]')].map((e) => e.dataset.goes).filter((goes) => goes !== 'words' && !(stage === 'inspection' && goes === 'digits')) };
  }, RESULT);
  assert.ok(held.before > 0, `the motion to the next scramble was under way: ${JSON.stringify(held)}`);
  assert.deepEqual([held.after, held.ghosts], [0, []], 'a press ends it at once, and only the words it changes go');
  assert.ok(held.stage === 'held' || held.stage === 'inspection', `and is taken: ${held.stage}`);
  await made('the next scramble');
  await page.context().close();
}

/** A smart cube's result: its cube has a ground over what scrolls under it, which the best's tag over the time is clear of. */
async function tagClear(browser: Browser, width: number, height: number) {
  const page = await open(browser, '/solve/cfop', width, height);
  await scrambleComes(page);
  await keep(page);
  await scrambleComes(page);
  type Cube = { __devCube: { connect(): Promise<void> } };
  await page.waitForFunction(() => 'connect' in ((window as unknown as Partial<Cube>).__devCube ?? {}));
  await page.evaluate(() => (window as unknown as Cube).__devCube.connect());
  await page.locator('main [data-ui="SolveFrame"][data-by="cube"]').waitFor();
  // By the developer cube's own buttons, which a phone's window has over the page.
  const run = (name: RegExp) => page.locator('[data-ui="TestCubePanel"]').getByRole('button', { name }).evaluate((button: HTMLElement) => { button.click(); });
  await run(/^Run the scramble$/);
  await page.locator('main [data-ui="SolveFrame"]:is([data-stage="inspection"], [data-stage="armed"])').waitFor();
  await page.waitForTimeout(500);
  await run(/Solve with CFOP/);
  await page.locator(RESULT).waitFor({ timeout: 40_000 });
  const tag = page.locator(`${RESULT} [data-ui="ResultTime.digits"] [data-ui="BestTag"]`);
  await tag.waitFor();
  const [top, ground] = await page.evaluate((root) => ['.tc-judged [data-ui="BestTag"]', '.tc-cube'].map((selector, i) => {
    const element = document.querySelector(`${root} ${selector}`)!;
    for (const motion of element.getAnimations()) motion.finish();
    const { top, bottom } = element.getBoundingClientRect();
    return i ? bottom : top;
  }), RESULT);
  assert.ok(top >= ground, `${width}x${height}: the best's tag begins at ${top}, the cube's ground ends at ${ground}`);
  await page.context().close();
}

/** The things of the time's part, none of them over another, and the penalty within the column. */
async function clear(browser: Browser, [width, height, locale]: typeof PLACES[number]) {
  const page = await open(browser, '/solve/cfop', width, height, locale);
  await scrambleComes(page);
  await keep(page);
  // How far the page is taller than the window, on each frame of the result.
  await page.evaluate((root) => {
    const room = { most: 0 };
    Object.assign(window, { __room: room });
    const look = () => {
      if (document.querySelector(root)) room.most = Math.max(room.most, document.documentElement.scrollHeight - innerHeight);
      requestAnimationFrame(look);
    };
    look();
  }, RESULT);
  await timeSolve(page);
  await rightAverages(page, `${width}x${height}`);
  // The best's tag has come in.
  await page.waitForFunction((root) => { const tag = document.querySelector(`${root} [data-ui="ResultTime.digits"] [data-ui="BestTag"]`); return tag && tag.getBoundingClientRect().width > 0 && tag.getAnimations().every((a) => a.playState === 'finished'); }, RESULT);
  for (const text of [null, '+2', 'DNF'] as const) {
    const what = `${width}x${height} in ${locale}, ${text ?? 'no penalty'}`;
    if (text) await choose(page, text);
    await turnsOn(page, text);
    await still(page);
    const found = await page.evaluate((root) => {
      const part = document.querySelector(root)!;
      const of = (selector: string) => {
        const element = part.querySelector(selector);
        if (!element) return null;
        const { left, top, right, bottom } = element.getBoundingClientRect();
        return right > left ? [left, top, right, bottom] : null;
      };
      const all = {
        sticker: of('[data-ui="ResultTime.digits"] [data-ui="BestTag"]'), 'the time measured': of('[data-ui="ResultTime.over"]'), penalty: of('[data-ui="PenaltySwitch.set"]'),
        digits: of('[data-ui="TimerDigits"]'), averages: of('[data-ui="ResultTime.averages"]'), next: of('.tc-next button'), panel: of('.tc-head [data-ui="Panel"]'), line: of('[data-ui="RecordLine"]'),
      };
      return { all: Object.entries(all).filter((entry): entry is [string, number[]] => entry[1] !== null), wide: document.documentElement.scrollWidth - innerWidth, frame: of('.tc-timer')! };
    }, RESULT);
    for (const [i, [name, a]] of found.all.entries()) for (const [other, b] of found.all.slice(i + 1)) {
      assert.ok(Math.min(a[2], b[2]) - Math.max(a[0], b[0]) < 1 || Math.min(a[3], b[3]) - Math.max(a[1], b[1]) < 1, `${what}: ${name} is over ${other}: ${a.map(Math.round)}, ${b.map(Math.round)}`);
    }
    // Nothing that flies or comes in makes the page taller: it would scroll under a finger, and the penalties close.
    const { most, now } = await page.evaluate(() => ({ most: (window as unknown as { __room: { most: number } }).__room.most, now: document.documentElement.scrollHeight - innerHeight }));
    assert.ok(most <= now, `${what}: the page was ${most} px taller than the window for a moment, and is ${now}`);
    const names = found.all.map(([name]) => name);
    assert.ok(names.includes('penalty') && names.includes('next') && names.includes(text === 'DNF' ? 'the time measured' : 'sticker'), `${what}: ${names}`);
    const [, penalty] = found.all.find(([name]) => name === 'penalty')!;
    assert.ok(penalty[2] <= found.frame[2] + 0.5 && found.wide <= 0, `${what}: within the column: ${penalty[2]} of ${found.frame[2]}, ${found.wide} too wide`);
  }
  await page.context().close();
}

/** DNF is in the digits' font and in their seven segments: each letter's ink lies within the 8's, which has all seven lit. */
async function sevenSegments(browser: Browser) {
  const page = await open(browser, '/solve/cfop');
  await scrambleComes(page);
  const digits = page.locator('main [data-ui="SolveFrame"] [data-ui="TimerDigits"]:visible > span').first();
  const family = () => digits.evaluate((element) => getComputedStyle(element).fontFamily);
  const waiting = await family();
  await timeSolve(page);
  await choose(page, 'DNF');
  await turnsOn(page, 'DNF');
  await still(page);
  assert.equal(await page.locator(`${RESULT} .tc-time [data-ui="TimerDigits"]`).innerText(), 'DNF', 'the text in the page');
  assert.equal(await page.locator(`${RESULT} .tc-time [data-ui="TimerDigits"] > span`).evaluate((element) => getComputedStyle(element).fontFamily), waiting, "the digits' font");
  const shared = (await readFile(new URL('../src/fonts/share/TimerSegments-700.ttf', import.meta.url))).toString('base64');
  const found = await page.evaluate(async ([family, shared]) => {
    const face = new FontFace('Shared', `url(data:font/ttf;base64,${shared})`, { weight: '700' });
    document.fonts.add(await face.load());
    const size = 200;
    const ink = (name: string, text: string) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size + 40 });
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      context.font = `700 ${size}px ${name}`;
      context.fillText(text, 10, size + 20);
      return { width: context.measureText(text).width, on: context.getImageData(0, 0, size, size + 40).data.filter((_, i) => i % 4 === 3) };
    };
    return [family, 'Shared'].map((name) => {
      const eight = ink(name, '8');
      return ['D', 'N', 'F', '+'].map((letter) => {
        const { width, on } = ink(name, letter);
        const lit = on.reduce((sum, a) => sum + (a > 200 ? 1 : 0), 0);
        return { letter, sameWidth: width === eight.width, lit, outside: on.reduce((sum, a, i) => sum + (a > 200 && eight.on[i] < 100 ? 1 : 0), 0) };
      });
    });
  }, [waiting, shared] as const);
  for (const [i, letters] of found.entries()) for (const { letter, sameWidth, lit, outside } of letters) {
    const what = `${i ? "the share image's font" : "the page's font"}: ${letter}`;
    // The + has no such form, which also tells that the measure sees what is outside.
    if (letter === '+') assert.ok(outside > 100, `${what} is told from seven segments`);
    else assert.ok(sameWidth && lit > 1000 && outside === 0, `${what} in seven segments: ${lit} lit, ${outside} outside the 8's`);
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
    await page.locator('.tc-next button:visible').click();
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

/** A saved solve timed by hand, its penalty set on its page in the records. `BEFORE`'s newest is its best, so every figure follows it. */
async function saved(browser: Browser) {
  const page = await open(browser, '/solve/cfop');
  await scrambleComes(page);
  await keep(page, [...BEFORE, { ...CUBE_SOLVE, id: 'by-cube', event: 'cfop', recordedAt: '2026-01-01T00:00:00.000Z' }]);
  const was = await kept(page);
  const shownAs = (record: SolveRecord) => (record.penalty === 'dnf' ? 'DNF' : formatSolveTime(countedMs(record)));
  // The list's own: Stats has such rows too, and is still there until the list has come.
  const row = page.locator('[data-ui="SolveRecords"] [data-ui="SolveRow"]');
  /** The list, by date: its first rows' times, as the records want them. */
  const list = async (want: readonly SolveRecord[], what: string) => {
    await row.nth(2).waitFor();
    const times = await row.evaluateAll((rows) => rows.slice(0, 3).map((e) => /^(DNF|[\d.:]+\+?)/.exec(e.querySelector('.font-mono')!.textContent!)?.[0]));
    assert.deepEqual(times, want.slice(0, 3).map((r) => shownAs(r) + (r.penalty === 'plus2' ? '+' : '')), `${what}: the list, by date`);
  };
  const stats = async (want: readonly SolveRecord[], what: string) => {
    const rows = page.locator('[data-ui="StatsRecords"] tbody tr');
    await rows.first().waitFor();
    const figure = (n: number, ms: number | null) => (ms === null ? '\u00a0' : formatSolveTime(ms, { average: n > 1 }));
    assert.deepEqual(await rows.evaluateAll((all) => all.map((r) => [...r.children].slice(1).map((cell) => cell.textContent))),
      recordRows([...want]).map((r) => [figure(r.n, r.best), figure(r.n, r.last)]), `${what}: Stats' records`);
  };
  /** The record's page: the digits, what is set, and the averages as of it. */
  const own = async (want: readonly SolveRecord[], what: string) => {
    await turnsOn(page, { plus2: '+2', dnf: 'DNF', none: null }[want[0].penalty ?? 'none']);
    await rightAverages(page, what);
    await still(page);
    const now = await said(page);
    assert.equal(now.time, shownAs(want[0]), `${what}: the digits, no + after them`);
    assert.equal((await page.locator(SET).innerText()).trim(), now.on[0] ?? '', `${what}: what stands in the flag's place`);
  };
  await page.goto(`${BASE}/stats`);
  await stats(was, 'before');
  await page.locator('a[href*="/solve/cfop/records"]:not([href*="detail"]):visible').first().click();
  await list(was, 'before');
  for (const [pressed, penalty] of [['+2', 'plus2'], ['DNF', 'dnf'], ['DNF', null]] as const satisfies readonly (readonly [string, Penalty | null])[]) {
    const what = `a saved solve, ${penalty ?? 'its penalty taken off'}`;
    const want = [withPenalty(was[0], penalty), ...was.slice(1)];
    await row.first().locator('a').click();
    await page.locator(TIME).waitFor();
    await still(page);
    // Opened and closed without a choice, it is the record it was.
    const before = await kept(page);
    await page.locator(TIME).click();
    await opens(page);
    await page.keyboard.press('Escape');
    await closes(page, 'Escape');
    assert.deepEqual(await kept(page), before, `${what}: only opened`);
    await choose(page, pressed);
    await own(want, what);
    assert.deepEqual(await kept(page), want, `${what}: nothing else of the records is changed`);
    await page.reload();
    await page.locator(TIME).waitFor();
    await own(want, `${what}, after a reload`);
    // From the solve beside it, and back in the list and on Stats, within the page.
    await page.locator('[data-ui="RecordNeighbours"] a').first().click();
    await page.waitForURL(/id=before-1\b/);
    const beside = page.locator('[data-ui="RecordNeighbours"] a').last();
    await page.waitForFunction((time) => [...document.querySelectorAll<HTMLElement>('[data-ui="RecordNeighbours"] a')].at(-1)?.innerText.startsWith(time), shownAs(want[0]), { timeout: LONG })
      .catch(async () => { throw new Error(`${what}: the solve beside it has ${await beside.innerText()}`); });
    await page.locator('header a[data-nav="back"]:not([data-ui="AppHeader.logo"])').click();
    await list(want, what);
    await page.locator('header a[data-nav="back"]:not([data-ui="AppHeader.logo"])').click();
    await stats(want, what);
    await page.reload();
    await stats(want, `${what}, after a reload`);
    await page.locator('a[href*="/solve/cfop/records"]:not([href*="detail"]):visible').first().click();
    await list(want, `${what}, after a reload`);
  }
  await page.context().close();
}

/** The records whose time is not pressed. */
async function notPressed(browser: Browser) {
  const page = await open(browser, '/solve/cfop');
  await scrambleComes(page);
  const late = { ...CUBE_SOLVE, id: 'by-cube', event: 'cfop', recordedAt: '2026-01-01T00:00:00.000Z', penalty: 'plus2' } as const;
  await keep(page, [...BEFORE, late]);
  const none = async (what: string, plus: boolean) => {
    await page.locator(`${RESULT} [data-ui="ResultTime"]`).waitFor();
    assert.equal(await page.locator('[data-ui^="PenaltySwitch"]').count(), 0, `${what} has the penalty switch`);
    assert.equal((await said(page)).time.endsWith('+'), plus, `${what}: a + after the digits`);
  };
  await page.goto(`${BASE}/solve/cfop/records/detail?id=by-cube`);
  await none("a smart cube's record", true);
  await page.goto(`${BASE}/s?d=${encodeSolveLink({ ...BEFORE[0], penalty: 'plus2' } as unknown as SolveRecord)}`);
  await none('a shared solve timed by hand', true);
  await page.goto(`${BASE}/pll/T`);
  await page.goto(`${BASE}${await page.locator('a[href*="/pll/T/practice?alg="]').first().getAttribute('href')}`);
  await timeAttempt(page);
  await page.goto(`${BASE}/pll/T/times`);
  await page.locator('[data-ui="TimeRow"] a').first().click();
  await page.waitForURL(/times\/detail/);
  await none("a practice's time", false);
  await page.context().close();
}

const failures: string[] = [];
for (const type of [chromium, webkit].filter((type) => !only || type.name() === only)) {
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  const cases: [string, () => Promise<void>][] = [
    ['the penalties', () => penalties(browser)], ['the penalties opened and closed', () => opening(browser)],
    ['the motion', () => motion(browser, false)], ['the motion, reduced', () => motion(browser, true)],
    ...([[669, 870], [466, 678]] as const).map(([width, height]): [string, () => Promise<void>] => [`the best's tag at ${width}x${height} with a smart cube`, () => tagClear(browser, width, height)]),
    ['a saved solve', () => saved(browser)], ['records without it', () => notPressed(browser)],
    ['DNF in seven segments', () => sevenSegments(browser)],
    ['a solve deleted', () => solveDeleted(browser)], 
    ['an attempt at a case deleted', () => attemptDeleted(browser, false)], ['one in random practice deleted', () => attemptDeleted(browser, true)],
    ...PLACES.map((place): [string, () => Promise<void>] => [`the time's part at ${place.join(' ')}`, () => clear(browser, place)]),
  ];
  const asked = cases.filter(([name]) => name.includes(process.env.ONLY ?? ''));
  // Three at a time: each waits most of its time for the timer.
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let next = asked.shift(); next; next = asked.shift()) {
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
console.log("A result's penalty switch and Delete: opened by the time and closed again, one penalty at a time, taken back with the time and averages it had, in one place; the timer's motion short, ended by a press, still where asked; the best's tag clear of the cube; nothing over another; a solve and an attempt deleted are in no list and no average; a saved solve timed by hand, and no other record, has it on its page, followed at once and after a reload by the list, the solve beside it and Stats.");
