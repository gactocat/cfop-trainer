// Close crops of the case page's cube (T Perm) at rest and mid-turn, per look x theme, and a sheet with the
// owner's reference beside. node flat-crops.mjs [looks] [width] [outdir] [overrides.json]
//   overrides.json (tuning): { "<name>": { "look": "e", "override": { ... } } } adds columns.
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
const looks = (process.argv[2] ?? 'today,c,e,f').split(',');
const width = Number(process.argv[3] ?? 1440);
const dir = process.argv[4] ?? '/tmp/cfop-cube-texture/flat';
const extra = process.argv[5] ? JSON.parse(readFileSync(process.argv[5], 'utf8')) : {};
mkdirSync(`${dir}/crops`, { recursive: true });
const columns = [...looks.map((look) => ({ name: look, look })), ...Object.entries(extra).map(([name, v]) => ({ name, ...v }))];
const LABEL = { today: 'Today (A2)', c: 'c. Bevelled, studio', e: 'e. Flat, thin rim', f: 'f. Flat, wider rim', a: 'a. Soft light', b: 'b. Raised glossy', d: 'd. c, dark body' };
// Moments: at rest (the case, before the algorithm), and mid-turn in its 1st (R) and 2nd (U) moves (STATES env: [[name, move, share]]).
const STATES = (process.env.STATES ? JSON.parse(process.env.STATES) : [['rest', 0, 0], ['turn-R', 0, 0.45], ['turn-U', 1, 0.5]]);
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const mobile = width < 600;
for (const theme of ['light', 'dark']) for (const col of columns) {
  const ctx = await browser.newContext({ ...(mobile ? { viewport: { width, height: 812 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width, height: 900 }, deviceScaleFactor: 2 }), colorScheme: theme });
  await ctx.addInitScript(([col, theme]) => {
    localStorage.setItem('cfop-study:look', col.look);
    if (col.override) localStorage.setItem('cfop-study:override', JSON.stringify(col.override)); else localStorage.removeItem('cfop-study:override');
    localStorage.setItem('pll-app:practice-settings:v1', JSON.stringify({ colorTheme: theme }));
  }, [col, theme]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto('http://localhost:3100/pll/T', { waitUntil: 'networkidle' });
  await page.locator('[data-ui="AlgorithmRow.play"]').first().click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Pause' }).first().click();
  await page.waitForTimeout(500);
  const player = page.locator('twisty-player').first();
  const { start, end } = await player.evaluate((p) => p.experimentalModel.timeRange.get());
  const moves = 14;
  const box = await player.boundingBox();
  const clip = mobile ? { x: box.x + box.width * 0.12, y: box.y + box.height * 0.1, width: box.width * 0.76, height: box.height * 0.8 } : { x: box.x + box.width * 0.05, y: box.y, width: box.width * 0.9, height: box.height };
  for (const [state, move, share] of STATES) {
    await player.evaluate((p, t) => { p.timestamp = t; }, start + ((end - start) / moves) * (move + share));
    await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${dir}/crops/${col.name}-${theme}-${width}-${state}.png`, clip });
  }
  await ctx.close();
}
// The sheet: a row per theme and moment, a column per look, the reference at the right of each row.
const ref = '/tmp/cfop-cube-texture/ref-owner.png';
const img = (file) => `data:image/png;base64,${readFileSync(file).toString('base64')}`;
const colW = 360;
const page = await browser.newPage({ viewport: { width: (colW + 8) * (columns.length + 1) + 8, height: 100 }, deviceScaleFactor: 2 });
const rows = [];
for (const theme of ['light', 'dark']) for (const [state] of STATES) {
  const bg = theme === 'dark' ? '#09090b' : '#fafafa', fg = theme === 'dark' ? '#e4e4e7' : '#18181b';
  rows.push(`<div style="display:flex;gap:8px;padding:8px;background:${bg};color:${fg}">${columns.map((c) => `<figure style="margin:0;width:${colW}px"><figcaption style="padding:0 0 4px">${LABEL[c.name] ?? c.name} · ${theme} · ${state}</figcaption><img style="width:${colW}px;display:block" src="${img(`${dir}/crops/${c.name}-${theme}-${width}-${state}.png`)}"></figure>`).join('')}${existsSync(ref) ? `<figure style="margin:0;width:${colW}px"><figcaption style="padding:0 0 4px">Owner's reference</figcaption><img style="width:${colW}px;display:block" src="${img(ref)}"></figure>` : ''}</div>`);
}
await page.setContent(`<body style="margin:0;font:600 13px system-ui">${rows.join('')}</body>`);
await page.waitForTimeout(300);
const out = `${dir}/sheet-${columns.map((c) => c.name).join('-')}-${width}.png`;
await page.screenshot({ path: out, fullPage: true });
await browser.close();
console.log(out);
