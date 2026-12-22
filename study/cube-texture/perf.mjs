// Speed of each look. node perf.mjs <config> <looks> <runs> [sync]
// config: gpu (Chromium, Metal, 1440 @2x) | mobile4x (Chromium, Metal, 375 @3x, touch, 4x CPU throttle)
//         | swiftshader (Chromium, software GL, 1440 @2x) | webkit (1440 @2x) | webkit-mobile (375 @3x)
// Per run (a fresh context, so shaders compile again): the scramble screen's first drawn cube from navigation,
// a case page's first 3D cube from the play press, frame intervals and render cost while T Perm plays,
// the same while a solve replays, and draws while nothing changes.
import { chromium, webkit } from 'playwright';
import { readFileSync, appendFileSync } from 'node:fs';
const [config = 'gpu', lookList = 'today,a,b,c,d', runsArg = '5', syncArg = ''] = process.argv.slice(2);
const sync = syncArg === 'sync';
const BASE = 'http://localhost:3100';
const link = readFileSync('/tmp/cfop-cube-texture/solve-link.txt', 'utf8').trim();
const mobile = config.includes('mobile');
const type = config.startsWith('webkit') ? webkit : chromium;
const args = config === 'swiftshader' ? [] : type === chromium ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [];
const browser = await type.launch({ args });
const SEED = `if (typeof WorkerGlobalScope !== 'undefined' && !self.__seeded) { self.__seeded = true; let s = 20261222; crypto.getRandomValues = (a) => { for (let i = 0; i < a.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; a[i] = s >>> (a.BYTES_PER_ELEMENT === 4 ? 0 : 32 - 8 * a.BYTES_PER_ELEMENT); } return a; }; }\n`;

function hooks(sync) {
  window.__renderers = [];
  window.__renders = [];
  window.__draws = 0;
  window.__firstDraw = null;
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe', (e) => {
    const r = e.detail;
    if (!r?.isWebGLRenderer) return;
    window.__renderers.push(r);
    const render = r.render.bind(r);
    r.render = (scene, camera) => {
      const t = performance.now();
      render(scene, camera);
      if (sync) { const gl = r.getContext(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); }
      window.__renders.push([t, performance.now() - t]);
    };
  });
  for (const proto of [WebGLRenderingContext.prototype, self.WebGL2RenderingContext?.prototype].filter(Boolean)) {
    for (const name of ['drawArrays', 'drawElements']) {
      const f = proto[name];
      proto[name] = function (...a) { window.__draws++; window.__firstDraw ??= performance.now(); return f.apply(this, a); };
    }
  }
  window.__frames = (ms) => new Promise((ok) => {
    const out = []; let last = performance.now(); const end = last + ms;
    const loop = (t) => { out.push(t - last); last = t; if (t < end) requestAnimationFrame(loop); else ok(out); };
    requestAnimationFrame(loop);
  });
}

const stats = (xs) => {
  if (!xs.length) return { n: 0 };
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => +s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))].toFixed(2);
  return { n: xs.length, median: q(0.5), p95: q(0.95), max: q(1) };
};

async function run(look) {
  const ctx = await browser.newContext({ ...(mobile ? { viewport: { width: 375, height: 812 }, deviceScaleFactor: 3, isMobile: type === chromium, hasTouch: true } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }) });
  await ctx.route('**/_next/static/**/*.js', async (route) => { try { const res = await route.fetch(); await route.fulfill({ response: res, body: SEED + await res.text() }); } catch { await route.continue().catch(() => {}); } });
  await ctx.addInitScript((look) => { localStorage.setItem('cfop-study:look', look); localStorage.removeItem('cfop-study:override'); }, look);
  await ctx.addInitScript(hooks, sync);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  const throttle = async () => { if (config === 'mobile4x') { const cdp = await ctx.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); } };
  await throttle();
  const out = { look };
  // Scramble screen: first draw from navigation start.
  await page.goto(`${BASE}/solve/cfop`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__firstDraw, null, { timeout: 60000 });
  out.scrambleFirstDraw = Math.round(await page.evaluate(() => window.__firstDraw));
  await page.waitForTimeout(2500);
  out.scrambleIdleDraws3s = await page.evaluate(async () => { const d = window.__draws; await new Promise((ok) => setTimeout(ok, 3000)); return window.__draws - d; });
  // Case page: the 3D cube's first draw after Play, then frames while T Perm plays.
  await page.goto(`${BASE}/pll/T`, { waitUntil: 'networkidle' });
  await throttle();
  await page.waitForTimeout(500);
  const t0 = await page.evaluate(() => { window.__firstDraw = null; window.__renders = []; return performance.now(); });
  const framesP = page.evaluate(() => window.__frames(4000));
  await page.locator('[data-ui="AlgorithmRow.play"]').first().click();
  await page.waitForFunction(() => window.__firstDraw, null, { timeout: 60000 });
  out.caseFirstCube = Math.round((await page.evaluate(() => window.__firstDraw)) - t0);
  const caseFrames = (await framesP).slice(1);
  const caseRenders = await page.evaluate(() => window.__renders.map((r) => r[1]));
  out.caseFrame = stats(caseFrames);
  out.caseDropped = caseFrames.filter((x) => x > 25).length;
  out.caseRender = stats(caseRenders.slice(1)); // the first render compiles shaders
  out.caseFirstRender = +(caseRenders[0] ?? 0).toFixed(1);
  // Replay: frames while the solve plays.
  await page.goto(BASE + link, { waitUntil: 'networkidle' });
  await throttle();
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.__renders = []; });
  await page.locator('[data-ui="ReplayControls.play"]').click();
  const replayFrames = (await page.evaluate(() => window.__frames(6000))).slice(1);
  const replayRenders = await page.evaluate(() => window.__renders.map((r) => r[1]));
  out.replayFrame = stats(replayFrames);
  out.replayDropped = replayFrames.filter((x) => x > 25).length;
  out.replayRenders = replayRenders.length;
  out.replayRender = stats(replayRenders);
  await page.locator('[data-ui="ReplayControls.play"]').click();
  await page.waitForTimeout(1500);
  out.replayIdleDraws3s = await page.evaluate(async () => { const d = window.__draws; await new Promise((ok) => setTimeout(ok, 3000)); return window.__draws - d; });
  out.memory = await page.evaluate(() => { const r = window.__renderers.at(-1); return r ? { ...r.info.memory, programs: r.info.programs?.length, calls: r.info.render.calls, triangles: r.info.render.triangles } : null; });
  await ctx.close();
  return out;
}

const looks = lookList.split(',');
const file = `${process.env.PERF_OUT ?? '/tmp/cfop-cube-texture/perf'}/${config}${sync ? '-sync' : ''}.jsonl`;
for (let i = 0; i < Number(runsArg); i++) for (const look of looks) { // interleaved, so drift hits every look alike
  try {
    const r = { config, sync, run: i, ...(await run(look)) };
    appendFileSync(file, JSON.stringify(r) + '\n');
    console.log(JSON.stringify(r));
  } catch (e) { console.error(look, i, e.message.split('\n')[0]); }
}
await browser.close();
