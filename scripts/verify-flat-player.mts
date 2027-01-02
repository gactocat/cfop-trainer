// Run with Node 24, against a running app (npm run build && npm start):
// npx playwright install chromium webkit   # once
// node --import ./scripts/register-src-alias.mjs scripts/verify-flat-player.mts [base URL, default http://localhost:3000]
//
// A 3D cube where WebGL cannot be had is drawn flat from the player's own
// model (lib/webgl-fallback.ts, lib/flat-player.ts), which reaches into
// cubing.js (run this after upgrading it):
// - the flat cube is the 3D one: the same case played on two pages, one
//   with WebGL and one refused it, has the same colour at each of the 27
//   stickers in view and the floating ones after every step (rotations,
//   slices and wide turns among them), and in the middle of a turn a layer
//   stands turned;
// - refused, WebGL is asked for by the page's first cube alone, and its
//   error is thrown once, through more cubes and moves in the app;
// - dragging turns it;
// - contexts lost for good (each new one lost too, or refused) end flat, not empty;
// - once that has happened to WebGL that was drawing, or that goes on
//   drawing nothing with no error, every cube made after is flat from the
//   start: on the case's page, its practice and the next attempts, where it
//   plays and steps as before. A cube drawn already stays in 3D;
// - an empty moment with another cause turns no later cube flat: frames that
//   do not come, the page hidden, a context lost and given back. While the 3D
//   code is on its way (slow, or no network for a while) the cube is flat and
//   steps, is not made again, and is the same one in 3D once the code is here;
// - with WebGL nothing of it is loaded or shown.
// In Chromium and in WebKit where it has WebGL.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type BrowserType, type Locator, type Page } from 'playwright';
import { faceAxes, FLAT_HALF, playerProjector, type Vec } from '@/lib/flat-cube';
import { expectWorkingBrowser } from './browser-state.mts';
import { startAttempt, stopAttempt } from './timer-keys.mts';

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
type Gl = 'on' | 'refused' | 'dead' | 'lost' | 'lost-then-refused';

/** In the page before anything: WebGL refused, or each context dead as it is made, and the contexts asked for counted. */
function standIn(gl: Gl) {
  const w = window as unknown as { __asked: number; __made: WebGLRenderingContext[]; __gl: Gl };
  w.__asked = 0;
  w.__made = [];
  w.__gl = gl;
  // A software renderer's name (UNMASKED_RENDERER_WEBGL and RENDERER): its 3D cube is unlit (cube-look.ts), so its colours are exact.
  const read = WebGL2RenderingContext.prototype.getParameter;
  WebGL2RenderingContext.prototype.getParameter = function (this: WebGL2RenderingContext, p: number) { return p === 0x9246 || p === 0x1f01 ? 'SwiftShader' : read.call(this, p); };
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
    if (!/webgl/.test(type)) return get.call(this, type as '2d', ...rest as []);
    const known = w.__made.find((context) => context.canvas === this);
    if (known) return known;
    w.__asked++;
    if (w.__gl === 'refused') return null;
    const context = get.call(this, type as 'webgl2', ...rest as []) as WebGLRenderingContext | null;
    if (context) w.__made.push(context);
    if (w.__gl === 'dead') context?.getExtension('WEBGL_lose_context')?.loseContext();
    return context;
  } as typeof HTMLCanvasElement.prototype.getContext;
}

/** A case's page is shown with its saved list (Timer is a link then): before it the rows are the presets', soon taken away. */
const listed = (page: Page, path: string) => page.locator(`a[data-ui="CaseDetail.practice"][href*="${path}/"]`).waitFor();

async function open(browser: Browser, gl: Gl, path: string) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light', serviceWorkers: 'block', locale: 'en-US' });
  await context.addInitScript(standIn, gl);
  const page = await context.newPage();
  const errors: string[] = [];
  const chunks: string[] = [];
  page.on('pageerror', (error) => { if (!/Transition was/.test(error.message)) errors.push(error.message); });
  page.on('response', async (response) => {
    if (/\/_next\/static\/.*\.js/.test(response.url()) && (await response.text().catch(() => '')).includes('turned-by-dragging')) chunks.push(response.url());
  });
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
  if (/^\/(pll|oll|f2l)\//.test(path)) await listed(page, path);
  return { context, page, errors, chunks };
}

const PLAYER = '[data-ui="CaseDetail"] twisty-player, main twisty-player';
const isFlat = (page: Page) => page.evaluate((selector) => {
  const players = [...document.querySelectorAll(selector)] as (HTMLElement & { contentWrapper: HTMLElement })[];
  return players.length > 0 && players.every((player) => player.contentWrapper.querySelectorAll(':scope > svg path').length > 20);
}, PLAYER);
const waitFlat = async (page: Page, where: string, timeout = 10_000) => {
  for (const until = Date.now() + timeout; Date.now() < until; await page.waitForTimeout(100)) if (await isFlat(page)) return;
  assert.fail(`${where}: no flat cube`);
};

// --- The colours in view

const PALETTE: Record<string, [number, number, number]> = { white: [255, 255, 255], yellow: [245, 216, 59], blue: [71, 121, 232], red: [238, 98, 98], orange: [242, 165, 68], green: [67, 189, 137], grey: [186, 186, 193] };
/** Each sticker in view, and the hidden top rows' floating ones where nothing covers them, as shares of the player's box. */
const POINTS: [string, number, number][] = (() => {
  const project = playerProjector(FLAT_HALF);
  const share = (p: Vec): [number, number] => { const [x, y] = project(p); return [(x / FLAT_HALF + 1) / 2, (y / FLAT_HALF + 1) / 2]; };
  const points: [string, number, number][] = [];
  for (const [name, n] of [['U', [0, 1, 0]], ['F', [0, 0, 1]], ['R', [1, 0, 0]]] as [string, Vec][]) {
    const [a, b] = faceAxes(n);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      points.push([`${name}${i},${j}`, ...share([0, 1, 2].map((k) => n[k] * 1.5 + a[k] * i + b[k] * j) as Vec)]);
    }
  }
  for (const k of [-1, 0, 1]) {
    points.push([`back${k}`, ...share([k, 1.4, -2.45])]);
    points.push([`left${k}`, ...share([-2.45, 1, k])]);
  }
  return points;
})();

/** The colour at each point of the page's cube, read from a picture of it. */
async function colours(page: Page): Promise<string[]> {
  // An F2L case's page keeps its figure's player, hidden, under the one played.
  const picture = await page.locator(PLAYER).locator('visible=true').last().screenshot();
  const pixels = await page.evaluate(async ([url, points]) => {
    const image = new Image();
    image.src = url as string;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    return (points as [string, number, number][]).map(([, x, y]) => [...context.getImageData(Math.round(x * image.width), Math.round(y * image.height), 1, 1).data.slice(0, 3)]);
  }, [`data:image/png;base64,${picture.toString('base64')}`, POINTS] as const);
  return pixels.map(([r, g, b]) => {
    // By hue, the greys by themselves.
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    if (spread < 30) return r > 235 ? 'white' : 'grey';
    const unit = (c: number[]) => { const low = Math.min(...c); const range = Math.max(...c) - low; return c.map((v) => (v - low) / range); };
    const at = unit([r, g, b]);
    return Object.entries(PALETTE).filter(([name]) => name !== 'white' && name !== 'grey')
      .map(([name, colour]) => [name, Math.hypot(...unit(colour).map((v, i) => v - at[i]))] as const).sort((p, q) => p[1] - q[1])[0][0];
  });
}

/** Presses `target` by its own click: Playwright's WebKit finds the page's root over every button of a case's page. */
const press = (target: Locator) => target.evaluate((element) => {
  if (!element.isConnected) throw new Error('pressed something no longer on the page');
  (element as HTMLElement).click();
});
const next = (page: Page) => page.locator('[data-ui="StepButtons"] button').nth(3);
/** Where the cube stands in its algorithm, on cubing.js's own timeline. */
const timeOf = (page: Page) => page.evaluate(async (selector) => {
  const player = [...document.querySelectorAll(selector)].pop() as unknown as { experimentalModel: { detailedTimelineInfo: { get(): Promise<{ timestamp: number }> } } };
  return (await player.experimentalModel.detailedTimelineInfo.get()).timestamp;
}, PLAYER);
/** Waits until the cube has left `from` and stood still for a while (a busy machine begins a turn late). */
async function settled(page: Page, from = -1) {
  let last = from;
  let still = 0;
  for (let i = 0; i < 100 && still < 4; i++) {
    await page.waitForTimeout(100);
    const now = await timeOf(page);
    still = now === last && now !== from ? still + 1 : 0;
    last = now;
  }
  assert.ok(still >= 4, 'the cube comes to rest');
}
const ready = async (page: Page, row: number) => {
  await press(page.locator('[data-ui="AlgorithmRow.play"]').nth(row));
  await page.locator(PLAYER).locator('visible=true').last().waitFor();
  await page.waitForTimeout(1000);
  // Back to the start, whatever has been played by now (a key pressed before the playback is there does nothing).
  const first = page.locator('[data-ui="StepButtons"] button').first();
  for (let i = 0; i < 40 && !(await first.isDisabled() && i > 0); i++) {
    await page.keyboard.press('Home');
    await page.waitForTimeout(250);
  }
  await settled(page);
};

async function sameAsThe3D(browser: Browser, name: string): Promise<number> {
  // Rotations and wide turns (Aa, F2L), slices (H), groups (OLL-21).
  const cases: [string, number, number][] = [['/pll/Aa', 0, 5], ['/pll/H', 0, 4], ['/oll/OLL-21', 0, 3], ['/f2l/F2L-1', 2, 6]];
  const counts = await Promise.all(cases.map(async ([path, row, steps]) => {
    const [solid, flat] = await Promise.all((['on', 'refused'] as const).map((gl) => open(browser, gl, path)));
    await Promise.all([ready(solid.page, row), ready(flat.page, row)]);
    await waitFlat(flat.page, `${name} ${path}`);
    assert.equal(await isFlat(solid.page), false, `${name} ${path}: flat with WebGL`);
    for (let step = 0; step <= steps; step++) {
      const [a, b] = await Promise.all([colours(solid.page), colours(flat.page)]);
      POINTS.forEach(([point], i) => assert.equal(b[i], a[i], `${name} ${path} after ${step} moves: ${point} is ${b[i]}, ${a[i]} in 3D`));
      if (step === steps) break;
      await Promise.all([solid, flat].map(async ({ page }) => {
        const from = await timeOf(page);
        await press(next(page));
        await settled(page, from);
      }));
    }
    assert.equal(solid.chunks.length, 0, `${name} ${path}: the flat player loaded with WebGL`);
    assert.deepEqual(solid.errors, [], `${name} ${path}: errors with WebGL`);
    await Promise.all([solid.context.close(), flat.context.close()]);
    return steps + 1;
  }));
  return counts.reduce((sum, count) => sum + count, 0);
}

/** The flat cube's paths (the newest's: an F2L case's page keeps its figure's under it). */
const drawing = (page: Page) => page.evaluate((selector) =>
  [...([...document.querySelectorAll(selector)].pop() as HTMLElement & { contentWrapper: HTMLElement }).contentWrapper.querySelectorAll(':scope > svg path')].map((path) => path.getAttribute('d')).join(), PLAYER);

/**
 * Which of `steps` places of the cube's own time, 60 ms or more apart, are
 * drawn as the place before; '' for none. Read after each frame the browser
 * draws: a busy one draws few, and what the cube shows can only change with one.
 */
const stoodStill = (page: Page, steps: number) => page.evaluate(([selector, steps]) => new Promise<string>((done) => {
  const player = [...document.querySelectorAll(selector as string)].pop() as HTMLElement & { contentWrapper: HTMLElement; experimentalModel: { detailedTimelineInfo: { get(): Promise<{ timestamp: number }> } } };
  const seen: { at: number; drawing: string }[] = [];
  const from = performance.now();
  const look = async () => {
    const at = (await player.experimentalModel.detailedTimelineInfo.get()).timestamp;
    if (!seen.length || at >= seen[seen.length - 1].at + 60) {
      seen.push({ at, drawing: [...player.contentWrapper.querySelectorAll(':scope > svg path')].map((path) => path.getAttribute('d')).join() });
    }
    if (seen.length > (steps as number)) {
      const still = seen.filter(({ drawing }, i) => i > 0 && drawing === seen[i - 1].drawing);
      done(still.map(({ at }) => `${Math.round(at)} ms`).join(', '));
    } else if (performance.now() - from > 10_000) done(`played to ${seen.map(({ at }) => Math.round(at)).join(', ')} ms in 10 s`);
    else after();
  };
  // Once the frame's own drawing is done.
  const after = () => requestAnimationFrame(() => setTimeout(() => void look()));
  after();
}), [PLAYER, steps] as const);
/** The cube's drawing once it stands at its start, the same after two more frames. */
async function restingDrawing(page: Page) {
  const frames = () => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done)))));
  let last = '';
  for (const until = Date.now() + 10_000; Date.now() < until;) {
    await frames();
    const [now, at] = [await drawing(page), await timeOf(page)];
    if (at === 0 && now === last) return now;
    last = now;
  }
  assert.fail('the cube goes back to its start');
}
/** Waits until the cube is drawn otherwise than `before`. */
const drawnAnew = async (page: Page, before: string, what: string) => {
  for (const until = Date.now() + 10_000; Date.now() < until; await page.waitForTimeout(50)) if (await drawing(page) !== before) return;
  assert.fail(what);
};

async function askedOnce(browser: Browser, name: string) {
  const { context, page, errors } = await open(browser, 'refused', '/pll/Aa');
  await press(page.locator('[data-ui="AlgorithmRow.play"]').first());
  await waitFlat(page, `${name} first cube`);
  const still = await stoodStill(page, 12);
  assert.equal(still, '', `${name}: played, the flat cube turns with every step of its time (${still})`);
  // three.js's one renderer asks at most twice (with its settings, then without).
  const asked = await page.evaluate(() => (window as unknown as { __asked: number }).__asked);
  assert.ok(asked >= 1 && asked <= 2, `${name}: WebGL asked for ${asked} times by the first cube`);
  // Kept for the next page load, whose first picture is then not lit in place of a flat cube (cube-look.ts's cubesLit).
  assert.equal(await page.evaluate(() => localStorage.getItem('cfop:cube-unlit:v1')), 'flat', `${name}: the device keeps that its cubes are flat`);

  await page.waitForTimeout(700);
  await press(page.locator('[data-ui="AlgorithmRow.play"]').nth(1));
  await waitFlat(page, `${name} second algorithm`);
  await page.keyboard.press('Home');
  const before = await restingDrawing(page);
  const box = (await page.locator(PLAYER).first().boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await drawnAnew(page, before, `${name}: dragging turns the flat cube`);

  // Moves in the app: the page (and what it knows) stays.
  await page.evaluate(() => { (window as unknown as { __kept: boolean }).__kept = true; });
  await press(page.locator('[data-ui="CaseNeighbours"] a').last());
  await page.waitForURL(/\/pll\/Ab/);
  await listed(page, '/pll/Ab');
  await press(page.locator('[data-ui="AlgorithmRow.play"]').first());
  await waitFlat(page, `${name} next case`);
  await press(page.locator('[data-ui="HeaderTitle"] a, header a').first());
  await page.waitForTimeout(1000);
  const state = await page.evaluate(() => [(window as unknown as { __asked: number }).__asked, (window as unknown as { __kept?: boolean }).__kept]);
  assert.deepEqual(state, [asked, true], `${name}: WebGL not asked for again`);
  assert.equal(errors.length, 1, `${name}: the error thrown once, not ${errors.length} times`);
  assert.match(errors[0], /creating WebGL context/i);
  await context.close();
}

/** A case's cube whose context is lost as it is turned, each new one lost as well (or refused): flat in the end. */
async function lostForGood(browser: Browser, name: string, gl: 'lost' | 'lost-then-refused') {
  const { context, page, errors } = await open(browser, gl, '/pll/Aa');
  await ready(page, 0);
  await page.waitForFunction(() => (window as unknown as { __made: unknown[] }).__made.length > 0, null, { timeout: 15_000 });
  await page.waitForTimeout(1500);
  assert.equal(await isFlat(page), false, `${name} ${gl}: drawn with WebGL first`);
  await page.evaluate(() => {
    const w = window as unknown as { __made: WebGLRenderingContext[]; __gl: Gl };
    if (w.__gl === 'lost-then-refused') w.__gl = 'refused';
    setInterval(() => { for (const made of w.__made) if (!made.isContextLost()) made.getExtension('WEBGL_lose_context')?.loseContext(); }, 50);
  });
  // Turned on and on: a cube on the shared renderer keeps its last picture until it is drawn again.
  for (const until = Date.now() + 25_000; Date.now() < until && !await isFlat(page); await page.waitForTimeout(250)) {
    await page.keyboard.press((Date.now() >> 9) % 2 ? 'ArrowRight' : 'Home');
  }
  await waitFlat(page, `${name} ${gl}`, 500);
  assert.ok(errors.length <= 1, `${name} ${gl}: ${errors.length} errors`);
  await context.close();
}

async function hasWebGL(browser: Browser) {
  const page = await browser.newPage();
  const has = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
  await page.close();
  return has;
}

/** Contexts made but dead on arrival: flat, as when refused. */
async function deadOnArrival(browser: Browser, name: string) {
  const { context, page, errors } = await open(browser, 'dead', '/solve/cfop');
  await waitFlat(page, `${name} dead contexts`, 15_000);
  assert.equal(errors.length, 1, `${name} dead contexts: ${errors.length} errors`);
  await context.close();
}

// --- WebGL that stops drawing in the middle of a visit

/** What is done to the WebGL later cubes share: its context lost, or its draws doing nothing. */
type Fault = 'lost' | 'empty';
interface Faulty { __made: WebGLRenderingContext[]; __fault: Fault | null; __players: Element[]; __frames: boolean; __hidden: boolean }

/**
 * In the page before anything, after `standIn`: a fault that can be begun and
 * ended, in the contexts later cubes share (the page's first two cubes have
 * one each), the players put on the page counted, and the frames and the
 * page's being in view under the check's hand.
 */
function faults() {
  const w = window as unknown as Faulty;
  w.__fault = null;
  w.__players = [];
  w.__frames = true;
  w.__hidden = false;
  const own = 2;
  const losing = new Map<WebGLRenderingContext, WEBGL_lose_context>();
  setInterval(() => {
    for (const context of w.__made.slice(own)) {
      if (w.__fault === 'lost' && !context.isContextLost()) {
        const extension = losing.get(context) ?? context.getExtension('WEBGL_lose_context');
        if (extension) losing.set(context, extension);
        extension?.loseContext();
      } else if (w.__fault === null && context.isContextLost()) losing.get(context)?.restoreContext();
    }
  }, 20);
  for (const name of ['drawElements', 'drawArrays'] as const) {
    const draw = WebGL2RenderingContext.prototype[name] as (...args: unknown[]) => void;
    WebGL2RenderingContext.prototype[name] = function (this: WebGL2RenderingContext, ...args: unknown[]) {
      if (w.__fault !== 'empty' || w.__made.indexOf(this) < own) draw.apply(this, args);
    } as never;
  }
  const append = Node.prototype.appendChild;
  Node.prototype.appendChild = function <T extends Node>(this: Node, child: T): T {
    if (child.nodeName === 'TWISTY-PLAYER') w.__players.push(child as unknown as Element);
    return append.call(this, child) as T;
  };
  const frame = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) => frame(function again(time) {
    if (w.__frames) callback(time);
    else setTimeout(() => frame(again), 100);
  });
  const hidden = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden')!.get!;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => w.__hidden || hidden.call(document) });
}
const set = (page: Page, change: Partial<Pick<Faulty, '__fault' | '__frames' | '__hidden'>>) => page.evaluate((to) => { Object.assign(window, to); }, change);
const playersMade = (page: Page) => page.evaluate(() => (window as unknown as Faulty).__players.length);

async function openFaulty(browser: Browser, path: string, before = async (page: Page) => { void page; }) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light', serviceWorkers: 'block', locale: 'en-US' });
  await context.addInitScript(standIn, 'on' as Gl);
  await context.addInitScript(faults);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => { if (!/Transition was/.test(error.message)) errors.push(error.message); });
  await before(page);
  await page.goto(`${BASE}${path}`, { waitUntil: 'load' });
  await listed(page, path.slice(0, path.lastIndexOf('/')));
  return { context, page, errors };
}

/** How the newest cube is shown (the one on show till it is drawn may stand after it in the page). */
const shownAs = (page: Page) => page.evaluate(async () => {
  const player = (window as unknown as Faulty).__players.filter((made) => made.isConnected).pop() as (HTMLElement & { contentWrapper: HTMLElement }) | undefined;
  if (!player) return 'none';
  if (player.contentWrapper.querySelectorAll(':scope > svg path').length > 20) return 'flat';
  const scene = player.contentWrapper.querySelector('.visualization-wrapper')?.firstElementChild as { experimentalVantages?(): Iterable<{ canvasInfo(): Promise<{ canvas: HTMLCanvasElement }> }> } | null | undefined;
  const [vantage] = [...scene?.experimentalVantages?.() ?? []];
  if (!vantage) return 'empty';
  const canvas = await Promise.race([vantage.canvasInfo().then((info) => info.canvas), new Promise<null>((done) => setTimeout(() => done(null)))]);
  if (!canvas?.width) return 'empty';
  // One with a context of its own (the first two) is never at fault here, and its pixels cannot be read.
  if (!canvas.getContext('2d')) return '3D';
  const small = document.createElement('canvas');
  small.width = small.height = 24;
  const context = small.getContext('2d')!;
  context.drawImage(canvas, 0, 0, 24, 24);
  return context.getImageData(0, 0, 24, 24).data.some((value, i) => i % 4 === 3 && value > 0) ? '3D' : 'empty';
});
async function comesTo(page: Page, how: '3D' | 'flat' | 'empty', where: string, timeout = 30_000) {
  let now = '';
  for (const until = Date.now() + timeout; Date.now() < until; await page.waitForTimeout(50)) if ((now = await shownAs(page)) === how) return;
  assert.fail(`${where}: the cube is ${now}, not ${how}`);
}

const played = new WeakMap<Page, number>();
/** Plays the case's first algorithm or its second, whichever is not on show (that one's button pauses it): a new cube. */
async function playOther(page: Page) {
  const row = played.get(page) === 0 ? 1 : 0;
  played.set(page, row);
  const before = await playersMade(page);
  await press(page.locator('[data-ui="AlgorithmRow.play"]').nth(row));
  await page.waitForFunction((n) => (window as unknown as Faulty).__players.length > n, before);
}
/** Cubes drawn in 3D until they share a renderer: the third on the page and after. */
async function sharing(page: Page, where: string) {
  for (let i = 1; await playersMade(page) < 3; i++) {
    await playOther(page);
    await comesTo(page, '3D', `${where}, cube ${i}`);
  }
}

/** WebGL gone in the middle of a visit: the first cube is made again and then flat, each later one flat as it is made. */
async function goneForThePage(browser: Browser, name: string, fault: Fault) {
  const where = `${name} ${fault} in the middle`;
  const { context, page, errors } = await openFaulty(browser, '/f2l/F2L-1');
  await sharing(page, where);
  await set(page, { __fault: fault });
  const before = await playersMade(page);
  await playOther(page);
  await comesTo(page, 'flat', `${where}, the first cube`);
  // The cube on show till then, its context lost too, may have been made again as well.
  assert.ok(await playersMade(page) - before >= 4, `${where}: the first cube made again three times`);
  // The page gives WebGL up once that cube, flat, has been asked to draw again.
  await page.waitForTimeout(500);

  /** The cubes made since `made` are flat, WebGL never tried for them: they were given no 3D view. */
  const flatAtOnce = async (made: number, what: string) => {
    await page.waitForFunction((n) => (window as unknown as Faulty).__players.length > n, made);
    await comesTo(page, 'flat', `${where}, ${what}`);
    const tried = await page.evaluate((n) => (window as unknown as Faulty).__players.slice(n).filter((player) => {
      const scene = (player as HTMLElement & { contentWrapper: HTMLElement }).contentWrapper.querySelector('.visualization-wrapper')?.firstElementChild as { experimentalVantages?(): Iterable<unknown> } | null | undefined;
      return [...scene?.experimentalVantages?.() ?? []].length > 0;
    }).length, made);
    assert.equal(tried, 0, `${where}, ${what}: flat from the start`);
  };
  let made = await playersMade(page);
  await playOther(page);
  await flatAtOnce(made, 'the next cube');
  // It plays and steps. The cube it takes the place of, paused, stands after it in the page until it leaves, and is not the one to follow.
  await page.waitForFunction((selector) => [...document.querySelectorAll(selector)].pop() === (window as unknown as Faulty).__players.filter((made) => made.isConnected).pop(), PLAYER);
  const still = await stoodStill(page, 6);
  assert.equal(still, '', `${where}: played, the flat cube turns with every step of its time (${still})`);
  await page.keyboard.press('Home');
  const start = await restingDrawing(page);
  await press(next(page));
  await drawnAnew(page, start, `${where}: a step turns the flat cube`);

  // The figure of the case, drawn before: 3D still, on its own context.
  const figure = await page.evaluate((selector) => {
    const first = document.querySelector(selector) as HTMLElement & { contentWrapper: HTMLElement };
    return first.contentWrapper.querySelectorAll(':scope > svg').length;
  }, PLAYER);
  assert.equal(figure, 0, `${where}: the cube drawn before stays in 3D`);

  // Practice, in the app (the page stays): the case, the result and the next case.
  made = await playersMade(page);
  await press(page.locator('a[data-ui="CaseDetail.practice"]').first());
  await page.waitForURL(/practice/);
  await flatAtOnce(made, 'practice');
  await startAttempt(page);
  made = await playersMade(page);
  await stopAttempt(page);
  await flatAtOnce(made, "a result's cube");
  // The case's cube was kept under the result's, and is the next attempt's: none is made anew.
  made = await playersMade(page);
  await page.keyboard.press('Space');
  await page.locator('main [data-ui="SolveFrame"][data-stage="rest"]').waitFor();
  await comesTo(page, 'flat', `${where}, the next attempt`);
  assert.equal(await playersMade(page), made, `${where}: the next attempt has the case's cube again`);
  assert.deepEqual(errors, [], `${where}: errors`);
  await context.close();
}

/** Something else that leaves a cube empty for a while: once it is over, the next cube is 3D. */
async function notGone(browser: Browser, name: string, cause: 'frames' | 'code' | 'offline' | 'hidden' | 'given-back') {
  const where = `${name}, ${cause}`;
  let load = () => {};
  const held = new Promise<void>((done) => { load = done; });
  const { context, page } = await openFaulty(browser, '/pll/Aa', async (page) => {
    if (cause !== 'code' && cause !== 'offline') return;
    // three.js, which every 3D cube waits for.
    await page.route(/\/_next\/static\/.*\.js/, async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      if (!body.includes('webglcontextrestored')) return route.fulfill({ response, body });
      await held;
      return route.fulfill({ response, body }).catch(() => {});
    });
  });
  if (cause === 'code' || cause === 'offline') {
    // It is flat meanwhile and plays so, never made again for it, and 3D once the code is here.
    await playOther(page);
    const before = await playersMade(page);
    if (cause === 'offline') {
      // The flat drawing's code cannot come either: asked for again once there is a network.
      await context.setOffline(true);
      await page.waitForTimeout(6000);
      await context.setOffline(false);
    }
    await comesTo(page, 'flat', `${where}, while its code is on its way`, 12_000);
    const at = await timeOf(page);
    // A step back: a play may have ended meanwhile.
    await press(page.locator('[data-ui="StepButtons"] button').nth(1));
    await page.waitForTimeout(1000);
    assert.notEqual(await timeOf(page), at, `${where}: the flat cube steps`);
    // Longer than an empty cube is left alone.
    await page.waitForTimeout(5000);
    assert.equal(await playersMade(page), before, `${where}: made again while its code was on its way`);
    assert.equal(await shownAs(page), 'flat', `${where}: still flat`);
    load();
    await comesTo(page, '3D', `${where}, once its code is here`);
    assert.equal(await playersMade(page), before, `${where}: the same cube, now in 3D`);
  } else {
    await sharing(page, where);
    if (cause === 'frames') await set(page, { __frames: false });
    else await set(page, { __fault: 'lost' });
    if (cause === 'hidden') await set(page, { __hidden: true });
    const before = await playersMade(page);
    await playOther(page);
    if (cause === 'given-back') {
      // Lost through two of its cubes, back for the third.
      await page.waitForFunction((n) => (window as unknown as Faulty).__players.length >= n, before + 3, { timeout: 15_000 });
    } else if (cause === 'hidden') {
      await page.waitForTimeout(8000);
      assert.equal(await playersMade(page), before + 1, `${where}: not made again`);
    } else {
      await comesTo(page, 'flat', `${where}, its cube`);
      await page.waitForTimeout(500);
    }
    await set(page, { __fault: null, __frames: true, __hidden: false });
    if (cause !== 'frames') await comesTo(page, '3D', `${where}, its cube`);
  }
  // The next cube, and the one after.
  for (let i = 0; i < 2; i++) {
    await playOther(page);
    await comesTo(page, '3D', `${where}, a later cube`);
  }
  await context.close();
}

let checked = 0;
for (const [name, type] of [['Chromium', chromium], ['WebKit', webkit]] as [string, BrowserType][]) {
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  try {
    if (!await hasWebGL(browser)) {
      assert.notEqual(name, 'Chromium', 'Chromium has WebGL');
      console.log(`${name}: no WebGL here, only the refused checks`);
      await askedOnce(browser, name);
      continue;
    }
    const [states] = await Promise.all([sameAsThe3D(browser, name), askedOnce(browser, name), lostForGood(browser, name, 'lost'), lostForGood(browser, name, 'lost-then-refused'), deadOnArrival(browser, name)]);
    await Promise.all([
      ...(['lost', 'empty'] as const).map((fault) => goneForThePage(browser, name, fault)),
      ...(['frames', 'code', 'offline', 'hidden', 'given-back'] as const).map((cause) => notGone(browser, name, cause)),
    ]);
    checked += states;
    console.log(`${name}: ${states} states as the 3D cube's, asked for once, flat when lost for good, and from then on`);
  } finally {
    await browser.close();
  }
}
console.log(`flat player: ${checked} states compared`);
