// Run with Node 24, against a running app (npm run build && npm start):
// node scripts/verify-case-playback.mts [base URL, default http://localhost:3000] [--rest=<seconds, default 2>] [--shots=<folder>]
//
// A case's page (CaseDetail, CasePlayback): opened, it shows its figure; an
// algorithm played turns it into a 3D cube that stays, drawing nothing more,
// where it ends or is stopped, however long. Played again from its row it
// starts from the first move; the first step shows the case as it was, also
// asked for as a play is about to begin; a press as the page opens is kept;
// no frame is empty or faint, from the figure to a cube, or from one cube to
// the next; made again (scrolled away and back) it comes back at rest, not playing; and
// leaving the page takes it away. With WebGL, refused it, and with Reduce Motion.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium, type Page } from 'playwright';

const option = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const BASE = (process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const REST_MS = Number(option('rest') ?? 2) * 1000;
const SHOTS = option('shots');
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const SCREENS = [
  { name: 'light', viewport: { width: 669, height: 819 }, colorScheme: 'light', locale: 'en-US' },
  { name: 'dark-ja', viewport: { width: 390, height: 844 }, colorScheme: 'dark', locale: 'ja-JP' },
] as const;
const WAYS = ['webgl', 'refused', 'reduced'] as const;
const PATHS = ['/pll/Ua', '/oll/OLL-21', '/f2l/F2L-1'];
const PLAYED = '[data-ui="CaseDetail.player"] twisty-player';

/** In the page: draws counted (WebGL's, and a flat cube's changes), WebGL refused when asked. */
function watchDraws(refused: boolean) {
  const w = window as unknown as { __draws: number };
  w.__draws = 0;
  for (const name of ['drawArrays', 'drawElements'] as const) {
    const draw = WebGL2RenderingContext.prototype[name] as (...args: unknown[]) => void;
    (WebGL2RenderingContext.prototype as unknown as Record<string, unknown>)[name] = function (this: WebGL2RenderingContext, ...args: unknown[]) { w.__draws++; return draw.apply(this, args); };
  }
  if (!refused) return;
  const set = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (this: Element, name: string, value: string) { if (name === 'd' && this.isConnected) w.__draws++; return set.call(this, name, value); };
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
    return /webgl/.test(type) ? null : get.call(this, type as '2d', ...rest as []);
  } as typeof HTMLCanvasElement.prototype.getContext;
}

/** In the page: the frames in which the case's place shows neither its figure nor a whole cube. */
function watchEmpty() {
  const w = window as unknown as { __empty: string[] };
  w.__empty = [];
  /** The least opacity from a cube's drawing up to its player, through cubing.js's closed shadow roots; 0 with none. */
  const faint = (root: ParentNode): number => {
    let least = 0;
    for (const element of root.querySelectorAll('*')) {
      const inner = (element as HTMLElement & { contentWrapper?: HTMLElement }).contentWrapper?.getRootNode();
      const own = element.matches('canvas, svg') ? 1 : inner instanceof ShadowRoot ? faint(inner) : 0;
      let opacity = own;
      for (let at: Element | null = element; opacity && at; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity);
      least = Math.max(least, opacity);
    }
    return least;
  };
  const look = () => {
    const place = document.querySelector('[data-ui="CaseDetail.cube"] > div');
    if (place) {
      const [figure, ...cubes] = place.children;
      const cube = Math.max(0, ...cubes.map(faint));
      if (getComputedStyle(figure).visibility !== 'visible' && cube < 0.99) w.__empty.push(`${Math.round(performance.now())} ms: ${cube.toFixed(2)}`);
    }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}
const draws = (page: Page) => page.evaluate(() => (window as unknown as { __draws: number }).__draws);
const row = (page: Page, i = 0) => page.locator('[data-ui="AlgorithmRow.play"]').nth(i);
const moving = async (page: Page, i = 0) => (await row(page, i).getAttribute('aria-pressed')) === 'true';
/** Where the played cube stands: its time, and the time its algorithm ends at. */
const stands = (page: Page) => page.locator(PLAYED).evaluate(async (player) => {
  const model = (player as unknown as { experimentalModel: Record<string, { get(): Promise<{ timestamp: number; end: number }> }> }).experimentalModel;
  return { at: (await model.detailedTimelineInfo.get()).timestamp, end: (await model.timeRange.get()).end };
});
const until = async (what: string, test: () => Promise<boolean>, ms = 25_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((ok) => setTimeout(ok, 50))) if (await test()) return;
  assert.fail(what);
};

const browser = await chromium.launch({ args: process.env.GPU ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [] });
// Every way at one size, and for pictures WebGL at the other; a few pages at a time.
const pages = SCREENS.slice(0, SHOTS ? 2 : 1).flatMap((screen) => WAYS.filter((way) => screen.name === 'light' || way === 'webgl').flatMap((way) => PATHS.map((path) => ({ screen, way, path }))));
let checked = 0;
async function checkPages() {
  for (let next = pages.shift(); next; next = pages.shift()) {
    const { screen, way, path } = next;
    const where = `${path} ${screen.name} ${way}`;
    const { name, ...size } = screen;
    const context = await browser.newContext({ ...size, deviceScaleFactor: SHOTS ? 3 : 1, serviceWorkers: 'block', reducedMotion: way === 'reduced' ? 'reduce' : 'no-preference' });
    await context.addInitScript(watchDraws, way === 'refused');
    await context.addInitScript(watchEmpty);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const shot = async (state: string) => {
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${path.split('/').pop()}-${name}-${way}-${state}.png` });
    };
    /** At rest for REST_MS: the same place, the same cube, nothing drawn. */
    const rests = async (state: string) => {
      await page.waitForTimeout(700);
      await shot(state);
      const [from, drawn] = [await stands(page), await draws(page)];
      await page.waitForTimeout(REST_MS);
      await shot(`${state}-later`);
      assert.deepEqual(await stands(page), from, `${where}: ${state}, the cube moved`);
      assert.equal(await draws(page), drawn, `${where}: ${state}, drawn while at rest`);
      assert.equal(await moving(page), false, `${where}: ${state}, the row still offers a stop`);
      return from;
    };

    // Played the moment its row takes a press, the saved list not read yet: it plays on as the saved record.
    // Pressed until its handler is called (before React has taken the page over a press reaches nothing), then never again.
    const early = await context.newPage();
    await early.addInitScript(() => {
      let taken = false;
      const timer = setInterval(() => {
        const play = document.querySelector('[data-ui="AlgorithmRow.play"]') as (HTMLElement & Record<string, { onClick(...args: unknown[]): void }>) | null;
        const key = play && Object.keys(play).find((name) => name.startsWith('__reactProps'));
        if (!play || !key) return;
        const props = play[key];
        Object.assign(play, { [key]: { ...props, onClick: (...args: unknown[]) => { taken = true; props.onClick(...args); } } });
        play.click();
        if (taken) clearInterval(timer);
      });
    });
    await early.goto(BASE + path);
    await until(`${where}: played as the page opens`, async () => await moving(early) && await early.locator(PLAYED).count() > 0 && (await stands(early)).at > 0);
    await early.close();

    await page.goto(BASE + path, { waitUntil: 'networkidle' });
    await page.locator('a[data-ui="CaseDetail.practice"]').waitFor(); // The saved list is shown.
    await page.waitForTimeout(800);
    assert.equal(await page.locator(PLAYED).count(), 0, `${where}: opened with its figure`);
    await shot('0-opened');

    // Played to its end.
    await row(page).click();
    await until(`${where}: plays`, async () => await page.locator(PLAYED).count() > 0 && (await stands(page)).at > 0);
    assert.equal(await moving(page), true, `${where}: the row offers a stop`);
    await shot('1-playing');
    await until(`${where}: ends`, async () => !await moving(page));
    let at = await rests('2-ended');
    assert.equal(at.at, at.end, `${where}: rests on the end`);

    // Scrolled away and back: at rest on the end still, not played again.
    await page.evaluate(() => { document.body.style.paddingBottom = '3000px'; window.scrollTo(0, 2400); });
    // Only an F2L cube is taken down out of sight (F2L3DPlayer), and then one is made anew.
    if (path.startsWith('/f2l/')) await until(`${where}: taken down out of sight`, async () => await page.locator(PLAYED).count() === 0);
    else await page.waitForTimeout(500);
    await page.evaluate(() => window.scrollTo(0, 0));
    await until(`${where}: back on screen`, async () => await page.locator(PLAYED).count() > 0);
    // One made anew stands at the start until it is put on its end, at once: anywhere between, it plays.
    await until(`${where}: scrolled back to, at its end`, async () => {
      at = await stands(page);
      assert.ok(at.at === 0 || at.at === at.end, `${where}: scrolled back to, it plays again (${at.at} of ${at.end})`);
      return at.end > 0 && at.at === at.end;
    });
    await page.waitForTimeout(900);
    at = await stands(page);
    assert.equal(at.at, at.end, `${where}: scrolled back to, stays at its end`);
    assert.equal(await moving(page), false, `${where}: scrolled back to, at rest`);

    // Again from the row: from the first move; stopped part way, it stays there.
    await row(page).click();
    await until(`${where}: starts over`, async () => { const { at: now, end } = await stands(page); return now > 0 && now < end / 2; });
    await page.waitForTimeout(300);
    await row(page).click();
    await until(`${where}: stops`, async () => !await moving(page));
    at = await rests('3-stopped');
    assert.ok(at.at > 0 && at.at < at.end, `${where}: stopped part way (${at.at} of ${at.end})`);
    await row(page).click();
    await until(`${where}: starts over after a stop`, async () => (await stands(page)).at < at.at);
    await shot('4-again');

    // The first step: the case as it was. Then another algorithm.
    await page.locator('[data-ui="StepButtons"] button').first().click();
    await until(`${where}: the first step`, async () => (await stands(page)).at === 0 && !await moving(page));
    await page.waitForTimeout(400);
    await shot('5-first-step');
    await row(page, 1).click();
    await until(`${where}: another algorithm`, async () => await moving(page, 1) && await page.locator(PLAYED).count() > 0 && (await stands(page)).at > 0);
    assert.equal(await moving(page, 0), false, `${where}: only that one`);

    // Back to the start as its play is about to begin (Home, at any moment of it): it does not play on.
    for (const after of [0, 30, 120, 300]) {
      await row(page, 1).click(); // Stops it.
      await until(`${where}: stops before Home`, async () => !await moving(page, 1));
      await row(page, 1).evaluate(async (play, ms) => {
        (play as HTMLElement).click();
        await new Promise((ok) => setTimeout(ok, ms));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
      }, after);
      await page.waitForTimeout(900);
      assert.deepEqual([(await stands(page)).at, await moving(page, 1)], [0, false], `${where}: Home ${after} ms after play`);
      await row(page, 1).click();
      await until(`${where}: plays after Home`, async () => await moving(page, 1) && (await stands(page)).at > 0);
    }

    // And on a slow device, its algorithm read late: before it is, and as it
    // is, its play asked for but the page not drawn again yet.
    await page.evaluate(() => {
      const w = window as unknown as { __homeAsRead: boolean };
      const append = Element.prototype.appendChild;
      Element.prototype.appendChild = function <T extends Node>(this: Element, node: T): T {
        if ((node as unknown as Element).localName === 'twisty-player') {
          const { indexer } = (node as unknown as { experimentalModel: { indexer: { addFreshListener(listener: unknown): void } } }).experimentalModel;
          const listen = indexer.addFreshListener.bind(indexer);
          indexer.addFreshListener = (listener) => {
            setTimeout(() => listen((value: unknown) => {
              (listener as (value: unknown) => void)(value);
              if (w.__homeAsRead) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
              w.__homeAsRead = false;
            }), 900);
          };
        }
        return append.call(this, node) as T;
      };
    });
    await row(page, 0).click();
    await page.locator(PLAYED).waitFor();
    await page.waitForTimeout(200);
    await page.keyboard.press('Home');
    await page.waitForTimeout(2000);
    assert.deepEqual([(await stands(page)).at, await moving(page)], [0, false], `${where}: Home before the cube is ready`);
    await page.evaluate(() => { (window as unknown as { __homeAsRead: boolean }).__homeAsRead = true; });
    await row(page, 1).click();
    await page.waitForTimeout(2500);
    assert.deepEqual([(await stands(page)).at, await moving(page, 1)], [0, false], `${where}: Home as the cube reads its algorithm`);

    // A step, and the last one, with no cube on yet: the same way in.
    for (const [button, name] of [[3, 'a step'], [4, 'the end']] as const) {
      const fresh = await context.newPage();
      await fresh.goto(BASE + path, { waitUntil: 'networkidle' });
      await fresh.locator('a[data-ui="CaseDetail.practice"]').waitFor();
      await fresh.locator('[data-ui="StepButtons"] button').nth(button).click();
      await until(`${where}: ${name}`, async () => await fresh.locator(PLAYED).count() > 0 && (await stands(fresh)).at > 0);
      await fresh.waitForTimeout(700);
      assert.deepEqual(await fresh.evaluate(() => (window as unknown as { __empty: string[] }).__empty), [], `${where}: ${name}, no frame without its case`);
      await fresh.close();
    }
    assert.deepEqual(await page.evaluate(() => (window as unknown as { __empty: string[] }).__empty), [], `${where}: no frame without its case`);

    // The next case: its figure. The cube is gone.
    await page.locator('[data-ui="CaseNeighbours"] a').last().click();
    await page.waitForURL((url) => !url.pathname.endsWith(path));
    await page.waitForTimeout(800);
    assert.equal(await page.locator(PLAYED).count(), 0, `${where}: the next case opens with its figure`);
    assert.deepEqual(errors.filter((message) => !/Transition was|creating WebGL context/.test(message)), [], `${where}: errors`);
    await context.close();
    checked++;
    console.log(`  ${where}: ok`);
  }
}
try {
  await Promise.all(Array.from({ length: Number(option('at-once') ?? 3) }, checkPages));
} finally {
  await browser.close();
}
console.log(`case playback: ${checked} pages checked`);
