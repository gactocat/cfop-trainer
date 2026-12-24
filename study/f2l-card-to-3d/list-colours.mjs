// The list flat and lit with every top and front-right colour the settings
// offer (24), one case, and the list itself: node list-colours.mjs <out dir>
import { launch, open } from './common.mjs';
const out = process.argv[2];
const browser = await launch();
await Promise.all([['now', 'phone'], ['c', 'phone'], ['now', 'ja'], ['c', 'ja']].map(async ([plan, size]) => {
  const { page, context } = await open(browser, { size, plan });
  await page.screenshot({ path: `${out}/list-${size}-${plan}.png` });
  await context.close();
}));
await browser.close();
