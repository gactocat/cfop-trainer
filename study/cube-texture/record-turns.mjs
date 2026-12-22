// A frame sequence of T Perm's first moves on the case page's 3D cube, at 30 fps of cube time, per look and theme;
// node record-turns.mjs <look> <theme> -> /tmp/cfop-cube-texture/turns/<look>-<theme>/f0000.png ... and an mp4 beside.
import { chromium } from 'playwright';
import { mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const [look = 'c', theme = 'light', seconds = '2.6'] = process.argv.slice(2);
const dir = `/tmp/cfop-cube-texture/turns/${look}-${theme}`;
rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: theme });
await ctx.addInitScript(([look, theme]) => { localStorage.setItem('cfop-study:look', look); localStorage.setItem('pll-app:practice-settings:v1', JSON.stringify({ colorTheme: theme })); }, [look, theme]);
const page = await ctx.newPage();
await page.goto('http://localhost:3100/pll/T', { waitUntil: 'networkidle' });
await page.locator('[data-ui="AlgorithmRow.play"]').first().click();
await page.waitForTimeout(300);
await page.getByRole('button', { name: 'Pause' }).first().click();
await page.waitForTimeout(500);
const player = page.locator('twisty-player').first();
const range = await player.evaluate(async (p) => p.experimentalModel.timeRange.get());
const box = await player.boundingBox();
const clip = { x: box.x + box.width * 0.15, y: box.y, width: box.width * 0.7, height: box.height };
const end = Math.min(range.end, range.start + Number(seconds) * 1000);
let i = 0;
for (let t = range.start; t <= end; t += 1000 / 30) {
  await player.evaluate((p, t) => { p.timestamp = t; }, t);
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
  await page.screenshot({ path: `${dir}/f${String(i++).padStart(4, '0')}.png`, clip });
}
await browser.close();
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${dir}/f%04d.png`, '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-pix_fmt', 'yuv420p', '-crf', '16', `/tmp/cfop-cube-texture/turns/${look}-${theme}.mp4`]);
console.log(look, theme, i, 'frames', range);
