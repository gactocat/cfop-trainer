// Run with Node 24, against the built app:
//   npm run build && npm start -- -p 3100
//   node scripts/verify-timer-places.mts [base URL] [--only chromium|webkit]
//
// Where the timer's parts are, in Chromium and WebKit, on phones, tablets and wide
// windows (docs/solve.md, The timer's frame). One column wherever the window is
// 720px tall or held upright, two only on its side and lower; a smart cube's result
// alone, with its stages, has two in any window from 900px wide. The panel's, the
// cube's and the timer's boxes are the same from waiting to the end of the timing,
// by hand, while a smart cube is looked for, once that has failed, and with one
// connected (a GoCube stood in for Web Bluetooth). Where its result has one column too, connecting
// makes the cube smaller, by no more than the row of figures the result has, and they are
// the same from there on. The cube and the digits' middle are where they were on
// the result too, but for that one in two columns, and the panel as large, lower by the record's
// line over it alone. No page is wider than the window, and none scrolls
// until its result. The cube is never smaller in a wider window as tall, and a
// window resized while it waits, times or shows a result keeps all of it. Moves of up
// to 24 characters stand on one line and longer ones on two (three on the narrowest
// phone), 12px under their title's row, in the same panel, also while a cube follows them.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { expectWorkingBrowser } from './browser-state.mts';
import { fakeBluetooth } from './fakes/gocube-page.mts';
import { beginInspection, scrambleComes, startTimer, stopTimer } from './timer-keys.mts';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const BASE = (args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'http://localhost:3100').replace(/\/$/, '');
const LONG = 20_000;
const SIZES = [
  [1261, 975], [1440, 900], [1440, 800], [1280, 720], [1280, 719], [1280, 640], [1720, 1080], [1920, 1080], [1180, 820],
  [820, 1180], [720, 975], [600, 975], [951, 669], [844, 390], [430, 932], [390, 844], [360, 672], [320, 568],
] as const;
type Size = readonly [width: number, height: number];
/** The rule: two columns in a window on its side and low; for a smart cube's result in any that is wide. */
const twoColumns = ([width, height]: Size) => width > height && height < 720;
const twoForStages = (size: Size) => twoColumns(size) || (size[0] >= 900 && size[1] >= 720);
/** A cube's sizes are compared over these, at each of the heights. */
const WIDTHS = [480, 540, 599, 600, 720, 819, 899, 900, 1024, 1180, 1261, 1440, 1920] as const;
const HEIGHTS = [640, 719, 720, 800, 900, 975, 1080, 1180] as const;
/** Where the lines of moves are counted, and the longest moves on one line and the shortest on two: 24 and 25 characters. */
const LINE_SIZES: readonly Size[] = [[1720, 1080], [1024, 900], [720, 975], [844, 390], [390, 844], [320, 568]];
const LONGEST_ON_ONE = "R2 U2 F2 L2 D2 B2 R2 U F", SHORTEST_ON_TWO = "R2 U2 F2 L2 D2 B2 R2 U F'";
/** An algorithm's practice whose setup is three moves. */
const SHORT = '/f2l/F2L-1/practice?alg=preset-F2L-1-URUiRi';
/** How far a box may be off for rounding, and the digits' middle for their size, px. */
const SAME = 1, LEVEL = 3;

type Box = [left: number, top: number, right: number, bottom: number];
interface Places { panel: Box | null; cube: Box | null; timer: Box | null; line: Box | null; digits: Box | null; wide: number; tall: number }

let checks = 0;
const failures: string[] = [];
function check(good: boolean, what: string) {
  checks++;
  if (!good) { failures.push(what); console.error(`FAILED ${what}`); }
}
const close = (a: Box | null, b: Box | null) => !!a && !!b && a.every((n, i) => Math.abs(n - b[i]) <= SAME);

/** The parts' places, once nothing is on its way and two frames agree; while the digits run, as they are now. */
const places = (page: Page, still = true) => page.evaluate(async (still) => {
  const read = () => {
    const box = (selector: string) => {
      const part = [...document.querySelectorAll(`main [data-ui="SolveFrame"] ${selector}`)].find((e) => e.getClientRects().length > 0);
      if (!part) return null;
      const { left, top, right, bottom } = part.getBoundingClientRect();
      return [left, top, right, bottom].map((n) => Math.round(n * 10) / 10);
    };
    const { scrollWidth, scrollHeight } = document.documentElement;
    return {
      panel: box('.tc-head [data-ui="Panel"]'), cube: box('[data-ui="ResultCube"]'), timer: box('[data-ui="TimerFace"]'), line: box('[data-ui="RecordLine"]'), digits: still ? box('[data-ui="TimerDigits"]') : null,
      wide: scrollWidth - innerWidth, tall: scrollHeight - innerHeight,
    };
  };
  if (!still) return read();
  // Between two states the parts are on their way (lib/timer-motion.ts), or wait for it where they set out.
  const moving = () => [...document.querySelectorAll('main [data-ui="SolveFrame"]')].some((frame) => frame.getAnimations({ subtree: true })
    .some((a) => !(a instanceof CSSAnimation || a instanceof CSSTransition) && a.playState === 'running'));
  while (moving()) await new Promise(requestAnimationFrame);
  for (let last = ''; ;) {
    const now = JSON.stringify(read());
    if (now === last) return read();
    last = now;
    await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
  }
}, still) as Promise<Places>;

async function open(browser: Browser, [width, height]: Size, path: string, touch = false): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, serviceWorkers: 'block', locale: 'en-US' });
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

/** The line each move stands on, from 0: as shown, and as written under a cube's dimmed ones (the same without a cube); and the room over the first, in px of the frame's own. */
const lines = (page: Page) => page.locator('main [data-ui="ScrambleMoves"]:not(.tc-ghosts *)').evaluate((moves) => {
  const height = parseFloat(getComputedStyle(moves).lineHeight), grown = moves.getBoundingClientRect().height / (moves as HTMLElement).offsetHeight;
  const top = moves.getBoundingClientRect().top;
  const of = (part: Element) => [...part.querySelectorAll('span')].filter((move) => !move.children.length).map((move) => Math.floor((move.getBoundingClientRect().top - top) / grown / height + 0.1));
  const written = moves.querySelector('[aria-hidden]');
  const title = moves.closest('[data-ui="Panel"]')!.querySelector('h2')!.closest('[data-ui="Panel"] > *')!;
  return { shown: of(written?.nextElementSibling ?? moves), written: of(written ?? moves), over: (top - title.getBoundingClientRect().bottom) / grown };
});
const count = (tokens: readonly number[]) => new Set(tokens).size;

/** Two columns: `part` beside the cube; one: under it, in one middle. */
const beside = (cube: Box, part: Box) => cube[2] <= part[0] + SAME;
const under = (cube: Box, part: Box) => cube[3] <= part[1] + SAME && Math.abs(cube[0] + cube[2] - part[0] - part[2]) <= 2 * LEVEL;

/** The digits' middle is the same, across and down: they differ in number and size. */
const level = (a: Box, b: Box) => Math.abs(a[0] + a[2] - b[0] - b[2]) <= 2 * LEVEL && Math.abs(a[1] + a[3] - b[1] - b[3]) <= 2 * LEVEL;

/** The parts of one window as they were first, against every later moment. */
function against(where: string, size: Size, first: Places) {
  const two = twoColumns(size);
  check(!!first.cube && !!first.timer && (two ? beside : under)(first.cube, first.timer), `${where}: waiting is not in ${two ? 'two columns' : 'one column'}: the cube ${first.cube}, the timer ${first.timer}`);
  return (moment: string, now: Places, stages = false) => {
    check(now.wide <= 0, `${where}, ${moment}: the page is ${now.wide} px wider than the window`);
    let panel = first.panel;
    if (now.timer) {
      check(now.tall <= 0, `${where}, ${moment}: the page scrolls by ${now.tall} px`);
      check(close(first.timer, now.timer), `${where}, ${moment}: the timer is at ${now.timer}, was at ${first.timer}`);
      check(now.line === null, `${where}, ${moment}: the record's line is there before the result`);
    } else {
      const split = stages ? twoForStages(size) : two;
      check(!!now.digits && !!now.cube && (split ? beside : under)(now.cube, now.digits), `${where}, ${moment}: not in ${split ? 'two columns' : 'one column'}`);
      // The one that goes from one column to two.
      if (split !== two) return;
      check(!!first.digits && !!now.digits && level(first.digits, now.digits), `${where}, ${moment}: the digits are at ${now.digits}, were at ${first.digits}`);
      // The record's line has come over the panel, which is lower by it and by nothing else.
      check(!!now.line && !!now.panel && now.line[3] <= now.panel[1], `${where}, ${moment}: the record's line is at ${now.line}, the panel at ${now.panel}`);
      if (now.line && panel) panel = [panel[0], panel[1] + now.line[3] - now.line[1], panel[2], panel[3] + now.line[3] - now.line[1]];
    }
    check(close(first.cube, now.cube), `${where}, ${moment}: the cube is at ${now.cube}, was at ${first.cube}`);
    check(close(panel, now.panel), `${where}, ${moment}: the panel is at ${now.panel}, not ${panel}`);
  };
}

async function byHand(browser: Browser, size: Size, path: string) {
  const where = `${browser.browserType().name()}, ${size.join('x')}, ${path}, by hand`;
  const page = await open(browser, size, path);
  const first = await places(page);
  const same = against(where, size, first);
  same('waiting', first);
  if (path === '/solve/cfop') {
    const { shown } = await lines(page);
    check(count(shown) >= 2, `${where}: a scramble of ${shown.length} moves on one line`);
  }
  if (path === '/solve/cfop') {
    await beginInspection(page);
    same('inspection', await places(page));
  }
  await startTimer(page);
  await page.waitForTimeout(300);
  same('timing', await places(page, false));
  await stopTimer(page);
  await page.locator('main [data-ui="ResultTime"]').waitFor({ timeout: LONG });
  const result = await places(page);
  same('the result', result);
  check(result.timer === null, `${where}: the timer is on the result`);
  await page.context().close();
}

async function withCube(browser: Browser, size: Size) {
  const where = `${browser.browserType().name()}, ${size.join('x')}, with a smart cube`;
  const page = await open(browser, size, '/solve/cfop');
  const alone = await places(page);
  let same = against(where, size, alone);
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
  await page.locator('main [data-ui="TimerFace.problem"]').waitFor({ timeout: LONG });
  same('why it is not connected', await places(page));
  await connect.click();
  const retry = page.locator('[data-app-overlay] button', { hasText: /connect|again|choose/i }).first();
  await Promise.race([page.locator('main [data-ui="SolveFrame"][data-by="cube"]').waitFor({ timeout: LONG }), retry.click({ timeout: LONG }).catch(() => {})]);
  // The guide begins once the cube has told its state.
  await page.waitForFunction(() => document.querySelector('main [data-ui="ScrambleMoves"]:not(.tc-ghosts *) [aria-hidden]') && document.querySelector('main [data-ui="TimerFace.next"]'), null, { timeout: LONG });
  const connected = await places(page);
  // Where the result has one column too, room is kept from here on for its row of figures, which the cube gives.
  if (!twoForStages(size)) {
    const [before, now] = [alone.timer!, connected.timer!], given = before[1] - now[1];
    check([0, 2, 3].every((i) => Math.abs(before[i] - now[i]) <= SAME) && given >= -SAME, `${where}, connected: the timer is at ${now}, was at ${before}`);
    check(close(alone.panel, connected.panel), `${where}, connected: the panel is at ${connected.panel}, was at ${alone.panel}`);
    const [large, small] = [alone.cube!, connected.cube!], less = large[3] - large[1] - small[3] + small[1];
    check(less >= -SAME && less <= given + SAME && Math.abs(large[0] + large[2] - small[0] - small[2]) <= 2 * SAME, `${where}, connected: the cube is at ${small}, was at ${large}, for ${given} px`);
    same = against(where, size, connected);
  }
  same('connected', connected);
  const turn = (moves: string[]) => page.evaluate(async (moves) => {
    for (const move of moves) {
      (window as unknown as { __fakeCube: { turn(move: string): void } }).__fakeCube.turn(move);
      await new Promise((done) => { setTimeout(done, 50); });
    }
  }, moves);
  const moves = (await page.locator('main [data-ui="ScrambleMoves"]:not(.tc-ghosts *) [aria-hidden]').textContent())!.match(/[RLUDFB][2']?/g)!;
  await turn(moves.slice(0, 3));
  await page.waitForFunction(() => document.querySelectorAll('main [data-ui="ScrambleMoves"]:not(.tc-ghosts *) .opacity-35').length === 3, null, { timeout: LONG });
  const { shown, written } = await lines(page);
  check(shown.join() === written.join(), `${where}: the moves break into lines at ${shown}, as written at ${written}`);
  await turn(moves.slice(3));
  await page.locator('main [data-ui="SolveFrame"][data-stage="inspection"]').waitFor({ timeout: LONG });
  same('inspection', await places(page));
  const back = moves.toReversed().map((move) => (move[1] === '2' ? move : move[1] === "'" ? move[0] : `${move}'`));
  await turn(back.slice(0, 3));
  await page.locator('main [data-ui="SolveFrame"][data-stage="timing"]').waitFor({ timeout: LONG });
  same('timing', await places(page, false));
  await turn(back.slice(3));
  await page.locator('main [data-ui="ResultTime"]').waitFor({ timeout: LONG });
  same('the result', await places(page), true);
  await page.context().close();
}

/** A short setup on one line and a longer one on two, in one panel, by hand and as a smart cube follows it. A tablet's is touched: its moves are larger. */
async function shortMoves(browser: Browser, size: Size) {
  const where = `${browser.browserType().name()}, ${size.join('x')}, a short setup`;
  const page = await open(browser, size, SHORT, size[0] === 720);
  const first = await places(page);
  const short = await lines(page);
  check(count(short.shown) === 1, `${where}: ${short.shown.length} moves on ${count(short.shown)} lines`);
  check(Math.abs(short.over - 12) <= SAME, `${where}: ${short.over} px under its title's row`);
  await page.locator('main [data-ui="CubeConnection"]').first().click();
  await page.locator('main [data-ui="ScrambleMoves"]:not(.tc-ghosts *) [aria-hidden]').waitFor({ state: 'attached', timeout: LONG });
  const move = (await page.locator('main [data-ui="ScrambleMoves"]:not(.tc-ghosts *) [aria-hidden]').textContent())!.split(' ')[0];
  await page.evaluate((move) => (window as unknown as { __fakeCube: { turn(move: string): void } }).__fakeCube.turn(move), move);
  await page.locator('main [data-ui="ScrambleMoves"]:not(.tc-ghosts *) .opacity-35').first().waitFor({ timeout: LONG });
  const guided = await lines(page);
  check(count(guided.shown) === 1 && count(guided.written) === 1, `${where}, a move made on a cube: on ${count(guided.shown)} lines, written on ${count(guided.written)}`);
  await page.context().close();

  // The longest on one line and the shortest on two, put in the place of the page's own.
  const other = await open(browser, size, SHORT, size[0] === 720);
  for (const [moves, on] of [[LONGEST_ON_ONE, 1], [SHORTEST_ON_TWO, 2]] as const) {
    await other.locator('main [data-ui="ScrambleMoves"]:not(.tc-ghosts *)').evaluate((part, moves) => {
      (part as HTMLElement).style.setProperty('--moves', String(moves.length));
      part.innerHTML = moves.split(' ').map((move) => `<span>${move}</span>`).join(' ');
    }, moves);
    const now = await lines(other);
    check(count(now.shown) === on, `${where}: ${moves} on ${count(now.shown)} lines, not ${on}`);
    const all = await places(other);
    check(close(first.panel, all.panel) && close(first.cube, all.cube) && close(first.timer, all.timer), `${where}: ${moves} moves the panel, the cube or the timer`);
  }
  await other.context().close();
}

/** The cube by hand in one page made wider and wider, at one height. */
async function wider(browser: Browser, height: number) {
  const page = await open(browser, [WIDTHS[0], height], '/solve/cfop');
  let last = 0;
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height });
    const { cube } = await places(page);
    const now = cube![2] - cube![0];
    check(now >= last - SAME, `${browser.browserType().name()}, ${width}x${height}: the cube is ${now} px, ${last} in a narrower window`);
    last = now;
  }
  await page.context().close();
}

/** A window made lower, then as it was, at each moment: the same player, the time running on, the result still there. */
async function resized(browser: Browser) {
  const where = `${browser.browserType().name()}, resized`;
  const page = await open(browser, [1280, 800], '/solve/cfop');
  const player = await page.locator('main [data-ui="ResultCube"] twisty-player').elementHandle();
  const scramble = await page.locator('main [data-ui="ScrambleMoves"]:not(.tc-ghosts *)').textContent();
  const shown = () => page.locator('main [data-ui="TimerDigits"]').first().textContent();
  const both = async (moment: string, stage: string, running = false) => {
    const before = Number(await shown());
    for (const [size, name] of [[[1280, 640], 'low'], [[1280, 800], 'as it was']] as const) {
      await page.setViewportSize({ width: size[0], height: size[1] });
      const now = await places(page, !running);
      const part = now.timer ?? now.digits;
      check(!!now.cube && !!part && (twoColumns(size) ? beside : under)(now.cube, part), `${where}, ${moment}, ${name}: the columns do not follow`);
      check(await page.evaluate((stage) => document.querySelector(`main [data-ui="SolveFrame"][data-stage="${stage}"]`) !== null, stage), `${where}, ${moment}, ${name}: no longer ${stage}`);
      check(await player!.evaluate((e) => e.isConnected && e === document.querySelector('main [data-ui="ResultCube"] twisty-player')), `${where}, ${moment}, ${name}: another player`);
      check(await page.locator('main [data-ui="ScrambleMoves"]:not(.tc-ghosts *)').textContent() === scramble, `${where}, ${moment}, ${name}: another scramble`);
    }
    if (running) check(await page.waitForFunction((before) => Number(document.querySelector('main [data-ui="TimerDigits"]')?.textContent) > before, before, { timeout: LONG }).then(() => true, () => false), `${where}, ${moment}: the time stands at ${before}`);
    else check(Number(await shown()) === before, `${where}, ${moment}: the time went from ${before} to ${await shown()}`);
  };
  await both('waiting', 'rest');
  await beginInspection(page);
  await startTimer(page);
  await page.waitForTimeout(300);
  await both('timing', 'timing', true);
  await stopTimer(page);
  await page.locator('main [data-ui="ResultTime"]').waitFor({ timeout: LONG });
  await both('the result', 'result');
  await page.context().close();
}

for (const type of [chromium, webkit]) {
  if (only && type.name() !== only) continue;
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  const runs = [() => resized(browser), ...HEIGHTS.map((height) => () => wider(browser, height)), ...LINE_SIZES.map((size) => () => shortMoves(browser, size)), ...SIZES.flatMap((size) => [() => byHand(browser, size, '/solve/cfop'), () => withCube(browser, size), () => byHand(browser, size, '/pll/random')])];
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let run = runs.shift(); run; run = runs.shift()) await run().catch((error: Error) => { failures.push(error.message); console.error(`FAILED ${error.message}`); });
  }));
  await browser.close();
}
assert.equal(failures.length, 0, `${failures.length} failed`);
console.log(`ok: one column but in low windows, and the digits and the cube keep their places from waiting to the result, short moves on one line (${checks} checks)`);
