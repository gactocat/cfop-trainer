// The move from the F2L list into a case and back, frame by frame at the
// screen's own pixels: each animation is stopped and set to a time, so every
// plan is shot at the same moments. node frames.mjs <out dir> <size> [plans]
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, open, SIZES } from './common.mjs';
const [out, size = 'phone', plans = 'now,a,b,c,ca,d'] = process.argv.slice(2);
const dir = `${out}/${size}`;
mkdirSync(dir, { recursive: true });
const MOVE = [40, 100, 180, 280];
const SWAP = [0, 40, 80, 120, 160, 200, 300];
const browser = await launch();
/** In the page: the swap's animations stop as they start; the light waits for the hand. */
const holdSwap = () => {
  window.studyLight = true;
  window.__held = [];
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (...a) {
    const made = animate.apply(this, a);
    if (this.matches?.('twisty-player, twisty-player ~ svg, [data-case-morph] svg')) { made.pause(); window.__held.push(made); }
    return made;
  };
};
async function plan(id) {
  const { page, errors, context } = await open(browser, { size, plan: id, init: holdSwap });
  const clip = { x: 0, y: 0, width: SIZES[size].viewport.width, height: Math.min(SIZES[size].viewport.height, 480) };
  let n = 0;
  const shot = async (name) => writeFileSync(`${dir}/${id}-${String(n++).padStart(2, '0')}-${name}.png`, await page.screenshot({ clip, animations: 'allow' }));
  const move = async (way, act) => {
    // Stopped as soon as it is drawn.
    await page.evaluate(() => {
      window.__stopped = new Promise((ok) => {
        const start = document.startViewTransition;
        document.startViewTransition = function (...a) {
          const t = start.apply(this, a);
          document.startViewTransition = start;
          t.ready.then(() => setTimeout(() => {
            window.__moving = document.getAnimations().filter((x) => x.effect?.pseudoElement?.startsWith('::view-transition'));
            for (const x of window.__moving) x.pause();
            ok(window.__moving.length);
          }, 0));
          return t;
        };
      });
    });
    await act();
    await page.evaluate(() => window.__stopped);
    for (const t of MOVE) {
      await page.evaluate((at) => { for (const x of window.__moving) x.currentTime = at; }, t);
      await shot(`${way}${t}`);
    }
    await page.evaluate(() => { for (const x of window.__moving) x.finish(); });
  };
  await shot('list');
  await move('in', () => page.locator('a[href$="/f2l/F2L-1"]').first().evaluate((a) => a.click()));
  // The 3D cube drawn, its swap held at its start (or done at once).
  await page.waitForFunction((how) => {
    const player = document.querySelector('[data-ui="CaseDetail.cube"] twisty-player');
    return player && (how === 'fade' ? window.__held.length >= 2 : how === 'light' ? typeof window.studyLight === 'function' : getComputedStyle(player).opacity === '1');
  }, id === 'b' ? 'light' : ['a', 'ca', 'd'].includes(id) ? 'fade' : 'cut');
  await page.waitForTimeout(150);
  for (const t of SWAP) {
    await page.evaluate((at) => {
      for (const x of window.__held) x.currentTime = Math.min(at, x.effect.getComputedTiming().endTime - 0.01);
      if (typeof window.studyLight === 'function') window.studyLight(at >= 300 ? 1 : 1 - (1 - at / 320) ** 2);
    }, t);
    await page.waitForTimeout(60);
    await shot(`swap${t}`);
  }
  await page.evaluate(() => { for (const x of window.__held) x.finish(); });
  await page.waitForTimeout(200);
  await shot('case');
  await move('out', () => page.goBack());
  await page.waitForTimeout(200);
  await shot('list-again');
  if (errors.length) console.log(id, errors);
  await context.close();
}
await Promise.all(plans.split(',').map(plan));
await browser.close();
