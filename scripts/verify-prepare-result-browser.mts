// Run with Node 24, against the built app:
//   npm run build && npm start -- -p 3000
//   node scripts/verify-prepare-result-browser.mts [base URL]
//
// The timer makes what its first result works out ahead (prepare-result.ts;
// its rules are checked by verify-prepare-result.mts), in Chromium and WebKit
// on /solve/cfop:
//
// - Left alone on the scramble screen, it is made by itself, told by its first
//   step: the date's words and patterns loaded with no result on the page.
// - With no idle moment at all, as good as Android's WebView: all of it is made
//   within a few seconds, in short pieces, none while a finger is down and none
//   once its press has begun the inspection. Each piece asks for the next as it
//   ends, to come after APART_MS at the latest. When it then comes is the
//   machine's: a frame being handed on holds the page's thread, on a busy one
//   for tenths of a second (the cube is drawn anew for its first 1.5 s), and a
//   piece rightly waits for it. So what is judged is what the app asks for, not
//   how long it took to come.
// - With the page's idle moments handed out by this script, one step for each:
//   a turn of the cube in the middle, and no step is taken until the solve
//   and its result are over; the next scramble goes on with the rest.
// - That result, made half ahead, names the cases the same solve's page names
//   after a load, with nothing made ahead.
import assert from 'node:assert/strict';
import { chromium, webkit, type Page } from 'playwright';
import { expectWorkingBrowser } from './browser-state.mts';

const BASE = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '');
/** Longer than the preparing waits for quiet (QUIET_MS). */
const QUIET = 1500;
/** The longest a piece waits for an idle moment (APART_MS in usePrepareResult.ts): Safari's pace, which has none to tell of. */
const APART_MS = 30;

type Hooks = {
  /** Dates written as a result writes them, before any result was on the page. */
  __ahead: number;
  /** The idle callbacks waiting for this script. */
  __idle: Map<number, IdleRequestCallback>;
  /** With no idle moments: when each piece began and ended, when it was asked for and to come within what. */
  __pieces: { at: number; end: number; asked: number; within: number }[];
  /** The pieces asked for that have not come. */
  __waiting: Set<number>;
  /** When a finger came down, and when the inspection was on. */
  __down: number;
  __devCube: { connect(): Promise<void>; turn(moves: string): boolean };
};

function hooks(ownIdle: boolean) {
  const w = window as unknown as Hooks;
  w.__ahead = 0;
  const Real = Intl.DateTimeFormat;
  Intl.DateTimeFormat = new Proxy(Real, {
    construct(target, args: [string?, Intl.DateTimeFormatOptions?]) {
      if (args[1]?.dateStyle === 'medium' && args[1].timeStyle === 'short' && !document.querySelector('[data-ui="ResultTime"]')) w.__ahead++;
      return new target(...args);
    },
  });
  if (!ownIdle) return;
  w.__idle = new Map();
  let last = 0;
  window.requestIdleCallback = (work) => { w.__idle.set(++last, work); return last; };
  window.cancelIdleCallback = (id) => { w.__idle.delete(id); };
}

/** A page that is never idle: what waits for it with a time limit comes when that is over, and what has none never. */
function neverIdle() {
  const w = window as unknown as Hooks;
  w.__pieces = [];
  w.__waiting = new Set();
  window.requestIdleCallback = (work, options) => {
    if (options?.timeout === undefined) return 0;
    const within = options.timeout;
    const asked = performance.now();
    const id = window.setTimeout(() => {
      w.__waiting.delete(id);
      let own = false;
      const at = performance.now();
      work({ get didTimeout() { own = true; return true; }, timeRemaining: () => 0 });
      // The offline pages wait with a limit too, of seconds.
      if (own && within < 1000) w.__pieces.push({ at, end: performance.now(), asked, within });
    }, within);
    if (within < 1000) w.__waiting.add(id);
    return id;
  };
  window.cancelIdleCallback = (id) => { window.clearTimeout(id); w.__waiting.delete(id); };
  window.addEventListener('pointerdown', () => { w.__down = performance.now(); }, true);
}

async function open(page: Page) {
  await page.goto(`${BASE}/solve/cfop`);
  await page.locator('main [data-ui="ScrambleMoves"]:not(:empty)').first().waitFor();
}
/**
 * Hand out one idle moment, too short for a second step; how many of those who
 * waited for it were the preparing, which alone asks how long the moment is
 * (the offline pages wait for one too).
 */
const steps = (page: Page) => page.evaluate(() => {
  const { __idle } = window as unknown as Hooks;
  const works = [...__idle.values()];
  __idle.clear();
  let asked = 0;
  for (const work of works) {
    let own = false;
    work({ didTimeout: false, timeRemaining: () => { own = true; return 0; } });
    if (own) asked++;
  }
  return asked;
});
/** Hand out idle moments for `ms`; how many steps the preparing took. */
async function stepsFor(page: Page, ms: number) {
  let taken = 0;
  for (const until = Date.now() + ms; Date.now() < until; await page.waitForTimeout(50)) taken += await steps(page);
  return taken;
}
const ahead = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__ahead);
/** Hand out idle moments until the preparing has taken some steps. */
async function underWay(page: Page, what: string) {
  const until = Date.now() + 20_000;
  for (let taken = 0; taken < 5; taken += await steps(page)) {
    assert.ok(Date.now() < until, what);
    await page.waitForTimeout(20);
  }
}
/** The cases the stages name, by their pages. */
const cases = (page: Page) => page.locator('main a[href*="/f2l/"], main a[href*="/oll/"], main a[href*="/pll/"]').evaluateAll((links) => links.map((a) => new URL((a as HTMLAnchorElement).href).pathname));

for (const type of [chromium, webkit]) {
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  const name = type.name();

  {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(hooks, false);
    await open(page);
    await page.waitForFunction(() => (window as unknown as Hooks).__ahead > 0, null, { timeout: 20_000 })
      .catch(() => assert.fail(`${name}: left alone on the scramble screen, nothing is made ahead`));
    await page.close();
  }

  {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(neverIdle);
    await open(page);
    const pieces = () => page.evaluate(() => (window as unknown as Hooks).__pieces);
    /** Until none is asked for and none has come for a while: where it was done. */
    const over = async () => {
      for (let last = -1; ; await page.waitForTimeout(700)) {
        const [now, waiting] = await page.evaluate(() => { const w = window as unknown as Hooks; return [w.__pieces.length, w.__waiting.size]; });
        if (now > 0 && now === last && waiting === 0) return;
        last = now;
      }
    };
    await page.waitForFunction(() => (window as unknown as Hooks).__pieces.length > 2, null, { timeout: 20_000 })
      .catch(() => assert.fail(`${name}: with no idle moment, nothing is made ahead`));
    // A finger comes down in the middle, and stays: a hold.
    const place = (await page.locator('main [data-ui="TimerRing.area"]').first().boundingBox())!;
    await page.mouse.move(place.x + place.width / 2, place.y + place.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(QUIET);
    const [held, down] = await page.evaluate(() => { const w = window as unknown as Hooks; return [w.__pieces.filter(({ at }) => at > w.__down).length, w.__down]; });
    assert.ok(down > 0 && held === 0, `${name}: with no idle moment, ${held} pieces while a finger is down`);
    await page.mouse.up();
    await page.locator('main [data-ui="SolveFrame"][data-stage="inspection"]').waitFor();
    await page.waitForTimeout(QUIET);
    assert.equal(await page.evaluate(() => { const w = window as unknown as Hooks; return w.__pieces.filter(({ at }) => at > w.__down).length; }), 0, `${name}: nor in the inspection`);
    await page.reload();
    await page.locator('main [data-ui="ScrambleMoves"]:not(:empty)').first().waitFor();
    await over();
    const all = await pieces();
    assert.ok(all.length > 3, `${name}: with no idle moment, made in ${all.length} pieces`);
    for (const [i, { asked, within }] of all.entries()) {
      assert.ok(within <= APART_MS, `${name}: with no idle moment, piece ${i + 1} may wait ${within} ms for one`);
      if (i > 0) assert.ok(asked <= all[i - 1].end, `${name}: with no idle moment, piece ${i + 1} is asked for ${asked - all[i - 1].end} ms after the one before is over`);
    }
    const pauses = all.slice(1).map(({ at }, i) => Math.round(at - all[i].end)).sort((x, y) => x - y);
    console.log(`${name}: with no idle moment, made in ${Math.round(all.at(-1)!.end - all[0].at)} ms by ${all.length} pieces, each asked for within ${APART_MS} ms; they came after ${pauses[pauses.length >> 1]} ms, ${pauses.at(-1)} at the most`);
    await page.close();
  }

  // Wide enough for the developer cube's panel to stand beside the result.
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  page.setDefaultTimeout(20_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(hooks, true);
  await open(page);
  await page.waitForFunction(() => 'connect' in ((window as unknown as Partial<Hooks>).__devCube ?? {}));
  await page.evaluate(() => (window as unknown as Hooks).__devCube.connect());
  const panel = page.locator('[data-ui="TestCubePanel"]');
  await panel.waitFor();
  await underWay(page, `${name}: with the cube at rest it is made step by step`);
  assert.equal(await ahead(page), 1, `${name}: the date once`);

  await page.evaluate(() => (window as unknown as Hooks).__devCube.turn('R'));
  assert.equal(await stepsFor(page, QUIET), 0, `${name}: a turn in the middle, and no further step`);

  // The scramble and the solve, as fast as the developer cube turns.
  const paces = panel.locator('[data-ui="TestCubePanel.pace"] input');
  for (let k = 0, n = await paces.count(); k < n; k++) {
    await paces.nth(k).fill(k < n / 2 ? '15' : '0.1');
    await paces.nth(k).blur();
  }
  await panel.getByRole('button', { name: 'Run the scramble', exact: true }).click();
  await page.locator('main [data-ui="SolveFrame"]:is([data-stage="inspection"], [data-stage="armed"])').waitFor({ timeout: 40_000 });
  assert.equal(await stepsFor(page, QUIET), 0, `${name}: nor once the cube is scrambled`);
  await panel.getByRole('button', { name: 'Solve with CFOP' }).click();
  await page.locator('[data-ui="ResultTime"]').waitFor({ timeout: 60_000 });
  assert.equal(await stepsFor(page, QUIET), 0, `${name}: nor on the result`);
  const named = await cases(page);
  assert.ok(named.some((path) => path.includes('/oll/') || path.includes('/pll/')) || named.length > 0, `${name}: the result names its cases`);

  // Next: the rest is made.
  await page.locator('[data-ui="ResultTime"] button', { hasText: 'Next' }).first().click();
  await page.locator('main [data-ui="ScrambleMoves"]:not(:empty)').first().waitFor();
  await underWay(page, `${name}: the next scramble goes on with the rest`);

  // The solve's own page, loaded anew: nothing made ahead there.
  const id = await page.evaluate(() => new Promise<string>((done, fail) => {
    const request = indexedDB.open('cfop-solves', 1);
    request.onerror = () => fail(request.error);
    request.onsuccess = () => {
      const all = request.result.transaction('solves').objectStore('solves').getAll();
      all.onsuccess = () => done((all.result as { id: string }[])[0].id);
      all.onerror = () => fail(all.error);
    };
  }));
  await page.goto(`${BASE}/solve/cfop/records/detail?id=${id}`);
  await page.locator('main a[href*="/f2l/"], main a[href*="/oll/"], main a[href*="/pll/"]').first().waitFor();
  assert.deepEqual(await cases(page), named, `${name}: half made ahead, the result names the cases as the solve's page does`);
  assert.deepEqual(errors, [], `${name}: no error of the page`);
  await browser.close();
  console.log(`${name}: made ahead, stopped by a turn, gone on with after the result; ${named.length} cases named alike`);
}
