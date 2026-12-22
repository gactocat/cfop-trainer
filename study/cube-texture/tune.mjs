// Renders the shared solve's cube in several looks / overrides / themes, crops each to the cube and lays them side by side.
// node tune.mjs <out.png> <variants.json>   variants: [{ name, look, override?, theme }]
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
const [out, file] = process.argv.slice(2);
const variants = JSON.parse(readFileSync(file, 'utf8'));
const link = readFileSync('/tmp/cfop-cube-texture/solve-link.txt', 'utf8').trim();
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const crops = [];
for (const v of variants) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: v.theme ?? 'light' });
  await ctx.addInitScript((v) => {
    localStorage.setItem('cfop-study:look', v.look);
    if (v.override) localStorage.setItem('cfop-study:override', JSON.stringify(v.override));
    localStorage.setItem('pll-app:practice-settings:v1', JSON.stringify({ colorTheme: v.theme ?? 'light' }));
  }, v);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto('http://localhost:3100' + (v.path ?? link), { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const box = await page.locator('twisty-player').first().boundingBox();
  const buf = await page.screenshot({ clip: { x: box.x + box.width * 0.1, y: box.y, width: box.width * 0.8, height: box.height } });
  writeFileSync(out.replace(/\.png$/, '') + '-' + v.name.replace(/\W+/g, '_') + '.png', buf);
  crops.push({ name: v.name, src: 'data:image/png;base64,' + buf.toString('base64'), dark: v.theme === 'dark' });
  await ctx.close();
}
const page = await browser.newPage({ viewport: { width: 400 * Math.min(crops.length, 5), height: 100 }, deviceScaleFactor: 1 });
await page.setContent(`<body style="margin:0;display:flex;flex-wrap:wrap;font:14px system-ui">${crops.map((c) => `<figure style="margin:0;width:400px;background:${c.dark ? '#18181b' : '#fafafa'};color:${c.dark ? '#eee' : '#222'}"><img src="${c.src}" style="width:400px;display:block"><figcaption style="padding:4px 8px">${c.name}</figcaption></figure>`).join('')}</body>`);
await page.screenshot({ path: out, fullPage: true });
await browser.close();
