// Run with Node 24, against the built app:
//   npm run build && npm start -- -p 3100
//   node scripts/verify-result-first-view.mts [base URL] [--only chromium|webkit] [--part views|row]
//
// Right after a solve, timed by hand and with a smart cube (a GoCube stood in
// for Web Bluetooth), its figures and Next are in the first view on a phone:
// the page not scrolled, Next above the home indicator, in the browser and at
// the iOS app's sizes with its safe areas. A practice attempt's result too.
// Judged a best with best averages, which takes the most room. The timer's 3D
// cube is the result's, the same player in the same place. The
// row to the solve before is not there; on a solve's page it still is.
// With a smart cube the record's line (the star, the date and Share, over the panel)
// is whole until the page scrolls it under the header: the grounds of the cube and its
// replay, which cover what passes under them, hide none of it, and let nothing
// of the time and its figures through once those are under the cube.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { expectWorkingBrowser } from './browser-state.mts';
import { fakeBluetooth } from './fakes/gocube-page.mts';
import { scrambleComes, timeAttempt, timeSolve } from './timer-keys.mts';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const part = args.includes('--part') ? args[args.indexOf('--part') + 1] : null;
const BASE = (args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'http://localhost:3100').replace(/\/$/, '');
const LONG = 20_000;

interface Size { name: string; width: number; height: number; top: number; bottom: number; right?: number; /** Too small for all of it: the time at least. */ small?: true }
const SIZES: Size[] = [
  { name: 'an Android phone 360 wide', width: 360, height: 672, top: 0, bottom: 0 },
  { name: 'Safari on an iPhone', width: 390, height: 664, top: 0, bottom: 0 },
  { name: 'the app at 390 x 844', width: 390, height: 844, top: 47, bottom: 34 },
  { name: 'the app at 402 x 874', width: 402, height: 874, top: 62, bottom: 34 },
  { name: 'the smallest iPhone', width: 320, height: 568, top: 0, bottom: 0, small: true },
];
/** Where the record's line is looked at; `right`: the app beside iPhone Duo's strip, whose header is lower. */
const ROW_SIZES: Size[] = [
  { name: '360x672', width: 360, height: 672, top: 0, bottom: 0 },
  { name: '390x844', width: 390, height: 844, top: 47, bottom: 34 },
  { name: '430x932', width: 430, height: 932, top: 59, bottom: 34 },
  { name: "iPhone Duo's outer display, 466x678", width: 466, height: 678, top: 0, bottom: 21, right: 84 },
  { name: "iPhone Duo's inner display, 669x951", width: 669, height: 951, top: 0, bottom: 21, right: 84 },
  { name: '744x1133', width: 744, height: 1133, top: 24, bottom: 20 },
  { name: '820x1180', width: 820, height: 1180, top: 24, bottom: 20 },
  { name: '1280x800', width: 1280, height: 800, top: 0, bottom: 0 },
];
/** Judged a best, or started so long after the scramble that it has a penalty. */
const JUDGED = { best: 0, '+2': 15_500, DNF: 18_000 } as const;
const KINDS = ['by hand', 'with a smart cube'] as const;

/** Solves of the days before, slower than any here, so the one timed is a best and so are its averages. */
const BEFORE = Array.from({ length: 12 }, (_, i) => ({
  id: `before-${i}`, version: 1, event: 'cfop', timer: 'hand', ms: 90_000 + i * 1000,
  recordedAt: new Date(Date.UTC(2026, 0, 20 - i)).toISOString(), scramble: "R U R' U' F2 D L2 B' R2 U2 F D' L B2 U R' F' D2 L' U",
}));

async function open(browser: Browser, size: Size, path: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: true, serviceWorkers: 'block' });
  // The app's safe areas, which no browser has here.
  await context.route(/\.css(\?|$)/, async (route) => {
    const response = await route.fetch();
    const css = (await response.text()).replace(/env\(safe-area-inset-(top|right|bottom|left)(?:,[^()]*)?\)/g, (_, side: string) => `${side === 'top' ? size.top : side === 'bottom' ? size.bottom : side === 'right' ? size.right ?? 0 : 0}px`);
    await route.fulfill({ response, body: css });
  });
  await context.addInitScript(fakeBluetooth);
  await context.addInitScript(() => {
    // A device that has connected this cube before: its button opens the chooser at once.
    localStorage.setItem('cfop:smart-cube:v1', JSON.stringify({ webBrand: 'gocube', verified: true }));
  });
  const page = await context.newPage();
  await page.goto(`${BASE}${path}`);
  return page;
}

async function keepSolves(page: Page) {
  await page.evaluate(async (solves) => {
    const db = await new Promise<IDBDatabase>((done, fail) => {
      const asked = indexedDB.open('cfop-solves');
      asked.onsuccess = () => done(asked.result);
      asked.onerror = () => fail(asked.error);
    });
    const change = db.transaction('solves', 'readwrite');
    for (const solve of solves) change.objectStore('solves').put(solve);
    await new Promise((done, fail) => { change.oncomplete = done; change.onerror = fail; });
    db.close();
  }, BEFORE);
  await page.reload();
}

/** The scramble shown, one of two lines at most: a few on a narrow phone take three, and are passed over. */
async function twoLines(page: Page): Promise<string[]> {
  for (;;) {
    await scrambleComes(page);
    const { alg, lines } = await page.locator('main [data-ui="ScrambleMoves"]:not(.tc-ghosts *)').evaluate((moves) => ({
      alg: (moves.querySelector('[aria-hidden]') ?? moves).textContent ?? '', lines: Math.round(moves.getBoundingClientRect().height / 24),
    }));
    if (lines <= 2 || page.viewportSize()!.width < 360) return alg.match(/[RLUDFB][2']?/g)!;
    await page.locator('main [data-ui="SolveToolbar"]').getByRole('button', { name: 'New scramble' }).click();
    await page.waitForFunction((alg) => document.querySelector('main [data-ui="ScrambleMoves"]:not(.tc-ghosts *)')?.textContent !== alg, alg, { timeout: LONG });
  }
}

/** The timer's 3D cube, marked to be told again on the result, and its place. */
const seeCube = (page: Page) => page.locator('main [data-ui="ResultCube"] twisty-player').evaluate((player) => {
  const { left, top, width, height } = player.getBoundingClientRect();
  Object.assign(player, { __before: [left, top, width, height] });
});

/** The scramble made on the cube and undone again: a solve of as many moves. */
async function solveByCube(page: Page, inspectedMs = 0) {
  const moves = await twoLines(page);
  await page.locator('[data-ui="CubeConnection"]').click();
  // The guide begins once the cube has told its state: the first move is underlined.
  await page.waitForFunction(() => document.querySelector('main [data-ui="ScrambleMoves"]:not(.tc-ghosts *) [aria-hidden]') !== null
    && document.querySelector('main [data-ui="TimerFace.next"]') !== null, null, { timeout: LONG });
  const turn = (alg: string[]) => page.evaluate(async (alg) => {
    for (const move of alg) {
      (window as unknown as { __fakeCube: { turn(move: string): void } }).__fakeCube.turn(move);
      await new Promise((done) => { setTimeout(done, 60); });
    }
  }, alg);
  await turn(moves);
  await page.locator('main [data-ui="SolveFrame"]:is([data-stage="inspection"], [data-stage="armed"])').waitFor({ timeout: LONG });
  const since = await page.evaluate(() => performance.now());
  await seeCube(page);
  // An inspection of that long, by the page's own clock set on: in steps, the cube heard from after each, as one silent for 3 s is taken for lost.
  if (inspectedMs) await page.evaluate(async (until) => {
    const now = performance.now.bind(performance);
    let on = 0;
    performance.now = () => now() + on;
    const cube = await (window as unknown as { __fakeCube: { getPrimaryService(uuid: string): Promise<{ getCharacteristic(uuid: string): Promise<{ writeValueWithResponse(data: Uint8Array): Promise<void> }> }> } }).__fakeCube.getPrimaryService('6e400001-b5a3-f393-e0a9-e50e24dcca9e');
    const asks = await cube.getCharacteristic('6e400002-b5a3-f393-e0a9-e50e24dcca9e');
    while (performance.now() < until) {
      on += Math.min(1500, until - performance.now());
      await asks.writeValueWithResponse(Uint8Array.of(0x32));
      await new Promise((done) => { setTimeout(done, 10); });
    }
  }, since + inspectedMs);
  await turn(moves.toReversed().map((move) => (move[1] === '2' ? move : move[1] === "'" ? move[0] : `${move}'`)));
  await page.locator('main [data-ui="ResultTime"]').waitFor({ timeout: LONG }).catch(async () => {
    throw new Error(`no result of ${moves.join(' ')} undone; the timer at ${await page.locator('main [data-ui="SolveFrame"]').getAttribute('data-stage')}: ${(await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 200)}`);
  });
}

/** Where the time, the figures and the green button under them end, from the window's top; all in place once two frames agree. */
const places = (page: Page, root: string) => page.evaluate(async (root) => {
  const read = () => {
    const part = document.querySelector(`main ${root}`)!;
    const bottom = (element: Element | undefined | null) => (element ? element.getBoundingClientRect().bottom : null);
    return {
      scrolled: scrollY,
      time: bottom(part.querySelector('[data-ui="TimerDigits"]')),
      figures: Object.fromEntries([...part.querySelectorAll('[data-ui="Figure"]')].map((f) => [f.querySelector('dt')!.textContent, bottom(f)])),
      inspection: bottom(part.querySelector('[data-ui="ResultTime.inspection"]')),
      next: bottom([...part.querySelectorAll('button')].find((b) => /bg-emerald-600/.test(b.className) && b.textContent)),
      row: document.querySelectorAll('main [data-ui="RecordNeighbours"]').length,
    };
  };
  for (let last = ''; ;) {
    const now = JSON.stringify(read());
    if (now === last) return read();
    last = now;
    await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
  }
}, root);

function inView(found: Awaited<ReturnType<typeof places>>, size: Size, figures: string[], what: string) {
  const foot = size.height - size.bottom;
  assert.equal(found.scrolled, 0, `${what}: the page is scrolled`);
  assert.ok(found.time! <= foot, `${what}: the time ends at ${found.time}, the view at ${foot}`);
  if (size.small) return;
  for (const name of figures) {
    const end = name === 'Inspection' ? found.inspection : found.figures[name];
    assert.ok(typeof end === 'number' && end <= foot, `${what}: ${name} ends at ${end}, the view at ${foot}`);
  }
  assert.ok(found.next !== null && found.next <= foot, `${what}: Next ends at ${found.next}, the view at ${foot}`);
}

async function afterSolve(browser: Browser, size: Size, kind: typeof KINDS[number]): Promise<string> {
  const what = `${browser.browserType().name()}, ${size.name}, ${kind}`;
  const page = await open(browser, size, '/solve/cfop');
  await scrambleComes(page);
  await keepSolves(page);
  if (kind === 'by hand') {
    await twoLines(page);
    await seeCube(page);
    await timeSolve(page);
  } else await solveByCube(page);
  await page.locator('main [data-ui="ResultTime.averages"]').waitFor({ timeout: LONG });
  const found = await places(page, '[data-ui="SolveFrame"]');
  inView(found, size, kind === 'by hand' ? ['Inspection'] : ['Moves', 'TPS'], what);
  assert.equal(found.row, 0, `${what}: the row to the solve before is on the result`);
  // The timer's cube is the result's, where it was.
  const cube = await page.locator('main [data-ui="ResultCube"] twisty-player').evaluateAll((players) => players.map((player) => {
    const { left, top, width, height } = player.getBoundingClientRect();
    return { before: (player as unknown as { __before?: number[] }).__before ?? null, now: [left, top, width, height] };
  }));
  assert.ok(cube.length === 1 && cube[0].before?.every((n, i) => Math.abs(n - cube[0].now[i]) < 1), `${what}: the timer's cube is the result's, in its place: ${JSON.stringify(cube)}`);
  await page.context().close();
  return `${what}: Next ends at ${Math.round(found.next!)} of ${size.height - size.bottom}`;
}

async function afterAttempt(browser: Browser, size: Size): Promise<string> {
  const what = `${browser.browserType().name()}, ${size.name}, a practice`;
  const page = await open(browser, size, '/pll/T');
  const practice = page.locator('a[href*="/practice?alg="]').first();
  const href = await practice.getAttribute('href', { timeout: LONG });
  await page.goto(`${BASE}${href}`);
  await timeAttempt(page);
  const found = await places(page, '[data-ui="SolveFrame"]');
  inView(found, size, ['Moves', 'TPS'], what);
  await page.context().close();
  return `${what}: Next ends at ${Math.round(found.next!)} of ${size.height - size.bottom}`;
}

/** The part of the window asked for as drawn, with `hidden` out of sight or not; the cube, which moves by itself, is always. */
async function drawn(page: Page, clip: { x: number; y: number; width: number; height: number }, hidden: string) {
  const style = await page.addStyleTag({ content: `main [data-ui="ResultCube"] * { visibility: hidden !important } ${hidden} { visibility: hidden !important }` });
  const picture = await page.screenshot({ clip, animations: 'disabled' });
  await style.evaluate((element) => (element as HTMLStyleElement).remove());
  return picture;
}

/** Whether the part looks the same without `hidden`. */
const sameWithout = async (page: Page, clip: { x: number; y: number; width: number; height: number }, hidden: string) => (await drawn(page, clip, hidden)).equals(await drawn(page, clip, 'none'));

async function rowIsWhole(browser: Browser, size: Size, judged: keyof typeof JUDGED): Promise<string> {
  const what = `${browser.browserType().name()}, ${size.name}, ${judged}, the record's line`;
  const page = await open(browser, size, '/solve/cfop');
  await scrambleComes(page);
  await keepSolves(page);
  if (size.right) await page.evaluate(() => { document.documentElement.setAttribute('data-side-strip', 'right'); });
  await solveByCube(page, JUDGED[judged]);
  const time = await page.locator('main [data-ui="ResultTime"]').textContent();
  if (judged !== 'best') assert.ok(time!.includes(judged === '+2' ? '+' : judged), `${what}: the time is ${time}`);
  assert.ok(await page.locator('main [data-ui="Figure"]', { hasText: 'Inspection' }).count() === 1, `${what}: no Inspection among the figures`);
  await places(page, '[data-ui="SolveFrame"]');
  const read = () => page.evaluate(() => {
    const box = (selector: string) => { const { left, top, right, bottom } = document.querySelector(`main [data-ui="SolveFrame"] ${selector}`)!.getBoundingClientRect(); return { left, top, right, bottom }; };
    return { row: box('[data-ui="RecordLine"]'), share: box('[data-ui="RecordLine"] > :last-child'), time: box('.tc-timer'), header: document.querySelector('[data-ui="AppHeader"]')!.getBoundingClientRect().bottom, cube: box('.tc-cube'), replay: box('.tc-replay'), foot: innerHeight, wide: innerWidth, y: scrollY };
  });
  /** The page scrolled there at once, and what is drawn by it. */
  const scroll = async (y: number) => {
    await page.evaluate((y) => new Promise((done) => { scrollTo({ top: y, behavior: 'instant' }); requestAnimationFrame(() => requestAnimationFrame(done)); }), y);
    return read();
  };
  const first = await read();
  // In two columns nothing passes under the cube.
  const beside = first.time.left >= first.cube.right;
  // As it is, a little on, and as far as it stays clear of the header: in the view at each.
  const most = Math.floor(first.row.top - first.header);
  assert.ok(most >= 0 && first.row.bottom <= first.cube.top, `${what}: it is at ${first.row.top} to ${first.row.bottom}, the header ends at ${first.header}, the cube begins at ${first.cube.top}`);
  const seen: number[] = [];
  for (const y of new Set([0, Math.floor(most / 2), most])) {
    const now = await scroll(y);
    if (seen.includes(now.y)) continue;
    seen.push(now.y);
    const covered = await page.evaluate(({ left, right, bottom }) => [0.02, 0.25, 0.5, 0.75, 0.98].filter((part) => !document.elementFromPoint(left + (right - left) * part, bottom - 1.5)?.closest('[data-ui="RecordLine"]')), now.share);
    assert.equal(covered.length, 0, `${what}, scrolled by ${now.y}: another part takes the presses along Share's lower edge`);
    const x = Math.floor(now.row.left), top = Math.floor(now.row.top);
    const clip = { x, y: top, width: Math.ceil(now.row.right) - x, height: Math.ceil(now.row.bottom) - top };
    assert.ok(await sameWithout(page, clip, 'main .tc-cube, main .tc-replay'), `${what}, scrolled by ${now.y}: the cube's ground or its replay's hides some of it (it ends at ${now.row.bottom}, the cube begins at ${now.cube.top})`);
  }
  // The replay kept in view, the time and its figures under the cube: nothing of them shows.
  if (!beside) {
    // Room to scroll in, in the frame that keeps it: a solve of few stages ends before the replay is kept.
    await page.evaluate(() => {
      const room = document.createElement('div');
      room.style.cssText = 'order: 9; flex: none; height: 100vh';
      document.querySelector('main [data-ui="SolveFrame"]')!.append(room);
    });
    const end = await scroll(first.y + first.replay.top);
    const from = first.y + first.replay.top - end.replay.top;
    assert.ok(end.replay.top < end.cube.bottom, `${what}: the replay is not kept under the cube`);
    for (const by of [1, 14, 40, 90]) {
      const now = await scroll(from + by);
      // The line under the buttons kept in view is drawn after the scroll is heard.
      await page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
      assert.ok(Math.abs(now.replay.top - end.replay.top) < 1, `${what}: the replay is not kept in view: at ${now.replay.top}, was at ${end.replay.top}`);
      const top = Math.max(0, Math.ceil(now.cube.top));
      const clip = { x: Math.ceil(now.cube.left), y: top, width: Math.floor(now.cube.right - now.cube.left) - 1, height: Math.floor(now.replay.bottom) - top };
      assert.ok(await sameWithout(page, clip, 'main .tc-timer, main .tc-timer *'), `${what}, ${by} px on from where the replay is kept: something shines through`);
    }
  }
  await page.context().close();
  return `${what}: whole at ${seen.join(', ')}${beside ? '' : ', nothing through the cube'}`;
}

async function onItsPage(browser: Browser) {
  const page = await open(browser, SIZES[1], '/solve/cfop');
  await scrambleComes(page);
  await keepSolves(page);
  await page.goto(`${BASE}/solve/cfop/records/detail?id=before-3`);
  const row = page.locator('main [data-ui="RecordNeighbours"]');
  await row.waitFor({ timeout: LONG });
  assert.equal(await row.locator('a').count(), 2, "on a solve's page, the ones before and after");
  await page.context().close();
}

const failures: string[] = [];
for (const type of [chromium, webkit]) {
  if (only && type.name() !== only) continue;
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  const views = [
    ...SIZES.flatMap((size) => KINDS.map((kind) => () => afterSolve(browser, size, kind))),
    ...SIZES.map((size) => () => afterAttempt(browser, size)),
    () => onItsPage(browser),
  ];
  const rows = ROW_SIZES.flatMap((size) => (Object.keys(JUDGED) as (keyof typeof JUDGED)[]).filter((judged) => judged === 'best' || size.width === 390 || size.width === 466).map((judged) => () => rowIsWhole(browser, size, judged)));
  const runs: (() => Promise<string | void>)[] = [...(part === 'row' ? [] : views), ...(part === 'views' ? [] : rows)];
  // Two at a time: nothing here is timed.
  await Promise.all([0, 1].map(async () => {
    for (let run = runs.shift(); run; run = runs.shift()) {
      await run().then((line) => { if (line) console.log(line); }, (error: Error) => { failures.push(error.message); console.error(`FAILED ${error.message}`); });
    }
  }));
  await browser.close();
}
assert.equal(failures.length, 0, `${failures.length} failed`);
console.log("ok: after a solve or an attempt, the figures and Next are in the first view; the row beside stays on a solve's page alone, and the record's line is whole");
