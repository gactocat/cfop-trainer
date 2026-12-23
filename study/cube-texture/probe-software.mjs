// Which renderer each configuration reports, and whether e's cube is shaded there. node probe-software.mjs
import { chromium, webkit } from 'playwright';
for (const [name, type, args] of [['gpu', chromium, ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']], ['swiftshader', chromium, []], ['webkit', webkit, []]]) {
  const browser = await type.launch({ args });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => {
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', (e) => { if (e.detail?.isWebGLRenderer) window.__r = e.detail; });
  });
  const page = await ctx.newPage();
  await page.goto('http://localhost:3100/f2l/F2L-5', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__r?.info.programs?.length, null, { timeout: 60000 });
  await page.waitForTimeout(1000);
  console.log(name, JSON.stringify(await page.evaluate(() => {
    const gl = window.__r.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return { look: localStorage.getItem('cfop-study:look'), renderer: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).slice(0, 90), shaded: window.__r.info.programs.map((p) => p.cacheKey.match(/study-[a-z]+/)?.[0] ?? 'unlit'), triangles: window.__r.info.render.triangles };
  })));
  await browser.close();
}
