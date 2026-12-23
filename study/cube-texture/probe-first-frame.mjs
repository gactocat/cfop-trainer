// Where a page's first cube frame goes, and whether the JS heap keeps growing over many page changes.
// node probe-first-frame.mjs <looks> <rounds> [changes]
// Per round and look (fresh context): an F2L case page loaded, its first render split into the look's
// styling (scene.onBeforeRender: finding the meshes, building the geometry) and the shader programs'
// WebGL calls (compile, link, the first status read that waits for them); then F2L case pages one after
// another by their Next link, the JS heap after GC every 20.
import { chromium } from 'playwright';
const [lookList = 'today,e', roundsArg = '4', changesArg = '60'] = process.argv.slice(2);
const BASE = process.env.BASE ?? 'http://localhost:3100';
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const PROGRAM_CALLS = ['createShader', 'shaderSource', 'compileShader', 'attachShader', 'linkProgram', 'getProgramParameter', 'getShaderParameter', 'getProgramInfoLog', 'getShaderInfoLog', 'getActiveUniform', 'getActiveAttrib', 'getUniformLocation', 'getAttribLocation', 'deleteShader'];

function hooks(PROGRAM_CALLS) {
  const W = window;
  W.__firstDraw = null; W.__first = null; W.__inRender = false; W.__programMs = 0; W.__styleMs = 0;
  W.__THREE_DEVTOOLS__ = new EventTarget();
  W.__THREE_DEVTOOLS__.addEventListener('observe', (e) => {
    const r = e.detail;
    if (!r?.isWebGLRenderer) return;
    const render = r.render.bind(r);
    r.render = (scene, camera) => {
      const f = scene.onBeforeRender;
      if (f && !f.__timed) {
        const timed = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { if (W.__inRender) W.__styleMs += performance.now() - t; } };
        timed.__timed = true; scene.onBeforeRender = timed;
      }
      const first = W.__first === null;
      if (first) { W.__inRender = true; W.__programMs = 0; W.__styleMs = 0; }
      const t = performance.now();
      render(scene, camera);
      if (first) { W.__first = { total: performance.now() - t, style: W.__styleMs, program: W.__programMs }; W.__inRender = false; }
    };
  });
  for (const proto of [WebGLRenderingContext.prototype, self.WebGL2RenderingContext?.prototype].filter(Boolean)) {
    for (const name of [...PROGRAM_CALLS, 'drawArrays', 'drawElements']) {
      const f = proto[name];
      proto[name] = function (...a) {
        if (name.startsWith('draw')) { W.__firstDraw ??= performance.now(); return f.apply(this, a); }
        const t = performance.now(); try { return f.apply(this, a); } finally { if (W.__inRender) W.__programMs += performance.now() - t; }
      };
    }
  }
}

const rows = [];
for (let round = 0; round < Number(roundsArg); round++) {
  for (const look of round % 2 ? lookList.split(',').reverse() : lookList.split(',')) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    await ctx.addInitScript((look) => { localStorage.setItem('cfop-study:look', look); localStorage.removeItem('cfop-study:override'); }, look);
    await ctx.addInitScript(hooks, PROGRAM_CALLS);
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    const heap = async () => { await cdp.send('HeapProfiler.collectGarbage'); await cdp.send('HeapProfiler.collectGarbage'); return +((await cdp.send('Runtime.getHeapUsage')).usedSize / 1024).toFixed(0); };
    await page.goto(`${BASE}/f2l/F2L-1`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__first, null, { timeout: 60000 });
    const first = await page.evaluate(() => window.__first);
    await page.waitForTimeout(1500);
    const heaps = [await heap()];
    for (let i = 1; i <= Number(changesArg); i++) {
      const next = page.locator('[data-ui="CaseNeighbours"] a:not([data-nav="back"])').first();
      await next.waitFor({ state: 'visible', timeout: 15000 });
      const href = await next.getAttribute('href');
      await page.evaluate(() => { window.__firstDraw = null; });
      await next.click();
      await page.waitForURL((u) => u.pathname.endsWith(href.split('/').pop()), { timeout: 15000 });
      await page.waitForFunction(() => window.__firstDraw, null, { timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(150);
      if (i % 20 === 0) { await page.waitForTimeout(1000); heaps.push(await heap()); }
    }
    const row = { look, round, firstMs: +first.total.toFixed(2), styleMs: +first.style.toFixed(2), programMs: +first.program.toFixed(2), heapKB: heaps };
    rows.push(row);
    console.log(JSON.stringify(row));
    await ctx.close();
  }
}
const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
for (const look of lookList.split(',')) {
  const mine = rows.filter((r) => r.look === look);
  const steps = mine[0].heapKB.map((_, i) => med(mine.map((r) => r.heapKB[i] - r.heapKB[0])));
  console.log(`${look}: first frame ${med(mine.map((r) => r.firstMs))} ms (styling ${med(mine.map((r) => r.styleMs))}, programs ${med(mine.map((r) => r.programMs))}); heap growth after 0/20/40/... changes, KB: ${steps.join(' / ')}`);
}
await browser.close();
