// What the plans add to the download: the lit drawing alone (D and C), minified and gzipped with its share of FlatCase. node size.mjs
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes, createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';
const { minify } = createRequire(import.meta.url)('../../node_modules/next/dist/compiled/terser');
const src = stripTypeScriptTypes(readFileSync(new URL('../../src/lib/lit-cube.ts', import.meta.url), 'utf8')).replace(/^import .*$/gm, '').replace(/^export /gm, '') + '\nglobalThis.k=[LIT_FACES,LIT_BODY,LIT_IGNORED,LIT_SEAM,LIT_EDGE,litColour,litGeometry];';
const out = (await minify(src, { module: true, toplevel: true, compress: { passes: 2 }, mangle: true })).code;
console.log(`lit-cube.ts: ${out.length} B, ${gzipSync(out).length} B gzip`);
