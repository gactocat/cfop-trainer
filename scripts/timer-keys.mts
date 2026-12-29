// A solve or an attempt timed with the space bar, for the browser checks: each press waits
// for what it needs to be on the screen, however long that takes there, so no
// press is lost and none is made again. A press before the scramble has come
// does nothing (ModeSolve), and one too short to start the timer leaves the
// inspection on.
import type { Page } from 'playwright';

const LABEL = '[data-ui="TimerHead.label"]';
const GREEN = 'main [data-ui="TimerDigits"].text-emerald-600';
const LONG = 20_000;

/** What the timer's screen shows, for a failure's words. */
const seen = (page: Page) => page.evaluate((label) => {
  const words = (selector: string) => document.querySelector<HTMLElement>(selector)?.innerText.replace(/\s+/g, ' ').trim();
  const scramble = words('main [data-ui="ScrambleMoves"]');
  const head = document.querySelector(label);
  const timer = !head ? 'no timer'
    : `the timer ${head.hasAttribute('data-running') ? 'running' : head.childElementCount ? 'on the inspection' : 'at rest'}, showing ${JSON.stringify(words('main [data-ui="DigitsArea"]') ?? '')}`;
  return `at ${location.pathname}: ${scramble ? `the scramble ${scramble}` : document.querySelector('main [data-ui="Loader"]') ? 'no scramble on the screen, a loader' : 'no scramble on the screen'}; ${timer}; ${document.querySelector('[data-ui="ResultTime"]') ? 'a result' : 'no result'}`;
}, LABEL);

/** Until `selector` is on the page; if it never comes, says so with what was there instead. */
async function comes(page: Page, selector: string, what: string) {
  await page.locator(selector).first().waitFor({ state: 'attached', timeout: LONG }).catch(async () => {
    throw new Error(`${what} never came; ${await seen(page)}`);
  });
}

/** The scramble is there, and the screen has drawn it and takes presses. */
export async function scrambleComes(page: Page) {
  await comes(page, 'main [data-ui="ScrambleMoves"]:not(:empty)', 'the scramble');
  await page.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => { requestAnimationFrame(() => { setTimeout(done); }); }); }));
}
/** A tap begins the inspection, which is on until it is switched off in the settings. */
export async function beginInspection(page: Page) {
  await page.keyboard.press('Space');
  await comes(page, `${LABEL}:not([data-running]) > *`, 'the inspection');
}
/** Held until the digits are green, then let go. */
export async function startTimer(page: Page) {
  await page.keyboard.down('Space');
  await comes(page, GREEN, 'the green of a hold long enough');
  await page.keyboard.up('Space');
  await comes(page, `${LABEL}[data-running]`, 'the running timer');
}
export async function stopTimer(page: Page) {
  await page.keyboard.press('Space');
  await comes(page, '[data-ui="ResultTime"]', 'the result');
}
/** An attempt of a practice, from its case to its result; it has no inspection. */
export async function timeAttempt(page: Page) {
  // React has the screen, and the case's setup, where one is made first, is there: a press before that does nothing.
  await page.waitForFunction(() => {
    const frame = document.querySelector('main [data-ui="SolveFrame"]');
    return !!frame && Object.keys(frame).some((key) => key.startsWith('__reactProps')) && !document.querySelector('main [data-ui="Loader"]');
  }, null, { timeout: LONG }).catch(async () => { throw new Error(`the case to practise never came; ${await seen(page)}`); });
  await page.keyboard.down('Space');
  await comes(page, GREEN, 'the green of a hold long enough');
  await page.keyboard.up('Space');
  await comes(page, 'main [data-ui="TimerDigits"]:not(.text-emerald-600)', 'the running timer');
  await page.waitForTimeout(150); // The attempt itself.
  await page.keyboard.press('Space');
  await comes(page, 'main [data-ui="PracticeResult"]', 'the result');
}
/** All of it, from a solve's page just opened to its result. */
export async function timeSolve(page: Page) {
  await scrambleComes(page);
  await beginInspection(page);
  await startTimer(page);
  await page.waitForTimeout(500); // The solve itself.
  await stopTimer(page);
}
