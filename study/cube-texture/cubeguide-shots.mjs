import { chromium } from 'playwright';
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const theme of ['light', 'dark']) for (const width of [375, 1440]) {
  const mobile = width < 600;
  const ctx = await browser.newContext({ ...(mobile ? { viewport: { width, height: 812 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width, height: 900 }, deviceScaleFactor: 2 }), colorScheme: theme });
  const page = await ctx.newPage();
  await page.goto('https://cubeguide.app/ja/solver/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark') || document.documentElement.dataset.theme === 'dark');
  if ((theme === 'dark') !== isDark) {
    const toggle = page.locator('header button').last();
    await toggle.click().catch(() => {});
    await page.waitForTimeout(800);
  }
  await page.getByRole('button', { name: /スクランブル/ }).first().click().catch(() => {});
  await page.waitForTimeout(3500);
  const canvas = page.locator('canvas').first();
  await canvas.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `/tmp/cfop-cube-texture/cubeguide/cubeguide-${theme}-${width}.png` });
  await ctx.close();
}
await browser.close();
