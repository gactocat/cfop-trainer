// What the case page's mount frame spends: shader compiles / links, the time blocked on link status,
// renders, and our restyle. node probe-mount.mjs <config> <looks> <runs>
import { chromium } from 'playwright';
const [config = 'mobile4x', looks = 'today,a,c', runs = '5'] = process.argv.slice(2);
const browser = await chromium.launch({ args: config === 'swiftshader' ? [] : ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (let i = 0; i < Number(runs); i++) for (const look of looks.split(',')) {
  const ctx = await browser.newContext(config.includes('mobile') ? { viewport: { width: 375, height: 812 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await ctx.addInitScript((look) => {
    localStorage.setItem('cfop-study:look', look);
    window.__log = { compile: 0, link: 0, linkWaitMs: 0, shaderChars: 0, renders: [] };
    for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
      const c = proto.compileShader, l = proto.linkProgram, g = proto.getProgramParameter, s = proto.shaderSource;
      proto.compileShader = function (...a) { window.__log.compile++; return c.apply(this, a); };
      proto.linkProgram = function (...a) { window.__log.link++; return l.apply(this, a); };
      proto.shaderSource = function (sh, src) { window.__log.shaderChars += src.length; return s.call(this, sh, src); };
      proto.getProgramParameter = function (...a) { const t = performance.now(); const r = g.apply(this, a); window.__log.linkWaitMs += performance.now() - t; return r; };
    }
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', (e) => { const r = e.detail; if (!r?.isWebGLRenderer) return; const render = r.render.bind(r); r.render = (s, c) => { const t = performance.now(); render(s, c); window.__log.renders.push(+(performance.now() - t).toFixed(1)); }; });
  }, look);
  const page = await ctx.newPage();
  await page.goto('http://localhost:3100/pll/T', { waitUntil: 'networkidle' });
  if (config === 'mobile4x') { const cdp = await ctx.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); }
  await page.waitForTimeout(500);
  await page.evaluate(() => { window.__log = { compile: 0, link: 0, linkWaitMs: 0, shaderChars: 0, renders: [] }; });
  const trace = page.evaluate(() => new Promise((ok) => { const out = []; let last = performance.now(); const end = last + 1500; const loop = (t) => { out.push(t - last); last = t; if (t < end) requestAnimationFrame(loop); else ok(out); }; requestAnimationFrame(loop); }));
  await page.locator('[data-ui="AlgorithmRow.play"]').first().click();
  const frames = await trace;
  const log = await page.evaluate(() => window.__log);
  console.log(JSON.stringify({ look, run: i, maxFrame: Math.round(Math.max(...frames)), compile: log.compile, link: log.link, linkWaitMs: Math.round(log.linkWaitMs), shaderChars: log.shaderChars, firstRenders: log.renders.slice(0, 4) }));
  await ctx.close();
}
await browser.close();
