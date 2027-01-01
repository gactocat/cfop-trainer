// Run with Node 24, against the built app:
//   npm run build && npm start -- -p 3100
//   node --import ./scripts/register-src-alias.mjs scripts/verify-steady-cube-browser.mts [base URL] [--only chromium|webkit]
//
// The browser's bar goes as a phone's page is scrolled down and comes back as
// it is scrolled up. A solve's and a practice's 3D cube, and all that is round
// it, keep their size and place meanwhile, and the cube is not drawn again
// (docs/solve.md, While the browser's bar moves). A window really resized, or
// turned on its side, fits the cube anew.
//
// No browser here has such a bar, so the stylesheets' svh, dvh, lvh and safe
// areas are made lengths this script sets, as Safari was seen to do it on
// simulators (iOS 27.2: iPhone, iPhone Duo and iPad): dvh and the window's inner height
// follow the bar at each frame, while svh and the media queries stay at the
// height with the bar. On iPhone Duo's inner display the page then goes on
// under the status bar, which comes as a safe area at the top.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { rotationNeutral } from '@/lib/cube-rotation';
import { invertAlg } from '@/lib/invert-alg';
import { encodePracticeLink, linkSolution } from '@/lib/practice-link';
import { exampleCubeSolve } from '@/lib/practice-replay';
import { encodeSolveLink } from '@/lib/solve/solve-link';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { expectWorkingBrowser } from './browser-state.mts';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const BASE = (args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'http://localhost:3100').replace(/\/$/, '');

/** The window with the bar, how much taller it is without, how much of that is under the status bar, and the safe area at its foot. */
const SIZES = [
  { name: 'Safari on an iPhone', width: 390, height: 664, bar: 81, top: 0, bottom: 0 },
  { name: "iPhone Duo's outer display", width: 382, height: 580, bar: 38, top: 0, bottom: 0 },
  { name: "iPhone Duo's inner display", width: 669, height: 819, bar: 83, top: 33, bottom: 34 },
  { name: "iPhone Duo's inner display with one tab", width: 669, height: 867, bar: 35, top: 33, bottom: 34 },
  { name: 'an iPhone on its side', width: 750, height: 342, bar: 48, top: 0, bottom: 0 },
  { name: 'an iPad', width: 834, height: 1124, bar: 29, top: 0, bottom: 20 },
  { name: 'an iPad on its side', width: 1194, height: 764, bar: 29, top: 0, bottom: 20 },
] as const;
type Size = (typeof SIZES)[number];

const T_PERM = PRESET_ALGORITHMS.T[0];
const cube = exampleCubeSolve({ holding: 'yellow-blue', setup: invertAlg(rotationNeutral(T_PERM)), solution: T_PERM, recognitionMs: 820, pace: { move: 240, pauses: {} } })!;
const attempt = { practice: 'pll', caseId: 'T', solution: linkSolution(T_PERM), moveCount: 14 } as const;
// A cube's solve, and the same one as if timed by hand.
const folder = mkdtempSync(join(tmpdir(), 'steady-cube-'));
execFileSync(process.execPath, ['--import', './scripts/register-src-alias.mjs', 'scripts/seed-review-solves.mts', '--out', join(folder, 'solves.json')], { stdio: 'ignore' });
const solves = JSON.parse(readFileSync(join(folder, 'solves.json'), 'utf8')) as SolveRecord[];
rmSync(folder, { recursive: true, force: true });
const byCube = solves.find((s) => s.timer === 'cube' && !s.penalty)!;
const byHand = solves.find((s) => s.timer === 'hand' && !s.penalty)!;

const SCREENS = [
  { name: "a smart cube's solve", path: `/s?d=${encodeSolveLink(byCube)}` },
  { name: 'a solve timed by hand', path: `/s?d=${encodeSolveLink(byHand)}` },
  { name: "a smart cube's practice", path: `/s?d=${encodePracticeLink({ ...attempt, ms: cube.executionMs, recognitionMs: cube.recognitionMs, cube })}` },
  { name: 'a practice timed by hand', path: `/s?d=${encodePracticeLink({ ...attempt, ms: 4000, recognitionMs: null, cube: null })}` },
  { name: 'a scramble', path: '/solve/cfop' },
];

/** In the page: counts what WebGL draws, and sets the heights the stylesheets read. */
function inPage() {
  const w = window as unknown as { __drawn: number; __heights(small: number, now: number, large: number, top: number, bottom: number): void };
  w.__drawn = 0;
  for (const type of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) for (const name of ['drawArrays', 'drawElements'] as const) {
    const draw = type.prototype[name] as (...args: unknown[]) => void;
    (type.prototype as unknown as Record<string, unknown>)[name] = function (this: unknown, ...args: unknown[]) { w.__drawn++; return draw.apply(this, args); };
  }
  let inner = 0;
  Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => inner || document.documentElement.clientHeight });
  w.__heights = (small, now, large, top, bottom) => {
    const { style } = document.documentElement;
    style.setProperty('--bar-svh', `${small / 100}px`);
    style.setProperty('--bar-dvh', `${now / 100}px`);
    style.setProperty('--bar-lvh', `${large / 100}px`);
    // The page reaches under the status bar only with the last of the bar gone.
    style.setProperty('--bar-top', `${Math.max(0, top - (large - now))}px`);
    style.setProperty('--bar-bottom', `${bottom}px`);
    inner = now;
    window.dispatchEvent(new Event('resize'));
  };
}

/** A stylesheet whose viewport heights and safe areas are this script's: in values alone, as class names have such words too. */
const ownHeights = (css: string) => css.replace(/:[^;{}]*(?=[;}])/g, (value) => value.replace(/(\d*\.?\d+)(s|d|l)?vh\b/g, (_, n: string, kind = 'l') => `calc(${n}*var(--bar-${kind}vh,1vh))`)
  .replace(/env\(safe-area-inset-(top|bottom)(?:,[^()]*)?\)/g, 'var(--bar-$1,0px)'));

async function open(browser: Browser, path: string) {
  const context = await browser.newContext({ viewport: { width: SIZES[0].width, height: SIZES[0].height }, serviceWorkers: 'block', locale: 'en-US' });
  await context.route(/\.css(\?|$)/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: ownHeights(await response.text()) });
  });
  await context.addInitScript(inPage);
  const page = await context.newPage();
  await page.goto(`${BASE}${path}`);
  await page.locator('main [data-ui="SolveFrame"] twisty-player').first().waitFor();
  await page.waitForFunction(() => (window as unknown as { __drawn: number }).__drawn > 0);
  // A replay's cube hints at its first turn until it is stepped: after that, what is drawn is drawn for the bar.
  await page.keyboard.press('ArrowRight');
  await places(page, 60);
  return page;
}

const heights = (page: Page, { height, bar, top, bottom }: { height: number; bar: number; top: number; bottom: number }) => page.evaluate(([height, bar, top, bottom]) => (window as unknown as { __heights(small: number, now: number, large: number, top: number, bottom: number): void }).__heights(height, height, height + bar, top, bottom), [height, bar, top, bottom]);

/** The cube's sides and every part of the frame, each from the frame's top, once nothing has moved or been drawn for so many frames. */
const places = (page: Page, rest = 10) => page.evaluate(async (rest) => {
  const read = () => {
    const frame = document.querySelector('main [data-ui="SolveFrame"]')!;
    const box = (e: Element) => { const { left, top, width, height } = e.getBoundingClientRect(); return [left, top - frame.getBoundingClientRect().top, width, height].map((n) => Math.round(n * 10) / 10); };
    const parts = [frame, ...frame.querySelectorAll('[data-ui]')].filter((e) => e.getBoundingClientRect().width > 0);
    return { cube: box(frame.querySelector('twisty-player')!), parts: parts.map((e) => `${(e as HTMLElement).dataset.ui} ${box(e)}`) };
  };
  const drawn = () => (window as unknown as { __drawn: number }).__drawn;
  for (let same = 0, was = '', frames = 0; same < rest; frames++) {
    if (frames > 600) throw new Error('the page does not come to rest');
    await new Promise((done) => { requestAnimationFrame(done); });
    const now = JSON.stringify([read(), drawn()]);
    same = now === was ? same + 1 : 0;
    was = now;
  }
  return read();
}, rest);

/** The bar gone and back, a step each frame: how often the cube was drawn, and the cube's sizes seen. */
const moveBar = (page: Page, { height, bar, top, bottom }: Size) => page.evaluate(async ([height, bar, top, bottom]) => {
  const w = window as unknown as { __drawn: number; __heights(small: number, now: number, large: number, top: number, bottom: number): void };
  const before = w.__drawn;
  const sizes = new Set<number>();
  const frame = () => new Promise((done) => { requestAnimationFrame(done); });
  const at = async (now: number) => {
    w.__heights(height, now, height + bar, top, bottom);
    await frame();
    sizes.add(Math.round(document.querySelector('main [data-ui="SolveFrame"] twisty-player')!.getBoundingClientRect().width * 10) / 10);
  };
  for (let gone = 0; gone <= bar; gone += 4) await at(height + gone);
  for (let gone = bar; gone >= 0; gone -= 4) await at(height + gone);
  await at(height + bar);
  await frame();
  return { drawn: w.__drawn - before, sizes: [...sizes] };
}, [height, bar, top, bottom] as const);

async function steady(browser: Browser, { name, path }: (typeof SCREENS)[number]) {
  const page = await open(browser, path);
  const cubes: Record<string, number> = {};
  const wrong: string[] = [];
  for (const size of SIZES) {
    const what = `${browser.browserType().name()}, ${name}, ${size.name}`;
    await page.setViewportSize({ width: size.width, height: size.height });
    await heights(page, size);
    const first = await places(page);
    cubes[size.name] = first.cube[2];
    const moved = await moveBar(page, size);
    const last = await places(page);
    if (moved.sizes.length > 1 || moved.drawn > 0) wrong.push(`${what}: with the bar moving the cube is ${Math.min(...moved.sizes)} to ${Math.max(...moved.sizes)} px wide, and ${moved.drawn} times something was drawn`);
    const other = last.parts.filter((part, i) => part !== first.parts[i]);
    if (other.length > 0) wrong.push(`${what}: without the bar ${other.length} parts stand elsewhere (${other.slice(0, 3).join('; ')})`);
  }
  // The window really as tall as without the bar, and the first size again: each time as a page opened there has it.
  const [phone] = SIZES;
  await page.setViewportSize({ width: phone.width, height: phone.height + phone.bar });
  await heights(page, { ...phone, height: phone.height + phone.bar, bar: 0 });
  const taller = (await places(page)).cube[2];
  await page.setViewportSize({ width: phone.width, height: phone.height });
  await heights(page, { ...phone, bar: 0 });
  const again = (await places(page)).cube[2];
  if (again !== cubes[phone.name]) wrong.push(`${name}: back at the first size the cube is ${again} px wide, not ${cubes[phone.name]}`);
  if (taller < again || new Set(Object.values(cubes)).size < 3) wrong.push(`${name}: the cube does not follow the window: ${JSON.stringify({ ...cubes, taller })}`);
  await page.context().close();
  assert.equal(wrong.length, 0, wrong.join('\n  '));
  return `${browser.browserType().name()}, ${name}: ${Object.values(cubes).join(', ')} px, ${taller} in a window ${phone.bar} px taller than the first`;
}

const failures: string[] = [];
await Promise.all([chromium, webkit].filter((type) => !only || type.name() === only).map(async (type) => {
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  for (const screen of SCREENS) await steady(browser, screen).then((line) => console.log(line), (error: Error) => { failures.push(error.message); console.error(`FAILED ${error.message}`); });
  await browser.close();
}));
assert.equal(failures.length, 0, `${failures.length} failed`);
console.log("ok: the 3D cube and what is round it stay as they are while the browser's bar goes and comes, and nothing is drawn for it");
