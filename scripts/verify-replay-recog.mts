// Run with Node 24, against a running app (npm run build && npm start):
// npx playwright install chromium webkit   # once
// node --import ./scripts/register-src-alias.mjs scripts/verify-replay-recog.mts [base URL, default http://localhost:3000] [--browser=chromium|webkit]
//
// A solve's replay line tells each stage's recognition (fainter) from its
// execution (ReplayControls.tsx). Read from the line's drawn pixels on shared
// solves' pages, before it has played and at its end, in Chromium and WebKit:
// - execution begins where the stage's Recog ends, to a pixel, and that Recog
//   is the one the stages table on the same page shows;
// - recognition is the fainter of the two, execution the stage's own colour;
// - a stage without recognition (the cross) has no faint part, and one skipped
//   has no stretch;
// - the same with holds, whose rotations are steps of the replay but no turns;
// - a solve timed by hand has no line.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { STICKER_COLOURS } from '@/lib/cube-colors';
import { applyTurn, SOLVED, type CubeState, type Face } from '@/lib/smart-cube/cube-state';
import { colourFrame, frameColours, rotateFrame, type ColourHolding } from '@/lib/smart-cube/holding';
import type { Hold } from '@/lib/smart-cube/holds';
import type { StageResult } from '@/lib/solve/cfop-split';
import { modeCubeSolve, modeHandSolve, modeRecordStages, recordReplay } from '@/lib/solve/mode-record';
import { decodeSolveLink, encodeSolveLink } from '@/lib/solve/solve-link';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { formatStageTime } from '@/lib/solve/solve-stats';
import { invertMoves, solveTwoPhase, initTwoPhase } from '@/lib/solver/two-phase';
import { expectWorkingBrowser } from './browser-state.mts';
import { seeded, solveMaker, WCA } from './invented-solves.mts';

const option = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const BASE = (process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');

// --- The solves

const full = solveMaker(seeded(20270102))('white', [18_000, 24_000], new Date('2027-01-02T08:00:00Z')).record;
const turns = full.turns!;
const ends = full.split!.ends;

/** The solve held otherwise from stage to stage: a rotation in each recognition, before and after its middle, and one between two turns of each execution. */
function withHolds(): SolveRecord {
  let frame = colourFrame(full.holding as ColourHolding)!;
  const holds: Hold[] = [{ t: -500, holding: frameColours(frame) }];
  const turn = (t: number, amount: number) => {
    frame = rotateFrame(frame, 'y', amount);
    holds.push({ t: Math.round(t), holding: frameColours(frame) });
  };
  ends.slice(0, -1).forEach((end, k) => {
    const [from, to] = [turns[end].t, turns[end + 1].t];
    turn(from + (to - from) * (k % 2 ? 0.8 : 0.3), k % 2 ? 1 : 3);
    turn((turns[end + 3].t + turns[end + 4].t) / 2, 1);
  });
  return { ...full, holds };
}

/** The solve's first two layers, then a Sune that leaves no PLL. */
function pllSkipped(): SolveRecord {
  const last = turns[ends[4]].t;
  // The last layer is at the bottom of the cube's own frame, as the cross is white.
  const sune: [Face, 1 | 3][] = [['R', 1], ['D', 1], ['R', 3], ['D', 1], ['R', 1], ['D', 1], ['D', 1], ['R', 3]];
  const made = [...turns.slice(0, ends[4] + 1), ...sune.map(([face, amount], i) => ({ face, amount, t: last + 900 + i * 150 }))];
  let start: CubeState = SOLVED;
  for (const { face, amount } of made.toReversed()) start = applyTurn(start, face, amount === 1 ? 3 : 1);
  initTwoPhase();
  const scramble = invertMoves(solveTwoPhase(start, { targetLength: 22, timeLimitMs: 5000 })!).map((m) => `${m.face}${['', '', '2', "'"][m.amount]}`).join(' ');
  let state = start;
  return modeCubeSolve('cfop', { scramble, scrambleHolding: WCA, start, turns: made.map(({ face, amount, t }) => ({ face, amount, cubeTime: t, state: (state = applyTurn(state, face, amount)) })) });
}

interface Shown { name: string; path: string; ms: number; stages: StageResult[] }
function shown(name: string, record: SolveRecord): Shown {
  const data = encodeSolveLink(record)!;
  // As the page reads it: a link's times are to the hundredth.
  const read = decodeSolveLink(data)!;
  return { name, path: `/s?d=${data}`, ms: read.ms, stages: modeRecordStages(read) ?? [] };
}
const PAIRS = shown('pairs', full);
const HELD = shown('with holds', withHolds());
const SKIP = shown('PLL skipped', pllSkipped());
const HAND = shown('by hand', modeHandSolve('cfop', full.scramble, 21_340));
const rotations = recordReplay(withHolds())!.moves.filter((m) => m.rotation).length;
assert.ok(rotations >= 10, `the solve with holds has rotations (${rotations})`);
assert.deepEqual(SKIP.stages.filter((s) => s.skipped).map((s) => s.stage), ['pll'], 'the PLL is skipped');

// --- Reading the line

const GREEN = STICKER_COLOURS.green;
const COLOUR: Partial<Record<StageResult['stage'], string>> = { cross: STICKER_COLOURS.blue, f2l1: GREEN, f2l2: GREEN, f2l3: GREEN, f2l4: GREEN, oll: STICKER_COLOURS.yellow, pll: STICKER_COLOURS.red };
type Rgb = readonly number[];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const apart = (a: Rgb, b: Rgb) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
/** From one pixel to the next, no more than this is one colour (a browser's rounding). */
const SAME = 6;
/** Drawn pixels to a CSS pixel. */
const SCALE = 2;

/** The row of pixels through the line's middle (`at(x)`, CSS px from its left), and the surface beside it. */
async function pixels(page: Page) {
  const line = page.locator('[data-ui="ReplayControls.timeline"]');
  await line.scrollIntoViewIfNeeded();
  const box = await line.evaluate((e) => {
    const { left, width } = e.getBoundingClientRect();
    const bar = e.querySelector(':scope > span')!.getBoundingClientRect();
    return { left, width, y: bar.top + bar.height / 2, above: bar.top - bar.height };
  });
  const png = (await page.screenshot()).toString('base64');
  const [row, above] = await page.evaluate(async ({ png, rows }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const context = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')!;
    context.drawImage(image, 0, 0);
    return rows.map((y) => [...context.getImageData(0, y, image.width, 1).data]);
  }, { png, rows: [Math.floor(box.y * SCALE), Math.floor(box.above * SCALE)] });
  const pixel = (data: number[], i: number): Rgb => data.slice(i * 4, i * 4 + 3);
  const middle = Math.round((box.left + box.width / 2) * SCALE);
  return { width: box.width, first: box.left * SCALE, at: (i: number) => pixel(row, i), surface: pixel(above, middle) };
}

/** The stages table's Recog, as its page writes it; null for a stage skipped. */
const tableRecog = (page: Page) => page.locator('[data-ui="SolveStages"] [role="rowgroup"] > [role="row"]').evaluateAll((rows) => rows.map((row) => {
  const cells = [...row.querySelectorAll('[role="cell"]')];
  return cells.length < 5 ? null : cells[3].textContent!.match(/[\d.]+s/)![0];
}));

let worst = 0;
let boundaries = 0;
async function check(page: Page, solve: Shown, when: 'unplayed' | 'played', where: string) {
  const { width, first, at, surface } = await pixels(page);
  const px = (ms: number) => (ms / solve.ms) * width;
  let end = 0;
  for (const stage of solve.stages) {
    const begin = end;
    end += stage.ms;
    if (stage.skipped) continue;
    const here = `${where}, ${when}: ${stage.stage}`;
    // Inside the stretch, clear of the gaps, the line's round ends and, once played, the knob at its end.
    const from = Math.ceil(first + (px(begin) + 3) * SCALE);
    const to = Math.floor(first + (Math.min(px(end), when === 'played' ? width - 8 : width) - 3) * SCALE);
    const steps = [];
    for (let i = from; i < to; i++) if (apart(at(i), at(i + 1)) > SAME) steps.push(i + 1);
    const [left, right] = [at(from), at(to)];
    if (when === 'played') assert.ok(apart(right, rgb(COLOUR[stage.stage]!)) <= 12, `${here}: execution is drawn in ${right}, not the stage's colour`);
    if (stage.recognitionMs === 0) {
      assert.equal(steps.length, 0, `${here}: a faint part where there is no recognition`);
      continue;
    }
    assert.ok(steps.length > 0, `${here}: recognition is not told from execution`);
    // A step that falls inside a pixel is drawn as two.
    assert.ok(steps.at(-1)! - steps[0] <= 2, `${here}: more than one step, at ${steps.map((i) => ((i - first) / SCALE).toFixed(1))} px`);
    const drawn = ((steps[0] + steps.at(-1)!) / 2 - first) / SCALE;
    const off = Math.abs(drawn - px(begin + stage.recognitionMs));
    worst = Math.max(worst, off);
    boundaries++;
    assert.ok(off <= 1, `${here}: execution begins ${off.toFixed(2)} px from where Recog ends (${drawn.toFixed(1)} of ${width.toFixed(0)} px)`);
    assert.ok(apart(left, surface) < apart(right, surface), `${here}: recognition (${left}) is not fainter than execution (${right})`);
  }
}

// --- The pages

const SIZES = [
  { name: '669x902 dark', viewport: { width: 669, height: 902 }, colorScheme: 'dark' },
  { name: '1280x900 light', viewport: { width: 1280, height: 900 }, colorScheme: 'light' },
] as const;

async function open(browser: Browser, size: (typeof SIZES)[number], solve: Shown) {
  const context = await browser.newContext({ viewport: size.viewport, colorScheme: size.colorScheme, deviceScaleFactor: SCALE, locale: 'en-US', serviceWorkers: 'block', reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(BASE + solve.path, { waitUntil: 'load' });
  await page.locator('[data-ui="ResultTime"]').first().waitFor();
  return { context, page };
}

async function checkSolve(browser: Browser, size: (typeof SIZES)[number], solve: Shown) {
  const where = `${browser.browserType().name()} ${size.name} ${solve.name}`;
  const { context, page } = await open(browser, size, solve);
  const line = page.locator('[data-ui="ReplayControls.timeline"]');
  await line.waitFor();
  assert.deepEqual(await tableRecog(page), solve.stages.map((s) => (s.skipped ? null : formatStageTime(s.recognitionMs))), `${where}: the table's Recog`);
  await check(page, solve, 'unplayed', where);
  const box = (await line.boundingBox())!;
  await page.mouse.click(box.x + box.width - 1, box.y + box.height * 0.66);
  // At its end and drawn so: nothing on the line still on its way.
  await page.waitForFunction(() => {
    const slider = document.querySelector('[data-ui="ReplayControls.timeline"]')!;
    return slider.getAttribute('aria-valuenow') === slider.getAttribute('aria-valuemax') && slider.getAnimations({ subtree: true }).every((a) => a.playState === 'finished');
  });
  await check(page, solve, 'played', where);
  await context.close();
}

for (const type of [chromium, webkit]) {
  if (option('browser') && option('browser') !== type.name()) continue;
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  for (const size of SIZES) await Promise.all([PAIRS, HELD, SKIP].map((solve) => checkSolve(browser, size, solve)));
  const { context, page } = await open(browser, SIZES[0], HAND);
  assert.equal(await page.locator('[data-ui="ReplayControls"]').count(), 0, `${type.name()}: a solve timed by hand has a line`);
  await context.close();
  await browser.close();
}
console.log(`OK: ${boundaries} boundaries between recognition and execution, the furthest ${worst.toFixed(2)} px off`);
process.exit(0);
