// Run with Node 24, against the built app:
//   npm run build && npm start -- -p 3100
//   node --import ./scripts/register-src-alias.mjs scripts/verify-cube-start-browser.mts [base URL] [--only chromium|webkit]
//
// How a smart cube starts the timer (a GoCube stood in for Web Bluetooth):
// - From the moment the scramble (or a practice's setup) is made until the
//   first turn, "Turn the cube to start" is under the time in every frame, in
//   every kind of solve, with the inspection and without, and in practice with
//   a setup and without. The DNF button, which hid it once, is there from the
//   first turn on and not before.
// - An inspection over 15 s makes the solve a +2, over 17 s a DNF.
// - Before the first turn Space, Escape and a press on the ring do nothing,
//   and back leaves; nothing of it is saved.
// - Everything the ring says is inside it, on two lines at most, in every
//   language, in the smallest rings.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { LOCALES } from '@/i18n/locales';
import { MESSAGES as messages } from '@/i18n/messages';
import { DEFAULT_HOLDING, holdingFrame } from '@/lib/smart-cube/holding';
import type { Face } from '@/lib/smart-cube/cube-state';
import { expectWorkingBrowser } from './browser-state.mts';
import { fakeBluetooth } from './fakes/gocube-page.mts';
import { scrambleComes } from './timer-keys.mts';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const BASE = (args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--only') ?? 'http://localhost:3100').replace(/\/$/, '');
const LONG = 20_000;
const words = messages.en;
const TURN = words['timer.turn'];
const FRAME = 'main [data-ui="SolveFrame"]';
const LINE = `${FRAME} [data-ui="TimerRing"] .tc-line`;

type Settings = { inspection?: boolean; setup?: boolean };
async function open(browser: Browser, path: string, { inspection = true, setup = false }: Settings = {}, size = { width: 390, height: 844 }): Promise<Page> {
  const context = await browser.newContext({ viewport: size, hasTouch: true, serviceWorkers: 'block' });
  await context.addInitScript(fakeBluetooth);
  await context.addInitScript(([inspection, setup]) => {
    localStorage.setItem('cfop:smart-cube:v1', JSON.stringify({ webBrand: 'gocube', verified: true }));
    localStorage.setItem('pll-app:practice-settings:v1', JSON.stringify({
      trainerMode: setup ? 'inverse' : 'standard',
      solves: Object.fromEntries(['cfop', 'cross', 'f2l', 'll'].map((mode) => [mode, { inspection }])),
    }));
  }, [inspection, setup]);
  const page = await context.newPage();
  await page.goto(`${BASE}${path}`);
  return page;
}

const turn = (page: Page, moves: string[]) => page.evaluate(async (moves) => {
  for (const move of moves) {
    (window as unknown as { __fakeCube: { turn(move: string): void } }).__fakeCube.turn(move);
    await new Promise((done) => { setTimeout(done, 60); });
  }
}, moves);
const undone = (moves: string[]) => moves.toReversed().map((move) => (move[1] === '2' ? move : move[1] === "'" ? move[0] : `${move}'`));

/** Every frame from now on: the frame's stage, and what is seen under the time. */
const watch = (page: Page) => page.evaluate((LINE) => {
  const seen: string[] = [];
  Object.assign(window, { __seen: seen });
  const look = () => {
    const line = document.querySelector<HTMLElement>(LINE);
    const stage = line?.closest<HTMLElement>('[data-ui="SolveFrame"]')?.dataset.stage ?? 'none';
    const text = line?.innerText.trim() ?? '';
    const now = `${stage}: ${text}`;
    if (seen.at(-1) !== now) seen.push(now);
    requestAnimationFrame(look);
  };
  look();
}, LINE);
const seen = (page: Page) => page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
const stage = (page: Page, ...stages: string[]) => page.locator(stages.map((s) => `${FRAME}[data-stage="${s}"]`).join(', ')).waitFor({ timeout: LONG });

async function connect(page: Page) {
  await page.locator('[data-ui="CubeConnection"]').click();
}

/** The cube connected and the scramble made on it: at its first turn. */
async function scrambled(page: Page): Promise<string[]> {
  await scrambleComes(page);
  await connect(page);
  // The guide begins once the cube has told its state: the first move is underlined.
  await page.waitForFunction(() => document.querySelector('main [data-ui="ScrambleMoves"] [aria-hidden]') !== null
    && document.querySelector('main [data-ui="TimerRing.next"]') !== null, null, { timeout: LONG });
  await page.waitForFunction(([LINE, text]) => document.querySelector<HTMLElement>(LINE)?.innerText.trim() === text, [LINE, words['timer.scramble']], { timeout: LONG });
  const alg = await page.locator('main [data-ui="ScrambleMoves"]').evaluate((moves) => (moves.querySelector('[aria-hidden]') ?? moves).textContent ?? '');
  const moves = alg.match(/[RLUDFB][2']?/g)!;
  await watch(page);
  await turn(page, moves);
  await stage(page, 'inspection', 'armed');
  return moves;
}

/** The words alone in every frame before the first turn (`waiting`), seen on the screen. */
async function saysTurn(page: Page, what: string, waiting: string) {
  await page.waitForFunction(([LINE, text]) => document.querySelector<HTMLElement>(LINE)?.innerText.trim() === text, [LINE, TURN], { timeout: 3000 })
    .catch(async () => { throw new Error(`${what}: until the first turn "${TURN}" is under the time, not ${JSON.stringify(await seen(page))}`); });
  assert.equal(await page.locator('[data-ui="DnfButton"]').count(), 0, `${what}: no DNF before the first turn`);
  // The words may have come since the last frame was looked at.
  await page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => { requestAnimationFrame(done); }); }));
  const frames = (await seen(page)).filter((frame) => frame.startsWith(`${waiting}:`));
  assert.deepEqual(frames, [`${waiting}: ${TURN}`], `${what}: what is under the time until the first turn`);
}

async function solveStarts(browser: Browser, mode: string, inspection: boolean) {
  const what = `${browser.browserType().name()}, ${mode}, inspection ${inspection ? 'on' : 'off'}`;
  const page = await open(browser, `/solve/${mode}`, { inspection });
  const moves = await scrambled(page);
  await saysTurn(page, what, inspection ? 'inspection' : 'armed');
  await turn(page, undone(moves).slice(0, 1));
  await stage(page, 'timing');
  const dnf = page.locator(`${LINE} [data-ui="DnfButton"]`);
  await dnf.waitFor({ timeout: LONG });
  assert.ok((await seen(page)).filter((frame) => frame.startsWith('timing:')).every((frame) => !frame.includes(TURN)), `${what}: the words go with the first turn`);
  await dnf.click();
  await page.locator('main [data-ui="ResultTime"]').waitFor({ timeout: LONG });
  assert.deepEqual((await saved(page)).map((solve) => solve.penalty), ['dnf'], `${what}: DNF after the first turn ends the solve as one`);
  await page.context().close();
}

async function practiceStarts(browser: Browser, path: string, setup: boolean) {
  const what = `${browser.browserType().name()}, ${path}, ${setup ? 'with' : 'without'} a setup`;
  const list = await open(browser, path, { setup });
  const href = await list.locator('a[href*="/practice?alg="]').first().getAttribute('href', { timeout: LONG });
  const page = list;
  await page.goto(`${BASE}${href}`);
  await page.locator(`${FRAME} twisty-player`).first().waitFor({ timeout: LONG });
  await watch(page);
  await connect(page);
  if (setup) {
    await page.waitForFunction(([LINE, text]) => document.querySelector<HTMLElement>(LINE)?.innerText.trim() === text
      && document.querySelector('main [data-ui="ScrambleMoves"] [aria-hidden]') !== null, [LINE, words['timer.setup']], { timeout: LONG });
    const alg = await page.locator('main [data-ui="ScrambleMoves"]').evaluate((moves) => (moves.querySelector('[aria-hidden]') ?? moves).textContent ?? '');
    const frame = holdingFrame(DEFAULT_HOLDING);
    await turn(page, alg.match(/[RLUDFB][2']?/g)!.map((move) => frame[move[0] as Face] + move.slice(1)));
  }
  await stage(page, 'armed');
  await saysTurn(page, what, 'armed');
  await turn(page, ['R']);
  await stage(page, 'timing');
  await page.context().close();
}

const saved = (page: Page) => page.evaluate(async () => {
  const db = await new Promise<IDBDatabase>((done, fail) => {
    const asked = indexedDB.open('cfop-solves');
    asked.onsuccess = () => done(asked.result);
    asked.onerror = () => fail(asked.error);
  });
  const all = db.objectStoreNames.contains('solves') ? await new Promise<{ penalty?: string; inspectionMs?: number; timer: string }[]>((done, fail) => {
    const asked = db.transaction('solves').objectStore('solves').getAll();
    asked.onsuccess = () => done(asked.result);
    asked.onerror = () => fail(asked.error);
  }) : [];
  db.close();
  return all;
});

/** The inspection let run until its count reads `late`, and the solve made. */
async function overTime(browser: Browser, late: '+2' | 'DNF', penalty: string, from: number, to: number) {
  const what = `${browser.browserType().name()}, the inspection at ${late}`;
  const page = await open(browser, '/solve/cfop');
  const moves = await scrambled(page);
  await page.waitForFunction(([FRAME, late]) => document.querySelector(`${FRAME} [data-ui="TimerDigits"]`)?.textContent === late, [FRAME, late], { timeout: 30_000, polling: 'raf' });
  await saysTurn(page, what, 'inspection');
  await turn(page, undone(moves));
  await page.locator('main [data-ui="ResultTime"]').waitFor({ timeout: LONG });
  await page.waitForFunction(() => document.querySelector('main [data-ui="ResultTime"] [data-ui="TimerDigits"]'), null, { timeout: LONG });
  const [solve, ...more] = await saved(page);
  assert.equal(more.length, 0, `${what}: one solve is saved`);
  assert.equal(solve.timer, 'cube', `${what}: timed by the cube`);
  assert.ok(solve.inspectionMs! > from && solve.inspectionMs! <= to, `${what}: an inspection of ${solve.inspectionMs} ms`);
  assert.equal(solve.penalty, penalty, `${what}: ${solve.inspectionMs} ms of inspection`);
  await page.context().close();
}

async function waysOut(browser: Browser, inspection: boolean) {
  const what = `${browser.browserType().name()}, before the first turn, inspection ${inspection ? 'on' : 'off'}`;
  const waiting = inspection ? 'inspection' : 'armed';
  const page = await open(browser, '/solve/cfop', { inspection });
  await scrambled(page);
  for (const press of [() => page.keyboard.press('Space'), () => page.keyboard.press('Escape'), () => page.locator(`${FRAME} [data-ui="TimerRing"]`).click()]) await press();
  await saysTurn(page, what, waiting);
  assert.deepEqual((await seen(page)).filter((frame) => !/^(rest|inspection|armed):/.test(frame)), [], `${what}: Space, Escape and a press start and end nothing`);
  await page.locator('header a[data-nav="back"]').filter({ visible: true }).first().click();
  await page.waitForURL(`${BASE}/`, { timeout: LONG });
  await page.locator(FRAME).waitFor({ state: 'detached', timeout: LONG });
  assert.deepEqual(await saved(page), [], `${what}: leaving saves nothing`);
  await page.context().close();
}

/** Everything the ring can say, put where it says it, in every language's own font. */
async function inside(browser: Browser, size: { width: number; height: number; ring?: string }) {
  const page = await open(browser, '/solve/cfop', {}, size);
  await scrambleComes(page);
  await page.locator(`${LINE} [data-ui="TimerRing.next"]`).waitFor({ timeout: LONG });
  // A ring of a drill's, as those are for developers' accounts.
  if (size.ring) await page.locator(FRAME).evaluate((frame, ring) => (frame as HTMLElement).style.setProperty('--to-width', ring), size.ring);
  const keys = (Object.keys(words) as (keyof typeof words)[]).filter((key) => /^timer\.(inspect|hold|release|scramble|setup|turn)(\.key)?$/.test(key));
  assert.equal(keys.length, 8, 'what the ring says: the action by hand (a finger, a key), let go, the scramble, the setup, the turn');
  const said = LOCALES.flatMap((locale) => keys.map((key) => ({ locale, key, text: messages[locale][key] })));
  const wrong = await page.evaluate(({ LINE, said }) => {
    const next = document.querySelector<HTMLElement>(`${LINE} [data-ui="TimerRing.next"]`)!;
    const ring = next.closest('[data-ui="TimerRing"]')!.getBoundingClientRect();
    const middle = { x: ring.x + ring.width / 2, y: ring.y + ring.height / 2 };
    return said.flatMap(({ locale, key, text }) => {
      document.documentElement.lang = locale;
      next.textContent = text;
      const range = document.createRange();
      range.selectNodeContents(next);
      const boxes = [...range.getClientRects()];
      const lines = new Set(boxes.map((box) => Math.round(box.top))).size;
      // The letters' own height, not the line's: a corner of the box is empty.
      const far = Math.max(...boxes.flatMap((box) => [box.left, box.right].map((x) => Math.hypot(x - middle.x, box.bottom - 3 - middle.y))));
      return lines > 2 || far > ring.width / 2 - 6 ? [`${locale} ${key} "${text}": ${lines} lines, ${Math.round(far)} of ${Math.round(ring.width / 2)} px from the middle`] : [];
    });
  }, { LINE, said });
  assert.deepEqual(wrong, [], `${browser.browserType().name()}, ${size.width} x ${size.height}${size.ring ? `, a ring of ${size.ring}` : ''}: outside the ring or on more than two lines`);
  await page.context().close();
}

const failures: string[] = [];
let done = 0;
for (const type of [chromium, webkit]) {
  if (only && type.name() !== only) continue;
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  const runs: (() => Promise<void>)[] = [
    // The longest first: they wait out an inspection.
    () => overTime(browser, 'DNF', 'dnf', 17_000, 25_000),
    () => overTime(browser, '+2', 'plus2', 15_000, 17_000),
    ...['cfop', 'cross', 'f2l', 'll'].flatMap((mode) => [true, false].map((inspection) => () => solveStarts(browser, mode, inspection))),
    ...['/pll/T', '/f2l/F2L-1'].flatMap((path) => [true, false].map((setup) => () => practiceStarts(browser, path, setup))),
    () => waysOut(browser, true),
    () => waysOut(browser, false),
    ...[{ width: 320, height: 568 }, { width: 360, height: 672 }, { width: 568, height: 320 }, { width: 1280, height: 720 }, { width: 320, height: 568, ring: '8rem' }].map((size) => () => inside(browser, size)),
  ];
  await Promise.all([0, 1, 2].map(async () => {
    for (let run = runs.shift(); run; run = runs.shift()) {
      await run().then(() => { done++; }, (error: Error) => { failures.push(error.message); console.error(`FAILED ${error.message}`); });
    }
  }));
  await browser.close();
}
assert.equal(failures.length, 0, `${failures.length} failed`);
console.log(`ok: ${done} runs: the ring says how to start until the cube's first turn, DNF comes with it, and nothing it says leaves the ring in any language`);
