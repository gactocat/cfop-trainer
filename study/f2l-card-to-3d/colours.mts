// The lit drawing against the 3D cube with each top and slot colour the settings offer (24), F2L 2.
// node --import ./scripts/register-src-alias.mjs study/f2l-card-to-3d/colours.mts <out dir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { slotPairs } from '@/lib/f2l-slot';
import { launch, open } from './common.mjs';
const out = `${process.argv[2]}/colours`;
mkdirSync(out, { recursive: true });
const browser = await launch();
const all = (['yellow', 'white', 'blue', 'green', 'red', 'orange'] as const).flatMap((top) => slotPairs(top).map((colours) => ({ top, colours })));
const queue = [...all];
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const { top, colours } = next;
    const settings = JSON.stringify({ tops: { f2l: top }, f2lSlot: { colours, place: 'FR' } });
    const init = `try { localStorage.setItem('pll-app:practice-settings:v1', ${JSON.stringify(settings)}); } catch {}`;
    for (const [plan, name] of [['now', 'flat'], ['c', 'lit']]) {
      const { page, context } = await open(browser, { size: 'phone', plan, init } as Parameters<typeof open>[1]);
      const card = page.locator('a[href="/f2l/F2L-2"] [data-case-morph]');
      writeFileSync(`${out}/${top}-${colours}-${name}.png`, await card.screenshot());
      if (name === 'lit') {
        await page.goto((process.env.BASE ?? 'http://localhost:3107') + '/f2l/F2L-2');
        await page.waitForFunction(() => { const p = document.querySelector('[data-ui="CaseDetail.cube"] twisty-player'); return p && getComputedStyle(p).opacity === '1'; });
        await page.waitForTimeout(300);
        writeFileSync(`${out}/${top}-${colours}-3d.png`, await page.locator('[data-ui="CaseDetail.cube"] [data-case-morph]').screenshot());
      }
      await context.close();
    }
  }
}));
await browser.close();
console.log(all.length);
