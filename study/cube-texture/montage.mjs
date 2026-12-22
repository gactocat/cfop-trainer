// Side-by-side sheets: for each screen x theme x width, the looks (today | a | b | c | d by default) (| cubeguide), labelled.
import { chromium } from 'playwright';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
// node montage.mjs [looks] [outdir]
const S = '/tmp/cfop-cube-texture/shots', OUT = process.argv[3] ?? '/tmp/cfop-cube-texture/compare';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const LABELS = { today: 'Today (A2)', a: 'a. Soft light', b: 'b. Raised glossy', c: 'c. Bevelled + studio', d: 'd. c + dark body', e: 'e. Flat, thin rim', f: 'f. Flat, wider rim' };
const looks = (process.argv[2] ?? 'today,a,b,c,d').split(',').map((id) => [id, LABELS[id]]);
for (const screen of ['case', 'scramble', 'result']) for (const theme of ['light', 'dark']) for (const width of [375, 1440]) {
  const cols = looks.map(([id, label]) => [label, `${S}/${id}-${screen}-${theme}-${width}.png`]);
  const cg = `/tmp/cfop-cube-texture/cubeguide/cubeguide-${theme}-${width}.png`;
  if (existsSync(cg)) cols.push(['cubeguide.app', cg]);
  const colW = width === 375 ? 375 : 720;
  const page = await browser.newPage({ viewport: { width: colW * cols.length + 8 * (cols.length + 1), height: 100 }, deviceScaleFactor: width === 375 ? 2 : 2 });
  const bg = theme === 'dark' ? '#111' : '#eee', fg = theme === 'dark' ? '#eee' : '#111';
  await page.setContent(`<body style="margin:0;padding:8px;background:${bg};color:${fg};font:600 16px system-ui;display:flex;gap:8px;align-items:flex-start">${cols.map(([label, file]) => `<figure style="margin:0;width:${colW}px"><figcaption style="padding:4px 0 8px">${label}</figcaption><img style="width:${colW}px;display:block" src="data:image/png;base64,${readFileSync(file).toString('base64')}"></figure>`).join('')}</body>`);
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/${screen}-${theme}-${width}.png`, fullPage: true });
  await page.close();
}
await browser.close();
