// Run with Node 24, against a running app (npm run build && npm start):
// npx playwright install chromium webkit   # once
// node --import ./scripts/register-src-alias.mjs scripts/verify-replay-seek.mts [base URL, default http://localhost:3000] [--browser=chromium|webkit] [--shots=<folder>]
//
// A replay's timeline pressed and dragged (hooks/useReplaySeek.ts), on a
// shared solve's page and a shared practice attempt's (with a smart cube and
// without), at window sizes where the result is zoomed (--solve-zoom) and not:
// - a click, a tap, a mouse's drag and a finger's put the knob under the
//   pointer, the clock at the time there and the cube as it was then, at the
//   line's ends, inside each stage and where two meet, and outside the line
//   while it is held;
// - paused it stays there, playing it plays on from there, and the step,
//   stage and play buttons go on from there;
// - a finger going down the page scrolls it and leaves the replay alone, and
//   one along the line, then down, does not scroll;
// - the keys move the slider; and all of it with WebGL refused and Reduce Motion.
// A finger's drag is real touch input in Chromium (its own gestures decide
// what scrolls); Playwright has only a tap for WebKit, whose drags are
// pointer events made here, so scrolling is not checked there.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KTransformation } from 'cubing/kpuzzle';
import { cube3x3x3 } from 'cubing/puzzles';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { invertAlg } from '@/lib/invert-alg';
import { rotationNeutral } from '@/lib/cube-rotation';
import { encodePracticeLink, linkSolution, type SharedAttempt } from '@/lib/practice-link';
import { exampleCubeSolve, practiceReplay } from '@/lib/practice-replay';
import { runScale } from '@/lib/practice-runs';
import { SEEK_END_PX, stepAtTime } from '@/lib/replay-seek';
import { cubingTransformationData } from '@/lib/smart-cube/guide-cube';
import { frameRotation } from '@/lib/smart-cube/holding';
import { recordReplay, type StagePoint } from '@/lib/solve/mode-record';
import { decodeSolveLink, encodeSolveLink } from '@/lib/solve/solve-link';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { expectWorkingBrowser } from './browser-state.mts';

const option = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const BASE = (process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const SHOTS = option('shots');
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

// --- What is replayed

/** A replay as its page shows it: when each step was reached, the cube at each, and where its stages begin. */
interface Shown { name: string; path: string; line: string; knob: string; play: string; times: number[]; points: readonly StagePoint[]; stages: number[] }

const tmp = mkdtempSync(join(tmpdir(), 'replay-seek-'));
execFileSync(process.execPath, ['--import', './scripts/register-src-alias.mjs', 'scripts/seed-review-solves.mts', '--out', join(tmp, 'solves.json')], { stdio: 'ignore' });
const solves = JSON.parse(readFileSync(join(tmp, 'solves.json'), 'utf8')) as SolveRecord[];
rmSync(tmp, { recursive: true, force: true });
const solveData = encodeSolveLink(solves.find((s) => s.timer === 'cube' && !s.penalty)!)!;
// As the page reads it: a link's times are to the hundredth.
const replay = recordReplay(decodeSolveLink(solveData)!)!;
const solveTimes = [0, ...replay.moves.map((m) => m.t)];
const SOLVE: Shown = {
  name: 'solve', path: `/s?d=${solveData}`, line: '[data-ui="ReplayControls.timeline"]', knob: '[data-ui="ReplayControls.knob"]', play: '[data-ui="ReplayControls.play"]',
  times: solveTimes, points: replay.points, stages: replay.stages.filter((s) => s.to > s.from).map((s) => s.from),
};

const T_PERM = PRESET_ALGORITHMS.T[0];
function attempt(name: string, timed: boolean): Shown {
  const cube = exampleCubeSolve({
    holding: 'yellow-blue', setup: invertAlg(rotationNeutral(T_PERM)), solution: T_PERM, recognitionMs: 820, pace: { move: 240, pauses: { 4: 700, 9: 500 } },
  })!;
  const shared: SharedAttempt = {
    practice: 'pll', caseId: 'T', solution: linkSolution(T_PERM), ms: timed ? cube.executionMs : 4000, recognitionMs: timed ? cube.recognitionMs : null, moveCount: 14,
    cube: timed ? cube : null,
  };
  const read = practiceReplay({ holding: 'yellow-blue', solution: shared.solution, seconds: shared.ms / 1000, recognitionMs: shared.recognitionMs, cube: timed ? cube : null })!;
  return {
    name, path: `/s?d=${encodePracticeLink(shared)!}`, line: '[data-ui="PracticeResult.timeline"]', knob: '[data-ui="PracticeResult.knob"]', play: '[data-ui="PracticeResult.play"]',
    times: [timed ? runScale(read.moves).start : 0, ...read.moves.map((m) => m.t)], points: read.points, stages: [],
  };
}
const TIMED = attempt('practice with a cube', true);
const UNTIMED = attempt('practice by hand', false);

const kpuzzle = await cube3x3x3.kpuzzle();
/** A step's cube as cubing.js has it, held as shown (centres by where they are). */
function patternOf({ state, frame }: StagePoint): string {
  const data = kpuzzle.defaultPattern().applyTransformation(new KTransformation(kpuzzle, cubingTransformationData(state)).applyAlg(frameRotation(frame))).patternData;
  return JSON.stringify([data.CORNERS.pieces, data.CORNERS.orientation, data.EDGES.pieces, data.EDGES.orientation, data.CENTERS.pieces]);
}

// --- Reading a page

interface Box { left: number; top: number; width: number; height: number }
/** After the page has drawn what it was last told (a press seeks at once, a move within a frame). */
const drawn = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done)))));
const boxOf = (page: Page, shown: Shown) => page.locator(shown.line).evaluate((e): Box => { const { left, top, width, height } = e.getBoundingClientRect(); return { left, top, width, height }; });
const read = (page: Page, shown: Shown) => page.evaluate(([line, knob]) => {
  const slider = document.querySelector(`${line}[role="slider"], ${line} [role="slider"]`)!;
  const box = document.querySelector(knob)!.getBoundingClientRect();
  const text = slider.getAttribute('aria-valuetext')!;
  const [, at, , step] = text.match(/^([\d:.]+) \/ ([\d:.]+), (\d+)\//)!;
  const digits = [...document.querySelectorAll('[data-ui="ReplayClock"] [data-ui="TimerDigits"]')].find((e) => !e.closest('.invisible'))!.textContent!;
  const seconds = (t: string) => t.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
  return { knob: box.left + box.width / 2, ms: seconds(at) * 1000, clock: seconds(digits) * 1000, step: Number(step), scroll: window.scrollY - ((window as unknown as { __from?: number }).__from ?? 0) };
}, [shown.line, shown.knob]);
const selected = (page: Page) => page.evaluate(() => getSelection()!.toString());
/** The cube on screen, once the turn that led there has played. */
async function checkCube(page: Page, shown: Shown, step: number, where: string) {
  const want = patternOf(shown.points[step]);
  let got = '';
  for (let i = 0; i < 60 && got !== want; i++) {
    if (i) await page.waitForTimeout(50);
    got = await page.evaluate(async () => {
      const player = document.querySelector('[data-ui="VirtualCube"] twisty-player:not([data-ui="CaseFigure"] *)') as unknown as { experimentalModel: { currentPattern: { get(): Promise<{ patternData: Record<string, { pieces: number[]; orientation: number[] }> }> } } };
      const d = (await player.experimentalModel.currentPattern.get()).patternData;
      return JSON.stringify([d.CORNERS.pieces, d.CORNERS.orientation, d.EDGES.pieces, d.EDGES.orientation, d.CENTERS.pieces]);
    });
  }
  assert.equal(got, want, `${where}: the cube is not the one after move ${step}`);
}

const worst: Record<string, number> = {};
/** The knob is under `x` (held inside the line), and the clock, the slider and the step are that time's; let go at the start, the clock is the time recorded. */
async function checkAt(page: Page, shown: Shown, box: Box, x: number, how: string, where: string) {
  const now = await read(page, shown);
  const inside = Math.min(box.width, Math.max(0, x - box.left));
  const nearEnd = inside <= SEEK_END_PX ? 0 : inside >= box.width - SEEK_END_PX ? box.width : inside;
  const off = Math.abs(now.knob - box.left - inside);
  worst[how] = Math.max(worst[how] ?? 0, nearEnd === inside ? off : 0);
  const [first, end] = [shown.times[0], shown.times.at(-1)!];
  assert.ok(Math.abs(now.knob - box.left - nearEnd) <= 1.5, `${where}: the knob is at ${(now.knob - box.left).toFixed(1)}, not ${nearEnd.toFixed(1)} of ${box.width.toFixed(0)} px`);
  const ms = first + (nearEnd / box.width) * (end - first);
  const pixel = (end - first) / box.width;
  assert.ok(Math.abs(now.ms - Math.max(0, ms)) <= pixel + 2, `${where}: at ${now.ms} ms, not ${ms.toFixed(0)}`);
  const clock = nearEnd === 0 && (how === 'click' || how === 'tap') ? end : Math.max(0, ms);
  assert.ok(Math.abs(now.clock - clock) <= pixel + 2, `${where}: the clock reads ${now.clock} ms, not ${clock.toFixed(0)}`);
  const steps = [ms - pixel, ms, ms + pixel].map((at) => stepAtTime(shown.times, nearEnd === 0 ? first : nearEnd === box.width ? end : at));
  assert.ok(steps.includes(now.step), `${where}: at move ${now.step}, not ${steps[1]}`);
  return now;
}

// --- Fingers

type Touch = { down: (x: number, y: number) => Promise<void>; move: (x: number, y: number) => Promise<void>; up: () => Promise<void> };
/** Chromium's own touch input; in WebKit, a touch's pointer events made on the element. */
async function finger(page: Page, engine: string): Promise<Touch> {
  if (engine === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points }).then(() => {});
    return { down: (x, y) => send('touchStart', [{ x, y }]), move: (x, y) => send('touchMove', [{ x, y }]), up: () => send('touchEnd', []) };
  }
  let at = { x: 0, y: 0 };
  // Every one on what the finger landed on, as a touch's are.
  const send = (type: string, x: number, y: number) => page.evaluate(([type, x, y]) => {
    const w = window as unknown as { __landed: Element };
    if (type === 'pointerdown') w.__landed = document.elementFromPoint(x as number, y as number)!;
    w.__landed.dispatchEvent(new PointerEvent(type as string, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: type === 'pointermove' ? -1 : 0, clientX: x as number, clientY: y as number }));
  }, [type, x, y] as const);
  return {
    down: (x, y) => { at = { x, y }; return send('pointerdown', x, y); },
    move: (x, y) => { at = { x, y }; return send('pointermove', x, y); },
    up: () => send('pointerup', at.x, at.y),
  };
}

// --- The screens

const SIZES = [
  { name: '2526x1514', viewport: { width: 2526, height: 1514 }, deviceScaleFactor: 0.9, colorScheme: 'dark', locale: 'ja-JP' },
  { name: '1380x969', viewport: { width: 1380, height: 969 }, deviceScaleFactor: 1, colorScheme: 'light', locale: 'en-US' },
  { name: '669x951', viewport: { width: 669, height: 951 }, deviceScaleFactor: 1, colorScheme: 'light', locale: 'en-US' },
  { name: '390x844', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'light', locale: 'en-US' },
] as const;
type Size = (typeof SIZES)[number];
type Way = 'webgl' | 'refused' | 'reduced';

async function open(browser: Browser, size: Size, shown: Shown, way: Way = 'webgl') {
  const { viewport, deviceScaleFactor, colorScheme, locale } = size;
  const context = await browser.newContext({ viewport, deviceScaleFactor, colorScheme, locale, hasTouch: true, serviceWorkers: 'block', reducedMotion: way === 'reduced' ? 'reduce' : 'no-preference' });
  if (way === 'refused') {
    await context.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...more: unknown[]) { return /webgl/.test(type) ? null : get.call(this, type as '2d', ...more as []); } as typeof get;
    });
  }
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => { if (!/Transition was|WebGL/i.test(error.message)) errors.push(error.message); });
  await page.goto(BASE + shown.path, { waitUntil: 'load' });
  // WebKit's scrollbar on a Mac takes the presses over a phone-wide window's last 16 px, where the line ends.
  await page.addStyleTag({ content: '::-webkit-scrollbar { display: none }' });
  await page.locator('[data-ui="VirtualCube"] twisty-player').first().waitFor({ state: 'attached' });
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  await page.waitForTimeout(400);
  // Where the time and the buttons come first in a low window, its replay is under the window's foot: seen first, as a finger would.
  await page.locator(shown.line).evaluate((line) => {
    const under = line.closest('.tc-replay')!.getBoundingClientRect().bottom + 16 - innerHeight;
    if (under > 0) window.scrollBy(0, under);
    (window as unknown as { __from: number }).__from = window.scrollY;
  });
  return { context, page, errors };
}

async function checkSeeking(browser: Browser, engine: string, size: Size, shown: Shown, way: Way = 'webgl') {
  const where = `${engine} ${size.name} ${shown.name}${way === 'webgl' ? '' : ` ${way}`}`;
  const { context, page, errors } = await open(browser, size, shown, way);
  const { times } = shown;
  const [first, end, last] = [times[0], times.at(-1)!, times.length - 1];
  const box = await boxOf(page, shown);
  assert.ok(box.height >= 24, `${where}: the line is ${box.height} px high`);
  // Over the bar itself, clear of the names and the moves written over it.
  const y = box.top + box.height * (shown === SOLVE ? 0.66 : shown === TIMED ? 0.85 : 0.5);
  const x = (share: number) => box.left + share * box.width;
  const shareOf = (ms: number) => (ms - first) / (end - first);
  const key = shown === SOLVE ? 'solve' : 'practice';
  const press = async (share: number, how: string) => {
    await page.mouse.click(x(share), y);
    await drawn(page);
    return checkAt(page, shown, box, x(share), 'click', `${where}: ${how}`);
  };

  // A click: the ends, inside each stage (or stretch) and where two meet.
  const heads = shown.stages.length ? shown.stages.map((s) => shareOf(times[s])) : [0, 0.2, 0.4, 0.6, 0.8];
  for (const [i, from] of heads.entries()) {
    const to = heads[i + 1] ?? 1;
    await press((from + to) / 2, `a click in stretch ${i + 1}`);
    if (i > 0) await press(from, `a click where stretch ${i + 1} begins`);
  }
  for (const share of [0, 0.004, 0.996, 0.9999]) await press(share, `a click at ${share}`);
  // The names' row, or the pace's area, presses as the bar does.
  await page.mouse.click(x(0.31), box.top + box.height * 0.45);
  await drawn(page);
  await checkAt(page, shown, box, x(0.31), 'click', `${where}: a click over the bar`);

  // Drags: the mouse, then a finger; both ways, off the line and past its ends.
  const touch = await finger(page, engine);
  const route = [0.3, 0.42, 0.55, 0.71, 0.64, 0.5, 0.18, -0.1, 0.25, 0.9, 1.1, 0.47];
  for (const how of ['mouse drag', 'touch drag'] as const) {
    if (how === 'mouse drag') {
      await page.mouse.move(x(0.2), y);
      await page.mouse.down();
    } else await touch.down(x(0.2), y);
    for (const [i, share] of route.entries()) {
      // Off the line, up or down, from the second place on.
      const off = i < 1 ? 0 : i % 2 ? 60 : -40;
      const to = Math.min(size.viewport.width - 1, Math.max(0, x(share)));
      if (how === 'mouse drag') await page.mouse.move(to, y + off, { steps: 2 });
      else await touch.move(to, y + off);
      await drawn(page);
      const now = await checkAt(page, shown, box, to, how, `${where}: a ${how} at ${share}`);
      assert.equal(now.scroll, 0, `${where}: a ${how} scrolled the page`);
    }
    if (how === 'mouse drag') {
      assert.equal(await selected(page), '', `${where}: a drag selected text`);
      await page.mouse.up();
    }
    else await touch.up();
    await drawn(page);
    const let1 = await checkAt(page, shown, box, x(0.47), how, `${where}: a ${how} let go`);
    if (SHOTS && way === 'webgl') await page.screenshot({ path: `${SHOTS}/${engine}-${size.name}-${key}-${shown === UNTIMED ? 'by-hand-' : ''}${how.split(' ')[0]}.png` });
    await checkCube(page, shown, let1.step, `${where}: a ${how} let go`);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('role') ?? null), null, `${where}: a ${how} gave the slider the keyboard's focus`);
    // Paused, it stays.
    await page.waitForTimeout(250);
    assert.equal((await read(page, shown)).ms, let1.ms, `${where}: moved after a ${how}`);
  }

  // A tap.
  for (const share of [0.12, 0.77]) {
    await page.touchscreen.tap(x(share), y);
    await drawn(page);
    await checkAt(page, shown, box, x(share), 'tap', `${where}: a tap at ${share}`);
  }

  // From end to end and back as fast as moves come: the step changes no more than once a frame.
  await page.evaluate((line) => {
    const w = window as unknown as { __seen: number; __most: number };
    w.__seen = 0;
    w.__most = 0;
    const slider = document.querySelector(`${line}[role="slider"], ${line} [role="slider"]`)!;
    new MutationObserver(() => { w.__seen++; w.__most = Math.max(w.__most, w.__seen); }).observe(slider, { attributes: true, attributeFilter: ['aria-valuenow'] });
    const frame = () => { w.__seen = 0; requestAnimationFrame(frame); };
    requestAnimationFrame(frame);
  }, shown.line);
  await page.mouse.move(x(0.01), y);
  await page.mouse.down();
  await Promise.all(Array.from({ length: 60 }, (_, i) => page.mouse.move(x(Math.abs(Math.sin(i))), y)));
  await page.mouse.move(x(0.63), y);
  await page.mouse.up();
  await drawn(page);
  const fast = await checkAt(page, shown, box, x(0.63), 'mouse drag', `${where}: after a fast drag`);
  await checkCube(page, shown, fast.step, `${where}: after a fast drag`);
  assert.ok(await page.evaluate(() => (window as unknown as { __most: number }).__most) <= 2, `${where}: drawn more than once a frame`);

  // The buttons and the keys go on from there.
  await page.keyboard.press('ArrowRight');
  await drawn(page);
  let now = await read(page, shown);
  assert.equal(now.step, fast.step + 1, `${where}: a move on`);
  assert.ok(Math.abs(now.ms - times[now.step]) < 2, `${where}: a move on is at the move's time`);
  await checkCube(page, shown, now.step, `${where}: a move on`);
  if (shown === SOLVE) {
    // Between a stage's head and its first move, back goes to that head; from there, to the one before's.
    const head = shown.stages[3];
    await press(shareOf((times[head] + times[head + 1]) / 2), 'between a stage and its first move');
    const stage = page.locator('[data-ui="ReplayControls.stage"]');
    await stage.first().click();
    await drawn(page);
    now = await read(page, shown);
    assert.ok(now.step === head && Math.abs(now.ms - times[head]) < 2, `${where}: back to the stage's head`);
    await stage.first().click();
    await drawn(page);
    assert.equal((await read(page, shown)).step, shown.stages[2], `${where}: back a stage`);
    await stage.last().click();
    await drawn(page);
    assert.equal((await read(page, shown)).step, head, `${where}: on a stage`);
  }

  // The slider's keys.
  await page.locator(`${shown.line}[role="slider"], ${shown.line} [role="slider"]`).focus();
  for (const [name, want] of [['Home', 0], ['ArrowRight', 1], ['ArrowUp', 2], ['ArrowDown', 1], ['ArrowLeft', 0], ['End', last]] as const) {
    await page.keyboard.press(name);
    await drawn(page);
    assert.equal((await read(page, shown)).step, want, `${where}: ${name} on the slider`);
  }

  // Playing: held, it waits; let go, it plays on from there.
  await press(0.05, 'before playing');
  await page.locator(shown.play).click();
  await page.waitForTimeout(300);
  await page.mouse.move(x(0.2), y);
  await page.mouse.down();
  await page.mouse.move(x(0.4), y, { steps: 4 });
  await drawn(page);
  const heldAt = await checkAt(page, shown, box, x(0.4), 'mouse drag', `${where}: held while playing`);
  await page.waitForTimeout(250);
  assert.equal((await read(page, shown)).clock, heldAt.clock, `${where}: runs while it is held`);
  const clocks = page.evaluate(() => new Promise<{ first: number; ms: number; frame: number }>((done) => {
    const clock = () => Number([...document.querySelectorAll('[data-ui="ReplayClock"] [data-ui="TimerDigits"]')].find((e) => !e.closest('.invisible'))!.textContent) * 1000;
    window.addEventListener('pointerup', () => {
      const from = performance.now();
      let first = NaN;
      let frame = 0;
      let before = from;
      const look = () => {
        const now = performance.now();
        frame = Math.max(frame, now - before);
        before = now;
        if (Number.isNaN(first)) first = clock();
        if (now - from < 500) return requestAnimationFrame(look);
        done({ first, ms: clock() - (now - from), frame });
      };
      requestAnimationFrame(look);
    }, { once: true });
  }));
  await page.evaluate(() => {});
  await page.mouse.up();
  const ran = await clocks;
  // The clock is drawn a frame at a time, so it reads up to two frames late: long ones on a busy machine.
  const late = 60 + 2 * ran.frame;
  assert.ok(ran.first >= heldAt.clock - 1 && ran.first < heldAt.clock + late, `${where}: let go while playing, the clock read ${ran.first}, not ${heldAt.clock}`);
  assert.ok(ran.ms > heldAt.clock - late && ran.ms < heldAt.clock + 60, `${where}: it does not play on from where it was let go (${ran.ms.toFixed(0)}, not ${heldAt.clock}; frames to ${ran.frame.toFixed(0)} ms)`);
  // To its end by a drag: it stops there.
  await page.mouse.click(x(0.999), y);
  await drawn(page);
  now = await read(page, shown);
  assert.equal(now.step, last, `${where}: at the end`);
  await checkCube(page, shown, last, `${where}: at the end`);

  assert.deepEqual(errors, [], `${where}: errors`);
  await context.close();
}

/** A finger down the page from the line scrolls it and leaves the replay; one that began along the line keeps it. Chromium's own touch gestures. */
async function checkScrolling(browser: Browser, shown: Shown) {
  const size = SIZES[3];
  const where = `chromium ${size.name} ${shown.name}: scrolling`;
  const { context, page } = await open(browser, size, shown);
  await page.evaluate(() => { document.body.style.paddingBottom = '1200px'; });
  const box = await boxOf(page, shown);
  const y = box.top + box.height * (shown === SOLVE ? 0.66 : shown === TIMED ? 0.85 : 0.5);
  const x = (share: number) => box.left + share * box.width;
  const touch = await finger(page, 'chromium');
  await touch.down(x(0.2), y);
  for (let i = 1; i <= 8; i++) { await touch.move(x(0.2 + i * 0.03), y); await page.waitForTimeout(16); }
  for (let i = 1; i <= 12; i++) { await touch.move(x(0.44 + i * 0.01), y - i * 14); await page.waitForTimeout(16); }
  await drawn(page);
  const along = await checkAt(page, shown, box, x(0.56), 'touch drag', `${where}: along, then up`);
  assert.equal(along.scroll, 0, `${where}: a drag along the line, then up, scrolled the page`);
  await touch.up();
  await page.mouse.click(x(0.3), y);
  await drawn(page);
  const before = await read(page, shown);
  for (const rest of [0, 260]) {
    // Any glide after the finger before has ended.
    await page.waitForTimeout(rest ? 700 : 100);
    await page.evaluate(() => window.scrollTo(0, (window as unknown as { __from: number }).__from));
    await page.waitForTimeout(100);
    await touch.down(x(0.7), y);
    await page.waitForTimeout(rest);
    for (let i = 1; i <= 12; i++) { await touch.move(x(0.7) + i / 3, y - i * 14); await page.waitForTimeout(16); }
    await touch.up();
    await page.waitForTimeout(200);
    const after = await read(page, shown);
    assert.ok(after.scroll > 60, `${where}: a finger up the page scrolled it ${after.scroll} px${rest ? ' (after a rest)' : ''}`);
    assert.deepEqual([after.step, after.ms], [before.step, before.ms], `${where}: a finger up the page moved the replay${rest ? ' (after a rest)' : ''}`);
  }
  await context.close();
}

/** A move written over a practice's band is still a button of its own, and a drag from it seeks. */
async function checkMoves(browser: Browser, engine: string) {
  const { context, page } = await open(browser, SIZES[0], TIMED);
  const where = `${engine} ${SIZES[0].name} a move's button`;
  const box = await boxOf(page, TIMED);
  const button = page.locator(`${TIMED.line} button`).nth(5);
  await button.click();
  await drawn(page);
  assert.equal((await read(page, TIMED)).step, 6, `${where}: pressed`);
  const at = (await button.boundingBox())!;
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.left + 0.8 * box.width, at.y + at.height / 2, { steps: 4 });
  assert.equal(await selected(page), '', `${where}: a drag selected text`);
  await page.mouse.up();
  await drawn(page);
  await checkAt(page, TIMED, box, box.left + 0.8 * box.width, 'mouse drag', `${where}: dragged from`);
  await context.close();
}

let checked = 0;
for (const type of [chromium, webkit]) {
  const engine = type.name();
  if (option('browser') && option('browser') !== engine) continue;
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  const runs: (() => Promise<void>)[] = [
    ...SIZES.map((size) => () => checkSeeking(browser, engine, size, SOLVE)),
    ...[TIMED, UNTIMED].flatMap((shown) => [SIZES[0], SIZES[3]].map((size) => () => checkSeeking(browser, engine, size, shown))),
    () => checkMoves(browser, engine),
  ];
  if (engine === 'chromium') {
    for (const way of ['refused', 'reduced'] as const) runs.push(() => checkSeeking(browser, engine, SIZES[3], SOLVE, way));
    for (const shown of [SOLVE, TIMED, UNTIMED]) runs.push(() => checkScrolling(browser, shown));
  }
  // A few pages at a time, the longest first.
  const next = runs.values();
  await Promise.all(Array.from({ length: 3 }, async () => { for (const run of next) { await run(); checked++; } }));
  await browser.close();
}
console.log(`OK: ${checked} runs; furthest the knob was from the pointer, px: ${Object.entries(worst).map(([how, px]) => `${how} ${px.toFixed(2)}`).join(', ')}`);
