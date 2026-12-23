// Today against e, thoroughly. node perf-e.mjs <config> <looks> <runs>
// config: gpu | mobile4x | swiftshader | webkit | webkit-mobile (as perf.mjs).
// Each run is a fresh context (shaders compile again); looks interleave so drift hits both alike.
// Scenarios: an F2L case page's first 3D cube from a load, the F2L list's card growing into its page,
// a PLL case page's first 3D cube after Play and T Perm playing, the Full Solve scramble screen's first
// draw, its live cube fed moves at 12 and 20 TPS, a solve's replay at 1x and 5x, work while idle, and
// 20 quick page changes between F2L case pages with what is left held after them.
// ONLY=first: the first-cube scenarios alone (F2L load, morph, PLL case, scramble screen).
import { chromium, webkit } from 'playwright';
import { readFileSync, appendFileSync } from 'node:fs';
const [config = 'gpu', lookList = 'today,e', runsArg = '10'] = process.argv.slice(2);
const BASE = process.env.BASE ?? 'http://localhost:3100';
const link = readFileSync('/tmp/cfop-cube-texture/solve-link.txt', 'utf8').trim();
const mobile = config.includes('mobile');
const type = config.startsWith('webkit') ? webkit : chromium;
const cdpOk = type === chromium;
const args = config === 'swiftshader' ? [] : cdpOk ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [];
if (cdpOk) args.push('--js-flags=--expose-gc');
const browser = await type.launch({ args });
const SEED = `if (typeof WorkerGlobalScope !== 'undefined' && !self.__seeded) { self.__seeded = true; let s = 20261222; crypto.getRandomValues = (a) => { for (let i = 0; i < a.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; a[i] = s >>> (a.BYTES_PER_ELEMENT === 4 ? 0 : 32 - 8 * a.BYTES_PER_ELEMENT); } return a; }; }\n`;
const LONG = 25; // a frame longer than this is a dropped one at 60 Hz (and two at 120 Hz)

function hooks() {
  const W = window;
  W.__renders = [];
  W.__draws = 0;
  W.__firstDraw = null;
  W.__tri = 0;
  W.__lastRenderer = null;
  W.__rafCalls = 0;
  W.__ctxs = [];
  W.__ctxCreated = 0;
  W.__ctxLost = 0;
  W.__THREE_DEVTOOLS__ = new EventTarget();
  W.__THREE_DEVTOOLS__.addEventListener('observe', (e) => {
    const r = e.detail;
    if (!r?.isWebGLRenderer) return;
    W.__lastRenderer = new WeakRef(r); // weak, so the harness keeps nothing alive
    const render = r.render.bind(r);
    r.render = (scene, camera) => {
      const t = performance.now();
      render(scene, camera);
      W.__renders.push([t, performance.now() - t]);
      W.__tri = r.info.render.triangles;
    };
  });
  // GPU objects per context: counts and bytes of the buffers and textures alive in it.
  const rec = new WeakMap();
  const of = (gl) => {
    let r = rec.get(gl);
    if (!r) {
      r = { buffers: 0, textures: 0, programs: 0, vaos: 0, bufferBytes: 0, textureBytes: 0, bound: new Map(), sizes: new WeakMap(), tex: null, texSizes: new WeakMap() };
      rec.set(gl, r);
      W.__ctxs.push(new WeakRef(gl));
      W.__ctxCreated++;
      gl.canvas.addEventListener?.('webglcontextlost', () => { W.__ctxLost++; });
    }
    return r;
  };
  W.__gpuRec = (gl) => rec.get(gl);
  for (const proto of [WebGLRenderingContext.prototype, self.WebGL2RenderingContext?.prototype].filter(Boolean)) {
    const wrap = (name, after) => {
      const f = proto[name];
      if (!f) return;
      proto[name] = function (...a) { const out = f.apply(this, a); after(this, a, out); return out; };
    };
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      wrap(name, () => { W.__draws++; W.__firstDraw ??= performance.now(); });
    }
    wrap('createBuffer', (gl) => { of(gl).buffers++; });
    wrap('deleteBuffer', (gl, [b]) => { const r = of(gl); if (!b) return; r.buffers--; r.bufferBytes -= r.sizes.get(b) ?? 0; r.sizes.delete(b); });
    wrap('bindBuffer', (gl, [target, b]) => { of(gl).bound.set(target, b); });
    wrap('bufferData', (gl, [target, data]) => {
      const r = of(gl); const b = r.bound.get(target); if (!b) return;
      const bytes = typeof data === 'number' ? data : data?.byteLength ?? 0;
      r.bufferBytes += bytes - (r.sizes.get(b) ?? 0); r.sizes.set(b, bytes);
    });
    wrap('createTexture', (gl) => { of(gl).textures++; });
    wrap('deleteTexture', (gl, [t]) => { const r = of(gl); if (!t) return; r.textures--; r.textureBytes -= r.texSizes.get(t) ?? 0; r.texSizes.delete(t); });
    wrap('bindTexture', (gl, [, t]) => { of(gl).tex = t; });
    wrap('texImage2D', (gl, a) => {
      const r = of(gl); const t = r.tex; if (!t || a[1] !== 0) return;
      const w = a.length >= 9 ? a[3] : a[5]?.width ?? 0; const h = a.length >= 9 ? a[4] : a[5]?.height ?? 0;
      const bytes = w * h * 4; r.textureBytes += bytes - (r.texSizes.get(t) ?? 0); r.texSizes.set(t, bytes);
    });
    wrap('createProgram', (gl) => { of(gl).programs++; });
    wrap('deleteProgram', (gl, [p]) => { if (p) of(gl).programs--; });
    wrap('createVertexArray', (gl) => { of(gl).vaos++; });
    wrap('deleteVertexArray', (gl, [v]) => { if (v) of(gl).vaos--; });
  }
  const raf = W.requestAnimationFrame.bind(W);
  W.requestAnimationFrame = (cb) => raf((t) => { W.__rafCalls++; cb(t); });
  W.__frames = (ms) => new Promise((ok) => {
    const out = []; let last = performance.now(); const end = last + ms;
    const loop = (t) => { out.push(t - last); last = t; if (t < end) raf(loop); else ok(out); };
    raf(loop);
  });
  // What the page holds now: contexts still in memory, on the page, and the GPU objects in them.
  W.__held = () => {
    const sum = { alive: 0, lost: 0, onPage: 0, buffers: 0, textures: 0, programs: 0, vaos: 0, bufferKB: 0, textureKB: 0 };
    for (const ref of W.__ctxs) {
      const gl = ref.deref(); if (!gl) continue;
      if (gl.isContextLost()) { sum.lost++; continue; }
      sum.alive++;
      if (gl.canvas.isConnected) sum.onPage++;
      const r = rec.get(gl);
      sum.buffers += r.buffers; sum.textures += r.textures; sum.programs += r.programs; sum.vaos += r.vaos;
      sum.bufferKB += r.bufferBytes / 1024; sum.textureKB += r.textureBytes / 1024;
    }
    sum.bufferKB = Math.round(sum.bufferKB); sum.textureKB = Math.round(sum.textureKB);
    sum.created = W.__ctxCreated; sum.lostEvents = W.__ctxLost;
    const r = W.__lastRenderer?.deref();
    sum.renderer = r ? { ...r.info.memory, programs: r.info.programs?.length } : null;
    return sum;
  };
}

const stats = (xs) => {
  if (!xs.length) return { n: 0 };
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => +s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))].toFixed(2);
  return { n: xs.length, median: q(0.5), p95: q(0.95), max: q(1) };
};
const frameStats = (frames) => ({ ...stats(frames), dropped: frames.filter((x) => x > LONG).length });

// Quarter turns a smart cube reports, in a fixed order.
const MOVES = (() => {
  let s = 7; const faces = ['R', 'U', 'F', 'L', 'D', 'B']; const out = [];
  for (let i = 0; i < 200; i++) { s = (s * 1103515245 + 12345) >>> 0; out.push(faces[s % 6] + ((s >> 8) & 1 ? "'" : '')); }
  return out;
})();

async function run(look) {
  const ctx = await browser.newContext({ ...(mobile ? { viewport: { width: 375, height: 812 }, deviceScaleFactor: 3, isMobile: cdpOk, hasTouch: true } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }) });
  await ctx.route('**/_next/static/**/*.js', async (route) => { try { const res = await route.fetch(); await route.fulfill({ response: res, body: SEED + await res.text() }); } catch { await route.continue().catch(() => {}); } });
  await ctx.addInitScript((look) => { localStorage.setItem('cfop-study:look', look); localStorage.removeItem('cfop-study:override'); }, look);
  await ctx.addInitScript(hooks);
  const page = await ctx.newPage();
  const warnings = [];
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  page.on('console', (m) => { if (/WebGL|context/i.test(m.text()) && m.type() !== 'log') warnings.push(m.text().slice(0, 120)); });
  const cdp = cdpOk ? await ctx.newCDPSession(page) : null;
  const throttle = async () => { if (config === 'mobile4x') await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); };
  if (cdp) await cdp.send('Performance.enable');
  const metrics = async () => {
    if (!cdp) return null;
    const { metrics: m } = await cdp.send('Performance.getMetrics');
    return Object.fromEntries(m.map((x) => [x.name, x.value]));
  };
  const heapMB = async () => {
    if (!cdp) return null;
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.collectGarbage');
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    return +(usedSize / 1048576).toFixed(2);
  };
  const gc = async () => { if (cdp) { await cdp.send('HeapProfiler.collectGarbage'); await cdp.send('HeapProfiler.collectGarbage'); } };
  const idleDraws = (ms) => page.evaluate(async (ms) => { const d = window.__draws; await new Promise((ok) => setTimeout(ok, ms)); return window.__draws - d; }, ms);
  await throttle();
  const out = { look };

  // F2L case page from a load: its 3D cube is made after the page shows, then drawn.
  await page.goto(`${BASE}/f2l/F2L-5`, { waitUntil: 'load' });
  await throttle();
  await page.waitForFunction(() => window.__firstDraw, null, { timeout: 60000 });
  out.f2lLoadFirstDraw = Math.round(await page.evaluate(() => window.__firstDraw));
  out.f2lLoadFirstRender = +((await page.evaluate(() => window.__renders[0]?.[1])) ?? 0).toFixed(1);
  await page.waitForTimeout(3000);
  out.triangles = await page.evaluate(() => window.__tri);
  // Renders after the first, when they came (ms after it): the page settling.
  out.f2lSettle = await page.evaluate(() => window.__renders.slice(1).map((r) => Math.round(r[0] - window.__firstDraw)));
  // Work while idle on it: draws, animation frames asked for, and the main thread's work (Chromium).
  if (process.env.ONLY === 'first') await page.waitForTimeout(0); else {
  const m0 = await metrics();
  const idle = await page.evaluate(async () => { const d = window.__draws; const f = window.__rafCalls; await new Promise((ok) => setTimeout(ok, 5000)); return { draws: window.__draws - d, rafCalls: window.__rafCalls - f }; });
  const m1 = await metrics();
  out.idle5s = { ...idle, ...(m0 && { taskMs: +((m1.TaskDuration - m0.TaskDuration) * 1000).toFixed(1), scriptMs: +((m1.ScriptDuration - m0.ScriptDuration) * 1000).toFixed(1), layoutMs: +(((m1.LayoutDuration - m0.LayoutDuration) + (m1.RecalcStyleDuration - m0.RecalcStyleDuration)) * 1000).toFixed(1) }) };
  }

  // The F2L list: a card grows into its page, the 3D cube drawn after the move.
  await page.goto(`${BASE}/f2l`, { waitUntil: 'networkidle' });
  await throttle();
  await page.waitForTimeout(800);
  const card = page.locator('a[href="/f2l/F2L-7"]').first();
  await card.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const tm = await page.evaluate(() => { window.__firstDraw = null; window.__renders = []; return performance.now(); });
  const morphFramesP = page.evaluate(() => window.__frames(2500));
  await card.click();
  await page.waitForFunction(() => window.__firstDraw, null, { timeout: 60000 });
  out.morphFirstCube = Math.round((await page.evaluate(() => window.__firstDraw)) - tm);
  out.morphFrame = frameStats((await morphFramesP).slice(1));
  out.morphFirstRender = +((await page.evaluate(() => window.__renders[0]?.[1])) ?? 0).toFixed(1);

  // PLL case page: the first 3D cube after Play, then T Perm playing.
  await page.goto(`${BASE}/pll/T`, { waitUntil: 'networkidle' });
  await throttle();
  await page.waitForTimeout(500);
  const t0 = await page.evaluate(() => { window.__firstDraw = null; window.__renders = []; return performance.now(); });
  const framesP = page.evaluate(() => window.__frames(4000));
  await page.locator('[data-ui="AlgorithmRow.play"]').first().click();
  await page.waitForFunction(() => window.__firstDraw, null, { timeout: 60000 });
  out.caseFirstCube = Math.round((await page.evaluate(() => window.__firstDraw)) - t0);
  out.caseFrame = frameStats((await framesP).slice(1));
  const caseRenders = await page.evaluate(() => window.__renders.map((r) => r[1]));
  out.caseRender = stats(caseRenders.slice(1)); // the first render compiles shaders
  out.caseFirstRender = +(caseRenders[0] ?? 0).toFixed(1);

  // Full Solve's scramble screen: its first drawn cube from a load, idle draws, then its live cube
  // (VirtualCube, what a smart cube's turns go to) fed quarter turns as a cube reports them.
  await page.goto(`${BASE}/solve/cfop`, { waitUntil: 'load' });
  await throttle();
  await page.waitForFunction(() => window.__firstDraw, null, { timeout: 60000 });
  out.scrambleFirstDraw = Math.round(await page.evaluate(() => window.__firstDraw));
  if (process.env.ONLY === 'first') { await ctx.close(); return out; } // the first cubes only
  await page.waitForTimeout(2500);
  out.scrambleIdleDraws3s = await idleDraws(3000);
  out.livePlayers = await page.evaluate(() => document.querySelectorAll('twisty-player').length);
  for (const tps of [12, 20]) {
    await page.evaluate(() => { window.__renders = []; });
    const r = await page.evaluate(async ({ tps, moves }) => {
      const player = document.querySelector('twisty-player');
      const framesP = window.__frames(3600);
      const gap = 1000 / tps; const start = performance.now(); let i = 0; const late = [];
      await new Promise((ok) => {
        const tick = () => {
          const due = start + i * gap; const now = performance.now();
          if (i * gap >= 3000) { ok(); return; }
          if (now >= due) { late.push(now - due); player.experimentalAddMove(moves[i % moves.length]); i++; }
          setTimeout(tick, Math.max(0, start + i * gap - performance.now()));
        };
        tick();
      });
      return { frames: (await framesP).slice(1), moves: i, late };
    }, { tps, moves: MOVES });
    const renders = await page.evaluate(() => window.__renders.map((x) => x[1]));
    out[`live${tps}`] = { moves: r.moves, frame: frameStats(r.frames), render: stats(renders), renders: renders.length, inputLate: stats(r.late) };
    await page.waitForTimeout(1200);
  }
  out.liveIdleDraws3s = await idleDraws(3000);

  // A solve's replay at 1x and at the fastest pace (5x), then idle once paused.
  for (const speed of [1, 5]) {
    await page.evaluate((speed) => localStorage.setItem('cfop:replay-speed:v1', JSON.stringify(speed)), speed);
    await page.goto(BASE + link, { waitUntil: 'networkidle' });
    await throttle();
    await page.waitForTimeout(1500);
    await page.evaluate(() => { window.__renders = []; });
    await page.locator('[data-ui="ReplayControls.play"]').click();
    const frames = (await page.evaluate((ms) => window.__frames(ms), speed === 1 ? 6000 : 3000)).slice(1);
    const renders = await page.evaluate(() => window.__renders.map((x) => x[1]));
    out[`replay${speed}x`] = { frame: frameStats(frames), render: stats(renders), renders: renders.length };
    if (speed === 1) {
      await page.locator('[data-ui="ReplayControls.play"]').click();
      await page.waitForTimeout(1500);
      out.replayIdleDraws3s = await idleDraws(3000);
    }
  }

  // Quick page changes: F2L case pages one after another by their Next link, each making a 3D cube
  // and dropping the last; what is held before and after 20 of them.
  await page.goto(`${BASE}/f2l/F2L-1`, { waitUntil: 'networkidle' });
  await throttle();
  await page.waitForFunction(() => window.__firstDraw, null, { timeout: 60000 });
  await page.waitForTimeout(1000);
  await gc();
  out.heapBefore = await heapMB();
  out.heldBefore = await page.evaluate(() => window.__held());
  const changes = [];
  const changeFrames = [];
  for (let i = 0; i < 20; i++) {
    const next = page.locator('[data-ui="CaseNeighbours"] a:not([data-nav="back"])').first();
    await next.waitFor({ state: 'visible', timeout: 15000 });
    const href = await next.getAttribute('href');
    const tc = await page.evaluate(() => { window.__firstDraw = null; return performance.now(); });
    const fP = page.evaluate(() => window.__frames(700));
    await next.click();
    await page.waitForURL((u) => u.pathname.endsWith(href.split('/').pop()), { timeout: 15000 });
    await page.waitForFunction(() => window.__firstDraw, null, { timeout: 30000 }).catch(() => {});
    const fd = await page.evaluate(() => window.__firstDraw);
    changes.push(fd ? Math.round(fd - tc) : null);
    changeFrames.push(...(await fP).slice(1));
    await page.waitForTimeout(150);
  }
  out.changeFirstCube = stats(changes.filter((x) => x !== null));
  out.changeMissed = changes.filter((x) => x === null).length;
  out.changeFrame = frameStats(changeFrames);
  await page.waitForTimeout(1500);
  out.heldAfterNoGc = await page.evaluate(() => window.__held());
  await gc();
  await page.waitForTimeout(500);
  out.heapAfter = await heapMB();
  out.heldAfter = await page.evaluate(() => window.__held());
  out.changeIdleDraws3s = await idleDraws(3000);
  out.warnings = [...new Set(warnings)].slice(0, 5);
  await ctx.close();
  return out;
}

const looks = lookList.split(',');
const file = `${process.env.PERF_OUT ?? '/tmp/cfop-cube-texture/perf/e'}/${config}.jsonl`;
for (let i = 0; i < Number(runsArg); i++) for (const look of i % 2 ? [...looks].reverse() : looks) { // alternate who goes first
  try {
    const r = { config, run: i, ...(await run(look)) };
    appendFileSync(file, JSON.stringify(r) + '\n');
    console.log(JSON.stringify(r));
  } catch (e) { console.error(look, i, e.message.split('\n')[0]); }
}
await browser.close();
