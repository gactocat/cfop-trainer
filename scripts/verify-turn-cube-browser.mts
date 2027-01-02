// Run with Node 24, against the built app:
//   npm run build && npm start -- -p 3100
//   node scripts/verify-turn-cube-browser.mts [base URL] [--only chromium|webkit]
//
// The timer's 3D cube (docs/solve.md, The timer's frame) turned by dragging, on a solve and a practice, in Chromium
// (by the mouse and by touch) and WebKit (by the mouse: Playwright's has no
// held touch): a drag turns it and starts nothing, also one that ends in the
// room where a hold starts; a tap does nothing; nothing is drawn once a drag is over. Turned, it
// is back in the standard view, by small steps, before a hold starts the time;
// also after a new scramble and after Next. While the time runs a press on it
// stops and turns nothing.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type BrowserType, type Page } from 'playwright';
import { expectWorkingBrowser } from './browser-state.mts';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const BASE = (args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'http://localhost:3100').replace(/\/$/, '');
const HOLD_MS = 300;
/** Longer than cubing.js lets a drag run on. */
const REST_MS = 800;
const sleep = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });

type Point = readonly [x: number, y: number];
interface Input { name: 'mouse' | 'touch'; down(at: Point): Promise<unknown>; move(at: Point): Promise<unknown>; up(): Promise<unknown> }
interface View { latitude: number; longitude: number }
declare global { interface Window { turned: { draws: number; views: (View & { stage: string | undefined })[]; watching: boolean } } }

let checks = 0;
const failures: string[] = [];
function check(right: boolean, what: string) {
  checks++;
  if (!right) failures.push(what);
}

async function inputs(page: Page, name: string): Promise<Input[]> {
  const mouse: Input = {
    name: 'mouse', down: async (at) => { await page.mouse.move(...at); await page.mouse.down(); }, move: (at) => page.mouse.move(...at), up: () => page.mouse.up(),
  };
  if (name !== 'chromium') return [mouse];
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  return [mouse, { name: 'touch', down: ([x, y]) => send('touchStart', [{ x, y }]), move: ([x, y]) => send('touchMove', [{ x, y }]), up: () => send('touchEnd', []) }];
}

/** In the page: the cubes' draws counted, and the view and the stage noted each frame while asked to. */
function inPage() {
  window.turned = { draws: 0, views: [], watching: false };
  for (const type of [WebGLRenderingContext, WebGL2RenderingContext]) {
    const { clear } = type.prototype;
    type.prototype.clear = function count(mask) { window.turned.draws++; clear.call(this, mask); };
  }
}

const stage = (page: Page) => page.evaluate(() => document.querySelector<HTMLElement>('[data-ui="SolveFrame"]')?.dataset.stage);
const PLAYER = '[data-ui="VirtualCube"] twisty-player';
const view = (page: Page) => page.evaluate(async (PLAYER) => {
  const player = [...document.querySelectorAll<HTMLElement>(PLAYER)].find((e) => e.getBoundingClientRect().width > 0) as unknown as { experimentalModel: { twistySceneModel: { orbitCoordinates: { get(): Promise<View> } } } };
  const { latitude, longitude } = await player.experimentalModel.twistySceneModel.orbitCoordinates.get();
  return { latitude, longitude };
}, PLAYER);
const watch = (page: Page) => page.evaluate((PLAYER) => {
  const player = [...document.querySelectorAll<HTMLElement>(PLAYER)].find((e) => e.getBoundingClientRect().width > 0) as unknown as { experimentalModel: { twistySceneModel: { orbitCoordinates: { get(): Promise<View> } } } };
  window.turned.views = [];
  window.turned.watching = true;
  const next = async () => {
    const { latitude, longitude } = await player.experimentalModel.twistySceneModel.orbitCoordinates.get();
    window.turned.views.push({ latitude, longitude, stage: document.querySelector<HTMLElement>('[data-ui="SolveFrame"]')?.dataset.stage });
    if (window.turned.watching) requestAnimationFrame(next);
  };
  requestAnimationFrame(next);
}, PLAYER);
const watched = (page: Page) => page.evaluate(() => { window.turned.watching = false; return window.turned.views; });
const apart = (a: View, b: View) => Math.hypot(a.latitude - b.latitude, (((a.longitude - b.longitude) % 360) + 540) % 360 - 180);
const until = (page: Page, wanted: string) => page.waitForFunction((wanted) => document.querySelector<HTMLElement>('[data-ui="SolveFrame"]')?.dataset.stage === wanted, wanted, { timeout: 5000 }).then(() => true, () => false);
const scrambled = (page: Page) => page.waitForFunction(() => (document.querySelector('[data-ui="ScrambleMoves"]:not(.tc-ghosts *)')?.textContent?.match(/[RLUDFB]/g)?.length ?? 0) >= 4 && window.turned.draws > 0);
const middle = async (page: Page, selector: string): Promise<Point> => {
  const box = (await page.locator(selector).filter({ visible: true }).last().boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2];
};

async function screen(browser: Browser, name: string, [width, height]: readonly [number, number], path: string, inspection: boolean) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: 'block', locale: 'en-US' });
  context.setDefaultTimeout(15_000);
  await context.addInitScript(inPage);
  await context.addInitScript((inspection) => {
    localStorage.setItem('pll-app:locale:v1', 'en');
    localStorage.setItem('pll-app:practice-settings:v1', JSON.stringify({ trainerMode: 'inverse', solves: Object.fromEntries(['cfop', 'cross', 'f2l', 'll'].map((mode) => [mode, { inspection }])) }));
  }, inspection);
  const page = await context.newPage();
  page.on('pageerror', (error) => { if (!/Transition was aborted/.test(error.message)) failures.push(`${name}: ${error.message}`); });
  await page.goto(`${BASE}${path}`);
  await page.locator('[data-ui="TimerFace.area"]').waitFor();
  await scrambled(page);
  await sleep(REST_MS);
  const standard = await view(page);
  const cube = await middle(page, '.tc-cube-box');
  const button = await middle(page, '[data-ui="TimerFace.area"]');
  for (const input of await inputs(page, name)) {
    const where = `${name}, ${path}, ${width}x${height}, ${input.name}`;
    const drag = async (to: Point = [cube[0] + 90, cube[1] + 20]) => {
      await input.down(cube);
      for (let i = 1; i <= 12; i++) {
        await input.move([cube[0] + ((to[0] - cube[0]) * i) / 12, cube[1] + ((to[1] - cube[1]) * i) / 12]);
        await sleep(16);
      }
      await input.up();
    };
    const tap = async (at: Point) => { await input.down(at); await sleep(40); await input.up(); };
    const turns = async (what: string, at: string, to?: Point) => {
      const before = await view(page);
      await drag(to);
      await sleep(REST_MS);
      check(apart(before, await view(page)) > 5, `${where}, ${what}: the drag turns nothing`);
      check(await stage(page) === at, `${where}, ${what}: the drag led to ${await stage(page)}`);
    };
    const isStandard = async (what: string) => {
      await sleep(REST_MS);
      const off = apart(standard, await view(page));
      check(off < 0.01, `${where}, ${what}: ${off} degrees off the standard view`);
    };

    // A tap, a long press and a drag on the cube.
    await tap(cube);
    await input.down(cube);
    await sleep(HOLD_MS + 150);
    check(await stage(page) === 'rest', `${where}: a long press on the cube starts`);
    await input.up();
    await sleep(100);
    check(await stage(page) === 'rest', `${where}: a tap on the cube starts`);
    await isStandard('a tap on the cube');
    await turns('waiting', 'rest');
    // A slow machine may still be at the drag's last frames.
    let still = false;
    for (let i = 0; i < 4 && !still; i++) {
      const drawn = await page.evaluate(() => window.turned.draws);
      await sleep(700);
      still = await page.evaluate(() => window.turned.draws) === drawn;
    }
    check(still, `${where}: the cube is drawn with nobody touching it`);
    // Not straight down: the view is at its lowest there already.
    await turns('a drag that ends where a hold starts', 'rest', [button[0] + 50, button[1]]);

    // Turned far round, then a hold.
    for (let i = 0; i < 3; i++) await drag();
    if (inspection) {
      await tap(button);
      check(await until(page, 'inspection'), `${where}: no inspection`);
      await turns('inspection', 'inspection');
    }
    do {
      await drag();
      // A finger's way from the cube to where a hold starts.
      await sleep(250);
      // Again where it came once round by chance.
    } while (apart(standard, await view(page)) < 20);
    await watch(page);
    await input.down(button);
    await sleep(HOLD_MS + 350);
    await input.up();
    check(await until(page, 'timing'), `${where}: the time does not start`);
    await sleep(500);
    const views = await watched(page);
    const running = views.filter(({ stage }) => stage === 'timing');
    check(running.length > 0 && running.every((at) => apart(at, standard) < 0.01), `${where}: not in the standard view as the time runs`);
    // However few frames a slow machine draws in that time.
    const whole = apart(views[0]!, standard);
    const between = views.filter((at) => apart(at, standard) > 0.5 && apart(at, standard) < whole - 0.5);
    check(whole > 5 && between.length > 0, `${where}: back by a jump of ${whole} degrees`);

    // A drag while it runs stops the time and turns nothing.
    await drag();
    check(await until(page, 'result'), `${where}: a press on the cube does not stop`);
    await isStandard('stopped on the cube');
    await turns('the result', 'result');
    await page.locator('.tc-next button').last().click();
    check(await until(page, 'rest'), `${where}: Next`);
    await scrambled(page);
    await isStandard('Next');

    if (path.includes('/solve/')) {
      await turns('before a new scramble', 'rest');
      await page.getByRole('button', { name: 'New scramble' }).click();
      await isStandard('a new scramble');
    }
  }
  await context.close();
}

for (const type of [chromium, webkit] as BrowserType[]) {
  const name = type.name();
  if (only && only !== name) continue;
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  const from = performance.now();
  await Promise.all([
    screen(browser, name, [390, 844], '/solve/cfop', true),
    screen(browser, name, [390, 844], '/pll/random', false),
    screen(browser, name, [951, 669], '/solve/cross', false),
  ]);
  console.log(`${name}: ${((performance.now() - from) / 1000).toFixed(1)} s`);
  await browser.close();
}
assert.deepEqual(failures, [], `${failures.length} of ${checks} checks`);
console.log(`the cube turned by dragging: ok (${checks} checks)`);
