// What one render of a cube costs the CPU, and which WebGL calls it makes, per look.
// node probe-render-cost.mjs <looks> [rounds] [config]   (config: gpu | swiftshader | webkit)
// A fresh context per look and round; looks interleave. On an F2L case page, once its cube is
// drawn and still, the page's three.js renderer draws the same scene 1,000 times in a loop.
import { chromium, webkit } from 'playwright';
const [lookList = 'today,e', roundsArg = '5', config = 'gpu'] = process.argv.slice(2);
const BASE = process.env.BASE ?? 'http://localhost:3100';
const type = config === 'webkit' ? webkit : chromium;
const browser = await type.launch({ args: config === 'gpu' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [] });

function hooks() {
  window.__firstDraw = null;
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe', (e) => {
    const r = e.detail;
    if (!r?.isWebGLRenderer) return;
    const render = r.render.bind(r);
    r.render = (scene, camera) => { window.__last = { r, render, scene, camera }; render(scene, camera); };
  });
  for (const proto of [WebGLRenderingContext.prototype, self.WebGL2RenderingContext?.prototype].filter(Boolean)) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      const d = Object.getOwnPropertyDescriptor(proto, name);
      if (typeof d.value !== 'function' || name === 'constructor') continue;
      const f = d.value;
      proto[name] = function (...a) {
        if (window.__count) window.__count[name] = (window.__count[name] ?? 0) + 1;
        if (name.startsWith('draw')) window.__firstDraw ??= performance.now();
        return f.apply(this, a);
      };
    }
  }
}

const rows = [];
for (let round = 0; round < Number(roundsArg); round++) {
  for (const look of round % 2 ? lookList.split(',').reverse() : lookList.split(',')) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    await ctx.addInitScript((look) => { localStorage.setItem('cfop-study:look', look); localStorage.removeItem('cfop-study:override'); }, look);
    await ctx.addInitScript(hooks);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/f2l/F2L-5`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__firstDraw && window.__last, null, { timeout: 60000 });
    await page.waitForTimeout(3000);
    const out = await page.evaluate(() => {
      const { r, render, scene, camera } = window.__last;
      window.__count = {};
      render(scene, camera);
      const calls = window.__count; window.__count = null;
      const gl = r.getContext();
      for (let i = 0; i < 100; i++) render(scene, camera); // warm
      const n = 1000;
      let t = performance.now();
      for (let i = 0; i < n; i++) render(scene, camera);
      const cpu = (performance.now() - t) / n;
      gl.finish();
      t = performance.now();
      for (let i = 0; i < 200; i++) { render(scene, camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); }
      const sync = (performance.now() - t) / 200;
      return { cpuUs: Math.round(cpu * 1000), syncUs: Math.round(sync * 1000), calls };
    });
    rows.push({ look, round, ...out });
    console.log(JSON.stringify({ look, round, cpuUs: out.cpuUs, syncUs: out.syncUs, total: Object.values(out.calls).reduce((a, b) => a + b, 0) }));
    await ctx.close();
  }
}
for (const look of lookList.split(',')) {
  const mine = rows.filter((r) => r.look === look);
  const med = (xs) => xs.sort((a, b) => a - b)[xs.length >> 1];
  console.log(look, 'cpu µs median', med(mine.map((r) => r.cpuUs)), 'cpu+gpu µs median', med(mine.map((r) => r.syncUs)));
  console.log(look, 'calls per render', JSON.stringify(mine[0].calls));
}
await browser.close();
