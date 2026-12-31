// Run with Node 24, against the built app:
//   npm run build && npm start -- -p 3100
//   node scripts/verify-timer-places.mts [base URL] [--only chromium|webkit]
//
// Where the timer's parts are in a wide window (two columns, docs/solve.md, The
// round button), in Chromium and WebKit at eight sizes: the ring's box is the
// same by hand, while a smart cube is looked for, once that has failed, and with
// one connected (a GoCube stood in for Web Bluetooth), waiting, in the inspection
// and while timing; the cube's box is the same from there to the result, by hand
// and with a cube; a time by hand stands where the ring had its digits. Waiting
// and the result are both in two columns, and no page is wider than the window.
// A practice by hand too.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { expectWorkingBrowser } from './browser-state.mts';
import { fakeBluetooth } from './fakes/gocube-page.mts';
import { beginInspection, scrambleComes, startTimer, stopTimer } from './timer-keys.mts';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const BASE = (args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'http://localhost:3100').replace(/\/$/, '');
const LONG = 20_000;
const SIZES = [[1261, 975], [1204, 953], [1280, 800], [1440, 900], [1600, 1000], [1920, 1080], [951, 669], [844, 390]] as const;
/** How far a box may be off for rounding, and the digits' middle for their size, px. */
const SAME = 1, LEVEL = 3;

type Box = [left: number, top: number, right: number, bottom: number];
interface Places { cube: Box | null; ring: Box | null; digits: Box | null; wide: number }

let checks = 0;
const failures: string[] = [];
function check(good: boolean, what: string) {
  checks++;
  if (!good) { failures.push(what); console.error(`FAILED ${what}`); }
}
const close = (a: Box | null, b: Box | null) => !!a && !!b && a.every((n, i) => Math.abs(n - b[i]) <= SAME);

/** The parts' places once two frames agree. */
const places = (page: Page) => page.evaluate(async () => {
  const read = () => {
    const box = (selector: string) => {
      const part = [...document.querySelectorAll(`main [data-ui="SolveFrame"] ${selector}`)].find((e) => e.getClientRects().length > 0);
      if (!part) return null;
      const { left, top, right, bottom } = part.getBoundingClientRect();
      return [left, top, right, bottom].map((n) => Math.round(n * 10) / 10);
    };
    return { cube: box('[data-ui="ResultCube"]'), ring: box('[data-ui="TimerRing"]'), digits: box('[data-ui="TimerDigits"]'), wide: document.documentElement.scrollWidth - innerWidth };
  };
  for (let last = ''; ;) {
    const now = JSON.stringify(read());
    if (now === last) return read();
    last = now;
    await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
  }
}) as Promise<Places>;

async function open(browser: Browser, [width, height]: readonly [number, number], path: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', locale: 'en-US' });
  await context.addInitScript(fakeBluetooth);
  await context.addInitScript(() => {
    localStorage.setItem('cfop:smart-cube:v1', JSON.stringify({ webBrand: 'gocube', verified: true }));
    localStorage.setItem('pll-app:practice-settings:v1', JSON.stringify({ trainerMode: 'inverse' }));
  });
  const page = await context.newPage();
  await page.goto(`${BASE}${path}`);
  await scrambleComes(page);
  await page.locator('main [data-ui="ResultCube"] twisty-player').waitFor({ timeout: LONG });
  return page;
}

/** The parts of one window as they were first, against every later moment. */
function against(where: string, first: Places) {
  check(first.cube !== null && first.ring !== null && first.cube[2] <= first.ring[0], `${where}: waiting is not in two columns`);
  return (moment: string, now: Places) => {
    check(now.wide <= 0, `${where}, ${moment}: the page is ${now.wide} px wider than the window`);
    check(close(first.cube, now.cube), `${where}, ${moment}: the cube is at ${now.cube}, was at ${first.cube}`);
    if (now.ring) check(close(first.ring, now.ring), `${where}, ${moment}: the ring is at ${now.ring}, was at ${first.ring}`);
    else check(!!now.digits && !!now.cube && now.cube[2] <= now.digits[0], `${where}, ${moment}: not in two columns`);
  };
}
const middle = (box: Box | null) => (box ? (box[1] + box[3]) / 2 : NaN);

async function byHand(browser: Browser, size: readonly [number, number], path: string) {
  const where = `${browser.browserType().name()}, ${size.join('x')}, ${path}, by hand`;
  const page = await open(browser, size, path);
  const first = await places(page);
  const same = against(where, first);
  same('waiting', first);
  if (path === '/solve/cfop') {
    await beginInspection(page);
    same('inspection', await places(page));
  }
  await startTimer(page);
  await page.waitForTimeout(300);
  // Its digits run, so the places are read once.
  same('timing', await page.evaluate(() => {
    const box = (selector: string) => { const { left, top, right, bottom } = document.querySelector(`main [data-ui="SolveFrame"] ${selector}`)!.getBoundingClientRect(); return [left, top, right, bottom]; };
    return { cube: box('[data-ui="ResultCube"]'), ring: box('[data-ui="TimerRing"]'), digits: null, wide: document.documentElement.scrollWidth - innerWidth };
  }) as Places);
  await stopTimer(page);
  await page.locator('main [data-ui="ResultTime"]').waitFor({ timeout: LONG });
  const result = await places(page);
  same('the result', result);
  check(result.ring === null, `${where}: the ring is on the result`);
  check(Math.abs(middle(result.digits) - middle(first.digits)) <= LEVEL, `${where}: the time's middle is at ${middle(result.digits)}, the ring's digits' was at ${middle(first.digits)}`);
  await page.context().close();
}

async function withCube(browser: Browser, size: readonly [number, number]) {
  const where = `${browser.browserType().name()}, ${size.join('x')}, with a smart cube`;
  const page = await open(browser, size, '/solve/cfop');
  const same = against(where, await places(page));
  const connect = page.locator('main [data-ui="CubeConnection"]').first();
  // The chooser open, then a cube that does not answer; then one that does.
  await page.evaluate(() => {
    const bluetooth = navigator.bluetooth as unknown as { requestDevice: (options: unknown) => Promise<unknown> };
    const choose = bluetooth.requestDevice.bind(bluetooth);
    let asked = 0;
    bluetooth.requestDevice = (options) => (asked++ ? choose(options) : new Promise((chosen) => {
      const silent = Object.assign(new EventTarget(), { id: 'silent', name: 'GoCube_0', gatt: { connected: false, connect: () => Promise.reject(new DOMException('Connection failed.', 'NetworkError')), disconnect() {} } });
      (window as unknown as { __answer: () => void }).__answer = () => chosen(silent);
    }));
  });
  await connect.click();
  await page.waitForFunction(() => '__answer' in window, null, { timeout: LONG });
  same('looking for a cube', await places(page));
  await page.evaluate(() => (window as unknown as { __answer: () => void }).__answer());
  await page.locator('main [data-ui="TimerRing.problem"]').waitFor({ timeout: LONG });
  same('why it is not connected', await places(page));
  await connect.click();
  const retry = page.locator('[data-app-overlay] button', { hasText: /connect|again|choose/i }).first();
  await Promise.race([page.locator('main [data-ui="SolveFrame"][data-by="cube"]').waitFor({ timeout: LONG }), retry.click({ timeout: LONG }).catch(() => {})]);
  // The guide begins once the cube has told its state.
  await page.waitForFunction(() => document.querySelector('main [data-ui="ScrambleMoves"] [aria-hidden]') && document.querySelector('main [data-ui="TimerRing.next"]'), null, { timeout: LONG });
  same('connected', await places(page));
  const turn = (moves: string[]) => page.evaluate(async (moves) => {
    for (const move of moves) {
      (window as unknown as { __fakeCube: { turn(move: string): void } }).__fakeCube.turn(move);
      await new Promise((done) => { setTimeout(done, 50); });
    }
  }, moves);
  const moves = (await page.locator('main [data-ui="ScrambleMoves"] [aria-hidden]').textContent())!.match(/[RLUDFB][2']?/g)!;
  await turn(moves);
  await page.locator('main [data-ui="SolveFrame"][data-stage="inspection"]').waitFor({ timeout: LONG });
  same('inspection', await places(page));
  const back = moves.toReversed().map((move) => (move[1] === '2' ? move : move[1] === "'" ? move[0] : `${move}'`));
  await turn(back.slice(0, 3));
  await page.locator('main [data-ui="SolveFrame"][data-stage="timing"]').waitFor({ timeout: LONG });
  same('timing', await page.evaluate(() => {
    const box = (selector: string) => { const { left, top, right, bottom } = document.querySelector(`main [data-ui="SolveFrame"] ${selector}`)!.getBoundingClientRect(); return [left, top, right, bottom]; };
    return { cube: box('[data-ui="ResultCube"]'), ring: box('[data-ui="TimerRing"]'), digits: null, wide: document.documentElement.scrollWidth - innerWidth };
  }) as Places);
  await turn(back.slice(3));
  await page.locator('main [data-ui="ResultTime"]').waitFor({ timeout: LONG });
  same('the result', await places(page));
  await page.context().close();
}

for (const type of [chromium, webkit]) {
  if (only && type.name() !== only) continue;
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  const runs = SIZES.flatMap((size) => [() => byHand(browser, size, '/solve/cfop'), () => withCube(browser, size), () => byHand(browser, size, '/pll/random')]);
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let run = runs.shift(); run; run = runs.shift()) await run().catch((error: Error) => { failures.push(error.message); console.error(`FAILED ${error.message}`); });
  }));
  await browser.close();
}
assert.equal(failures.length, 0, `${failures.length} failed`);
console.log(`ok: in a wide window the ring and the cube keep their places from waiting to the result (${checks} checks)`);
