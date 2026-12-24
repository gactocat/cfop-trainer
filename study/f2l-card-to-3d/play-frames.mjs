// The first frames after Play on a case's page, as they come. node play-frames.mjs <out dir> <path>
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, open, record } from './common.mjs';
const [out, path = '/pll/Ua'] = process.argv.slice(2);
const dir = `${out}/play/${path.split('/').pop()}`;
mkdirSync(dir, { recursive: true });
const browser = await launch();
const { page, cdp } = await open(browser, { path, size: 'phone' });
await page.waitForTimeout(1200);
const r = await record(page, cdp, () => page.locator('[data-ui="AlgorithmRow.play"]').first().click(), 900);
const shown = r.frames.filter((f) => f.at > -20).slice(0, 14);
shown.forEach((f, i) => writeFileSync(`${dir}/${String(i).padStart(2, '0')}_${Math.round(f.at)}.jpg`, Buffer.from(f.data, 'base64')));
console.log(path, shown.map((f) => Math.round(f.at)).join(' '));
await browser.close();
