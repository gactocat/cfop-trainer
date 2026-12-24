// Each plan where it could come apart: back in the middle of the move and of
// the swap, another case opened at once, Play pressed in the swap, Reduce
// Motion, no view transitions, WebGL refused, a software renderer.
// node robust.mjs <out dir> <gpu|software|webkit>
import { mkdirSync } from 'node:fs';
import { launch, open } from './common.mjs';
const [out, kind = 'gpu'] = process.argv.slice(2);
mkdirSync(`${out}/robust`, { recursive: true });
const browser = await launch(kind);
const refuse = () => {
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return /webgl/.test(type) ? null : get.call(this, type, ...rest); };
};
const noTransitions = () => { delete Document.prototype.startViewTransition; };
const WAYS = kind === 'software' ? { software: {} } : kind === 'webkit' ? { webkit: {} } : { normal: {}, reduced: { reduced: true }, 'no-vt': { init: noTransitions }, refused: { init: refuse } };
let bad = 0;
const say = (where, ok, what) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${where}: ${what}`); };
const click = (page, selector) => page.locator(selector).first().evaluate((e) => e.click());
/** What a settled case page has: one cube, whole, nothing of the picture left over it. */
const settled = async (page, where) => {
  await page.waitForFunction(() => {
    const host = document.querySelector('[data-ui="CaseDetail.cube"] [data-case-morph]');
    const player = host?.querySelector('twisty-player');
    return player && getComputedStyle(player).opacity === '1' && !host.querySelector('svg');
  }, null, { timeout: 12000 }).then(() => say(where, true, 'the 3D cube, whole, and no picture left'), () => say(where, false, 'never settled'));
  const left = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
  if (left) say(where, false, `${left} animations still running`);
};
const listed = async (page, where) => {
  await page.waitForTimeout(700);
  // A software renderer may still be drawing the move by then.
  await page.waitForFunction(() => ![...document.querySelectorAll('[data-case-morph]')].some((e) => e.style.viewTransitionName), null, { timeout: 5000 }).catch(() => {});
  const [cards, named] = await page.evaluate(() => [document.querySelectorAll('[data-ui="F2LGrid.case"] svg').length, [...document.querySelectorAll('[data-case-morph]')].filter((e) => e.style.viewTransitionName).length]);
  say(where, cards === 41 && named === 0, `the list again, ${cards} cards`);
};
const jobs = Object.entries(WAYS).flatMap(([way, options]) => ['now', 'a', 'b', 'c', 'ca', 'd'].map((plan) => ({ way, options, plan })));
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { way, options, plan } = job;
    const where = `${kind} ${way} ${plan}`;
    const { page, errors, context } = await open(browser, { size: 'phone', plan, ...options });
    const card = (n) => click(page, `a[href$="/f2l/F2L-${n}"]`);
    // Back in the middle of the move, then of the swap.
    for (const wait of [80, 250, 460, 620]) {
      await card(1);
      await page.waitForTimeout(wait);
      await page.goBack();
      await listed(page, `${where} back after ${wait}`);
    }
    // One case after another, by the links between them, without waiting.
    await card(1);
    await page.waitForTimeout(450);
    await click(page, '[data-ui="CaseNeighbours"] a:last-of-type');
    await page.waitForTimeout(200);
    await settled(page, `${where} next case`);
    await page.screenshot({ path: `${out}/robust/${kind}-${way}-${plan}.png`, clip: { x: 0, y: 56, width: 382, height: 420 } });
    // Play as soon as the page is there.
    await page.goBack(); await page.waitForTimeout(500);
    if (!/\/f2l$/.test(page.url())) { await page.goBack(); await page.waitForTimeout(500); }
    await card(4);
    await page.waitForTimeout(520);
    await click(page, '[data-ui="AlgorithmRow.play"]');
    await page.waitForFunction(() => { const row = document.querySelector('[data-ui="AlgorithmRow.play"]'); return document.querySelector('[data-ui="CaseDetail.player"] twisty-player') && row.getAttribute('aria-pressed') === 'false'; }, null, { timeout: 15000 })
      .then(() => say(`${where} play`, true, 'played to its end'), () => say(`${where} play`, false, 'did not play'));
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${out}/robust/${kind}-${way}-${plan}-played.png`, clip: { x: 0, y: 56, width: 382, height: 420 } });
    const real = errors.filter((e) => !/Transition was|creating WebGL context/i.test(e));
    if (real.length) say(where, false, real.join(' | '));
    await context.close();
  }
}));
await browser.close();
console.log(bad ? `${bad} bad` : 'all ok');
