// Run with Node 24, against the app built with a stand-in Supabase:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=stand-in npm run build
//   npm start -- -p 3100
//   node scripts/verify-hold-timer-browser.mts [base URL] [--only chromium|webkit] [--place solve|practice|drill]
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
import assert from 'node:assert/strict';
import { chromium, webkit, type Browser, type BrowserType, type CDPSession, type Page } from 'playwright';
import { expectWorkingBrowser } from './browser-state.mts';

const args = process.argv.slice(2);
const option = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const only = option('--only');
const BASE = (args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'http://localhost:3100').replace(/\/$/, '');
const SUPABASE = 'http://127.0.0.1:54321';
const HOLD_MS = 300;
const RESULT = '[data-ui="ResultTime"], [data-ui="PracticeResult.time"], [data-ui="RepeatDrill.result"]';

const PLACES = [
  { name: 'solve', path: '/solve/cfop', press: '[data-ui="SolveFrame"] [data-press-near]:visible' },
  { name: 'practice', path: '/pll/T/practice?alg=alg-t', press: '[data-ui="SolveFrame"] [data-press-near]:visible' },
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
  'pll-app:practice-settings:v1': JSON.stringify({ aufDisplay: 'cube', trainerMode: 'standard', randomAuf: false, alignAuf: true, solves: { cfop: { inspection: false } } }),
  'pll-app:algorithms:v1': JSON.stringify([{
    id: 'alg-t', pllId: 'T', auf: 'U0', algorithm: "R U R' U' R' F R2 U' R' U' R U R' F'", times: [], isStarred: true, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
  }]),
};

async function open(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block', locale: 'en-US' });
  await context.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(request.url()).pathname;
    const json = (body: unknown) => route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (path === '/auth/v1/user') return json(user);
    if (path.startsWith('/auth/v1/token')) return json(session);
    if (path === '/rest/v1/rpc/is_developer') return json(true);
    if (path === '/rest/v1/rpc/save_account_data') return json(2);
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
  /** The next result to show blocks the thread for this long as it does. */
  resultTakes: number;
  /** The next press blocks the thread from `after` to `until` ms after it. */
  blockNext(after: number, until: number): void;
  made(input: 'mouse' | 'touch' | 'Space', x: number, y: number, ms: number, order: 'release first' | 'timer first' | 'both late'): Promise<void>;
}
declare global { interface Window { hold: Tools } }

function inPage([HOLD_MS, RESULT]: [number, string]) {
  const until = (time: number) => { while (performance.now() < time); };
  /** The next task, without a timer. */
  const next = () => new Promise<void>((resolve) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => resolve(); port2.postMessage(null); });
  let block: { after: number; until: number } | null = null;
  const down = (event: Event) => {
    if (event instanceof KeyboardEvent && (event.code !== 'Space' || event.repeat)) return;
    tools.press = event.timeStamp;
    tools.green = NaN;
    if (!block) return;
    const { after, until: end } = block;
    block = null;
    setTimeout(() => until(event.timeStamp + end), after);
  };
  const up = (event: Event) => { tools.release = event.timeStamp; };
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
    press: NaN, release: NaN, green: NaN, resultTakes: 0,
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
        return;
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

/** A press by the browser itself, let go `ms` later whether the page answers or not. Its length by the events. */
async function realPress(page: Page, touch: CDPSession | null, input: Input, x: number, y: number, ms: number, block: [number, number] | null): Promise<number> {
  if (block) await page.evaluate(([after, until]) => window.hold.blockNext(after, until), block);
  const send = (end: boolean): Promise<unknown> => {
    if (input === 'Space') return end ? page.keyboard.up('Space') : page.keyboard.down('Space');
    if (input === 'mouse') return end ? page.mouse.up() : page.mouse.down();
    return touch!.send('Input.dispatchTouchEvent', { type: end ? 'touchEnd' : 'touchStart', touchPoints: end ? [] : [{ x, y }] });
  };
  if (input === 'mouse') await page.mouse.move(x, y);
  const beforeDown = performance.now();
  await send(false);
  const afterDown = performance.now();
  await sleep(ms);
  const beforeUp = performance.now();
  await send(true);
  const afterUp = performance.now();
  const lasted = await page.evaluate(() => window.hold.release - window.hold.press);
  // The events' own times are the press's: no shorter and no longer than this script saw it.
  assert.ok(lasted >= beforeUp - afterDown - 5 && lasted <= afterUp - beforeDown + 5,
    `${input}: ${lasted} ms by the events, between ${beforeUp - afterDown} and ${afterUp - beforeDown} by this script`);
  return lasted;
}

async function check(browser: Browser, name: string, place: (typeof PLACES)[number]) {
  const context = await open(browser);
  context.setDefaultTimeout(15_000);
  const page = await context.newPage();
  page.on('pageerror', (error) => { if (!/Transition was aborted|ResizeObserver loop/.test(error.message)) failures.push(`${name}: ${error.message}`); });
  const touch = name === 'chromium' ? await context.newCDPSession(page) : null;
  await page.goto(`${BASE}${place.path}`);
  await page.locator(place.press).first().waitFor();
  if (place.name === 'solve') await page.waitForFunction(() => (document.querySelector('[data-ui="ScrambleMoves"]')?.textContent?.match(/[RLUDFB]/g)?.length ?? 0) >= 5);
  await sleep(600);
  const at = async () => { const box = (await page.locator(place.press).first().boundingBox())!; return [box.x + box.width / 2, box.y + box.height / 2] as const; };
  for (const input of INPUTS) {
    const where = `${name}, ${place.name}, ${input}`;
    for (const [ms, order] of [[500, 'release first'], [150, 'timer first'], [500, 'both late'], [150, 'both late']] as const) {
      const [x, y] = await at();
      await page.evaluate(([input, x, y, ms, order]) => window.hold.made(input, x, y, ms, order), [input, x, y, ms, order] as const);
      await expectAfter(page, ms >= HOLD_MS, `${where}: ${ms} ms, ${order}`);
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

  // Space on a practice's result goes on and holds at once.
  if (place.name !== 'practice') { await context.close(); return; }
  for (const [ms, order] of [[500, 'release first'], [150, 'timer first'], [500, 'both late'], [150, 'both late']] as const) {
    await realPress(page, touch, 'Space', 0, 0, 500, null);
    await sleep(200);
    await page.keyboard.press('Space');
    await page.locator('[data-ui="PracticeResult.time"]').waitFor();
    await page.evaluate(([ms, order]) => window.hold.made('Space', 0, 0, ms, order), [ms, order] as const);
    await expectAfter(page, ms >= HOLD_MS, `${name}, a practice's result, Space: ${ms} ms, ${order}`);
    await page.locator(place.press).first().waitFor();
  }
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
    await Promise.all(PLACES.filter((place) => !option('--place') || place.name === option('--place')).map((place) => check(browser, name, place)));
  } catch (error) {
    // What had gone wrong by then is told too.
    console.error(failures.join('\n'));
    throw error;
  }
  await browser.close();
  console.log(`${name}: ${((performance.now() - from) / 1000).toFixed(1)} s`);
}
assert.deepEqual(failures, [], `${failures.length} of ${checks} checks`);
console.log(`the hold timer with the page busy: ok (${checks} checks)`);
