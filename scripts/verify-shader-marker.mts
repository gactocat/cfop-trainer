// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-shader-marker.mts
//
// The marker a device keeps once it has drawn a cube (cube-look.ts's
// SHADER_KEY) must change whenever the shaders it compiles do, or a device
// would skip the first-visit hold for shaders its cache has never seen.
// The marker is cubing's pinned version and a hash of every line the patch
// adds: checked here that the version is package.json's, that patchShader
// adds nothing but the hashed lines, that a change to any of them changes
// the marker, and that cube-look.ts changes the shaders only through
// patchShader (no defines, no other edits, one program cache key).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as patch from '@/lib/cube-shader-patch';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
assert.equal(pkg.dependencies.cubing, patch.CUBING_VERSION, 'CUBING_VERSION is the cubing pinned in package.json');

const parts = [patch.VERTEX_HEAD, patch.VERTEX_INCLUDE, patch.VERTEX_LINES, patch.FRAGMENT_HEAD, patch.FRAGMENT_INCLUDE, patch.FRAGMENT_LINES];
const marker = (each: string[], version = patch.CUBING_VERSION) => `${version}:${patch.hash(each.join('\u0000'))}`;
assert.equal(patch.SHADER_MARKER, marker(parts), 'SHADER_MARKER is the version and the hash of every patched line');

// patchShader adds the hashed lines and nothing else.
for (const [vertex, fragment] of [['', ''], ['a\n', '\nb'], ['x\n#include <begin_vertex>\n', '\n#include <dithering_fragment>\ny']]) {
  const shader = { vertexShader: `${vertex}${patch.VERTEX_INCLUDE}${fragment}`, fragmentShader: `${vertex}${patch.FRAGMENT_INCLUDE}${fragment}` };
  patch.patchShader(shader);
  assert.equal(shader.vertexShader, `${patch.VERTEX_HEAD}${vertex}${patch.VERTEX_INCLUDE}${patch.VERTEX_LINES}${fragment}`, 'vertex shader: only hashed lines added');
  assert.equal(shader.fragmentShader, `${patch.FRAGMENT_HEAD}${vertex}${patch.FRAGMENT_LINES}${patch.FRAGMENT_INCLUDE}${fragment}`, 'fragment shader: only hashed lines added');
}

// Any change to a line, or a new cubing, is a new marker.
const seen = new Set([patch.SHADER_MARKER]);
parts.forEach((_, i) => {
  for (const changed of [parts[i] + ' ', parts[i].slice(1), parts[i].replace('0.', '1.')]) {
    if (changed === parts[i]) continue;
    const next = marker(parts.map((part, j) => (j === i ? changed : part)));
    assert.ok(!seen.has(next), `changing part ${i} changes the marker`);
    seen.add(next);
  }
});
assert.notEqual(marker(parts, '0.63.4'), patch.SHADER_MARKER, 'a new cubing changes the marker');

// cube-look.ts edits shaders only through patchShader.
const look = readFileSync(new URL('../src/lib/cube-look.ts', import.meta.url), 'utf8');
assert.ok(!/\b(vertexShader|fragmentShader)\b/.test(look), 'cube-look.ts never edits a shader itself');
assert.ok(!/\.defines\b/.test(look), 'cube-look.ts sets no defines');
assert.equal(look.match(/onBeforeCompile\s*=/g)?.length, 1, 'one onBeforeCompile');
assert.ok(/onBeforeCompile = \(shader: Obj\) => \{\s*Object\.assign\(shader\.uniforms, material\.userData\.cubeUniforms\);\s*patchShader\(shader\);\s*\};/.test(look), 'onBeforeCompile sets uniforms and calls patchShader, nothing else');
assert.equal(look.match(/customProgramCacheKey/g)?.length, 1, 'one program cache key');

console.log(`shader marker ok (${patch.SHADER_MARKER})`);
