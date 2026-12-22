// Which programs the first 3D cube compiles, in order, and whether each carries the study shading.
// node probe-compile.mjs <look> [url]
import { chromium } from 'playwright';
const [look = 'c', url = 'http://localhost:3100/pll/T'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
await ctx.addInitScript((look) => {
  localStorage.setItem('cfop-study:look', look);
  window.__events = [];
  for (const proto of [WebGL2RenderingContext.prototype]) {
    const s = proto.shaderSource;
    proto.shaderSource = function (sh, src) {
      const kind = src.includes('gl_FragColor') || src.includes('pc_fragColor') ? 'frag' : 'vert';
      const name = (src.match(/#define SHADER_NAME (\S+)/) || [])[1];
      window.__events.push(`${kind} ${name} study=${src.includes('studyShade') || src.includes('vStudyNormal')} flip=${src.includes('FLIP_SIDED')} double=${src.includes('DOUBLE_SIDED')}`);
      return s.call(this, sh, src);
    };
  }
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe', (e) => { const r = e.detail; if (!r?.isWebGLRenderer) return; const render = r.render.bind(r); r.render = (sc, c) => { window.__events.push('render'); render(sc, c); }; });
}, look);
const page = await ctx.newPage();
await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
await page.locator('[data-ui="AlgorithmRow.play"]').first().click();
await page.waitForTimeout(1500);
console.log((await page.evaluate(() => window.__events)).filter((e, i, a) => e !== 'render' || a[i - 1] !== 'render').join('\n'));
await browser.close();
