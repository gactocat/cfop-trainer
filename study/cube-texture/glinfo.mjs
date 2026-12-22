import { chromium, webkit } from 'playwright';
for (const [name, type, opts] of [['chromium headless', chromium, {}], ['chromium headless gpu', chromium, { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }], ['chromium headed', chromium, { headless: false }], ['webkit', webkit, {}]]) {
  const b = await type.launch(opts); const p = await b.newPage();
  const r = await p.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2') ?? document.createElement('canvas').getContext('webgl'); const e = gl?.getExtension('WEBGL_debug_renderer_info'); return gl ? (e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : 'none'; });
  console.log(name, '=>', r); await b.close();
}
