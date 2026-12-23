// The build's JavaScript: every chunk's total, raw and gzip, and the chunk holding the cube's look
// (cube-look.ts, found by its body colour). node bundle-size.mjs <.next dir>
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
const root = join(process.argv[2] ?? '.next', 'static', 'chunks');
const files = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p); } };
walk(root);
let raw = 0, gz = 0; const cube = [];
for (const f of files) {
  const b = readFileSync(f); const g = gzipSync(b, { level: 9 }).length;
  raw += b.length; gz += g;
  if (b.includes('71717b')) cube.push({ file: f.slice(root.length + 1), raw: b.length, gzip: g });
}
console.log(JSON.stringify({ chunks: files.length, raw, gzip: gz, cube }));
