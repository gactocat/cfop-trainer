// Run with Node 24, against the built app:
//   npm run build && npm start -- -p 3100
//   node --import ./scripts/register-src-alias.mjs scripts/verify-record-cube-browser.mts [base URL] [--only chromium|webkit]
//
// The 3D cube of a solve's page and a practice time's, however the page is come
// to: opened directly, by the links to the records beside it (a smart cube's
// solve, one timed by hand and an attempt, in every order), by the browser's back
// and forward, from the records, from Stats, from the timer's own result and after
// Try again; the session's attempts and a shared solve too. The cube shows that
// record as it was scrambled, in no frame is its place empty, and a step to the
// record beside keeps the one player, so nothing is loaded or drawn anew.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KTransformation } from 'cubing/kpuzzle';
import { cube3x3x3 } from 'cubing/puzzles';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { PRESET_ALGORITHMS } from '@/data/preset-algorithms';
import { rotationNeutral } from '@/lib/cube-rotation';
import { invertAlg } from '@/lib/invert-alg';
import { exampleCubeSolve, practiceReplay } from '@/lib/practice-replay';
import { buildPracticeSolve } from '@/lib/practice-solve';
import { cubingTransformationData } from '@/lib/smart-cube/guide-cube';
import { frameRotation, holdingFrame } from '@/lib/smart-cube/holding';
import { recordReplay, recordScrambled, type StagePoint } from '@/lib/solve/mode-record';
import { decodeSolveLink, encodeSolveLink } from '@/lib/solve/solve-link';
import type { SolveRecord } from '@/lib/solve/solve-record';
import { expectWorkingBrowser } from './browser-state.mts';
import { scrambleComes, timeAttempt, timeSolve } from './timer-keys.mts';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const BASE = (args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'http://localhost:3100').replace(/\/$/, '');
const LONG = 20_000;
/** A phone, iPhone Duo's inner display (with the app's lower header beside its strip) and a window with two columns. */
const SIZES = [{ width: 390, height: 844 }, { width: 669, height: 951, strip: true }, { width: 1280, height: 800 }];
type Size = typeof SIZES[number];

// --- The records, newest first, and the cube each one's page begins with

const tmp = mkdtempSync(join(tmpdir(), 'record-cube-'));
execFileSync(process.execPath, ['--import', './scripts/register-src-alias.mjs', 'scripts/seed-review-solves.mts', '--out', join(tmp, 'solves.json')], { stdio: 'ignore' });
const [cubeA, cubeB, cubeC] = (JSON.parse(readFileSync(join(tmp, 'solves.json'), 'utf8')) as SolveRecord[]).filter((s) => s.timer === 'cube' && s.event === 'cfop' && !s.penalty);
rmSync(tmp, { recursive: true, force: true });
const at = (minute: number) => new Date(Date.UTC(2026, 11, 30, 10, 59 - minute)).toISOString();
const byHand = (id: string, minute: number, ms: number, scramble: string): SolveRecord => ({ version: 1, id, event: 'cfop', recordedAt: at(minute), scramble, ms, timer: 'hand' });
const SOLVES: SolveRecord[] = [
  { ...cubeA, id: 'cube-1', recordedAt: at(0) },
  byHand('hand-1', 1, 12_140, "R2 U2 B2 D2 R2 B2 U' R2 U B2 L' D' F D R' U F D2 L D U'"),
  byHand('hand-2', 2, 13_710, "F2 L2 D' B2 U R2 D' L2 U' F2 D2 B' R U' L' B2 F D' R2 U F'"),
  { ...cubeB, id: 'cube-2', recordedAt: at(3) },
  { ...cubeC, id: 'cube-3', recordedAt: at(4) },
];
const kpuzzle = await cube3x3x3.kpuzzle();
function patternOf({ state, frame }: StagePoint): string {
  const d = kpuzzle.defaultPattern().applyTransformation(new KTransformation(kpuzzle, cubingTransformationData(state)).applyAlg(frameRotation(frame))).patternData;
  return JSON.stringify([d.CORNERS.pieces, d.CORNERS.orientation, d.EDGES.pieces, d.EDGES.orientation, d.CENTERS.pieces]);
}
const solvePattern = (record: SolveRecord) => patternOf(recordReplay(record)?.points[0] ?? recordScrambled(record, holdingFrame('white-green'))!);
const WANT: Record<string, string> = Object.fromEntries(SOLVES.map((s) => [s.id, solvePattern(s)]));

/** Two of a case's algorithms, begun from cubes not the same, practised by hand and with a cube in turns. */
const HOLDING = 'yellow-blue';
const [T1, T2] = [PRESET_ALGORITHMS.T[0], `U ${PRESET_ALGORITHMS.T[0]}`];
const times = [{ id: 'time-1', alg: T1, cube: true }, { id: 'time-2', alg: T2, cube: false }, { id: 'time-3', alg: T1, cube: false }, { id: 'time-4', alg: T2, cube: true }]
  .map((time, i) => ({ ...time, recordedAt: at(i), seconds: 2 + i / 10 }));
const cubeOf = (alg: string) => exampleCubeSolve({ holding: HOLDING, setup: invertAlg(rotationNeutral(alg)), solution: alg, recognitionMs: 820, pace: { move: 140, pauses: {} } })!;
const ALGORITHMS = [T1, T2].map((alg, i) => ({
  id: `own-${i}`, pllId: 'T', auf: i ? 'U' : 'U0', algorithm: T1, isStarred: false, createdAt: at(50), updatedAt: at(50),
  times: times.filter((time) => time.alg === alg).map(({ id, seconds, recordedAt }) => ({ id, seconds, recordedAt, scope: 'case' })),
}));
const ATTEMPTS = times.filter((time) => time.cube).map((time) => {
  const cube = cubeOf(time.alg);
  return buildPracticeSolve({ id: time.id, practice: 'pll', caseId: 'T', algorithmId: time.alg === T1 ? 'own-0' : 'own-1', solution: time.alg, seconds: time.seconds, now: new Date(time.recordedAt), ...cube });
});
for (const time of times) {
  WANT[time.id] = patternOf(practiceReplay({ holding: HOLDING, solution: time.alg, seconds: time.seconds, recognitionMs: time.cube ? 820 : null, cube: time.cube ? cubeOf(time.alg) : null })!.points[0]);
}
assert.equal(new Set(SOLVES.map((s) => WANT[s.id])).size, SOLVES.length, 'the solves begin with cubes of their own');
assert.notEqual(WANT['time-1'], WANT['time-2'], 'the two algorithms begin with cubes of their own');

// --- A page

/** Notes each frame in which a result on screen has no cube in the cube's place. */
function watchPlaces() {
  const w = window as unknown as { __empty: string[] };
  w.__empty = [];
  const look = () => {
    for (const place of document.querySelectorAll('main [data-ui="SolveFrame"][data-stage="result"] [data-ui="ResultCube"]')) {
      if (place.getClientRects().length && !place.querySelector('[data-ui="VirtualCube"]')) w.__empty.push(location.pathname + location.search);
    }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

async function open(browser: Browser, size: Size): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, locale: 'en-US', serviceWorkers: 'block' });
  context.setDefaultTimeout(LONG);
  await context.addInitScript(watchPlaces);
  if (size.strip) await context.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => document.documentElement.setAttribute('data-side-strip', 'right')); });
  const page = await context.newPage();
  await page.goto(`${BASE}/solve/cfop`);
  await scrambleComes(page);
  await page.evaluate(async ({ records, algorithms }) => {
    localStorage.setItem('pll-app:algorithms:v1', JSON.stringify(algorithms));
    const db = await new Promise<IDBDatabase>((done, fail) => {
      const asked = indexedDB.open('cfop-solves');
      asked.onsuccess = () => done(asked.result);
      asked.onerror = () => fail(asked.error);
    });
    const change = db.transaction('solves', 'readwrite');
    for (const record of records) change.objectStore('solves').put(record);
    await new Promise((done, fail) => { change.oncomplete = done; change.onerror = fail; });
    db.close();
  }, { records: [...SOLVES, ...ATTEMPTS], algorithms: ALGORITHMS });
  return page;
}

const SHOWN = 'main [data-ui="SolveFrame"][data-stage="result"] [data-ui="ResultCube"] twisty-player';
/** The page of `id` is there with its cube; `same`: the player is the one marked before. Marks it. */
async function shows(page: Page, id: string, want: string, how: string, same = false) {
  const where = `${page.context().browser()!.browserType().name()}, ${page.viewportSize()!.width}x${page.viewportSize()!.height}, ${id}, ${how}`;
  await page.waitForFunction((id) => new URLSearchParams(location.search).get('id') === id || !/-\d$/.test(id), id, { timeout: LONG });
  await page.locator('main [data-ui="ResultTime"]').filter({ visible: true }).waitFor().catch(async () => {
    throw new Error(`${where}: no result, at ${page.url()}: ${(await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 160)}`);
  });
  let got: { pattern: string; marked: boolean; players: number } | null = null;
  for (const until = Date.now() + 6000; Date.now() < until && got?.pattern !== want; await page.waitForTimeout(50)) {
    got = await page.evaluate(async (selector) => {
      const seen = [...document.querySelectorAll<HTMLElement>(selector)].filter((e) => e.getBoundingClientRect().width > 0);
      if (seen.length !== 1) return null;
      const player = seen[0] as unknown as { __marked?: true; experimentalModel: { currentPattern: { get(): Promise<{ patternData: Record<string, { pieces: number[]; orientation: number[] }> }> } } };
      const d = (await player.experimentalModel.currentPattern.get()).patternData;
      return { pattern: JSON.stringify([d.CORNERS.pieces, d.CORNERS.orientation, d.EDGES.pieces, d.EDGES.orientation, d.CENTERS.pieces]), marked: !!player.__marked, players: document.querySelectorAll('main twisty-player').length };
    }, SHOWN);
  }
  assert.ok(got, `${where}: no cube`);
  assert.equal(got.pattern, want, `${where}: the cube is not this record's`);
  if (same) assert.ok(got.marked, `${where}: another player was made`);
  assert.ok(got.players <= 2, `${where}: ${got.players} players, not the page's and the screen's behind it`);
  await page.locator(SHOWN).filter({ visible: true }).evaluate((e) => { Object.assign(e, { __marked: true }); });
  const empty = await page.evaluate(() => (window as unknown as { __empty: string[] }).__empty.splice(0));
  // A page just opened hands its cube over once it is drawn, before the player is there; from then on it is never without.
  assert.ok(empty.length <= (same ? 0 : 3), `${where}: ${empty.length} frames with nothing in the cube's place (${empty[0]})`);
}
const beside = (page: Page, side: 'older' | 'newer') => page.locator('main [data-ui="RecordNeighbours"]').filter({ visible: true }).locator('a')[side === 'older' ? 'first' : 'last']().click();

/** Down the list and up again by the links, then back and forward through what was opened. */
async function walk(page: Page, ids: string[]) {
  await shows(page, ids[0], WANT[ids[0]], 'opened directly');
  for (const id of ids.slice(1)) { await beside(page, 'older'); await shows(page, id, WANT[id], 'by the link to the older one', true); }
  for (const id of ids.toReversed().slice(1)) { await beside(page, 'newer'); await shows(page, id, WANT[id], 'by the link to the newer one', true); }
  await page.goBack();
  await shows(page, ids[1], WANT[ids[1]], 'by the browser’s back', true);
  await page.goBack();
  await shows(page, ids[2], WANT[ids[2]], 'by the browser’s back', true);
  await page.goForward();
  await shows(page, ids[1], WANT[ids[1]], 'by the browser’s forward', true);
}

async function solves(browser: Browser, size: Size) {
  const page = await open(browser, size);
  await page.goto(`${BASE}/solve/cfop/records/detail?id=cube-1`);
  await walk(page, SOLVES.map((s) => s.id));
  // From the records, one after the other; then its scramble given to the timer and back.
  await page.goto(`${BASE}/solve/cfop/records`);
  for (const id of ['hand-1', 'cube-2', 'hand-2']) {
    await page.locator(`main a[href*="id=${id}"]`).first().click();
    await shows(page, id, WANT[id], 'from the records');
    if (id !== 'hand-2') await page.goBack();
  }
  await page.locator('main [data-ui="SolveRecordPage.tryAgain"]').click();
  await page.locator('main [data-ui="SolveFrame"][data-stage="rest"]').filter({ visible: true }).waitFor();
  await page.goBack();
  await shows(page, 'hand-2', WANT['hand-2'], 'back from Try again');
  await beside(page, 'newer');
  await shows(page, 'hand-1', WANT['hand-1'], 'by a link after Try again', true);
  await page.goto(`${BASE}/stats`);
  await page.locator('main [data-ui="StatsSolves"] a[href*="id=hand-1"]').click();
  await shows(page, 'hand-1', WANT['hand-1'], 'from Stats');
  await beside(page, 'older');
  await shows(page, 'hand-2', WANT['hand-2'], 'from Stats, then the older one', true);
  await page.context().close();
}

/** A solve just timed: its result, its own page and the ones beside it, and the result again. */
async function fromTheTimer(browser: Browser, size: Size) {
  const page = await open(browser, size);
  await page.reload();
  await scrambleComes(page);
  const scramble = (await page.locator('main [data-ui="ScrambleMoves"]').textContent())!.match(/[RLUDFB][2']?/g)!.join(' ');
  const want = solvePattern(byHand('new', 0, 1000, scramble));
  await timeSolve(page);
  await shows(page, 'the result', want, 'just timed');
  await page.locator('header a[href$="/solve/cfop/stats"]').filter({ visible: true }).click();
  await page.locator('main [data-ui="StatsSolves"] a[href*="id="]').first().click();
  await shows(page, 'its page', want, 'from the result');
  await beside(page, 'older');
  await shows(page, 'cube-1', WANT['cube-1'], 'from the result, then the older one', true);
  await beside(page, 'older');
  await shows(page, 'hand-1', WANT['hand-1'], 'from the result, then two older', true);
  await page.goBack();
  await shows(page, 'cube-1', WANT['cube-1'], 'by the browser’s back', true);
  await page.goBack();
  await shows(page, 'its page', want, 'by the browser’s back', true);
  await page.goBack();
  await page.locator('main [data-ui="StatsSolves"]').filter({ visible: true }).waitFor();
  await page.goBack();
  await shows(page, 'the result', want, 'come back to');
  await page.context().close();
}

async function attempts(browser: Browser, size: Size) {
  const page = await open(browser, size);
  await page.goto(`${BASE}/pll/T/times/detail?id=time-1`);
  await walk(page, times.map((time) => time.id));
  await page.goto(`${BASE}/pll/T/times`);
  await page.locator('main a[href*="id=time-3"]').first().click();
  await shows(page, 'time-3', WANT['time-3'], "from the case's times");
  // A session's attempts, each as its own result was.
  await page.goto(`${BASE}/pll/T/practice?alg=own-0`);
  await timeAttempt(page);
  await shows(page, 'the result', WANT['time-1'], 'just practised');
  await page.locator('header a[href*="/session"]').filter({ visible: true }).click();
  await page.locator('main [data-ui="SessionAttempts.row"]').first().click();
  await shows(page, 'its page', WANT['time-1'], 'from the session');
  await page.context().close();
}

async function shared(browser: Browser, size: Size) {
  const page = await open(browser, size);
  for (const solve of [SOLVES[0], SOLVES[1]]) {
    const data = encodeSolveLink(solve)!;
    await page.goto(`${BASE}/s?d=${data}`);
    await shows(page, `${solve.id} shared`, solvePattern(decodeSolveLink(data)!), 'opened directly');
  }
  await page.context().close();
}

const failures: string[] = [];
let ways = 0;
for (const type of [chromium, webkit]) {
  if (only && type.name() !== only) continue;
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  const runs = SIZES.flatMap((size) => [solves, attempts, ...(size.width === 1280 ? [] : [fromTheTimer]), ...(size.width === 390 ? [shared] : [])].map((run) => () => run(browser, size)));
  await Promise.all([0, 1, 2].map(async () => {
    for (let run = runs.shift(); run; run = runs.shift()) await run().then(() => { ways++; }, (error: Error) => { failures.push(error.message); console.error(`FAILED ${error.message}`); });
  }));
  await browser.close();
}
assert.equal(failures.length, 0, `${failures.length} failed`);
console.log(`ok: every record's page shows its own cube, however it is come to, its place never empty and one player kept from a record to the next (${ways} walks)`);
