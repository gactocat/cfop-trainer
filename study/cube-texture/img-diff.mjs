// Pixel difference of same-named PNGs in two folders: node img-diff.mjs <dirA> <dirB> [prefix]
// Per file: pixels that differ at all, pixels off by more than 8 of 255 in a channel, and the largest step.
import sharp from 'sharp';
import { readdirSync } from 'node:fs';
const [a, b, prefix = ''] = process.argv.slice(2);
for (const name of readdirSync(b).filter((f) => f.endsWith('.png') && f.startsWith(prefix)).sort()) {
  const [x, y] = await Promise.all([a, b].map((d) => sharp(`${d}/${name}`).ensureAlpha().raw().toBuffer({ resolveWithObject: true })));
  if (x.info.width !== y.info.width || x.info.height !== y.info.height) { console.log(name, 'size differs'); continue; }
  let any = 0, over = 0, max = 0;
  for (let i = 0; i < x.data.length; i += 4) {
    let d = 0;
    for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(x.data[i + c] - y.data[i + c]));
    if (d) any++; if (d > 8) over++; if (d > max) max = d;
  }
  const n = x.data.length / 4;
  console.log(`${name}: differ ${(100 * any / n).toFixed(2)} %, over 8/255 ${(100 * over / n).toFixed(3)} %, largest ${max}`);
}
