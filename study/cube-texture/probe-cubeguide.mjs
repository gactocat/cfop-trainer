import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const reqs = [];
page.on('response', async (r) => { try { const b = await r.body(); reqs.push([r.url(), b.length, r.headers()['content-type']]); } catch {} });
await page.addInitScript(() => {
  window.__gl = [];
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, attrs) {
    if (/webgl/.test(type)) window.__gl.push({ type, attrs: JSON.stringify(attrs || {}), w: this.width, h: this.height });
    return orig.call(this, type, attrs);
  };
});
const t0 = Date.now();
await page.goto('https://cubeguide.app/ja/solver/', { waitUntil: 'networkidle' });
console.log('networkidle ms', Date.now() - t0);
await page.waitForTimeout(3000);
await page.screenshot({ path: '/tmp/cfop-cube-texture/cubeguide/solver-1440.png' });
const info = await page.evaluate(() => ({ gl: window.__gl, three: window.__THREE__, canvases: [...document.querySelectorAll('canvas')].map(c => ({ w: c.width, h: c.height, cw: c.clientWidth, ch: c.clientHeight })), dpr: devicePixelRatio, scripts: [...document.scripts].map(s => s.src).filter(Boolean) }));
console.log(JSON.stringify(info, null, 1));
let total = 0; for (const [u, n, t] of reqs) { total += n; if (/script|javascript|image|octet|wasm|hdr|glb|ktx|json/.test(t || '') || /\.(js|hdr|glb|png|jpg|webp|exr|ktx2)/.test(u)) console.log(n, t, u.slice(0, 160)); }
console.log('total bytes (decoded)', total);
await browser.close();
