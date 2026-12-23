// With no look stored, the picker marks e and the cube is drawn in e. node default-look-check.mjs [base] [out.png]
import { chromium } from 'playwright';
const [base = 'http://localhost:3100', out = '/tmp/cfop-cube-texture/device/default-e-375.png'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
await page.goto(`${base}/pll/T`, { waitUntil: 'networkidle' });
await page.locator('[data-ui="AlgorithmRow.play"]').first().click();
await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Pause' }).first().click();
await page.waitForTimeout(500);
const checked = await page.locator('[role="radio"][aria-checked="true"]').first().textContent();
console.log('stored', await page.evaluate(() => localStorage.getItem('cfop-study:look')), 'picker marks', checked);
await page.screenshot({ path: out });
await browser.close();
