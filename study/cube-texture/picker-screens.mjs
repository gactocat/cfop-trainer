// Is the look picker there, and does it switch the cube, on each 3D screen? node picker-screens.mjs [base]
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
const BASE = process.argv[2] ?? 'http://localhost:3100';
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
const screens = [
  ['F2L case', '/f2l/F2L-1', async () => page.locator('[data-ui="AlgorithmRow.play"]').first().click()],
  ['OLL case', '/oll/OLL-21', async () => page.locator('[data-ui="AlgorithmRow.play"]').first().click()],
  ['PLL random practice', '/pll/random', null],
  ['F2L random practice', '/f2l/random', null],
  ['PLL practice', '/pll/T/practice', null],
  ['drill AUF', '/drills/auf', null],
  ['drill PLL 2-side', '/drills/pll-2side', null],
  ['drill alg repeat', '/drills/alg-repeat', null],
  ['drill F2L slots', '/drills/f2l-slots', null],
  ['drill cross plan', '/drills/cross-plan', null],
  ['Cross Solve', '/solve/cross', null],
];
for (const [name, url, act] of screens) {
  await page.goto(BASE + url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  if (act) { await act(); await page.waitForTimeout(1500); }
  const players = await page.locator('twisty-player').count();
  const picker = await page.locator('[data-ui="StudyLookPicker"]').count();
  let result = '';
  if (picker) {
    const hashes = [];
    for (const title of ['Today (A2)', 'Look c']) {
      await page.locator(`[data-ui="StudyLookPicker"] button[title="${title}"]`).click();
      await page.waitForTimeout(500);
      const box = await page.locator('twisty-player').first().boundingBox();
      hashes.push(box ? createHash('sha1').update(await page.screenshot({ clip: box })).digest('hex').slice(0, 8) : 'none');
    }
    result = hashes[0] !== hashes[1] ? 'switches' : 'NO CHANGE';
  }
  console.log(`${name}: players ${players}, picker ${picker ? 'shown' : 'none'} ${result}`);
}
await browser.close();
