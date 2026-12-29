// Run with Node 24, against a running app (npm run build && npm start):
// node scripts/verify-translated-page.mts [base URL, default http://localhost:3000] [--strict]
//
// The app keeps working while the browser translates the page. Chrome's
// translation swaps each text node for <font><font>translated</font></font>,
// so a text node React later removes or inserts before has gone, and the DOM
// call used to throw and stop the page (PostHog, a case page's play button).
// The translation is imitated here, after the page is drawn and again on
// every change, and the main screens are used: the lists, the case pages
// (play, steps, adding, editing and deleting an algorithm), a solve timed to
// its result, and the settings, every button pressed in turn. No page error
// may come, and the page must stay. --strict translates text marked
// translate="no" as well, to check the guard on its own (translation-guard.ts).
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { beginInspection, scrambleComes, startTimer, stopTimer } from './timer-keys.mts';

const args = process.argv.slice(2);
const STRICT = args.includes('--strict');
const BASE = (args.find((a) => !a.startsWith('--')) ?? process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');

/** Imitates Chrome's page translation from the moment `translate_()` is called. */
function imitateTranslation(strict: boolean) {
  const skipped = (node: Node) => {
    for (let at = node.parentElement; at; at = at.parentElement) {
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|OPTION|FONT|svg)$/i.test(at.tagName)) return true;
      if (!strict && at.getAttribute('translate') === 'no') return true;
    }
    return false;
  };
  const font = () => {
    const element = document.createElement('font');
    element.style.verticalAlign = 'inherit';
    return element;
  };
  const translate = () => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if ((node as Text).data.trim() && !skipped(node)) texts.push(node as Text);
    }
    for (const text of texts) {
      const outer = font();
      const inner = font();
      inner.textContent = `[${text.data}]`;
      outer.append(inner);
      text.replaceWith(outer);
    }
  };
  let on = false;
  let queued = false;
  new MutationObserver(() => {
    if (!on || queued) return;
    queued = true;
    setTimeout(() => { queued = false; translate(); }, 20);
  }).observe(document, { subtree: true, childList: true, characterData: true });
  (window as unknown as { translate_: () => void }).translate_ = () => { on = true; translate(); };
}

const browser = await chromium.launch();
// A language the app does not have, so the page is in English and the browser translates it.
const context = await browser.newContext({ locale: 'it-IT', viewport: { width: 1280, height: 900 } });
await context.addInitScript(imitateTranslation, STRICT);
const page = await context.newPage();
const errors: string[] = [];
page.on('pageerror', (error) => errors.push(`${page.url()}: ${error.message}`));
// Delete's confirm: accepted, so a row goes.
page.on('dialog', (dialog) => { void dialog.accept(); });
let checked = 0;

async function open(path: string) {
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
  // A visitor's page is translated once it is there: React has it, nothing in it is still loading, and its words stay.
  await page.evaluate(() => new Promise<void>((done, fail) => {
    const end = performance.now() + 20_000;
    let words = '', since = performance.now();
    const look = () => {
      const main = document.querySelector<HTMLElement>('main'), parts = [...document.querySelectorAll('body :not(script, next-route-announcer, twisty-player, [data-ui="InfoTip.text"] *)')];
      // React takes the page part by part, in more than one go: all of what it draws.
      const now = performance.now(), mine = parts.length > 0 && parts.every((part) => Object.keys(part).some((key) => key.startsWith('__reactProps'))), loads = !!main?.querySelector('[data-ui="Loader"]');
      if (!mine || loads || main?.innerText !== words) { words = main?.innerText ?? ''; since = now; }
      if (now - since >= 300) done();
      else if (now > end) fail(new Error(`${location.pathname} never came to rest: ${mine ? loads ? 'it still loads something' : 'its words change' : 'React does not have it'}`));
      else setTimeout(look, 50);
    };
    look();
  }));
  await page.evaluate(() => (window as unknown as { translate_: () => void }).translate_());
  await page.waitForTimeout(200);
}

async function check(where: string) {
  await page.waitForTimeout(250);
  assert.deepEqual(errors, [], `${where}: page errors`);
  assert.ok(await page.locator('main [data-ui]').count() > 0, `${where}: the page is gone`);
  checked++;
}

async function click(selector: string, where: string) {
  await page.locator(selector).first().click();
  await check(`${where}: ${selector}`);
}

/** Press every enabled button in `scope` in turn, closing what it opens, the page reloaded when it moved away. */
async function pressAll(path: string, scope = 'main') {
  await open(path);
  const count = await page.locator(`${scope} button:visible`).count();
  for (let i = 0; i < count; i++) {
    if (!page.url().endsWith(path)) await open(path);
    const button = page.locator(`${scope} button:visible`).nth(i);
    if (!(await button.count()) || !(await button.isEnabled())) continue;
    await button.click({ timeout: 2000 }).catch(() => {});
    await check(`${path} button ${i}`);
    await page.keyboard.press('Escape');
    await check(`${path} button ${i}, closed`);
  }
}

/** A case page: play its cube, step it, add, edit and delete an algorithm. */
async function casePage(path: string, algorithm: string) {
  await open(path);
  await click('[data-ui="StepButtons.play"]', path);
  // Stopped while it plays, once its cube is there.
  await page.waitForFunction(async () => {
    const player = document.querySelector('[data-ui="CaseDetail.player"] twisty-player') as unknown as { experimentalModel: { detailedTimelineInfo: { get(): Promise<{ timestamp: number }> } } } | null;
    return !!player && (await player.experimentalModel.detailedTimelineInfo.get()).timestamp > 0;
  }, null, { timeout: 20_000 }).catch(() => assert.fail(`${path}: the cube never played`));
  await click('[data-ui="StepButtons.play"]', path);
  await click('[data-ui="StepButtons"] button:nth-child(4)', path);
  await click('[data-ui="AlgorithmRow.play"]', path);
  await click('[data-ui="AlgorithmRow.play"]', path);
  await click('[data-ui="CaseDetail.algorithms"] li:nth-child(2) [data-ui="AlgorithmRow.play"]', path);
  // Add one, open the form again and cancel it, edit it and delete it.
  const add = page.locator('section:has([data-ui="CaseDetail.algorithms"]) > div > button').first();
  await add.click();
  await check(`${path} add`);
  await page.locator('main form input[type="text"], main form textarea').first().fill(algorithm);
  await page.locator('main form button[type="submit"]').first().click();
  await check(`${path} add saved`);
  await page.locator('[data-ui="AlgorithmRow"] button[aria-label="Edit"]').last().click();
  await check(`${path} edit`);
  await page.locator('main form button[type="submit"]').first().click();
  await check(`${path} edit saved`);
  await page.locator('[data-ui="AlgorithmRow"] button[aria-label="Delete"]').last().click();
  await check(`${path} deleted`);
}

/** A solve timed with the keyboard to its result, then its result's buttons. */
async function solve(mode: string) {
  const path = `/solve/${mode}`;
  await open(path);
  await scrambleComes(page);
  for (const [step, press] of [['press', beginInspection], ['hold', startTimer], ['stop', stopTimer]] as const) {
    await press(page);
    // What it shows is drawn for a while, translated.
    await page.waitForTimeout(800);
    await check(`${path} ${step}`);
  }
  // Try again, back to the timer.
  await click('[data-ui="SolveResult.tryAgain"]', path);
}

try {
  for (const path of ['/f2l', '/oll', '/pll']) await pressAll(path);
  await casePage('/f2l/F2L-1', "U R U' R'");
  await casePage('/oll/OLL-10', "R U R' U R' F R F' R U2 R'");
  await casePage('/pll/Ua', "M2 U M U2 M' U M2");
  for (const path of ['/f2l/F2L-11', '/oll/OLL-10', '/pll/T']) await pressAll(path);
  for (const mode of ['cfop', 'cross']) await solve(mode);
  await pressAll('/solve/cfop');
  await pressAll('/');
  await pressAll('/stats');
} catch (error) {
  if (errors.length) console.error(`page errors before it: ${errors.join('; ')}`);
  throw error;
} finally {
  await browser.close();
}
assert.deepEqual(errors, []);
console.log(`translated page${STRICT ? ' (strict)' : ''}: ${checked} checks passed`);
