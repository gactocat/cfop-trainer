// One screenshot of a page in a look: node shot.mjs <look> <path> <out.png> [width] [dark] [override-json] [waitMs]
import { chromium } from 'playwright';
const [look, path, out, width = '1440', theme = 'light', override = '', wait = '2500'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const mobile = Number(width) < 600;
const ctx = await browser.newContext(mobile ? { viewport: { width: Number(width), height: 812 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width: Number(width), height: 900 }, deviceScaleFactor: 2 });
await ctx.addInitScript(([look, override, theme]) => {
  localStorage.setItem('cfop-study:look', look);
  if (override) localStorage.setItem('cfop-study:override', override); else localStorage.removeItem('cfop-study:override');
  localStorage.setItem('pll-app:theme:v1', JSON.stringify(theme));
}, [look, override, theme]);
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.emulateMedia({ colorScheme: theme === 'dark' ? 'dark' : 'light' });
await page.goto('http://localhost:3100' + path, { waitUntil: 'networkidle' });
await page.waitForTimeout(Number(wait));
await page.screenshot({ path: out });
await browser.close();
