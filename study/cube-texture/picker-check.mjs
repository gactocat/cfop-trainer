// The look picker on the screens the owner judges: what it covers, that each look
// switches every cube in place, and the frame readout after an animation.
// node picker-check.mjs [base] [outdir] [widths] [themes] [screens]   (SHARE_URL=<a preview's share link> for a protected preview)
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
const BASE = process.argv[2] ?? 'http://localhost:3100';
const dir = process.argv[3] ?? '/tmp/cfop-cube-texture/device';
const widths = (process.argv[4] ?? '375,1440').split(',').map(Number);
const themes = (process.argv[5] ?? 'light,dark').split(',');
const screens = (process.argv[6] ?? 'case,scramble,result').split(',');
mkdirSync(dir, { recursive: true });
const link = readFileSync('/tmp/cfop-cube-texture/solve-link.txt', 'utf8').trim();
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
let failures = 0;

// Visible text, controls and cube canvases under the picker's box.
const covered = () => {
  const picker = document.querySelector('[data-ui="StudyLookPicker"]');
  if (!picker) return { picker: null, hits: [] };
  const p = picker.getBoundingClientRect();
  const meet = (r) => r.width > 0 && r.height > 0 && r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top;
  const visible = (el) => { for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) return false; } return true; };
  const hits = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent.trim() || picker.contains(n) || !visible(n.parentElement)) continue;
    const range = document.createRange(); range.selectNodeContents(n);
    for (const r of range.getClientRects()) if (meet(r)) { hits.push(`text "${n.textContent.trim().slice(0, 20)}"`); break; }
  }
  for (const el of document.querySelectorAll('button, a, input, select, [role=button], twisty-player, canvas, svg')) {
    if (picker.contains(el) || !visible(el)) continue;
    if (meet(el.getBoundingClientRect())) hits.push(`${el.tagName.toLowerCase()} ${el.getAttribute('aria-label') ?? el.getAttribute('title') ?? el.getAttribute('data-ui') ?? ''}`);
  }
  return { picker: { x: Math.round(p.left), y: Math.round(p.top), w: Math.round(p.width), h: Math.round(p.height) }, hits };
};

async function cubeHash(page) {
  const box = await page.locator('twisty-player').first().boundingBox();
  const shot = await page.screenshot({ clip: box });
  return createHash('sha1').update(shot).digest('hex').slice(0, 10);
}

for (const theme of themes) for (const width of widths) {
  const mobile = width < 600;
  const ctx = await browser.newContext({ ...(mobile ? { viewport: { width, height: 812 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width, height: 900 }, deviceScaleFactor: 2 }), colorScheme: theme });
  await ctx.addInitScript(([theme]) => {
    if (!sessionStorage.getItem('picker-check')) { sessionStorage.setItem('picker-check', '1'); localStorage.setItem('cfop-study:look', 'today'); }
    localStorage.setItem('pll-app:practice-settings:v1', JSON.stringify({ colorTheme: theme }));
  }, [theme]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { failures++; console.log('pageerror', e.message); });
  // A protected preview: its share link (never kept in the repo) sets the cookie that lets the context in.
  if (process.env.SHARE_URL) await page.goto(process.env.SHARE_URL, { waitUntil: 'networkidle' });
  for (const screen of screens) {
    const tag = `${screen}-${theme}-${width}`;
    if (screen === 'case') {
      await page.goto(`${BASE}/pll/T`, { waitUntil: 'networkidle' });
      await page.locator('[data-ui="AlgorithmRow.play"]').first().click();
      // Played to its end, so the readout has the whole algorithm.
      await page.waitForTimeout(7000);
    } else if (screen === 'scramble') {
      await page.goto(`${BASE}/solve/cfop`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(2000);
    } else {
      await page.goto(BASE + link, { waitUntil: 'networkidle' });
      await page.waitForTimeout(1200);
      // A replay: play it for a while, then pause mid-way.
      await page.locator('[data-ui="ReplayControls.play"]').click();
      await page.waitForTimeout(3000);
      await page.locator('[data-ui="ReplayControls.play"]').click();
      await page.waitForTimeout(600);
    }
    const before = await page.evaluate(covered);
    if (!before.picker) { failures++; console.log(tag, 'NO PICKER'); continue; }
    const readout = await page.locator('[data-ui="StudyLookPicker"] [title^="Last cube"]').innerText();
    console.log(tag, 'picker', JSON.stringify(before.picker), 'covers', before.hits.length ? before.hits.join(', ') : 'nothing', '| readout', readout.replace(/\s+/g, ' '));
    if (before.hits.length) failures++;
    // Each look in turn, by the picker's own buttons.
    const hashes = [];
    const buttons = page.locator('[data-ui="StudyLookPicker"] [role=radio]');
    const titles = await buttons.evaluateAll((all) => all.map((b) => b.title));
    for (const title of titles) {
      await page.locator(`[data-ui="StudyLookPicker"] button[title="${title}"]`).click();
      await page.waitForTimeout(500);
      hashes.push(await cubeHash(page));
      const look = title === 'Today (A2)' ? 'today' : title.replace('Look ', '');
      if (mobile && (screen === 'case' || screen === 'result')) await page.screenshot({ path: `${dir}/picker-${tag}-${look}.png` });
    }
    const stored = await page.evaluate(() => localStorage.getItem('cfop-study:look'));
    const last = titles.at(-1).replace('Look ', '');
    const distinct = new Set(hashes).size;
    console.log(tag, 'looks', hashes.join(' '), distinct === titles.length ? `all ${distinct} different` : `ONLY ${distinct} OF ${titles.length} DIFFERENT`, 'stored', stored);
    if (distinct !== titles.length || stored !== last) failures++;
    // Back to today for the next screen, which must come up in it.
    await page.locator('[data-ui="StudyLookPicker"] button[title="Today (A2)"]').click();
    await page.waitForTimeout(300);
  }
  await ctx.close();
}
await browser.close();
console.log(failures ? `FAILURES ${failures}` : 'ok');
process.exit(failures ? 1 : 0);
