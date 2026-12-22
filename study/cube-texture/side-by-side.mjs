// Puts PNGs side by side at full size, labelled. node side-by-side.mjs <out.png> <label=file>...
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const [out, ...items] = process.argv.slice(2);
const cols = items.map((i) => { const at = i.indexOf('='); return [i.slice(0, at), i.slice(at + 1)]; });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 400, height: 100 }, deviceScaleFactor: 1 });
await page.setContent(`<body style="margin:0;padding:6px;display:inline-flex;gap:6px;background:#777;font:600 22px system-ui;color:#fff">${cols.map(([l, f]) => `<figure style="margin:0"><figcaption style="padding:0 0 4px">${l}</figcaption><img style="display:block" src="data:image/png;base64,${readFileSync(f).toString('base64')}"></figure>`).join('')}</body>`);
const size = await page.evaluate(() => ({ width: document.body.scrollWidth, height: document.body.scrollHeight }));
await page.setViewportSize(size);
await page.screenshot({ path: out, fullPage: true });
await browser.close();
