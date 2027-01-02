// Run with Node 24, against the app built with a stand-in Supabase:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=stand-in npm run build
//   npm start -- -p 3100
//   node scripts/verify-hold-timer-browser.mts [base URL] [--only chromium|webkit] [--place solve|practice|drill] [--part times|rests]
//
// Holding to start the timer while the page is busy (useHoldTimer.ts), in
// Chromium and WebKit, on /solve/cfop, a practice without a setup and a drill
// (a developer's, so an account the browser plays), by the mouse, a finger
// and Space. The page's thread is blocked here, by a loop in the page, so
// nothing hangs on how busy the machine is.
//
// Made events: the release is made at its moment inside the loop (its
// timeStamp is when it was made) and handed over in the order that went
// wrong. A press of 500 ms whose release comes before the 300 ms timer has
// run starts; one of 150 ms whose release comes after it does not; and with
// press and release both waiting for the page, both do the same, the release
// not lost although it follows the press at once.
// Real presses: the mouse and Space of both browsers, a finger in Chromium
// (Playwright's WebKit has only taps), let go while the thread is blocked.
// How long they lasted is read from the events, checked against this script's
// own clock, and decides what must happen, so a slow machine cannot fail it.
// Also: the digits red, then green no sooner than 300 ms with the finger still
// down, and Space on a practice's result, which goes on and holds at once.
// And the Space that stops the timer, its result half a second in drawing:
// the result stays, and only the next Space goes on from it.
//
// The times taken: from the release to the press that stops, both real, with
// the page blocked as it is let go, as it is stopped, both and not at all
// (what a blocked page is told, it is told BLOCK_MS late or nearly). The time
// saved (the account's solve, the algorithm's time, the drill's attempt on
// the device), not only the one shown, is set against this script's own
// clock, within CLOCK_MS, and against the events' own times to the
// millisecond. The digits meanwhile never step back nor below zero. On
// /solve/cross, with an inspection, the inspection and the solve add up to
// the time from the first press to the last.
//
// The press that stops and rests (stop-press.ts): a finger down on the timer
// where the result has its Next, Try again, DNF, +2 or Retry, lifted after
// 200 ms, 800 ms and 3 s, presses none of them, by what the result shows and
// by what is saved, and a tap made after it does, also at once. So do two
// fingers, in either order of lifting and with the second one late, a touch
// the system takes away (pointercancel), the mouse, and WebKit's taps. No
// browser here gives a click while a second finger is down, so a browser that
// gives one for each is played by made events, as are a press whose end never
// comes, the app gone to the background, and a click without a press.
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type BrowserType, type CDPSession, type Page } from 'playwright';
import { expectWorkingBrowser } from './browser-state.mts';

const args = process.argv.slice(2);
const option = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const only = option('--only');
const BASE = (args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'http://localhost:3100').replace(/\/$/, '');
const SUPABASE = 'http://127.0.0.1:54321';
const HOLD_MS = 300;
/** How long the page is blocked around a press that starts or stops the time. */
const BLOCK_MS = 600;
/**
 * How far a saved time may be from this script's own clock: the way of the
 * two presses from here to the browser, which this script cannot see. 4 ms at
 * most were measured, 23 once with every core taken; a page that times by when it
 * hears of a press was off by 480 to 600. 100 lies far from both, so neither
 * a hiccup of a CI machine nor half of such a fault is taken for the other.
 */
const CLOCK_MS = 100;
const RESULT = '[data-ui="ResultTime"], [data-ui="PracticeResult.time"], [data-ui="RepeatDrill.result"]';

/** The timer's round button (docs/solve.md), what a hold starts on. */
const PRESS = '[data-ui="TimerRing"]:visible';
const PLACES = [
  { name: 'solve', path: '/solve/cfop', press: PRESS },
  { name: 'practice', path: '/pll/T/practice?alg=alg-t', press: PRESS },
  { name: 'drill', path: '/drills/alg-repeat', press: '[data-ui="RepeatDrill.timer"] [data-ui="TimerDigits"]' },
] as const;
type Input = 'mouse' | 'touch' | 'Space';
const INPUTS: Input[] = ['mouse', 'touch', 'Space'];
const sleep = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });

// --- A developer's account, played by the browser

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const USER_ID = '00000000-0000-4000-8000-000000000001';
const user = { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'developer@example.test', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const expires = Math.floor(Date.now() / 1000) + 86_400;
const accessToken = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: USER_ID, aud: 'authenticated', role: 'authenticated', exp: expires })}.sig`;
const session = { access_token: accessToken, token_type: 'bearer', expires_in: 86_400, expires_at: expires, refresh_token: 'refresh', user };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
const data = {
  'pll-app:locale:v1': 'en',
  // No inspection, so the first press holds; practice without a setup.
  'pll-app:practice-settings:v1': JSON.stringify({ aufDisplay: 'cube', trainerMode: 'standard', randomAuf: false, alignAuf: true, solves: { cfop: { inspection: false }, cross: { inspection: true } } }),
  'pll-app:algorithms:v1': JSON.stringify([{
    id: 'alg-t', pllId: 'T', auf: 'U0', algorithm: "R U R' U' R' F R2 U' R' U' R U R' F'", times: [], isStarred: true, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
  }]),
};

/** What the account was given to keep: solves, and the times of the practice's algorithm (seconds, in the order they came). */
interface Saved { solves: { ms: number; inspectionMs?: number }[]; practice: { id: string; seconds: number }[] }

async function open(browser: Browser, saved: Saved) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block', locale: 'en-US' });
  await context.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(request.url()).pathname;
    const json = (body: unknown) => route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (path === '/auth/v1/user') return json(user);
    if (path.startsWith('/auth/v1/token')) return json(session);
    if (path === '/rest/v1/rpc/is_developer') return json(true);
    if (path === '/rest/v1/rpc/save_account_data') {
      const list = JSON.parse(request.postDataJSON().p_data['pll-app:algorithms:v1']) as { id: string; times: Saved['practice'] }[];
      saved.practice.push(...list.find((a) => a.id === 'alg-t')!.times.filter(({ id }) => !saved.practice.some((time) => time.id === id)));
      return json(2);
    }
    if (path === '/rest/v1/rpc/save_solves') {
      saved.solves.push(...request.postDataJSON().p_solves);
      return json(request.postDataJSON().p_solves.length);
    }
    if (path.startsWith('/rest/v1/rpc/')) return json(null);
    if (path === '/rest/v1/account_data') {
      const row = { data, revision: 1 };
      return json((request.headers().accept ?? '').includes('vnd.pgrst.object') ? row : [row]);
    }
    return json([]);
  });
  await context.addInitScript((session) => {
    localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
    localStorage.setItem('cfop:dev-mode:v1', JSON.stringify({ enabled: true }));
    localStorage.setItem('pll-app:locale:v1', 'en');
  }, session);
  await context.addInitScript(inPage, [HOLD_MS, RESULT] as [number, string]);
  return context;
}

// --- In the page: what was pressed and when, the block, and the events made in it

interface Tools {
  /** The last press and release by their own times, and when the digits turned green. */
  press: number; release: number; green: number;
  /** How late the last press and release were handled. */
  pressLate: number; releaseLate: number;
  /** The digits as drawn from the next release (once `watchNext`) until the press after it. */
  watchNext: boolean; digits: number[];
  /** The next result to show blocks the thread for this long as it does. */
  resultTakes: number;
  /**
   * For how long the next F9, a key the app has no use for, blocks the
   * thread. Presses are handled in order, before the page's own tasks, so one
   * made after it finds the page blocked, however busy that is by itself.
   */
  blockByKey: number;
  /** The next press blocks the thread from `after` to `until` ms after it. */
  blockNext(after: number, until: number): void;
  /** Makes a press of `ms`; returns how long it was by its events (longer where the machine stopped the browser in between). */
  made(input: 'mouse' | 'touch' | 'Space', x: number, y: number, ms: number, order: 'release first' | 'timer first' | 'both late'): Promise<number>;
}
declare global { interface Window { hold: Tools } }

function inPage([HOLD_MS, RESULT]: [number, string]) {
  const until = (time: number) => { while (performance.now() < time); };
  /** The next task, without a timer. */
  const next = () => new Promise<void>((resolve) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => resolve(); port2.postMessage(null); });
  let watching = false;
  let block: { after: number; until: number } | null = null;
  const down = (event: Event) => {
    if (event instanceof KeyboardEvent && event.code === 'F9' && tools.blockByKey) {
      const end = performance.now() + tools.blockByKey;
      tools.blockByKey = 0;
      until(end);
    }
    if (event instanceof KeyboardEvent && (event.code !== 'Space' || event.repeat)) return;
    tools.press = event.timeStamp;
    tools.pressLate = performance.now() - event.timeStamp;
    watching = false;
    tools.green = NaN;
    if (!block) return;
    const { after, until: end } = block;
    block = null;
    setTimeout(() => until(event.timeStamp + end), Math.max(0, after - tools.pressLate));
  };
  const up = (event: Event) => {
    if (event instanceof KeyboardEvent && event.code !== 'Space') return;
    tools.release = event.timeStamp;
    tools.releaseLate = performance.now() - event.timeStamp;
    if (!tools.watchNext) return;
    tools.watchNext = false;
    tools.digits = [];
    watching = true;
  };
  const watch = () => {
    const digits = document.querySelector('[data-ui="TimerDigits"]')?.textContent;
    if (watching && digits) tools.digits.push(Number(digits));
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
  addEventListener('pointerdown', down, true);
  addEventListener('keydown', down, true);
  addEventListener('pointerup', up, true);
  addEventListener('keyup', up, true);
  new MutationObserver(() => {
    if (Number.isNaN(tools.green) && document.querySelector('[data-ui="TimerDigits"].text-emerald-600')) tools.green = performance.now();
    if (tools.resultTakes && document.querySelector(RESULT)) {
      const end = performance.now() + tools.resultTakes;
      tools.resultTakes = 0;
      until(end);
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });

  const tools: Tools = {
    press: NaN, release: NaN, green: NaN, resultTakes: 0, pressLate: NaN, releaseLate: NaN, watchNext: false, digits: [], blockByKey: 0,
    blockNext(after, until) { block = { after, until }; },
    async made(input, x, y, ms, order) {
      const target = input === 'Space' ? document.body : document.elementFromPoint(x, y)!;
      const make = (end: boolean) => (input === 'Space'
        ? new KeyboardEvent(end ? 'keyup' : 'keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true })
        : new PointerEvent(end ? 'pointerup' : 'pointerdown', {
          pointerId: 71, pointerType: input, isPrimary: true, button: 0, buttons: end ? 0 : 1, clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true,
        }));
      await next();
      const press = make(false);
      if (order === 'both late') {
        until(press.timeStamp + ms);
        const release = make(true);
        until(press.timeStamp + 600);
        target.dispatchEvent(press);
        await next();
        document.body.dispatchEvent(release);
        return release.timeStamp - press.timeStamp;
      }
      target.dispatchEvent(press);
      await next();
      until(press.timeStamp + ms);
      const release = make(true);
      if (order === 'timer first') {
        until(press.timeStamp + HOLD_MS + 100);
        // Timers run in the order they are due: the hold's before this one.
        await new Promise((resolve) => { setTimeout(resolve, 0); });
        await next();
      }
      document.body.dispatchEvent(release);
      return release.timeStamp - press.timeStamp;
    },
  };
  window.hold = tools;
}

// --- What the screen shows

type Shown = 'idle' | 'red' | 'green' | 'running';
const shown = (page: Page) => page.evaluate(async (): Promise<Shown> => {
  const digits = () => document.querySelector<HTMLElement>('[data-ui="TimerDigits"]');
  if (digits()?.classList.contains('text-rose-600')) return 'red';
  if (digits()?.classList.contains('text-emerald-600')) return 'green';
  if (!document.documentElement.hasAttribute('data-timer-focus')) return 'idle';
  // Running: the digits go on, however slowly this machine draws them.
  const text = digits()?.textContent, end = performance.now() + 3000;
  while (performance.now() < end) {
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    if (digits() !== null && digits()!.textContent !== text) return 'running';
  }
  return 'idle';
});

let checks = 0;
const failures: string[] = [];
/** The timer runs or it is back where it was, then dropped with Escape for the next case. */
async function expectAfter(page: Page, started: boolean, what: string) {
  await sleep(80);
  const now = await shown(page);
  checks++;
  if (now !== (started ? 'running' : 'idle')) failures.push(`${what}: ${now}, not ${started ? 'running' : 'idle'}`);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-timer-focus'));
}

/** Once a page just opened is done with work of its own (its cube, its first view transition): its thread free for 300 ms. */
const settled = (page: Page) => page.evaluate(async () => {
  for (let last = performance.now(), since = last; last - since < 300;) {
    await new Promise((resolve) => { setTimeout(resolve, 10); });
    const now = performance.now();
    if (now - last > 50) since = now;
    last = now;
  }
});

/**
 * The middle of the place to press, once a press there reaches it: during a
 * view transition (the page's first comes late on a busy machine) presses go
 * to the root element.
 */
async function middle(page: Page, press: string): Promise<readonly [number, number]> {
  const box = (await page.locator(press).first().boundingBox())!;
  const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await page.waitForFunction(([x, y]) => ![null, document.documentElement].includes(document.elementFromPoint(x, y) as HTMLElement | null), at);
  return at;
}

/** The page blocked for BLOCK_MS, 60 ms ago. Not waited for: it answers once it is free again. */
async function block(page: Page) {
  await page.evaluate((ms) => { window.hold.blockByKey = ms; }, BLOCK_MS);
  void page.keyboard.press('F9');
  await sleep(60);
}

/** A press's start or end, by the browser itself. */
async function send(page: Page, touch: CDPSession | null, input: Input, x: number, y: number, end: boolean): Promise<void> {
  if (input === 'Space') await (end ? page.keyboard.up('Space') : page.keyboard.down('Space'));
  else if (input === 'mouse') await (end ? page.mouse.up() : page.mouse.down());
  else await touch!.send('Input.dispatchTouchEvent', { type: end ? 'touchEnd' : 'touchStart', touchPoints: end ? [] : [{ x, y }] });
}

/** A press by the browser itself, let go `ms` later whether the page answers or not. Its length by the events. */
async function realPress(page: Page, touch: CDPSession | null, input: Input, x: number, y: number, ms: number, block: [number, number] | null): Promise<number> {
  if (block) await page.evaluate(([after, until]) => window.hold.blockNext(after, until), block);
  if (input === 'mouse') await page.mouse.move(x, y);
  const beforeDown = performance.now();
  await send(page, touch, input, x, y, false);
  const afterDown = performance.now();
  await sleep(ms);
  const beforeUp = performance.now();
  await send(page, touch, input, x, y, true);
  const afterUp = performance.now();
  const lasted = await page.evaluate(() => window.hold.release - window.hold.press);
  // The events' own times are the press's: no shorter and no longer than this script saw it.
  assert.ok(lasted >= beforeUp - afterDown - 5 && lasted <= afterUp - beforeDown + 5,
    `${input}: ${lasted} ms by the events, between ${beforeUp - afterDown} and ${afterUp - beforeDown} by this script`);
  return lasted;
}

// --- The times taken

const BLOCKS = [['not blocked', false, false], ['blocked as it starts', true, false], ['blocked as it stops', false, true], ['blocked at both', true, true]] as const;
/** The largest differences seen, by the script's clock and by the events'. */
const off = { clock: 0, events: 0 };
/** How much longer than asked a made press was, at most. */
let overrun = 0;

/**
 * One time taken by real presses, the page blocked as the press is let go
 * and as the one that stops is made, and what was saved of it.
 */
async function time(page: Page, touch: CDPSession | null, saved: Saved, place: (typeof PLACES)[number], input: Input, start: boolean, stop: boolean, where: string, inspect = false) {
  const [x, y] = await middle(page, place.press);
  const late = async (key: 'pressLate' | 'releaseLate') => assert.ok(await page.evaluate((key) => window.hold[key], key) > BLOCK_MS / 3, `${where}: the page was busy at the ${key === 'pressLate' ? 'press' : 'release'}`);
  if (input === 'mouse') await page.mouse.move(x, y);
  let inspected = { at: 0, sent: 0 };
  if (inspect) {
    // A tap starts the inspection, handled late as well.
    await block(page);
    const sent = performance.now();
    await send(page, touch, input, x, y, false);
    await send(page, touch, input, x, y, true);
    await late('pressLate');
    inspected = { at: await page.evaluate(() => window.hold.press), sent };
    await sleep(300);
  }
  await page.evaluate(() => { window.hold.watchNext = true; });
  await send(page, touch, input, x, y, false);
  await sleep(440);
  await (start ? block(page) : sleep(60));
  const released = performance.now();
  await send(page, touch, input, x, y, true);
  await sleep(Math.max(100, released + BLOCK_MS + 500 - performance.now()));
  if (start) await late('releaseLate');
  const from = await page.evaluate(() => window.hold.release);
  if (stop) await block(page);
  const kept = () => (place.name === 'solve' ? saved.solves : saved.practice).length;
  const before = kept();
  const stopped = performance.now();
  await send(page, touch, input, x, y, false);
  await send(page, touch, input, x, y, true);
  if (stop) await late('pressLate');
  await page.locator(RESULT).first().waitFor().catch(() => assert.fail(`${where}: no result`));
  const { to, digits, text } = await page.evaluate((RESULT) => ({
    to: window.hold.press, digits: window.hold.digits, text: document.querySelector<HTMLElement>(RESULT)!.innerText,
  }), RESULT);
  let ms: number, inspectionMs: number | undefined;
  if (place.name === 'drill') ms = await page.evaluate(() => JSON.parse(localStorage.getItem('cfop:drills:v1')!).reps.at(-1).ms);
  else {
    for (const end = performance.now() + 10_000; kept() === before;) {
      assert.ok(performance.now() < end, `${where}: saved`);
      await sleep(20);
    }
    if (place.name === 'solve') ({ ms, inspectionMs } = saved.solves.at(-1)!);
    else ms = Math.round(saved.practice.at(-1)!.seconds * 1000);
  }
  const compare = (what: string, got: number, byClock: number, byEvents: number) => {
    checks += 2;
    off.clock = Math.max(off.clock, Math.abs(got - byClock));
    off.events = Math.max(off.events, Math.abs(got - byEvents));
    if (Math.abs(got - byClock) > CLOCK_MS) failures.push(`${where}: ${what} ${got} ms saved, ${Math.round(byClock)} by this script's clock`);
    if (Math.abs(got - byEvents) > 1) failures.push(`${where}: ${what} ${got} ms saved, ${Math.round(byEvents)} by the events`);
  };
  compare('the time', ms, stopped - released, to - from);
  if (inspect) {
    compare('the inspection', inspectionMs!, released - inspected.sent, from - inspected.at);
    compare('the inspection and the time together', inspectionMs! + ms, stopped - inspected.sent, to - inspected.at);
  }
  checks += 2;
  if (!(text.replace(/\s+(?=\d{3}\b)/g, '').match(/\d+\.\d+/g) ?? []).some((figure) => Math.abs(Number(figure) * 1000 - ms) <= 10)) failures.push(`${where}: ${ms} ms saved, shown as ${text.slice(0, 60)}`);
  if (digits.length === 0 || digits.some((figure, i) => !(figure >= (digits[i - 1] ?? 0)))) failures.push(`${where}: the digits went ${digits.join(' ')}`);
  // On to the next, by a press later than the one that stopped.
  await sleep(420);
  await page.keyboard.press('Space');
  await page.locator(place.press).first().waitFor();
  await page.locator(RESULT).first().waitFor({ state: 'detached' });
}

const scrambled = (page: Page) => page.waitForFunction(() => (document.querySelector('[data-ui="ScrambleMoves"]')?.textContent?.match(/[RLUDFB]/g)?.length ?? 0) >= 5);

async function check(browser: Browser, name: string, place: (typeof PLACES)[number]) {
  const saved: Saved = { solves: [], practice: [] };
  const context = await open(browser, saved);
  context.setDefaultTimeout(15_000);
  const page = await context.newPage();
  page.on('pageerror', (error) => { if (!/Transition was aborted/.test(error.message)) failures.push(`${name}: ${error.message}`); });
  const touch = name === 'chromium' ? await context.newCDPSession(page) : null;
  await page.goto(`${BASE}${place.path}`);
  await page.locator(place.press).first().waitFor();
  if (place.name === 'solve') await scrambled(page);
  await sleep(600);
  await settled(page);
  const at = () => middle(page, place.press);
  for (const input of INPUTS) {
    const where = `${name}, ${place.name}, ${input}`;
    for (const [ms, order] of [[500, 'release first'], [150, 'timer first'], [500, 'both late'], [150, 'both late']] as const) {
      const [x, y] = await at();
      const lasted = await page.evaluate(([input, x, y, ms, order]) => window.hold.made(input, x, y, ms, order), [input, x, y, ms, order] as const);
      overrun = Math.max(overrun, lasted - ms);
      await expectAfter(page, lasted >= HOLD_MS, `${where}: ${Math.round(lasted)} ms, ${order}`);
    }
    if (input === 'touch' && !touch) continue;
    for (const [ms, block] of [[500, [100, 900]], [150, [50, 700]]] as const) {
      const [x, y] = await at();
      const lasted = await realPress(page, touch, input, x, y, ms, [...block]);
      if (ms >= HOLD_MS) assert.ok(lasted >= HOLD_MS, `${where}: held ${lasted} ms`);
      await expectAfter(page, lasted >= HOLD_MS, `${where}: a real press of ${Math.round(lasted)} ms, the page blocked`);
    }
  }

  // Nothing in the way: red, then green no sooner than 300 ms after the press, still held.
  const [x, y] = await at();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForFunction(() => !Number.isNaN(window.hold.green));
  const green = await page.evaluate(() => window.hold.green - window.hold.press);
  checks++;
  if (green < HOLD_MS - 2) failures.push(`${name}, ${place.name}: green after ${green} ms`);
  if (await shown(page) !== 'green') failures.push(`${name}, ${place.name}: not green while held`);
  await page.mouse.up();
  await expectAfter(page, true, `${name}, ${place.name}: let go when green`);

  // The Space that stops it does not go on from the result too, however long that takes to draw.
  await realPress(page, touch, 'Space', 0, 0, 500, null);
  await sleep(200);
  await page.evaluate(() => { window.hold.resultTakes = 500; });
  await page.keyboard.press('Space');
  await sleep(100);
  checks++;
  assert.equal(await page.evaluate(() => window.hold.resultTakes), 0, `${name}, ${place.name}: a result showed`);
  if (await page.locator(RESULT).count() === 0) failures.push(`${name}, ${place.name}: the Space that stopped the timer went on from its result`);
  else {
    await sleep(500);
    await page.keyboard.press('Space');
    await page.locator(RESULT).first().waitFor({ state: 'detached' });
  }
  await page.locator(place.press).first().waitFor();

  // The times taken, as saved.
  const inputs = INPUTS.filter((input) => input !== 'touch' || touch);
  for (const input of inputs) {
    for (const [what, start, stop] of BLOCKS) {
      if (place.name === 'solve') await scrambled(page);
      await time(page, touch, saved, place, input, start, stop, `${name}, ${place.name}, ${input}, ${what}`);
    }
  }
  if (place.name === 'solve') {
    await page.goto(`${BASE}/solve/cross`);
    await scrambled(page);
    await settled(page);
    for (const input of inputs) {
      await scrambled(page);
      await time(page, touch, saved, place, input, true, true, `${name}, an inspection, ${input}, blocked at all three`, true);
    }
  }

  // Space on a practice's result goes on and holds at once.
  if (place.name !== 'practice') { await context.close(); return; }
  for (const [ms, order] of [[500, 'release first'], [150, 'timer first'], [500, 'both late'], [150, 'both late']] as const) {
    await realPress(page, touch, 'Space', 0, 0, 500, null);
    await sleep(200);
    await page.keyboard.press('Space');
    await page.locator(RESULT).first().waitFor();
    const lasted = await page.evaluate(([ms, order]) => window.hold.made('Space', 0, 0, ms, order), [ms, order] as const);
    overrun = Math.max(overrun, lasted - ms);
    await expectAfter(page, lasted >= HOLD_MS, `${name}, a practice's result, Space: ${Math.round(lasted)} ms, ${order}`);
    await page.locator(place.press).first().waitFor();
  }
  await context.close();
}

// --- The press that stops, resting

/** A page each: the buttons a finger rests on for each length, and the one every other way of pressing is tried on. */
/** A solve's time, which a press opens the penalties from (PenaltySwitch). */
const TIME = 'the time';
const RESTS: { place: (typeof PLACES)[number]; buttons: string[]; ways: string | null }[] = [
  { place: PLACES[0], buttons: [TIME], ways: null },
  { place: PLACES[0], buttons: ['Next', 'Try again'], ways: null },
  { place: PLACES[0], buttons: [], ways: TIME },
  { place: PLACES[1], buttons: ['Retry'], ways: 'Retry' },
  { place: PLACES[2], buttons: ['Next'], ways: 'Next' },
];

async function rests(browser: Browser, name: string, { place, buttons, ways }: (typeof RESTS)[number]) {
  const saved: Saved = { solves: [], practice: [] };
  const context = await open(browser, saved);
  context.setDefaultTimeout(15_000);
  const page = await context.newPage();
  page.on('pageerror', (error) => { if (!/Transition was aborted/.test(error.message)) failures.push(`${name}: ${error.message}`); });
  const cdp = name === 'chromium' ? await context.newCDPSession(page) : null;
  /** The fingers down now, each [x, y, id]. */
  const fingers = (type: 'touchStart' | 'touchEnd' | 'touchCancel', ...down: [number, number, number][]) =>
    cdp!.send('Input.dispatchTouchEvent', { type, touchPoints: down.map(([x, y, id]) => ({ x, y, id })) });
  await page.goto(`${BASE}${place.path}`);
  await page.locator(place.press).first().waitFor();
  await settled(page);
  // The round button's screens take no press on the result for half a second after the stop (pressesSettle), and a click without one for a while more.
  const guarded = await page.locator('[data-ui="TimerRing"]:visible').count() > 0;
  let stoppedAt = 0;
  const settle = (ms = 520) => sleep(guarded ? Math.max(0, stoppedAt + ms - performance.now()) : 0);

  const result = page.locator(RESULT).first();
  /** A button's label; a drill's Next is New session at the end of one. */
  const label = (text: string) => (place.name === 'drill' && text === 'Next' ? '^\\s*(Next|New session)' : `^\\s*${text.replace('+', '\\+')}`);
  const button = (text: string) => text === TIME ? page.locator('main [data-ui="PenaltySwitch.time"]:visible') : page.locator('main button:visible').filter({ hasText: new RegExp(label(text)) }).last();
  const isUnder = (text: string, x: number, y: number) => page.evaluate(([label, x, y]) => {
    const under = document.elementFromPoint(x, y)?.closest('button');
    return label === null ? under?.dataset.ui === 'PenaltySwitch.time' : new RegExp(label).test(under?.textContent ?? '');
  }, [text === TIME ? null : label(text), x, y] as const);
  /** Each solve's penalty as it should be saved, in order; of a practice or a drill, one for each attempt. */
  const want: (string | undefined)[] = [];
  const spots = new Map<string, readonly [number, number]>();

  /** On from the result by Space, a press later than the one that stopped. */
  const goOn = async () => {
    if (await result.count() === 0) return;
    await sleep(420);
    await page.keyboard.press('Space');
    await result.waitFor({ state: 'detached' });
  };
  /** Runs the timer and stops it by `down` where the result then has `text`; returns where. `up` lets go of what `down` pressed, where the result has it elsewhere. */
  const stopOver = async (text: string, down: (x: number, y: number) => Promise<unknown>, up: () => Promise<unknown> = () => (cdp ? fingers('touchEnd') : page.mouse.up())) => {
    for (let known = 0; ; known++) {
      await page.locator(place.press).first().waitFor();
      if (place.name === 'solve') await scrambled(page);
      await page.keyboard.down('Space');
      await sleep(HOLD_MS + 60);
      await page.keyboard.up('Space');
      await sleep(120);
      const at = spots.get(text);
      want.push(undefined);
      if (at) {
        await down(...at);
        await result.waitFor();
        stoppedAt = performance.now();
        if (await isUnder(text, ...at)) return at;
      } else await page.keyboard.press('Space');
      // Not known yet, or this result is laid out otherwise (the first one's is): seen now, and stopped there the next time.
      assert.ok(known < 4, `${name}, ${place.name}: ${text} stays in one place`);
      if (at) await up();
      await result.waitFor();
      await sleep(400);
      const box = (await button(text).boundingBox())!;
      spots.set(text, [box.x + box.width / 2, box.y + box.height / 2]);
      await goOn();
    }
  };
  /** The result is still there, with no penalty, and none offered. */
  const stays = async (where: string) => {
    checks++;
    if (await result.count() === 0) failures.push(`${where}: the result is gone`);
    else for (const on of await page.locator('main :is([data-ui="PenaltySwitch.time"][aria-expanded="true"], [data-ui="PenaltySwitch"] [aria-pressed="true"])').all()) failures.push(`${where}: ${await on.getAttribute('aria-label')} is on`);
  };
  /** A new press on `text` did what it says. */
  const acts = async (text: string, where: string) => {
    checks++;
    if (text === TIME) want[want.length - 1] = 'dnf';
    const done = text === TIME ? page.locator('main [data-ui="PenaltySwitch.time"][aria-expanded="true"]').waitFor({ timeout: 5000 }) : result.waitFor({ state: 'detached', timeout: 5000 });
    await done.then(async () => {
      if (text !== TIME) return;
      await page.locator('main [data-ui="PenaltySwitch"] button').filter({ hasText: 'DNF' }).click({ timeout: 5000 });
      await page.locator('main [data-ui="PenaltySwitch"] [aria-pressed="true"]').waitFor({ state: 'attached', timeout: 5000 });
    }).catch(() => { failures.push(`${where}: a new press on ${text} did nothing`); });
    await goOn();
  };
  const tap = async (x: number, y: number) => {
    if (!cdp) return page.touchscreen.tap(x, y);
    await fingers('touchStart', [x, y, 0]);
    await sleep(40);
    await fingers('touchEnd');
  };
  /** Where a second finger of the slap lands: on the result, off its buttons. */
  const BESIDE = [195, 250] as const;

  for (const text of cdp ? buttons : []) {
    for (const ms of [200, 800, 3000]) {
      const where = `${name}, ${place.name}, a finger resting ${ms} ms on ${text}`;
      const [x, y] = await stopOver(text, (x, y) => fingers('touchStart', [x, y, 0]));
      await sleep(ms);
      assert.ok(await isUnder(text, x, y), `${where}: still over it`);
      await fingers('touchEnd');
      await sleep(250);
      await stays(where);
      await settle();
      await tap(x, y);
      await acts(text, where);
    }
  }
  const text = ways ?? '';
  const at = `${name}, ${place.name}, ${text}`;
  if (cdp && ways) {
    {
      const [x, y] = await stopOver(text, (x, y) => fingers('touchStart', [x, y, 0]));
      await sleep(60);
      await fingers('touchEnd');
      await sleep(40);
      if (guarded) {
        await tap(x, y);
        await sleep(60);
        await stays(`${at}, a tap in the half second after the stop`);
      }
      await settle();
      await tap(x, y);
      await acts(text, `${at}, a tap right after the one that stopped`);
    }
    // Two fingers of one slap, or the second on purpose while the first rests (600 ms).
    for (const [what, apart, lifts] of [['the first up first', 20, 0], ['the second up first', 20, 1], ['the second late', 600, 1]] as const) {
      for (const onIt of [0, 1] as const) {
        const where = `${at}, two fingers, ${what}, ${onIt ? 'the second' : 'the first'} on it`;
        const spot = (x: number, y: number, finger: 0 | 1) => [...(finger === onIt ? [x, y] : BESIDE), finger] as [number, number, number];
        const [x, y] = await stopOver(text, async (x, y) => {
          await fingers('touchStart', spot(x, y, 0));
          await sleep(apart);
          await fingers('touchStart', spot(x, y, 0), spot(x, y, 1));
        });
        await sleep(apart > 100 ? 60 : 800);
        await fingers('touchEnd', spot(x, y, lifts ? 0 : 1));
        await sleep(100);
        await stays(where);
        await fingers('touchEnd');
        await sleep(200);
        await stays(where);
        await settle();
        await tap(x, y);
        await acts(text, where);
      }
    }
    {
      const [x, y] = await stopOver(text, (x, y) => fingers('touchStart', [x, y, 0]));
      await sleep(800);
      await fingers('touchCancel');
      await sleep(40);
      await stays(`${at}, a touch the system took`);
      await settle();
      await tap(x, y);
      await acts(text, `${at}, a touch the system took`);
    }
  }
  if (!cdp && ways) {
    const [x, y] = await stopOver(text, tap);
    await sleep(100);
    await stays(`${at}, a tap that stops`);
    await settle();
    await tap(x, y);
    await acts(text, `${at}, a tap that stops`);
  }
  if (ways) {
    for (const ms of [100, 800]) {
      const [x, y] = await stopOver(text, async (x, y) => { await page.mouse.move(x, y); await page.mouse.down(); }, () => page.mouse.up());
      await sleep(ms);
      await page.mouse.up();
      await sleep(40);
      await stays(`${at}, the mouse held ${ms} ms`);
      await settle();
      await page.mouse.click(x, y);
      await acts(text, `${at}, the mouse held ${ms} ms`);
    }
    /** A made press's start, end or click, on what is there. A click is a finger's (detail 1), whatever the browser gives of its own. */
    const make = (steps: [type: 'pointerdown' | 'pointerup' | 'click', id: number, primary: boolean, x: number, y: number][]) => page.evaluate((steps) => {
      for (const [type, pointerId, isPrimary, clientX, clientY] of steps) {
        document.elementFromPoint(clientX, clientY)!.dispatchEvent(new PointerEvent(type, { pointerId, isPrimary, pointerType: 'touch', detail: type === 'click' ? 1 : 0, clientX, clientY, button: 0, bubbles: true, cancelable: true, composed: true }));
      }
    }, steps);
    const whole = (x: number, y: number) => make([['pointerdown', 79, true, x, y], ['pointerup', 79, true, x, y], ['click', 79, true, x, y]]);
    {
      const where = `${at}, a click for each of two fingers`;
      const [x, y] = await stopOver(text, (x, y) => make([['pointerdown', 71, true, ...BESIDE], ['pointerdown', 72, false, x, y]]));
      await sleep(800);
      await make([['pointerup', 72, false, x, y], ['click', 72, false, x, y]]);
      await stays(where);
      await make([['pointerup', 71, true, x, y], ['click', 71, true, x, y]]);
      await sleep(40);
      await stays(where);
      await settle();
      await whole(x, y);
      await acts(text, where);
    }
    {
      const [x, y] = await stopOver(text, (x, y) => make([['pointerdown', 71, true, x, y]]));
      await settle();
      await whole(x, y);
      await acts(text, `${at}, the stop's end never came`);
    }
    {
      const [x, y] = await stopOver(text, (x, y) => make([['pointerdown', 71, true, x, y]]));
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
        delete (document as { visibilityState?: unknown }).visibilityState;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await settle(1300);
      await make([['click', 79, true, x, y]]);
      await acts(text, `${at}, the app was in the background`);
    }
    {
      const [x, y] = await stopOver(text, (x, y) => make([['pointerdown', 71, true, x, y], ['pointerup', 71, true, x, y]]));
      await sleep(800);
      await settle(1300);
      await make([['click', 79, true, x, y]]);
      await acts(text, `${at}, a click without a press`);
    }
  }

  // Everything as it is kept: no attempt lost or taken twice, no penalty but those pressed on purpose.
  const kept = async () => {
    if (place.name === 'drill') return page.evaluate(() => (JSON.parse(localStorage.getItem('cfop:drills:v1')!).reps as unknown[]).map(() => null));
    if (place.name === 'practice') return saved.practice.map(() => null);
    const last = new Map<string, string | null>();
    for (const solve of saved.solves as unknown as { id: string; penalty?: string }[]) last.set(solve.id, solve.penalty ?? null);
    return [...last.values()];
  };
  const wanted = JSON.stringify(want.map((penalty) => penalty ?? null));
  for (const end = performance.now() + 5000; JSON.stringify(await kept()) !== wanted && performance.now() < end;) await sleep(50);
  await sleep(200);
  checks++;
  const got = JSON.stringify(await kept());
  if (got !== wanted) failures.push(`${name}, ${place.name}, ${ways ?? buttons.join(' and ')}: saved ${got}, not ${wanted}`);
  await context.close();
}

for (const type of [chromium, webkit] as BrowserType[]) {
  const name = type.name();
  if (only && name !== only) continue;
  const from = performance.now();
  const browser = await type.launch();
  await expectWorkingBrowser(browser);
  // The three at once: each page has a thread of its own to block.
  try {
    const wanted = (place: (typeof PLACES)[number]) => !option('--place') || place.name === option('--place');
    if (option('--part') !== 'rests') await Promise.all(PLACES.filter(wanted).map((place) => check(browser, name, place)));
    const timed = performance.now();
    if (option('--part') !== 'times') await Promise.all(RESTS.filter(({ place, ways }) => wanted(place) && (ways || name === 'chromium')).map((rest) => rests(browser, name, rest)));
    console.log(`${name}: the resting presses in ${((performance.now() - timed) / 1000).toFixed(1)} s`);
  } catch (error) {
    // What had gone wrong by then is told too.
    console.error(failures.join('\n'));
    throw error;
  }
  await browser.close();
  console.log(`${name}: ${((performance.now() - from) / 1000).toFixed(1)} s; saved times off by ${off.clock.toFixed(1)} ms at most by this script's clock, ${off.events.toFixed(1)} by the events; made presses up to ${overrun.toFixed(0)} ms too long`);
}
assert.deepEqual(failures, [], `${failures.length} of ${checks} checks`);
console.log(`the hold timer with the page busy: ok (${checks} checks)`);
