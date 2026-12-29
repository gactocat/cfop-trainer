// Run by scripts/run-ci-job.mts before a job's first browser check:
//   node scripts/warm-browsers.mts <site>
//
// Opens Chromium and WebKit once and draws two pages in each. On a machine
// just started a browser's first use takes up to 4 s longer, its files read
// from the disk for the first time, and a check that measures or presses would
// find something else as the first of its job than further down the list
// (verify-one-language.mts did, docs/ci.md). It checks nothing of the app.
import { chromium, webkit } from 'playwright';
import { expectWorkingBrowser } from './browser-state.mts';

const site = process.argv[2];
for (const engine of [chromium, webkit]) {
  const from = performance.now();
  const browser = await engine.launch();
  await expectWorkingBrowser(browser);
  const page = await browser.newPage();
  for (const path of ['/', '/ja/pll']) await page.goto(`${site}${path}`, { waitUntil: 'load' });
  await page.locator('main h1').first().waitFor();
  await browser.close();
  console.log(`${engine.name()} opened once: ${((performance.now() - from) / 1000).toFixed(1)} s`);
}
