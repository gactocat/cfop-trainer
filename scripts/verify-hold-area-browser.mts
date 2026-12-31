// Run with Node 24, against the built app:
//   npm run build && npm start -- -p 3100
//   node scripts/verify-hold-area-browser.mts [base URL] [--only chromium|webkit]
//
// Where a hold starts a solve timed by hand (SolveFrame's pressNear="parts"):
// on the 3D cube as drawn or on the scramble, not on the background between
// and round them nor in the empty corners of the cube's canvas. In Chromium
// and WebKit, by the mouse and by touch, at a phone's size, an iPhone Duo's
// inner screen both ways and a desktop window. Where the cube is drawn is
// read from a picture of the page, not from the app's own outline of it.
// On a build that begins with the timer's round button (the samples,
// docs/solve.md), on that button alone: not on the cube nor on the scramble.
// Also: a finger that slides off the cube while holding goes on, Space
// starts, and a running timer stops wherever it is pressed, the screen's
// corners included; the other kinds of solve, and with an inspection.
// And the key's name on the result's Next (KeyHint): on a computer, not on an
// iPad or an iPhone Duo's inner screen until a key is pressed there.
//
// Playwright's WebKit has no held touch, so a hold there is made events.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type BrowserType, type Page } from 'playwright';
import { expectWorkingBrowser } from './browser-state.mts';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const BASE = (args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'http://localhost:3100').replace(/\/$/, '');
const HOLD_MS = 300;
/** Clear of the cube and of the reach of a fingertip round it (12 px), within the box a press anywhere in started from before. */
const BESIDE = 20;
const RESULT = '[data-ui="ResultTime"]';
const SIZES = [[390, 844], [669, 819], [951, 669], [1280, 800]] as const;
const sleep = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });

type Point = readonly [x: number, y: number];
interface Input { name: 'mouse' | 'touch'; down(at: Point): Promise<unknown>; move(at: Point): Promise<unknown>; up(at: Point): Promise<unknown> }

let checks = 0;
const failures: string[] = [];
function check(right: boolean, what: string) {
  checks++;
  if (!right) failures.push(what);
}

async function inputs(page: Page, name: string): Promise<Input[]> {
  const mouse: Input = {
    name: 'mouse',
    down: async (at) => { await page.mouse.move(...at); await page.mouse.down(); },
    move: (at) => page.mouse.move(...at),
    up: () => page.mouse.up(),
  };
  if (name === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    return [mouse, { name: 'touch', down: ([x, y]) => send('touchStart', [{ x, y }]), move: ([x, y]) => send('touchMove', [{ x, y }]), up: () => send('touchEnd', []) }];
  }
  const make = (type: string) => (at: Point) => page.evaluate(([type, x, y]) => {
    document.elementFromPoint(x, y)!.dispatchEvent(new PointerEvent(type, {
      pointerId: 71, pointerType: 'touch', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true,
    }));
  }, [type, ...at] as const);
  return [mouse, { name: 'touch', down: make('pointerdown'), move: make('pointermove'), up: make('pointerup') }];
}

/** Nothing of the timer: the scramble shown, no digits (the round button at rest has its zero), nothing stepped aside. */
const isIdle = () => {
  const stage = document.querySelector<HTMLElement>('[data-ui="SolveFrame"][data-sample]')?.dataset.stage;
  return (stage ? stage === 'rest' : !document.querySelector('[data-ui="TimerDigits"]')) && !!document.querySelector('[data-ui="ScrambleMoves"]') && !document.documentElement.hasAttribute('data-timer-focus');
};
const idle = (page: Page) => page.evaluate(isIdle);
/** The timer's round button, where the build has it: its middle and a point near its left, right, top and foot. */
const roundButton = async (page: Page): Promise<{ middle: Point; ends: [string, Point][] } | null> => {
  // Asked of the page itself, however long it takes to answer: whether it is there is settled once the scramble is.
  const box = await page.evaluate(() => {
    const rect = document.querySelector('[data-ui="TimerRing.area"]')?.getBoundingClientRect();
    return rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null;
  });
  if (!box) return null;
  const at = (u: number, v: number): Point => [box.x + box.width * u, box.y + box.height * v];
  return { middle: at(0.5, 0.5), ends: [['left', at(0.03, 0.5)], ['right', at(0.97, 0.5)], ['top', at(0.5, 0.03)], ['foot', at(0.5, 0.97)]] };
};
const green = (page: Page) => page.waitForFunction(() => !!document.querySelector('[data-ui="TimerDigits"].text-emerald-600'), null, { timeout: 3000 }).then(() => true, () => false);
/** The digits go on. */
const running = (page: Page) => page.waitForFunction(() => Number(document.querySelector('[data-ui="TimerDigits"]:not(.text-emerald-600)')?.textContent) > 0.05, null, { timeout: 3000 }).then(() => true, () => false);
const scrambled = (page: Page) => page.waitForFunction(() => (document.querySelector('[data-ui="ScrambleMoves"]')?.textContent?.match(/[RLUDFB]/g)?.length ?? 0) >= 5);

/** Held long enough, then let go where `to` is: the timer runs, or nothing happened at any moment. */
async function hold(page: Page, input: Input, at: Point, starts: boolean, what: string, to: Point = at) {
  await input.down(at);
  if (to !== at) await input.move(to);
  if (starts) check(await green(page), `${what}: not green while held`);
  else {
    check(await idle(page), `${what}: the press shows the timer`);
    await sleep(HOLD_MS + 100);
    check(await idle(page), `${what}: the hold shows the timer`);
  }
  await input.up(to);
  if (starts) check(await running(page), `${what}: the timer does not run`);
  else {
    await sleep(80);
    check(await idle(page), `${what}: the timer started`);
  }
  if (await idle(page)) return;
  await page.keyboard.press('Escape');
  await page.waitForFunction(isIdle);
}

/** The outermost points of the cube as drawn, from a picture of its box (whose corners are empty). */
async function drawn(page: Page): Promise<Record<'left' | 'right' | 'top' | 'bottom', Point>> {
  const box = (await page.locator('[data-ui="VirtualCube"]:visible').boundingBox())!;
  const clip = { x: Math.ceil(box.x), y: Math.ceil(box.y), width: Math.floor(box.width) - 1, height: Math.floor(box.height) - 1 };
  let last = '';
  for (const end = performance.now() + 20_000; performance.now() < end; await sleep(150)) {
    const png = (await page.screenshot({ clip })).toString('base64');
    const found = await page.evaluate(async (png) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const { data, width, height } = context.getImageData(0, 0, image.width, image.height);
      const ends = { left: [width, 0], right: [-1, 0], top: [0, height], bottom: [0, -1] };
      let count = 0;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = 4 * (y * width + x);
        if (Math.abs(data[i] - data[0]) + Math.abs(data[i + 1] - data[1]) + Math.abs(data[i + 2] - data[2]) < 40) continue;
        count++;
        if (x < ends.left[0]) ends.left = [x, y];
        if (x > ends.right[0]) ends.right = [x, y];
        if (y < ends.top[1]) ends.top = [x, y];
        if (y > ends.bottom[1]) ends.bottom = [x, y];
      }
      return { ends, share: count / (width * height) };
    }, png);
    const now = JSON.stringify(found);
    if (found.share > 0.3 && now === last) {
      return Object.fromEntries(Object.entries(found.ends).map(([side, [x, y]]) => [side, [clip.x + x, clip.y + y]])) as unknown as Record<'left' | 'right' | 'top' | 'bottom', Point>;
    }
    last = now;
  }
  throw new Error('the cube is drawn');
}

/** The scramble: its panel, the first move, the gap after it and the one between two lines (null: one line). */
const scramblePlaces = (page: Page) => page.evaluate(() => {
  const moves = document.querySelector('[data-ui="ScrambleMoves"]')!;
  const words: DOMRect[] = [];
  const walk = document.createTreeWalker(moves, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    for (const { index, 0: word } of (walk.currentNode.textContent ?? '').matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(walk.currentNode, index);
      range.setEnd(walk.currentNode, index + word.length);
      words.push(range.getBoundingClientRect());
    }
  }
  const middle = (r: DOMRect) => [(r.left + r.right) / 2, (r.top + r.bottom) / 2] as const;
  const [first, second] = words;
  const below = words.find((r) => r.top > first.bottom - 2);
  const panel = moves.closest('[data-ui="Panel"]')!;
  const box = panel.getBoundingClientRect();
  return {
    move: middle(first),
    between: [(first.right + second.left) / 2, middle(first)[1]] as const,
    lines: below ? [middle(first)[0], (first.bottom + below.top) / 2] as const : null,
    height: moves.closest('[data-press-near]')!.getBoundingClientRect().height,
    title: middle(panel.querySelector('h2')!.getBoundingClientRect()),
    box: { left: box.left, right: box.right, bottom: box.bottom },
  };
});

async function open(browser: Browser, name: string, [width, height]: readonly [number, number], path: string, inspection = false, device = { hasTouch: true, isMobile: false }) {
  const context = await browser.newContext({ viewport: { width, height }, ...device, serviceWorkers: 'block', locale: 'en-US' });
  context.setDefaultTimeout(15_000);
  await context.addInitScript((inspection) => {
    localStorage.setItem('pll-app:locale:v1', 'en');
    localStorage.setItem('pll-app:practice-settings:v1', JSON.stringify({ solves: Object.fromEntries(['cfop', 'cross', 'f2l', 'll'].map((mode) => [mode, { inspection }])) }));
  }, inspection);
  const page = await context.newPage();
  page.on('pageerror', (error) => { if (!/Transition was aborted/.test(error.message)) failures.push(`${name}: ${error.message}`); });
  await page.goto(`${BASE}${path}`);
  await scrambled(page);
  const cube = await drawn(page);
  const canvas = (await page.locator('[data-ui="VirtualCube"]:visible twisty-player').boundingBox())!;
  const middle: Point = [(cube.left[0] + cube.right[0]) / 2, (cube.top[1] + cube.bottom[1]) / 2];
  // 8% in from the canvas's sides: a third of the way to the cube.
  const corners = ([[0, 0], [1, 0], [0, 1], [1, 1]] as const).map(([u, v]): Point => [canvas.x + canvas.width * (0.08 + 0.84 * u), canvas.y + canvas.height * (0.08 + 0.84 * v)]);
  const button = await roundButton(page);
  return { context, page, cube, middle, corners, button, start: button?.middle ?? middle, inputs: await inputs(page, name) };
}

/** Every place, at one size. */
async function areas(browser: Browser, name: string, size: readonly [number, number]) {
  const { context, page, cube, middle, corners, button, start, inputs: ways } = await open(browser, name, size, '/solve/cfop');
  const scramble = await scramblePlaces(page);
  check(scramble.height >= 44, `${name}, ${size.join('x')}: the scramble's area is ${scramble.height} px high`);
  const parts: [string, Point | null][] = [
    ['the cube', middle],
    ['the cube\'s left end', [cube.left[0] + 3, cube.left[1]]],
    ['the cube\'s right end', [cube.right[0] - 3, cube.right[1]]],
    ['the cube\'s top', [cube.top[0], cube.top[1] + 3]],
    ['the cube\'s foot', [cube.bottom[0], cube.bottom[1] - 3]],
    ['a move', scramble.move],
    ['between two moves', scramble.between],
    ['between two lines of moves', scramble.lines],
    ['the scramble\'s panel beside the moves', [scramble.box.left + 6, scramble.move[1]]],
  ];
  const around: [string, Point][] = [
    ['left of the cube', [cube.left[0] - BESIDE, cube.left[1]]],
    ['right of the cube', [cube.right[0] + BESIDE, cube.right[1]]],
    ['above the cube', [cube.top[0], cube.top[1] - BESIDE]],
    ['below the cube', [cube.bottom[0], cube.bottom[1] + BESIDE]],
    ['below the scramble', [(scramble.box.left + scramble.box.right) / 2, scramble.box.bottom + BESIDE]],
    ['the scramble\'s name', scramble.title],
    ...corners.map((at, i): [string, Point] => [`the canvas's ${['top left', 'top right', 'bottom left', 'bottom right'][i]} corner`, at]),
  ];
  const starts = button ? [['the button', button.middle] as [string, Point], ...button.ends.map(([side, at]): [string, Point] => [`the button's ${side}`, at])] : parts;
  // Of the places round the cube, those that lie on the button start there.
  const nothing = !button ? around : [...parts, ...around].filter(([, at]) => at && Math.hypot(at[0] - button.middle[0], at[1] - button.middle[1]) > (button.ends[1][1][0] - button.middle[0]) * 1.15);
  for (const input of ways) {
    const where = `${name}, ${size.join('x')}, ${input.name}`;
    for (const [what, at] of starts) if (at) await hold(page, input, at, true, `${where}, ${what}`);
    for (const [what, at] of nothing) if (at) await hold(page, input, at, false, `${where}, ${what}`);
    await hold(page, input, start, true, `${where}, from ${button ? 'the button' : 'the cube'} off it`, corners[0]);
    if (!button) await hold(page, input, scramble.move, true, `${where}, from the scramble off it`, corners[3]);
  }

  // Space starts; a press on the background and in each corner of the screen stops.
  const [width, height] = size;
  const ends: [string, Point][] = [
    ['the background', corners[2]], ['the top left', [3, 3]], ['the top right', [width - 3, 3]], ['the bottom left', [3, height - 3]], ['the bottom right', [width - 3, height - 3]],
  ];
  for (const input of ways) {
    for (const [what, corner] of ends) {
      // Chromium gives a touch right in this corner to the header's back button, which leaves and does not stop: under it.
      const at: Point = input.name === 'touch' && what === 'the top left' ? [3, 100] : corner;
      const where = `${name}, ${size.join('x')}, ${input.name}, stopped at ${what}`;
      await scrambled(page);
      await page.keyboard.down('Space');
      check(await green(page), `${where}: Space holds`);
      await page.keyboard.up('Space');
      check(await running(page), `${where}: Space starts`);
      await input.down(at);
      await input.up(at);
      const stopped = await page.locator(RESULT).first().waitFor({ timeout: 3000 }).then(() => true, () => false);
      check(stopped, `${where}: the timer goes on`);
      if (!stopped) await page.keyboard.press('Escape');
      else {
        await sleep(420);
        await page.keyboard.press('Space');
        await page.locator(RESULT).first().waitFor({ state: 'detached' });
      }
    }
  }
  await context.close();
}

/** Another kind of solve: the same screen, a place of each sort. */
async function kind(browser: Browser, name: string, mode: string) {
  const { context, page, middle, corners, button, start, inputs: [mouse] } = await open(browser, name, SIZES[1], `/solve/${mode}`);
  const { between } = await scramblePlaces(page);
  await hold(page, mouse, start, true, `${name}, ${mode}, ${button ? 'the button' : 'the cube'}`);
  if (button) await hold(page, mouse, middle, false, `${name}, ${mode}, the cube`);
  await hold(page, mouse, between, !button, `${name}, ${mode}, between two moves`);
  await hold(page, mouse, corners[0], false, `${name}, ${mode}, the canvas's corner`);
  await context.close();
}

/** With an inspection: a tap on a part starts it, then a hold on the cube or the digits the solve. */
async function inspected(browser: Browser, name: string) {
  const { context, page, corners, button, start, inputs: ways } = await open(browser, name, SIZES[0], '/solve/cross', true);
  const digits = page.locator('[data-ui="TimerDigits"]');
  for (const input of ways) {
    const where = `${name}, an inspection, ${input.name}`;
    /** Back to the scramble, also from what should not have begun: Escape drops the solve, then the inspection. */
    const leave = async () => {
      for (let presses = 0; presses < 3 && !await idle(page); presses++) { await page.keyboard.press('Escape'); await sleep(80); }
    };
    const tap = async (at: Point) => { await input.down(at); await input.up(at); await sleep(80); };
    await tap(corners[0]);
    check(await idle(page), `${where}: a tap on the background starts it`);
    await leave();
    for (const on of [button ? 'the button' : 'the cube', 'the digits']) {
      await tap(start);
      check(await digits.count() === 1 && !await idle(page), `${where}: a tap on ${button ? 'the button' : 'the cube'} starts it`);
      const colour = () => digits.evaluate((d) => /text-(rose|emerald)-600/.test(d.className));
      await input.down(corners[0]);
      await sleep(HOLD_MS + 100);
      check(!await colour(), `${where}: a hold on the background shows the timer`);
      await input.up(corners[0]);
      await sleep(80);
      check(!await page.evaluate(() => /\d\.\d/.test(document.querySelector('[data-ui="TimerDigits"]')!.textContent!)), `${where}: a hold on the background starts the solve`);
      if (await page.evaluate(() => document.querySelector('[data-ui="TimerDigits"]')!.textContent!.includes('.'))) { await leave(); await tap(start); }
      const box = (await digits.boundingBox())!;
      const at: Point = on !== 'the digits' ? start : [box.x + box.width / 2, box.y + box.height / 2];
      await input.down(at);
      check(await green(page), `${where}: ${on} held`);
      await input.up(at);
      check(await page.waitForFunction(() => /[1-9]/.test(document.querySelector('[data-ui="TimerDigits"]:not(.text-emerald-600)')?.textContent?.split('.')[1] ?? ''), null, { timeout: 3000 }).then(() => true, () => false), `${where}: ${on} starts the solve`);
      await leave();
    }
  }
  await context.close();
}

/** A solve timed without a key, and "Space" on its Next: drawn on a computer, on a touch device only after a key. */
async function keyHint(browser: Browser, name: string, size: readonly [number, number], touch: boolean) {
  const where = `${name}, ${size.join('x')}, ${touch ? 'a touch device' : 'a computer'}`;
  const { context, page, button, inputs: ways } = await open(browser, name, size, '/solve/cfop', false, { hasTouch: touch, isMobile: touch });
  assert.equal(await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches), !touch, `${where}: the browser stands in for it`);
  const input = ways[touch ? 1 : 0];
  const move = button?.middle ?? (await scramblePlaces(page)).move;
  await input.down(move);
  check(await green(page), `${where}: not green while held`);
  await input.up(move);
  check(await running(page), `${where}: the timer does not run`);
  await input.down(move);
  await input.up(move);
  const next = page.locator('main button:visible').filter({ hasText: /^Next/ });
  await next.waitFor();
  const hint = next.locator('[data-ui="KeyHint"]');
  check(await hint.isVisible() === !touch, `${where}: the hint is ${touch ? '' : 'not '}shown`);
  if (touch) {
    // As the keyboard on the screen does: a key in a field.
    await page.evaluate(() => { document.body.append(Object.assign(document.createElement('input'), { id: 'typed' })); document.getElementById('typed')!.focus(); });
    await page.keyboard.press('a');
    check(!await hint.isVisible(), `${where}: typing into a field shows the hint`);
    await page.evaluate(() => document.getElementById('typed')!.remove());
    await page.keyboard.press('Shift');
    check(await hint.isVisible(), `${where}: a key pressed does not show the hint`);
  }
  await sleep(420);
  await page.keyboard.press('Space');
  await page.locator(RESULT).first().waitFor({ state: 'detached' });
  await context.close();
}

for (const type of [chromium, webkit] as BrowserType[]) {
  const name = type.name();
  if (only && name !== only) continue;
  const from = performance.now();
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  try {
    // Four pages at a time: they mostly wait, held.
    const pages = [...SIZES.map((size) => () => areas(browser, name, size)), ...['cross', 'f2l', 'll'].map((mode) => () => kind(browser, name, mode)), () => inspected(browser, name),
      ...([[[820, 1180], true], [[951, 669], true], [[1280, 800], false]] as const).map(([size, touch]) => () => keyHint(browser, name, size, touch))];
    await Promise.all(Array.from({ length: 4 }, async () => { for (let next = pages.shift(); next; next = pages.shift()) await next(); }));
  } catch (error) {
    // What had gone wrong by then is told too.
    console.error(failures.join('\n'));
    throw error;
  }
  await browser.close();
  console.log(`${name}: ${((performance.now() - from) / 1000).toFixed(1)} s`);
}
assert.deepEqual(failures, [], `${failures.length} of ${checks} checks`);
console.log(`where a hold starts the timer: ok (${checks} checks)`);
