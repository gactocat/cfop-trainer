import { chromium } from 'playwright';
const look = process.argv[2] ?? 'today';
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addInitScript((look) => localStorage.setItem('cfop-study:look', look), look);
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console', m.type(), m.text().slice(0, 300)); });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto('http://localhost:3100/pll/T', { waitUntil: 'networkidle' });
await page.locator('[data-ui="AlgorithmRow.play"]').first().click();
for (const t of [300, 1200, 2500, 6000]) { await page.waitForTimeout(t === 300 ? 300 : t - [300,1200,2500,6000][[300,1200,2500,6000].indexOf(t)-1]); await page.screenshot({ path: `/tmp/cfop-cube-texture/shots/explore-${look}-case-${t}.png` }); }
await page.goto('http://localhost:3100/solve/cfop', { waitUntil: 'networkidle' });
await page.waitForTimeout(2500);
await page.screenshot({ path: `/tmp/cfop-cube-texture/shots/explore-${look}-solve.png` });
await browser.close();
