// cubeguide.app: idle renders, pixel ratio by DPR, and frame times while its scramble animates.
import { chromium } from 'playwright';
const dpr = Number(process.argv[2] ?? 1);
const throttle = Number(process.argv[3] ?? 1);
const mobile = process.argv[4] === 'mobile';
const browser = await chromium.launch();
const ctx = await browser.newContext(mobile ? { viewport: { width: 375, height: 812 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: dpr });
const page = await ctx.newPage();
await page.addInitScript(() => {
  window.__seen = [];
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe', (e) => window.__seen.push(e.detail));
  window.__firstDraw = null;
  const proto = WebGL2RenderingContext.prototype; const d = proto.drawArrays; const de = proto.drawElements;
  proto.drawArrays = function (...a) { window.__firstDraw ??= performance.now(); window.__draws = (window.__draws ?? 0) + 1; return d.apply(this, a); };
  proto.drawElements = function (...a) { window.__firstDraw ??= performance.now(); window.__draws = (window.__draws ?? 0) + 1; return de.apply(this, a); };
});
if (throttle > 1) { const cdp = await ctx.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle }); }
await page.goto('https://cubeguide.app/ja/solver/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__firstDraw, null, { timeout: 30000 });
const first = await page.evaluate(() => ({ firstDraw: Math.round(window.__firstDraw), fcp: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0) }));
await page.waitForTimeout(3000);
const renderer = await page.evaluateHandle(() => window.__seen.find((o) => o.isWebGLRenderer));
const idle = await page.evaluate(async (r) => { const f0 = r.info.render.frame; const d0 = window.__draws; await new Promise((ok) => setTimeout(ok, 2000)); return { framesIn2s: r.info.render.frame - f0, drawsIn2s: window.__draws - d0, pixelRatio: r.getPixelRatio(), canvas: [r.domElement.width, r.domElement.height] }; }, renderer);
// Frame times while the scramble button animates the cube.
await page.evaluate(() => { window.__ft = []; let last = performance.now(); const loop = (t) => { window.__ft.push(t - last); last = t; if (window.__ft.length < 400) requestAnimationFrame(loop); }; requestAnimationFrame(loop); });
const btn = page.getByRole('button', { name: /スクランブル/ }).first();
await btn.click().catch((e) => console.error('no scramble button', e.message));
await page.waitForTimeout(4000);
const ft = await page.evaluate(() => window.__ft.slice(1));
const sorted = [...ft].sort((a, b) => a - b);
const q = (p) => sorted[Math.floor(p * (sorted.length - 1))].toFixed(1);
console.log(JSON.stringify({ dpr, throttle, mobile, ...first, ...idle, frames: ft.length, median: q(0.5), p95: q(0.95), max: q(1), over20ms: ft.filter((x) => x > 20).length }));
await page.screenshot({ path: `/tmp/cfop-cube-texture/cubeguide/after-scramble-${mobile ? 'mobile' : dpr}.png` });
await browser.close();
