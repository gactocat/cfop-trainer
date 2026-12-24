// The case page's picture just before and just after its 3D cube takes the
// flat drawing's place, at the screen's own pixels: the 3D code is held back
// until the first is shot. node swap-stills.mjs <out dir> <size> <plan> [case]
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, open } from './common.mjs';
const [out, size = 'phone', plan = 'now', id = 'F2L-1'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await launch();
const { page } = await open(browser, { size, plan });
let release; const held = new Promise((ok) => { release = ok; });
await page.route('**/*.js', async (route) => { await held; await route.continue(); });
await page.locator(`a[href$="/f2l/${id}"]`).click();
await page.waitForSelector('[data-ui="CaseDetail.cube"] svg');
await page.waitForTimeout(900);
const box = await page.locator('[data-ui="CaseDetail.cube"] [data-case-morph]').boundingBox();
const shot = async (name) => writeFileSync(`${out}/${size}-${plan}-${id}-${name}.png`, await page.screenshot({ clip: box }));
await shot('before');
release();
await page.waitForFunction(() => { const p = document.querySelector('[data-ui="CaseDetail.cube"] twisty-player'); return p && getComputedStyle(p).opacity === '1'; });
await page.waitForTimeout(900);
await shot('after');
console.log(JSON.stringify(box));
await browser.close();
