// The few lines cube-look.ts adds to cubing.js's own unlit shaders (the
// light of the look called e), and the marker a device keeps once it has
// drawn a cube with them (cube-look.ts's holdFirst). The marker is cubing's
// pinned version and a hash of every line patchShader adds, so a new patch
// or a new cubing (its three.js) is a new marker: a device that has drawn
// the old one has not compiled the new shaders yet.
// scripts/verify-shader-marker.mts checks both.

/** cubing's version, as pinned in package.json. */
export const CUBING_VERSION = '0.63.3';

export const VERTEX_HEAD = 'varying vec3 vCubeNormal;\nvarying vec3 vCubeView;\n';
/** After three.js's project_vertex chunk. */
export const VERTEX_INCLUDE = '#include <project_vertex>';
// Normals turn by the model-view matrix itself, not three.js's normalMatrix:
// a shader that reads normalMatrix has it uploaded for every mesh on every
// frame (79 more WebGL calls a frame, about 10% more CPU per render). A
// body is scaled evenly, and a sticker's normals are made for its uneven
// scale (cube-look.ts's forStickerScale), so the direction is the same.
export const VERTEX_LINES = '\n\tvCubeNormal = normalize(mat3(modelViewMatrix) * normal);\n\tvCubeView = -mvPosition.xyz;';
export const FRAGMENT_HEAD = `varying vec3 vCubeNormal;
varying vec3 vCubeView;
uniform vec3 cubeKey;
uniform float cubeAmbient, cubeDiffuse, cubeSpec, cubeShine, cubeSheen, cubeSheenShine, cubeEdge, cubeEnv, cubeFresnel;
vec3 cubeShade(vec3 base) {
  vec3 n = normalize(vCubeNormal);
  vec3 v = normalize(vCubeView);
  if (!gl_FrontFacing) n = -n;
  // Wrapped (half-Lambert) key light: soft steps between faces, nothing black.
  float key = 0.5 + 0.5 * dot(n, cubeKey);
  vec3 colour = base * (cubeAmbient + cubeDiffuse * key);
  vec3 h = normalize(cubeKey + v);
  float nh = max(dot(n, h), 0.0);
  float spec = cubeSpec * pow(nh, cubeShine) + cubeSheen * pow(nh, cubeSheenShine);
  float nv = clamp(dot(n, v), 0.0, 1.0);
  colour *= mix(1.0 - cubeEdge, 1.0, smoothstep(0.0, 0.45, nv));
  float fres = cubeFresnel * pow(1.0 - nv, 4.0);
  vec3 r = reflect(-v, n);
  // A soft box above (bright, slightly cool), a dim floor below.
  float box = smoothstep(0.15, 0.75, r.y) * (0.75 + 0.25 * smoothstep(-0.6, 0.4, -r.x));
  float floorGlow = 0.08 * smoothstep(0.0, -0.8, r.y);
  float env = cubeEnv * (box + floorGlow) * (0.15 + fres);
  return colour + vec3(spec) + vec3(0.97, 0.98, 1.0) * env;
}
`;

/** Before three.js's opaque_fragment chunk. */
export const FRAGMENT_INCLUDE = '#include <opaque_fragment>';
export const FRAGMENT_LINES = 'outgoingLight = cubeShade(outgoingLight);\n\t';

/** Adds the light to a three.js shader (a material's onBeforeCompile). */
export function patchShader(shader: { vertexShader: string; fragmentShader: string }) {
  shader.vertexShader = VERTEX_HEAD + shader.vertexShader.replace(VERTEX_INCLUDE, VERTEX_INCLUDE + VERTEX_LINES);
  shader.fragmentShader = FRAGMENT_HEAD + shader.fragmentShader.replace(FRAGMENT_INCLUDE, FRAGMENT_LINES + FRAGMENT_INCLUDE);
}

/** FNV-1a, 32 bits, as 8 hex digits. */
export function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export const SHADER_MARKER = `${CUBING_VERSION}:${hash([VERTEX_HEAD, VERTEX_INCLUDE, VERTEX_LINES, FRAGMENT_HEAD, FRAGMENT_INCLUDE, FRAGMENT_LINES].join('\u0000'))}`;
