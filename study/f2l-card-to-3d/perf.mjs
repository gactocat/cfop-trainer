// Each plan on a phone-sized page with the CPU 4 times slower, one at a time
// and in turn so drift hits all alike. node perf.mjs <runs> <out json> [plans]
import { writeFileSync } from 'node:fs';
import { launch, open } from './common.mjs';
const [runs = '6', out, plans = 'now,a,b,c,ca,d'] = process.argv.slice(2);
const browser = await launch();
const rows = [];
/** The frames' times, the first after each press, and the swap's end. */
const watch = () => {
  window.__frames = [];
  const tick = (t) => { window.__frames.push(t); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  window.__long = [];
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true });
};
async function visit(page, id) {
  await page.evaluate(() => { window.__log = []; window.__drawn = false; window.__state = null; window.__frames = []; window.__long = []; });
  await page.locator(`a[href$="/f2l/${id}"]`).first().click();
  await page.waitForFunction(() => { const p = document.querySelector('[data-ui="CaseDetail.cube"] twisty-player'); return p && getComputedStyle(p).opacity === '1'; }, null, { polling: 'raf', timeout: 15000 });
  await page.waitForTimeout(500);
  return page.evaluate(() => {
    const at = (name) => window.__log.find(([n]) => n === name)?.[1];
    const press = at('press');
    const frames = window.__frames.filter((t) => t > press);
    const gaps = frames.map((t, i) => t - (i ? frames[i - 1] : press));
    const swapped = window.__log.filter(([n]) => /@1\.00/.test(n)).at(0)?.[1];
    const moving = (from, to) => frames.map((t, i) => [t, gaps[i]]).filter(([t]) => t > from && t <= to).map(([, g]) => g);
    const move = moving(at('vt-ready') + 1, at('vt-finished'));
    const after = moving(at('vt-finished'), swapped + 400);
    return {
      firstFrame: at('vt-ready') - press, moved: at('vt-finished') - press, swapped: swapped - press,
      moveDropped: move.filter((g) => g > 25).length, moveWorst: Math.max(...move),
      swapDropped: after.filter((g) => g > 25).length, swapWorst: Math.max(...after),
      long: window.__long.filter(([t]) => t > press).reduce((s, [, d]) => s + d, 0),
    };
  });
}
for (let run = 0; run < Number(runs); run++) for (const plan of plans.split(',')) {
  const { page, cdp, context } = await open(browser, { size: 'phone', plan, throttle: 4, init: watch, path: '/f2l' });
  await page.waitForTimeout(300);
  const metrics = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  const list = await page.evaluate(() => ({ fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime, long: window.__long.reduce((s, [, d]) => s + d, 0), paths: document.querySelectorAll('main svg path').length }));
  Object.assign(list, { script: metrics.ScriptDuration * 1000, style: metrics.RecalcStyleDuration * 1000, layout: metrics.LayoutDuration * 1000, task: metrics.TaskDuration * 1000, nodes: metrics.Nodes });
  const first = await visit(page, 'F2L-1');
  await page.goBack();
  await page.waitForSelector('a[href$="/f2l/F2L-3"]');
  await page.waitForTimeout(700);
  const second = await visit(page, 'F2L-3');
  rows.push({ plan, run, list, first, second });
  await context.close();
}
await browser.close();
const median = (xs) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? +((s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2).toFixed(1) : null; };
for (const part of ['list', 'first', 'second']) {
  console.log(part);
  console.table(Object.fromEntries(plans.split(',').map((plan) => {
    const mine = rows.filter((r) => r.plan === plan).map((r) => r[part]);
    return [plan, Object.fromEntries(Object.keys(mine[0]).map((k) => [k, median(mine.map((m) => m[k]))]))];
  })));
}
if (out) writeFileSync(out, JSON.stringify(rows));
