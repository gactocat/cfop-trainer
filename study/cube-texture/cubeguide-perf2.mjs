// cubeguide.app in the same configs as perf.mjs: first draw from navigation, frames and render cost while its
// scramble animates, idle draws. node cubeguide-perf2.mjs <config> <runs> [sync]
import { chromium, webkit } from 'playwright';
import { appendFileSync } from 'node:fs';
const [config = 'gpu', runsArg = '3', syncArg = ''] = process.argv.slice(2);
const sync = syncArg === 'sync';
const mobile = config.includes('mobile');
const type = config.startsWith('webkit') ? webkit : chromium;
const args = config === 'swiftshader' ? [] : type === chromium ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [];
const browser = await type.launch({ args });
function hooks(sync) {
  window.__renders = []; window.__draws = 0; window.__firstDraw = null; window.__renderers = [];
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe', (e) => {
    const r = e.detail; if (!r?.isWebGLRenderer) return; window.__renderers.push(r);
    const render = r.render.bind(r);
    r.render = (s, c) => { const t = performance.now(); render(s, c); if (sync) { const gl = r.getContext(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); } window.__renders.push(performance.now() - t); };
  });
  for (const proto of [WebGLRenderingContext.prototype, self.WebGL2RenderingContext?.prototype].filter(Boolean)) for (const name of ['drawArrays', 'drawElements']) {
    const f = proto[name]; proto[name] = function (...a) { window.__draws++; window.__firstDraw ??= performance.now(); return f.apply(this, a); };
  }
  window.__frames = (ms) => new Promise((ok) => { const out = []; let last = performance.now(); const end = last + ms; const loop = (t) => { out.push(t - last); last = t; if (t < end) requestAnimationFrame(loop); else ok(out); }; requestAnimationFrame(loop); });
}
const stats = (xs) => { if (!xs.length) return { n: 0 }; const s = [...xs].sort((a, b) => a - b); const q = (p) => +s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))].toFixed(2); return { n: xs.length, median: q(0.5), p95: q(0.95), max: q(1) }; };
for (let i = 0; i < Number(runsArg); i++) {
  const ctx = await browser.newContext(mobile ? { viewport: { width: 375, height: 812 }, deviceScaleFactor: 3, isMobile: type === chromium, hasTouch: true } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(hooks, sync);
  const page = await ctx.newPage();
  if (config === 'mobile4x') { const cdp = await ctx.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); }
  await page.goto('https://cubeguide.app/ja/solver/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__firstDraw, null, { timeout: 60000 });
  const out = { config, sync, run: i, site: 'cubeguide', firstDraw: Math.round(await page.evaluate(() => window.__firstDraw)) };
  await page.waitForTimeout(3000);
  out.idleDraws3s = await page.evaluate(async () => { const d = window.__draws; await new Promise((ok) => setTimeout(ok, 3000)); return window.__draws - d; });
  await page.evaluate(() => { window.__renders = []; });
  const framesP = page.evaluate(() => window.__frames(5000));
  await page.getByRole('button', { name: /スクランブル/ }).first().click();
  const frames = (await framesP).slice(1);
  const renders = await page.evaluate(() => window.__renders);
  Object.assign(out, { frame: stats(frames), dropped: frames.filter((x) => x > 25).length, renders: renders.length, render: stats(renders) });
  out.memory = await page.evaluate(() => { const r = window.__renderers.at(-1); return r ? { ...r.info.memory, programs: r.info.programs?.length, calls: r.info.render.calls, triangles: r.info.render.triangles, pixelRatio: r.getPixelRatio() } : null; });
  appendFileSync(`/tmp/cfop-cube-texture/perf/cubeguide-${config}${sync ? '-sync' : ''}.jsonl`, JSON.stringify(out) + '\n');
  console.log(JSON.stringify(out));
  await ctx.close();
}
await browser.close();
