// The owner's screenshot set: for each look x theme x width, a case page (T Perm in 3D, stepped part way),
// the Full Solve scramble screen (one fixed scramble), and a shared solve's result with its replay paused mid-way.
// node capture.mjs [looks comma list] [outdir]
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
const looks = (process.argv[2] ?? 'today,a,b,c,d').split(',');
const dir = process.argv[3] ?? '/tmp/cfop-cube-texture/shots';
mkdirSync(dir, { recursive: true });
const BASE = 'http://localhost:3100';
const link = readFileSync('/tmp/cfop-cube-texture/solve-link.txt', 'utf8').trim();
// Seeded crypto in workers, so the scramble worker makes the same scramble every time.
const SEED = `if (typeof WorkerGlobalScope !== 'undefined' && !self.__seeded) { self.__seeded = true; let s = 20261222; crypto.getRandomValues = (a) => { for (let i = 0; i < a.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; a[i] = s >>> (a.BYTES_PER_ELEMENT === 4 ? 0 : 32 - 8 * a.BYTES_PER_ELEMENT); } return a; }; }\n`;
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const look of looks) for (const theme of ['light', 'dark']) for (const width of [375, 1440]) {
  const mobile = width < 600;
  const ctx = await browser.newContext({ ...(mobile ? { viewport: { width, height: 812 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width, height: 900 }, deviceScaleFactor: 2 }), colorScheme: theme });
  await ctx.route('**/_next/static/**/*.js', async (route) => {
    const res = await route.fetch();
    const body = await res.text();
    await route.fulfill({ response: res, body: SEED + body });
  });
  await ctx.addInitScript(([look, theme]) => {
    localStorage.setItem('cfop-study:look', look);
    localStorage.removeItem('cfop-study:override');
    localStorage.setItem('pll-app:practice-settings:v1', JSON.stringify({ colorTheme: theme }));
  }, [look, theme]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(look, 'pageerror', e.message));
  const name = (screen) => `${dir}/${look}-${screen}-${theme}-${width}.png`;
  // Case page.
  await page.goto(`${BASE}/pll/T`, { waitUntil: 'networkidle' });
  await page.locator('[data-ui="AlgorithmRow.play"]').first().click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Pause' }).first().click();
  const start = page.getByRole('button', { name: 'To the start' }).first();
  if (await start.isEnabled()) await start.click();
  await page.waitForTimeout(400);
  for (let i = 0; i < 6; i++) { await page.locator('button[title$="(→)"]').first().click(); await page.waitForTimeout(350); }
  await page.waitForTimeout(800);
  await page.screenshot({ path: name('case') });
  // Scramble screen.
  await page.goto(`${BASE}/solve/cfop`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: name('scramble') });
  // Solve result, replay paused after F2L2.
  await page.goto(BASE + link, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  for (let i = 0; i < 3; i++) { await page.getByRole('button', { name: 'Next stage' }).first().click(); await page.waitForTimeout(500); }
  await page.waitForTimeout(1200);
  if (mobile) await page.locator('twisty-player').first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: name('result') });
  await ctx.close();
  console.log('done', look, theme, width);
}
await browser.close();
