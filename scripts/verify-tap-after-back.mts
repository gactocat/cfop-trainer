// Run with Node 24, against a running app (npm run build && npm start):
// node scripts/verify-tap-after-back.mts [base URL, default http://localhost:3000] [--quick]
//
// Right after a step back to a list (the top page's tiles, a case list), a
// press on another card goes on to its page at once, even while the move
// back is still drawn: 0, 100, 200 and 300 ms after the back, with the
// mouse and with touch, by the header's back and the browser's, in both
// themes and with Reduce Motion. One press is one move, and only one card
// looks pressed at a time. The same place pressed twice (a double tap on a
// card or the back button) while the move is drawn still moves once.
// Ending a move this way reports no error (an uncaught one or React's),
// also for a press just as a move starts, forward or back, which a real
// press rarely hits: it is sent in that moment. --quick checks only that (CI).
import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright';

const args = process.argv.slice(2);
const QUICK = args.includes('--quick');
const BASE = (args.find((arg) => !arg.startsWith('--')) ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
/** A list, the card pressed first and the card pressed after coming back. */
const LISTS = [['/', '/pll', '/oll'], ['/pll', '/pll/H', '/pll/Ub'], ['/oll', '/oll/OLL-1', '/oll/OLL-3'], ['/f2l', '/f2l/F2L-1', '/f2l/F2L-3']] as const;
const DELAYS = [0, 100, 200, 300];
/**
 * A press that goes on reaches its page's URL this soon (ms): usually under
 * 100, more on a busy machine. A press the move swallowed never moves.
 */
const AT_ONCE_MS = 500;

const card = (page: Page, href: string) => page.locator(`main a[href="${href}"]`).first();

async function press(page: Page, href: string, touch: boolean) {
  const box = await card(page, href).boundingBox();
  assert.ok(box, `no card for ${href}`);
  const x = box.x + box.width / 2;
  const y = box.y + Math.min(box.height / 2, 40);
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

/** Per page: moves made (pushState) and the most controls that looked pressed at once since `reset`. */
function watch() {
  const w = window as unknown as { pushes_: number; pressed_: number };
  w.pushes_ = 0;
  w.pressed_ = 0;
  // Errors the page reports (React's reportError, uncaught rejections), as PostHog sees them.
  const errors: string[] = [];
  Object.assign(window, { errors_: errors });
  const note = (what: unknown) => errors.push(what instanceof Error ? `${what.name}: ${what.message}` : String(what));
  window.addEventListener('error', (event) => note(event.error ?? event.message));
  window.addEventListener('unhandledrejection', (event) => note(event.reason));
  const push = history.pushState.bind(history);
  history.pushState = (...args: Parameters<History['pushState']>) => { w.pushes_ += 1; push(...args); };
  const tick = () => {
    w.pressed_ = Math.max(w.pressed_, document.querySelectorAll('[data-pressed]').length);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
const reset = (page: Page) => page.evaluate(() => {
  Object.assign(window, { pushes_: 0, pressed_: 0 });
  (window as unknown as { errors_: string[] }).errors_.length = 0;
});
const watched = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { pushes_: number; pressed_: number; errors_: string[] };
  return { pushes: w.pushes_, pressed: w.pressed_, errors: [...w.errors_] };
});

async function tapAt(page: Page, x: number, y: number, touch: boolean) {
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

async function back(page: Page, how: 'header' | 'browser', touch: boolean) {
  if (how === 'browser') {
    await page.evaluate(() => history.back());
    return;
  }
  const box = (await page.locator('[data-ui="AppHeader"] a[data-nav="back"]').first().boundingBox())!;
  await tapAt(page, box.x + box.width / 2, box.y + box.height / 2, touch);
}

async function settled(page: Page) {
  await page.waitForFunction(() => !document.documentElement.getAnimations({ subtree: true }).some((a) => (a.effect as KeyframeEffect | null)?.pseudoElement?.startsWith('::view-transition')));
  await page.waitForTimeout(400);
}

/**
 * A press on the root (a move's picture) sent when the next view transition
 * starts (`now`) or once its page is in place (`updated`): the move is ended
 * before it is drawn. Returns what the page reported.
 */
async function pressAsMoveStarts(page: Page, when: 'now' | 'updated', go: () => Promise<void>) {
  await page.evaluate((when) => {
    const start = document.startViewTransition;
    document.startViewTransition = function (this: Document, ...args: Parameters<Document['startViewTransition']>) {
      document.startViewTransition = start;
      const transition = start.apply(this, args);
      const press = () => document.documentElement.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 300 }));
      if (when === 'now') press();
      else transition.updateCallbackDone.then(press, () => {});
      return transition;
    } as Document['startViewTransition'];
  }, when);
  await reset(page);
  await go();
  await page.waitForTimeout(800);
  return (await watched(page)).errors;
}

const browser = await chromium.launch();
const failures: string[] = [];
let checked = 0;
const fail = (where: string, why: string) => { failures.push(`${where}: ${why}`); console.log(`FAIL ${where}: ${why}`); };
try {
  const kinds = [
    ...[false, true].flatMap((touch) => (['light', 'dark'] as const).map((scheme) => ({ touch, scheme, reduce: false }))),
    { touch: false, scheme: 'light' as const, reduce: true },
    { touch: true, scheme: 'light' as const, reduce: true },
  ];
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.addInitScript(watch);
    await context.route(/posthog|\/_vercel\/insights|\/ingest\//, (route) => route.abort());
    const page = await context.newPage();
    for (const [list, first, next] of LISTS) {
      for (const when of ['now', 'updated'] as const) {
        for (const how of ['forward', 'header', 'browser'] as const) {
          const where = `${list} press as the move ${how} starts (${when})`;
          await page.goto(BASE + list, { waitUntil: 'networkidle' });
          await settled(page);
          if (how !== 'forward') {
            await card(page, first).click();
            await page.waitForURL(BASE + first);
            await settled(page);
          }
          const errors = await pressAsMoveStarts(page, when, async () => {
            if (how === 'forward') await card(page, next).click();
            else await back(page, how, false);
          });
          const path = new URL(page.url()).pathname;
          const to = how === 'forward' ? next : list;
          checked += 1;
          if (path !== to) fail(where, `at ${path}`);
          else if (errors.length) fail(where, `reported ${errors.join('; ')}`);
          else console.log(`ok   ${where}`);
        }
      }
    }
    await context.close();
  }
  for (const { touch, scheme, reduce } of QUICK ? [] : kinds) {
    const kind = `${touch ? 'touch' : 'mouse'} ${scheme}${reduce ? ' reduced' : ''}`;
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: touch, isMobile: touch, colorScheme: scheme, reducedMotion: reduce ? 'reduce' : 'no-preference' });
    await context.addInitScript(watch);
    // Run against cfop.app too: send nothing to analytics.
    await context.route(/posthog|\/_vercel\/insights|\/ingest\//, (route) => route.abort());
    const page = await context.newPage();
    for (const [list, first, next] of LISTS) {
      for (const how of ['header', 'browser'] as const) {
        for (const delay of DELAYS) {
          const where = `${kind} ${list} back by ${how}, +${delay}ms`;
          await page.goto(BASE + list, { waitUntil: 'networkidle' });
          await settled(page);
          await press(page, first, touch);
          await page.waitForURL(BASE + first);
          await settled(page);
          const backAt = Date.now();
          await back(page, how, touch);
          await page.waitForURL((url) => url.pathname === new URL(BASE + list).pathname);
          await card(page, next).waitFor({ state: 'attached' });
          await reset(page);
          if (delay) await page.waitForTimeout(delay);
          const at = Date.now();
          await press(page, next, touch);
          const went = await page.waitForURL(BASE + next, { timeout: 2000 }).then(() => Date.now() - at, () => null);
          await page.waitForTimeout(600);
          const { pushes, pressed, errors } = await watched(page);
          const path = new URL(page.url()).pathname;
          checked += 1;
          if (went === null || went > AT_ONCE_MS || path !== next) fail(where, went === null ? 'no move' : `${went}ms to ${path}`);
          else if (pushes !== 1) fail(where, `${pushes} moves`);
          else if (pressed > 1) fail(where, `${pressed} looked pressed at once`);
          else if (errors.length) fail(where, `reported ${errors.join('; ')}`);
          else console.log(`ok   ${where}: pressed ${at - backAt}ms after the back, moved in ${went}ms`);
        }
      }
      // The same place twice: a double tap on a card, then on the back button,
      // moves once each. Without a drawn move (Reduce Motion) the second tap
      // lands on the new page, as it always has.
      if (reduce) continue;
      const where = `${kind} ${list} double tap`;
      await page.goto(BASE + list, { waitUntil: 'networkidle' });
      await settled(page);
      await reset(page);
      const box = (await card(page, first).boundingBox())!;
      const [x, y] = [box.x + box.width / 2, box.y + Math.min(box.height / 2, 40)];
      await tapAt(page, x, y, touch);
      await page.waitForTimeout(120);
      await tapAt(page, x, y, touch);
      await page.waitForTimeout(800);
      const forward = await watched(page);
      const onFirst = new URL(page.url()).pathname === first;
      await settled(page);
      await back(page, 'header', touch);
      await page.waitForTimeout(120);
      await back(page, 'header', touch).catch(() => {});
      await page.waitForTimeout(800);
      const backTo = new URL(page.url()).pathname;
      const { errors } = await watched(page);
      checked += 1;
      if (!onFirst || forward.pushes !== 1) fail(where, `card: ${forward.pushes} moves, at ${page.url()}`);
      else if (backTo !== list) fail(where, `back twice: at ${backTo}`);
      else if (errors.length) fail(where, `reported ${errors.join('; ')}`);
      else console.log(`ok   ${where}`);
    }
    await context.close();
  }
} finally {
  await browser.close();
}
assert.deepEqual(failures, [], `${failures.length} of ${checked} checks failed`);
console.log(`ok: ${checked} checks, every press right after a step back went on at once`);
