// What reaches into the right edge's column (x 349 to 373) on each screen at 375, by height.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const BASE = 'http://localhost:3100';
const link = readFileSync('/tmp/cfop-cube-texture/solve-link.txt', 'utf8').trim();
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const probe = () => {
  const out = [];
  const meet = (r) => r.width > 0 && r.height > 0 && r.left < 373 && r.right > 349;
  const picker = document.querySelector('[data-ui="StudyLookPicker"]');
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent.trim() || picker?.contains(n)) continue;
    const range = document.createRange(); range.selectNodeContents(n);
    for (const r of range.getClientRects()) if (meet(r)) out.push(`text ${Math.round(r.top)}-${Math.round(r.bottom)} "${n.textContent.trim().slice(0, 16)}"`);
  }
  for (const el of document.querySelectorAll('button, a, input, select, twisty-player, canvas')) {
    if (picker?.contains(el)) continue;
    const r = el.getBoundingClientRect();
    if (meet(r)) out.push(`${el.tagName.toLowerCase()} ${Math.round(r.top)}-${Math.round(r.bottom)} x${Math.round(r.left)}-${Math.round(r.right)} ${el.getAttribute('aria-label') ?? el.getAttribute('data-ui') ?? ''}`);
  }
  return out;
};
for (const [name, url, act] of [['case', '/pll/T', 'play'], ['scramble', '/solve/cfop'], ['result', link], ['f2l', '/f2l/F2L-1', 'play']]) {
  await page.goto(BASE + url, { waitUntil: 'networkidle' });
  if (act) await page.locator('[data-ui="AlgorithmRow.play"]').first().click();
  await page.waitForTimeout(1500);
  console.log(name, JSON.stringify(await page.evaluate(probe)));
}
await browser.close();
