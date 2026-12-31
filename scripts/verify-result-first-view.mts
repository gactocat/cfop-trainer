// Run with Node 24, against the built app:
//   npm run build && npm start -- -p 3100
//   node scripts/verify-result-first-view.mts [base URL] [--only chromium|webkit]
//
// Right after a solve, timed by hand and with a smart cube (a GoCube stood in
// for Web Bluetooth), its figures and Next are in the first view on a phone:
// the page not scrolled, Next above the home indicator, in the browser and at
// the iOS app's sizes with its safe areas. A practice attempt's result too.
// Judged a best with best averages, which takes the most room. The timer's 3D
// cube is the result's, the same player in the same place. The
// row to the solve before is not there; on a solve's page it still is.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { expectWorkingBrowser } from './browser-state.mts';
import { fakeBluetooth } from './fakes/gocube-page.mts';
import { scrambleComes, timeAttempt, timeSolve } from './timer-keys.mts';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const BASE = (args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'http://localhost:3100').replace(/\/$/, '');
const LONG = 20_000;

interface Size { name: string; width: number; height: number; top: number; bottom: number; /** Too small for all of it: the time at least. */ small?: true }
const SIZES: Size[] = [
  { name: 'an Android phone 360 wide', width: 360, height: 672, top: 0, bottom: 0 },
  { name: 'Safari on an iPhone', width: 390, height: 664, top: 0, bottom: 0 },
  { name: 'the app at 390 x 844', width: 390, height: 844, top: 47, bottom: 34 },
  { name: 'the app at 402 x 874', width: 402, height: 874, top: 62, bottom: 34 },
  { name: 'the smallest iPhone', width: 320, height: 568, top: 0, bottom: 0, small: true },
];
const KINDS = ['by hand', 'with a smart cube'] as const;

/** Solves of the days before, slower than any here, so the one timed is a best and so are its averages. */
const BEFORE = Array.from({ length: 12 }, (_, i) => ({
  id: `before-${i}`, version: 1, event: 'cfop', timer: 'hand', ms: 90_000 + i * 1000,
  recordedAt: new Date(Date.UTC(2026, 0, 20 - i)).toISOString(), scramble: "R U R' U' F2 D L2 B' R2 U2 F D' L B2 U R' F' D2 L' U",
}));

async function open(browser: Browser, size: Size, path: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: true, serviceWorkers: 'block' });
  // The app's safe areas, which no browser has here.
  await context.route(/\.css(\?|$)/, async (route) => {
    const response = await route.fetch();
    const css = (await response.text()).replace(/env\(safe-area-inset-(top|right|bottom|left)(?:,[^()]*)?\)/g, (_, side: string) => `${side === 'top' ? size.top : side === 'bottom' ? size.bottom : 0}px`);
    await route.fulfill({ response, body: css });
  });
  await context.addInitScript(fakeBluetooth);
  await context.addInitScript(() => {
    // A device that has connected this cube before: its button opens the chooser at once.
    localStorage.setItem('cfop:smart-cube:v1', JSON.stringify({ webBrand: 'gocube', verified: true }));
  });
  const page = await context.newPage();
  await page.goto(`${BASE}${path}`);
  return page;
}

async function keepSolves(page: Page) {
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

/** The scramble shown, one of two lines at most: a few on a narrow phone take three, and are passed over. */
async function twoLines(page: Page): Promise<string[]> {
  for (;;) {
    await scrambleComes(page);
    const { alg, lines } = await page.locator('main [data-ui="ScrambleMoves"]').evaluate((moves) => ({
      alg: (moves.querySelector('[aria-hidden]') ?? moves).textContent ?? '', lines: Math.round(moves.getBoundingClientRect().height / 24),
    }));
    if (lines <= 2 || page.viewportSize()!.width < 360) return alg.match(/[RLUDFB][2']?/g)!;
    await page.locator('main [data-ui="SolveToolbar"]').getByRole('button', { name: 'New scramble' }).click();
    await page.waitForFunction((alg) => document.querySelector('main [data-ui="ScrambleMoves"]')?.textContent !== alg, alg, { timeout: LONG });
  }
}

/** The timer's 3D cube, marked to be told again on the result, and its place. */
const seeCube = (page: Page) => page.locator('main [data-ui="ResultCube"] twisty-player').evaluate((player) => {
  const { left, top, width, height } = player.getBoundingClientRect();
  Object.assign(player, { __before: [left, top, width, height] });
});

/** The scramble made on the cube and undone again: a solve of as many moves. */
async function solveByCube(page: Page) {
  const moves = await twoLines(page);
  await page.locator('[data-ui="CubeConnection"]').click();
  // The guide begins once the cube has told its state: the first move is underlined.
  await page.waitForFunction(() => document.querySelector('main [data-ui="ScrambleMoves"] [aria-hidden]') !== null
    && document.querySelector('main [data-ui="TimerRing.next"]') !== null, null, { timeout: LONG });
  const turn = (alg: string[]) => page.evaluate(async (alg) => {
    for (const move of alg) {
      (window as unknown as { __fakeCube: { turn(move: string): void } }).__fakeCube.turn(move);
      await new Promise((done) => { setTimeout(done, 60); });
    }
  }, alg);
  await turn(moves);
  await page.locator('main [data-ui="SolveFrame"]:is([data-stage="inspection"], [data-stage="armed"])').waitFor({ timeout: LONG });
  await seeCube(page);
  await turn(moves.toReversed().map((move) => (move[1] === '2' ? move : move[1] === "'" ? move[0] : `${move}'`)));
  await page.locator('main [data-ui="ResultTime"]').waitFor({ timeout: LONG });
}

/** Where the time, the figures and the green button under them end, from the window's top; all in place once two frames agree. */
const places = (page: Page, root: string) => page.evaluate(async (root) => {
  const read = () => {
    const part = document.querySelector(`main ${root}`)!;
    const bottom = (element: Element | undefined | null) => (element ? element.getBoundingClientRect().bottom : null);
    return {
      scrolled: scrollY,
      time: bottom(part.querySelector('[data-ui="TimerDigits"]')),
      figures: Object.fromEntries([...part.querySelectorAll('[data-ui="Figure"]')].map((f) => [f.querySelector('dt')!.textContent, bottom(f)])),
      inspection: bottom(part.querySelector('[data-ui="ResultTime.over"]')),
      next: bottom([...part.querySelectorAll('button')].find((b) => /bg-emerald-600/.test(b.className) && b.textContent)),
      row: document.querySelectorAll('main [data-ui="RecordNeighbours"]').length,
    };
  };
  for (let last = ''; ;) {
    const now = JSON.stringify(read());
    if (now === last) return read();
    last = now;
    await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
  }
}, root);

function inView(found: Awaited<ReturnType<typeof places>>, size: Size, figures: string[], what: string) {
  const foot = size.height - size.bottom;
  assert.equal(found.scrolled, 0, `${what}: the page is scrolled`);
  assert.ok(found.time! <= foot, `${what}: the time ends at ${found.time}, the view at ${foot}`);
  if (size.small) return;
  for (const name of figures) {
    const end = name === 'Inspection' ? found.inspection : found.figures[name];
    assert.ok(typeof end === 'number' && end <= foot, `${what}: ${name} ends at ${end}, the view at ${foot}`);
  }
  assert.ok(found.next !== null && found.next <= foot, `${what}: Next ends at ${found.next}, the view at ${foot}`);
}

async function afterSolve(browser: Browser, size: Size, kind: typeof KINDS[number]): Promise<string> {
  const what = `${browser.browserType().name()}, ${size.name}, ${kind}`;
  const page = await open(browser, size, '/solve/cfop');
  await scrambleComes(page);
  await keepSolves(page);
  if (kind === 'by hand') {
    await twoLines(page);
    await seeCube(page);
    await timeSolve(page);
  } else await solveByCube(page);
  await page.locator('main [data-ui="ResultTime.averages"]').waitFor({ timeout: LONG });
  const found = await places(page, '[data-ui="SolveFrame"]');
  inView(found, size, kind === 'by hand' ? ['Inspection'] : ['Moves', 'TPS'], what);
  assert.equal(found.row, 0, `${what}: the row to the solve before is on the result`);
  // The timer's cube is the result's, where it was.
  const cube = await page.locator('main [data-ui="ResultCube"] twisty-player').evaluateAll((players) => players.map((player) => {
    const { left, top, width, height } = player.getBoundingClientRect();
    return { before: (player as unknown as { __before?: number[] }).__before ?? null, now: [left, top, width, height] };
  }));
  assert.ok(cube.length === 1 && cube[0].before?.every((n, i) => Math.abs(n - cube[0].now[i]) < 1), `${what}: the timer's cube is the result's, in its place: ${JSON.stringify(cube)}`);
  await page.context().close();
  return `${what}: Next ends at ${Math.round(found.next!)} of ${size.height - size.bottom}`;
}

async function afterAttempt(browser: Browser, size: Size): Promise<string> {
  const what = `${browser.browserType().name()}, ${size.name}, a practice`;
  const page = await open(browser, size, '/pll/T');
  const practice = page.locator('a[href*="/practice?alg="]').first();
  const href = await practice.getAttribute('href', { timeout: LONG });
  await page.goto(`${BASE}${href}`);
  await timeAttempt(page);
  const found = await places(page, '[data-ui="SolveFrame"]');
  inView(found, size, ['Moves', 'TPS'], what);
  await page.context().close();
  return `${what}: Next ends at ${Math.round(found.next!)} of ${size.height - size.bottom}`;
}

async function onItsPage(browser: Browser) {
  const page = await open(browser, SIZES[1], '/solve/cfop');
  await scrambleComes(page);
  await keepSolves(page);
  await page.goto(`${BASE}/solve/cfop/records/detail?id=before-3`);
  const row = page.locator('main [data-ui="RecordNeighbours"]');
  await row.waitFor({ timeout: LONG });
  assert.equal(await row.locator('a').count(), 2, "on a solve's page, the ones before and after");
  await page.context().close();
}

const failures: string[] = [];
for (const type of [chromium, webkit]) {
  if (only && type.name() !== only) continue;
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  const runs: (() => Promise<string | void>)[] = [
    ...SIZES.flatMap((size) => KINDS.map((kind) => () => afterSolve(browser, size, kind))),
    ...SIZES.map((size) => () => afterAttempt(browser, size)),
    () => onItsPage(browser),
  ];
  // Two at a time: nothing here is timed.
  await Promise.all([0, 1].map(async () => {
    for (let run = runs.shift(); run; run = runs.shift()) {
      await run().then((line) => { if (line) console.log(line); }, (error: Error) => { failures.push(error.message); console.error(`FAILED ${error.message}`); });
    }
  }));
  await browser.close();
}
assert.equal(failures.length, 0, `${failures.length} failed`);
console.log("ok: after a solve or an attempt, the figures and Next are in the first view; the row beside stays on a solve's page alone");
