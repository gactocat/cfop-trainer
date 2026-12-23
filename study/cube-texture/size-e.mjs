// Estimate of what e alone adds to the download: the study module's code e needs (shader, sticker and
// body meshes), types stripped, minified and gzipped with unused code dropped, against today's
// geometry code in cube-look.ts that it would replace. node size-e.mjs
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { gzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { minify } = require('../../node_modules/next/dist/compiled/terser');
const size = async (code, keep) => {
  const src = stripTypeScriptTypes(code).replace(/^export /gm, '').replace(/^import .*$/gm, '') + `\nglobalThis.__keep = [${keep}];`;
  const out = (await minify(src, { module: true, toplevel: true, compress: { passes: 2 }, mangle: true })).code;
  return { raw: out.length, gzip: gzipSync(out).length };
};
// The study's look table and its ?look= switch are not part of e.
const study = readFileSync(new URL('../../src/lib/cube-look-study.ts', import.meta.url), 'utf8').replace(/\nif \(typeof location !== 'undefined'\) \{[\s\S]*?\n\}\n/, '\n');
const look = readFileSync(new URL('../../src/lib/cube-look.ts', import.meta.url), 'utf8');
// e's parameters as a production look would hold them.
const eLook = `const E = { stickerHeight: 0.018, stickerBevel: 0.03, stickerDome: 0, stickerSize: 0.98, pieceRadius: 0.06, sticker: { ambient: 0.76, diffuse: 0.3, fill: 0, spec: 0.3, shine: 64, sheen: 0.07, sheenShine: 16, edge: 0.4, env: 0.18, fresnel: 0.5 }, body: { ambient: 0.62, diffuse: 0.46, fill: 0, spec: 0.3, shine: 30, sheen: 0, sheenShine: 1, edge: 0.3, env: 0.2, fresnel: 0.6 } };`;
const e = await size(study + '\n' + eLook, 'stickerMesh, crispBoxMesh, shadeMaterial, E');
const todayGeo = look.slice(look.indexOf('function todaySticker'), look.indexOf("type Shape ="));
const today = await size(todayGeo, 'todaySticker, todayBox');
if (process.env.SHOW) console.log((await minify(stripTypeScriptTypes(study + "\n" + eLook).replace(/^export /gm, "").replace(/^import .*$/gm, "") + "\nglobalThis.__keep = [stickerMesh, crispBoxMesh, shadeMaterial, E];", { module: true, toplevel: true, compress: { passes: 2 }, mangle: true })).code);
console.log(`e's code: ${e.raw} B raw, ${e.gzip} B gzip; today's geometry code it replaces: ${today.raw} B raw, ${today.gzip} B gzip; difference about ${e.raw - today.raw} B raw, ${e.gzip - today.gzip} B gzip`);
