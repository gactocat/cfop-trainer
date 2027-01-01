// Run with Node 24, against the built app:
//   npm run build && npm start -- -p 3100
//   node --import ./scripts/register-src-alias.mjs scripts/verify-browser-bar.mts [base URL] [--only chromium|webkit]
//
// The timer's cube keeps its size and its place as the browser's bar comes and goes
// (docs/solve.md, The round button), on the waiting screens and on results that
// scroll, a solve's and a practice's, in Chromium and WebKit: nor is its canvas given a
// size again, which would empty it. A window of another size fits it anew.
//
// Playwright's browsers have no such bar. What Safari on iOS 27 does as its bar goes
// was read in a simulator: `dvh`, innerHeight and a `resize` follow it frame by frame,
// while `svh` and a media query's height stay those of the window with the bar shown.
// So here the window stays, and every `dvh` of the styles is taken from a length of
// our own, moved as the bar moves it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { rotationNeutral } from '@/lib/cube-rotation';
import { invertAlg } from '@/lib/invert-alg';
import { practiceLink } from '@/lib/practice-link';
import { exampleCubeSolve } from '@/lib/practice-replay';
import { solveLink } from '@/lib/solve/solve-link';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { expectWorkingBrowser } from './browser-state.mts';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const BASE = (args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'http://localhost:3100').replace(/\/$/, '');
/** The window with the bar shown, how much higher it is without, and a window of another size. */
const SIZES = [
  { width: 390, height: 664, bar: 81, other: { width: 360, height: 672 } },
  { width: 669, height: 870, bar: 81, other: { width: 951, height: 669 } },
  { width: 951, height: 588, bar: 81, other: { width: 669, height: 870 } },
];

const tmp = mkdtempSync(join(tmpdir(), 'browser-bar-'));
execFileSync(process.execPath, ['--import', './scripts/register-src-alias.mjs', 'scripts/seed-review-solves.mts', '--out', join(tmp, 'solves.json')], { stdio: 'ignore' });
const solve = (JSON.parse(readFileSync(join(tmp, 'solves.json'), 'utf8')) as SolveRecord[]).find((s) => s.timer === 'cube' && s.event === 'cfop' && !s.penalty)!;
rmSync(tmp, { recursive: true, force: true });
const solution = PRESET_ALGORITHMS.T[0];
const attempt = {
  practice: 'pll' as const, caseId: 'T', solution, ms: 2_400, recognitionMs: 820, moveCount: solution.split(' ').length,
  cube: exampleCubeSolve({ holding: 'yellow-blue', setup: invertAlg(rotationNeutral(solution)), solution, recognitionMs: 820, pace: { move: 140, pauses: {} } })!,
};
const SCREENS = [
  { name: 'a solve waiting', url: `${BASE}/solve/cfop`, scrolls: false },
  { name: 'a practice waiting', url: `${BASE}/pll/random`, scrolls: false },
  { name: "a solve's result", url: solveLink(solve, BASE)!, scrolls: true },
  { name: "a practice's result", url: practiceLink(attempt, BASE)!, scrolls: true },
];

declare global { interface Window { sized: number; innerAs: number } }

/** In the page: how often a canvas is given a size counted, and a window's height of our own. */
function inPage() {
  window.sized = 0;
  for (const side of ['width', 'height']) {
    const canvas = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, side)!;
    Object.defineProperty(HTMLCanvasElement.prototype, side, { ...canvas, set(value) { window.sized++; canvas.set!.call(this, value); } });
  }
  window.innerAs = 0;
  const own = Object.getOwnPropertyDescriptor(window, 'innerHeight')!;
  Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => window.innerAs || own.get!.call(window) });
}

const setBar = (page: Page, height: number) => page.evaluate(async (height) => {
  document.documentElement.style.setProperty('--bar-window', `${height}px`);
  window.innerAs = height;
  window.dispatchEvent(new Event('resize'));
  await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done))); });
}, height);

/** The cube's place in its frame and its canvas' size. */
const cube = (page: Page) => page.evaluate(() => {
  const frame = [...document.querySelectorAll('[data-ui="SolveFrame"]')].find((e) => e.getClientRects().length)!.getBoundingClientRect();
  const player = [...document.querySelectorAll('[data-ui="ResultCube"] twisty-player')].find((e) => e.getClientRects().length)!;
  const box = player.getBoundingClientRect();
  const find = (root: ParentNode): HTMLCanvasElement | null => {
    for (const e of root.querySelectorAll('*')) {
      if (e instanceof HTMLCanvasElement) return e;
      const inside = e.shadowRoot && find(e.shadowRoot);
      if (inside) return inside;
    }
    return null;
  };
  const canvas = player.shadowRoot && find(player.shadowRoot);
  return { at: [box.left - frame.left, box.top - frame.top, box.width, box.height].map((n) => Math.round(n * 10) / 10).join(), canvas: canvas && `${canvas.width}x${canvas.height}`, sized: window.sized, room: document.documentElement.scrollHeight - innerHeight };
});
/** Once it is the same for a while: drawn, and no longer moved by what comes late. */
async function settled(page: Page) {
  let [was, now] = ['', await cube(page)];
  for (let i = 0; i < 40 && was !== JSON.stringify(now); i++) {
    was = JSON.stringify(now);
    await page.waitForTimeout(400);
    now = await cube(page);
  }
  return now;
}

let checks = 0;
const failures: string[] = [];
function check(good: boolean, what: string) {
  checks++;
  if (!good) { failures.push(what); console.error(`FAILED ${what}`); }
}

async function run(browser: Browser, engine: string, size: typeof SIZES[number], screen: typeof SCREENS[number]) {
  const where = `${engine}, ${size.width}x${size.height}, ${screen.name}`;
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 2, hasTouch: true, serviceWorkers: 'block' });
  try {
    await context.addInitScript(inPage);
    let taken = 0;
    await context.route(/\.css(\?|$)/, async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(/(\d*\.?\d+)dvh/g, (_, n: string) => { taken++; return `calc(var(--bar-window, 100vh) * ${Number(n) / 100})`; });
      await route.fulfill({ response, body });
    });
    const page = await context.newPage();
    await page.goto(screen.url);
    await page.locator('[data-ui="ResultCube"] twisty-player').first().waitFor({ timeout: 20_000 });
    await setBar(page, size.height);
    assert.ok(taken > 0, `${where}: no dvh in the styles, so this check would see nothing`);
    const before = await settled(page);
    if (screen.scrolls) check(before.room > 0, `${where}: does not scroll (${before.room} px)`);
    for (const share of [0.3, 0.7, 1, 0.4, 0]) {
      await setBar(page, Math.round(size.height + share * size.bar));
      const now = await cube(page);
      check(now.at === before.at, `${where}: the cube is at ${now.at}, not ${before.at}, with ${share} of the bar gone`);
      check(now.canvas === before.canvas, `${where}: its canvas is ${now.canvas}, not ${before.canvas}`);
    }
    await page.waitForTimeout(300);
    const after = await cube(page);
    check(after.sized === before.sized, `${where}: a canvas was given a size ${after.sized - before.sized} times for the bar`);
    await page.setViewportSize(size.other);
    await setBar(page, size.other.height);
    const other = await settled(page);
    check(other.at !== before.at, `${where}: as it was in a window of ${size.other.width}x${size.other.height}`);
  } finally {
    await context.close();
  }
}

for (const [engine, type] of [['chromium', chromium], ['webkit', webkit]] as const) {
  if (only && only !== engine) continue;
  const browser = await type.launch(engine === 'chromium' ? { args: ['--enable-gpu', '--use-angle=metal'].slice(0, process.platform === 'darwin' ? 2 : 0) } : {});
  try {
    await expectWorkingBrowser(browser);
    for (const size of SIZES) await Promise.all(SCREENS.map((screen) => run(browser, engine, size, screen)));
  } finally {
    await browser.close();
  }
}
assert.equal(failures.length, 0, `${failures.length} failed`);
console.log(`the cube and the browser's bar: ok (${checks} checks)`);
